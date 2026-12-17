import type { Actor, ChatMessage, Combat, CombatAction, CombatLegendaryActionPrompt, DiceRoll, PermissionName, Scene, Token, Dnd5eSrdCombatantSyncMutationResult, DndRulesMutationUndoDescriptor } from "@open-tabletop/core";
import { useEffect, useRef, useState, type RefObject } from "react";
import { ApiError, apiDelete, apiPatch, apiPost } from "./api.js";
import { isAdversaryActor } from "./actor-rails.js";
import { combatRosterPatch, nextCombatTurnPosition } from "./combat-panel.js";
import { recordLegendaryActionSpend } from "./legendary-action-client.js";
import { combatTurnAdvanceRetryIsSafe, staleWriteCurrentCombat } from "./combat-conflict.js";
import { combatRewardAttemptForIntent, combatRewardIntentFingerprint, type CombatRewardAttempt } from "./combat-reward-idempotency.js";
import type { CombatSetupSubmission } from "./combat-setup.js";
import { errorMessage, formatNumber } from "./sheet-format.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import type { CommittedActorActionResponse } from "./actor-action-review.js";
import type { CombatRewardRequestPayload } from "./workspace-types.js";
import type { ActorRecords } from "./use-actor-records.js";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";
import type { WorkspaceRequestIdentity } from "./workspace-bound-action.js";

interface CombatSessionOptions extends SnapshotUpdates {
  activeCombat?: Combat;
  selectedScene?: Scene;
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  requests: Pick<WorkspaceRequests, "currentWorkspaceRequestIdentity" | "workspaceIdentityIsCurrent" | "runSharedMutation" | "runWorkspaceBoundAction">;
  records: Pick<ActorRecords, "applyCombatToSnapshot" | "applyActorToSnapshot" | "reconcileStaleWriteConflict">;
  refresh: RefreshWorkspace;
  invalidateInFlightRefreshes(): void;
  hasPermission(permission: PermissionName): boolean;
  selectInspectorTab(tab: "combat"): void;
  selectSingleToken(id: string): void;
  setLastDndRulesUndo(undo: DndRulesMutationUndoDescriptor | undefined): void;
  setStatus(message: string): void;
  reportError(error: unknown): void;
}

/** Combat setup, turn order, roster and rewards share one encounter and its confirmed revisions. */
export function useCombatSession(options: CombatSessionOptions) {
  const {
    activeCombat, selectedScene, snapshotRef, setSnapshot, realtimeSelectionRef, requests, records,
    refresh, invalidateInFlightRefreshes, hasPermission, selectInspectorTab, selectSingleToken,
    setLastDndRulesUndo, setStatus, reportError
  } = options;
  const { currentWorkspaceRequestIdentity, workspaceIdentityIsCurrent, runSharedMutation, runWorkspaceBoundAction } = requests;
  const { applyCombatToSnapshot, applyActorToSnapshot, reconcileStaleWriteConflict } = records;
  const [combatSetupOpen, setCombatSetupOpen] = useState(false);
  const combatSetupEncounterRef = useRef<string | undefined>(undefined);
  const combatRewardAttemptRef = useRef<CombatRewardAttempt<CombatRewardRequestPayload> | null>(null);

  useEffect(() => {
    if (activeCombat) setCombatSetupOpen(false);
  }, [activeCombat?.id]);

  function closeCombatSetup() {
    setCombatSetupOpen(false);
  }

  function openEncounterCombatSetup(encounterId?: string) {
    selectInspectorTab("combat");
    combatSetupEncounterRef.current = encounterId;
    setCombatSetupOpen(true);
  }

  function snapshotCombat(combat: Combat) {
    return snapshotRef.current.combats.find((candidate) => candidate.id === combat.id) ?? combat;
  }

  function latestTurnRevision(combat: Combat) {
    // A safe retry can carry a more recent server revision than the last render.
    const snapshot = snapshotCombat(combat);
    return snapshot.updatedAt > combat.updatedAt ? snapshot : combat;
  }

  function reportCombatError(request: WorkspaceRequestIdentity, error: unknown): never {
    if (workspaceIdentityIsCurrent(request) && !reconcileStaleWriteConflict(error)) reportError(error);
    throw error;
  }

  function selectCombatantToken(combatant?: Combat["combatants"][number]) {
    if (!combatant?.tokenId) return;
    selectSingleToken(combatant.tokenId);
  }

  async function openCombatSetup() {
    if (activeCombat) {
      selectInspectorTab("combat");
      setStatus("End the active combat before starting another");
      return;
    }
    if (!selectedScene) {
      setStatus("Select a scene before starting combat");
      return;
    }
    openEncounterCombatSetup();
  }

  async function startCombat(input: CombatSetupSubmission) {
    const request = currentWorkspaceRequestIdentity();
    const requestSceneId = realtimeSelectionRef.current.sceneId;
    const latest = await refresh(request.campaignId, requestSceneId, { syncStatus: false });
    if (!workspaceIdentityIsCurrent(request) || realtimeSelectionRef.current.sceneId !== requestSceneId) {
      throw new Error("The active scene changed. Review combatants again.");
    }
    const requestedTokenIds = new Set(input.tokenIds);
    const participantTokens = latest.tokens.filter((token) => token.sceneId === requestSceneId && token.layer !== "map" && requestedTokenIds.has(token.id));
    if (participantTokens.length !== requestedTokenIds.size) {
      throw new Error("One or more selected tokens changed. Review combatants again.");
    }
    const tokenById = new Map(participantTokens.map((token) => [token.id, token]));
    const surprisedTokenIds = new Set(input.surprisedTokenIds);
    const participants = input.tokenIds.map((tokenId) => {
      const initiative = input.manualInitiatives[tokenId];
      if (Number.isFinite(initiative)) return { tokenId, initiativeMode: "manual" as const, initiative, ...(input.surpriseEnabled ? { surprised: surprisedTokenIds.has(tokenId) } : {}) };
      if (!input.rollNpcInitiative) throw new Error(`Initiative is required for ${tokenById.get(tokenId)?.name ?? tokenId}.`);
      return { tokenId, initiativeMode: "server" as const, ...(input.surpriseEnabled ? { surprised: surprisedTokenIds.has(tokenId) } : {}) };
    });
    const campaign = latest.campaigns.find((candidate) => candidate.id === request.campaignId);
    if (!campaign) throw new Error("Campaign changed while combat setup was open. Review and retry.");
    const combatPayload = {
      sceneId: requestSceneId,
      ...(combatSetupEncounterRef.current ? { encounterId: combatSetupEncounterRef.current } : {}),
      participants,
      manualTurnOrder: input.manualTurnOrder,
      expectedUpdatedAt: campaign.updatedAt
    };
    const result = await apiPost<{ combat: Combat; rolls: DiceRoll[]; chatMessages: ChatMessage[] }>(`/api/v1/campaigns/${request.campaignId}/combats/start`, combatPayload, { idempotencyKey: input.idempotencyKey });
    if (!workspaceIdentityIsCurrent(request)) return;
    const startedCombat = result.combat;
    setCombatSetupOpen(false);
    selectInspectorTab("combat");
    try {
      await refresh(request.campaignId, requestSceneId, { syncStatus: false });
    } catch (error) {
      setStatus(`Combat started; refresh failed: ${errorMessage(error)}`);
      return;
    }
    if (!workspaceIdentityIsCurrent(request)) return;
    setStatus(`Combat started with ${formatNumber(startedCombat.combatants.length)} confirmed combatants`);
    selectCombatantToken(startedCombat.combatants[startedCombat.turnIndex] ?? startedCombat.combatants[0]);
  }

  async function updateCombat(combat: Combat, patch: Partial<Combat>) {
    const request = currentWorkspaceRequestIdentity();
    try {
      const latest = latestTurnRevision(combat);
      const payload = { ...patch, expectedUpdatedAt: latest.updatedAt };
      const updated = await apiPatch<Combat>(`/api/v1/combats/${combat.id}`, payload, { idempotencyKey: sharedMutationIdempotencyKey(`combat:update:${combat.id}`, latest.updatedAt, payload) });
      if (!workspaceIdentityIsCurrent(request)) return;
      applyCombatToSnapshot(updated);
      setStatus("Combat updated");
      await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
      if (!workspaceIdentityIsCurrent(request)) return;
      selectCombatantToken(updated.combatants[updated.turnIndex] ?? updated.combatants[0]);
    } catch (error) {
      reportCombatError(request, error);
    }
  }

  async function advanceCombatTurn(combat: Combat, direction: 1 | -1) {
    if (combat.combatants.length === 0) return;
    const attempted = latestTurnRevision(combat);
    const next = nextCombatTurnPosition(attempted, direction);
    try {
      await updateCombat(attempted, {
        turnIndex: next.turnIndex,
        round: next.round
      });
    } catch (error) {
      // A concurrent server write (rules progression, sheet sync, another
      // client) can bump the combat revision without moving the turn. Rebase
      // on the authoritative state from the structured conflict and retry the
      // advance exactly once when the turn position is unchanged. Other
      // conflicts keep the reconciled state for explicit review.
      const refreshed = staleWriteCurrentCombat(error, combat.id);
      if (!refreshed || !combatTurnAdvanceRetryIsSafe(attempted, refreshed)) throw error;
      const retryNext = nextCombatTurnPosition(refreshed, direction);
      await updateCombat(refreshed, {
        turnIndex: retryNext.turnIndex,
        round: retryNext.round
      });
    }
  }

  async function updateCombatant(combat: Combat, combatantId: string, patch: Partial<Combat["combatants"][number]>) {
    const request = currentWorkspaceRequestIdentity();
    const combatant = combat.combatants.find((candidate) => candidate.id === combatantId);
    const syncActorSheet = Boolean(
      combatant?.actorId &&
        hasPermission("actor.update") &&
        (patch.readiness !== undefined || patch.defeated !== undefined || patch.conditions !== undefined || patch.deathSaveSuccesses !== undefined || patch.deathSaveFailures !== undefined || patch.resourceUsed !== undefined)
    );
    try {
      const latest = snapshotCombat(combat);
      const actor = combatant?.actorId ? snapshotRef.current.actors.find((candidate) => candidate.id === combatant.actorId) : undefined;
      const payload = { ...patch, syncActorSheet, expectedUpdatedAt: latest.updatedAt, ...(syncActorSheet && actor ? { expectedActorUpdatedAt: actor.updatedAt } : {}) };
      const updated = await apiPatch<Combat | Dnd5eSrdCombatantSyncMutationResult>(`/api/v1/combats/${combat.id}/combatants/${combatantId}`, payload, { idempotencyKey: sharedMutationIdempotencyKey(`combat:combatant:${combat.id}:${combatantId}`, latest.updatedAt, payload) });
      if (!workspaceIdentityIsCurrent(request)) return;
      const updatedCombat = "combat" in updated ? updated.combat : updated;
      applyCombatToSnapshot(updatedCombat);
      if ("combat" in updated) { applyActorToSnapshot(updated.actor); setLastDndRulesUndo(updated.undo); }
      setStatus("Combatant updated");
      selectCombatantToken(updatedCombat.combatants.find((candidate) => candidate.id === combatantId));
    } catch (error) {
      reportCombatError(request, error);
    }
  }

  async function addCombatantToActiveCombat(combat: Combat, token: Token, initiative: number): Promise<void> {
    const latest = snapshotCombat(combat);
    if (latest.combatants.some((combatant) => combatant.tokenId === token.id)) return;
    const actor = token.actorId ? snapshotRef.current.actors.find((candidate) => candidate.id === token.actorId) : undefined;
    const combatant: Combat["combatants"][number] = { id: `cmbt_${window.crypto.randomUUID()}`, tokenId: token.id, ...(actor ? { actorId: actor.id } : {}), name: token.name, initiative, defeated: false, readiness: "normal", conditions: [] };
    await updateCombat(latest, combatRosterPatch(latest, [...latest.combatants, combatant]));
  }

  async function removeCombatantFromActiveCombat(combat: Combat, combatantId: string): Promise<void> {
    const latest = snapshotCombat(combat);
    if (!latest.combatants.some((combatant) => combatant.id === combatantId)) return;
    await updateCombat(latest, combatRosterPatch(latest, latest.combatants.filter((combatant) => combatant.id !== combatantId)));
  }

  async function spendLegendaryAction(combat: Combat, prompt: CombatLegendaryActionPrompt, optionName: string, cost: number): Promise<void> {
    const request = currentWorkspaceRequestIdentity();
    await recordLegendaryActionSpend({
      snapshot: snapshotRef.current, combat, prompt, optionName, cost,
      isCurrent: () => workspaceIdentityIsCurrent(request),
      onApplied: (result, status) => { applyActorToSnapshot(result.actor); applyCombatToSnapshot(result.combat); setStatus(status); },
      onError: (error) => { if (!reconcileStaleWriteConflict(error)) setStatus(`Legendary action failed: ${errorMessage(error)}`); }
    });
  }

  async function endCombat(combat: Combat) {
    const request = currentWorkspaceRequestIdentity();
    const latest = snapshotCombat(combat);
    await runSharedMutation(() => apiDelete<Combat>(`/api/v1/combats/${combat.id}?expectedUpdatedAt=${encodeURIComponent(latest.updatedAt)}`, { idempotencyKey: sharedMutationIdempotencyKey(`combat:end:${combat.id}`, latest.updatedAt, {}) }), request.campaignId, realtimeSelectionRef.current.sceneId);
    if (!workspaceIdentityIsCurrent(request)) return;
    setStatus("Combat ended");
    await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
  }

  async function confirmCombatAction(combat: Combat, action: CombatAction) {
    const request = currentWorkspaceRequestIdentity();
    if (!action.preparedPreviewKey || !action.expectedCombatUpdatedAt || !action.expectedActorUpdatedAt || !action.expectedItemUpdatedAt) {
      setStatus("This legacy pending action must be reviewed and prepared again before it can be confirmed.");
      return;
    }
    try {
      const result = await apiPost<CommittedActorActionResponse>(`/api/v1/combats/${combat.id}/actions/${action.id}/confirm`, {
        expectedUpdatedAt: action.expectedCombatUpdatedAt,
        expectedActorUpdatedAt: action.expectedActorUpdatedAt,
        expectedItemUpdatedAt: action.expectedItemUpdatedAt
      }, { idempotencyKey: `pending-action-confirm:${action.id}` });
      if (!workspaceIdentityIsCurrent(request)) return;
      if (result.undo) setLastDndRulesUndo(result.undo);
    } catch (error) {
      reportCombatError(request, error);
    }
    if (!workspaceIdentityIsCurrent(request)) return;
    setStatus(`${action.actionLabel} confirmed`);
    await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
  }

  async function rejectCombatAction(combat: Combat, action: CombatAction) {
    const request = currentWorkspaceRequestIdentity();
    const latest = snapshotCombat(combat);
    const payload = { expectedUpdatedAt: latest.updatedAt };
    try {
      await apiPost(`/api/v1/combats/${combat.id}/actions/${action.id}/reject`, payload, {
        idempotencyKey: sharedMutationIdempotencyKey(`combat-action:reject:${combat.id}:${action.id}`, latest.updatedAt, payload)
      });
    } catch (error) {
      reportCombatError(request, error);
    }
    if (!workspaceIdentityIsCurrent(request)) return;
    setStatus(`${action.actionLabel} rejected`);
    await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
  }

  async function awardCombatRewards(input: { totalXp?: number; totalGp?: number; loot?: string[]; note?: string }) {
    const current = snapshotRef.current;
    const combat = current.combats.find((candidate) => candidate.active);
    if (!combat) throw new Error("Start combat before recording encounter rewards");
    const party = current.actors.filter((actor) => !isAdversaryActor(actor, current.tokens));
    const awardsCurrency = (input.totalXp ?? 0) > 0 || (input.totalGp ?? 0) > 0;
    if (awardsCurrency && party.length === 0) throw new Error("No party actors to award rewards");
    const actorRevisions = party.map((actor): [string, string] => [actor.id, actor.updatedAt]);
    const fingerprint = combatRewardIntentFingerprint({
      combatId: combat.id,
      recipientActorIds: party.map((actor) => actor.id),
      ...input
    });
    const attempt = combatRewardAttemptForIntent(combatRewardAttemptRef.current, fingerprint, () => window.crypto.randomUUID(), () => ({
      recipientActorIds: party.map((actor) => actor.id),
      totalXp: input.totalXp,
      totalGp: input.totalGp,
      loot: input.loot,
      note: input.note,
      expectedUpdatedAt: combat.updatedAt,
      expectedActorUpdatedAt: Object.fromEntries(actorRevisions)
    }));
    combatRewardAttemptRef.current = attempt;
    try {
      await runWorkspaceBoundAction(
        (request) => apiPost<{ combat: Combat; actors: Actor[]; reward: NonNullable<Combat["rewards"]>[number] }>(`/api/v1/combats/${combat.id}/rewards`, attempt.request, { signal: request.controller.signal, idempotencyKey: attempt.idempotencyKey }),
        (result) => {
          invalidateInFlightRefreshes();
          const actorsById = new Map(result.actors.map((actor) => [actor.id, actor]));
          setSnapshot((snapshot) => ({
            ...snapshot,
            actors: snapshot.actors.map((actor) => actorsById.get(actor.id) ?? actor),
            combats: snapshot.combats.map((candidate) => (candidate.id === result.combat.id ? result.combat : candidate))
          }));
          const parts = [
            result.reward.totalXp > 0 ? `${formatNumber(result.reward.totalXp)} XP (${formatNumber(result.reward.xpPerActor)} each)` : "",
            result.reward.totalGp > 0 ? `${formatNumber(result.reward.totalGp)} gp (${formatNumber(result.reward.gpPerActor)} each)` : "",
            result.reward.loot.length > 0 ? `${formatNumber(result.reward.loot.length)} loot ${result.reward.loot.length === 1 ? "entry" : "entries"}` : ""
          ].filter(Boolean);
          setStatus(`Encounter rewards recorded: ${parts.join(", ")}`);
          if (combatRewardAttemptRef.current?.idempotencyKey === attempt.idempotencyKey) combatRewardAttemptRef.current = null;
        }
      );
    } catch (error) {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500 && combatRewardAttemptRef.current?.idempotencyKey === attempt.idempotencyKey) {
        combatRewardAttemptRef.current = null;
      }
      if (!reconcileStaleWriteConflict(error)) reportError(error);
      throw error;
    }
  }

  function awardPartyXp(total: number): Promise<void> {
    if (!Number.isFinite(total) || total <= 0) return Promise.reject(new Error("XP award must be greater than zero"));
    return awardCombatRewards({ totalXp: Math.floor(total) });
  }

  function awardPartyGold(totalGp: number): Promise<void> {
    if (!Number.isFinite(totalGp) || totalGp <= 0) return Promise.reject(new Error("Gold award must be greater than zero"));
    return awardCombatRewards({ totalGp: Math.floor(totalGp) });
  }

  function recordCombatLoot(loot: string, note?: string): Promise<void> {
    const entries = loot.split(/\r?\n|,/).map((entry) => entry.trim()).filter(Boolean);
    if (entries.length === 0) return Promise.reject(new Error("Enter at least one loot item"));
    return awardCombatRewards({ loot: entries, note: note?.trim() || undefined });
  }

  return {
    combatSetupOpen, closeCombatSetup, openCombatSetup, openEncounterCombatSetup, startCombat,
    advanceCombatTurn, updateCombatant, addCombatantToActiveCombat, removeCombatantFromActiveCombat,
    spendLegendaryAction, endCombat, confirmCombatAction, rejectCombatAction, awardPartyXp, awardPartyGold, recordCombatLoot
  };
}
