import type { MonsterPilotStyle } from "@open-tabletop/api-contracts";
import { browserUuid } from "./browser-uuid.js";
import type { StrikeDefenseInput } from "@open-tabletop/api-contracts";
import type { Actor, Campaign, ChatMessage, Combat, CombatAction, CombatLegendaryActionPrompt, DiceRoll, PermissionName, Scene, Token, Dnd5eSrdCombatantSyncMutationResult, DndRulesMutationUndoDescriptor } from "@open-tabletop/core";
import { useEffect, useRef, useState, type RefObject } from "react";
import { ApiError, apiDelete, apiGet, apiPatch, apiPost, getSessionTransportEpoch, type Snapshot } from "./api.js";
import { activeTableSeat, seatStorageScope } from "./table-seat.js";
import { CommittedActionRefreshError } from "./retryable-action.js";
import { mergeActorChanges } from "./realtime-snapshot-delta.js";
import { campaignParty } from "./actor-rails.js";
import { combatRosterPatch, combatTurnCombatant, nextCombatTurnPosition } from "./combat-order.js";
import { recordLegendaryActionSpend, type LegendaryChoices } from "./legendary-action-client.js";
import { combatTurnAdvanceRetryIsSafe, hasCurrentCombatReview, staleWriteCurrentCombat } from "./combat-conflict.js";
import { combatRewardAttemptForIntent, combatRewardIntentFingerprint, type CombatRewardAttempt } from "./combat-reward-idempotency.js";
import { canRollCharacterInitiative, hiddenInitiative, type CombatSetupSubmission } from "./combat-setup.js";
import { t } from "./i18n.js";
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
  showCombatTracker(): void;
  selectSingleToken(id: string): void;
  setLastDndRulesUndo(undo: DndRulesMutationUndoDescriptor | undefined): void;
  setStatus(message: string): void;
  setQuietStatus(message: string): void;
  reportReviewResult(message: string): void;
  reportError(error: unknown): void;
}

interface CombatConfirmation {
  review: string;
  seat: string;
  receipt?: Pick<CommittedActorActionResponse, "undo">;
}

function confirmationSeat(snapshot: Snapshot, request: WorkspaceRequestIdentity) {
  const member = activeTableSeat(snapshot, request.campaignId, request.userId, snapshot.membershipScope && getSessionTransportEpoch());
  if (!member?.permissions.includes("combat.manage")) return;
  return JSON.stringify([snapshot.session?.session?.id, ...seatStorageScope(member), member.updatedAt]);
}

/** Combat setup, turn order, roster and rewards share one encounter and its confirmed revisions. */
export function useCombatSession(options: CombatSessionOptions) {
  const {
    activeCombat, selectedScene, snapshotRef, setSnapshot, realtimeSelectionRef, requests, records,
    refresh, invalidateInFlightRefreshes, hasPermission, showCombatTracker, selectSingleToken,
    setLastDndRulesUndo, setStatus, setQuietStatus, reportReviewResult, reportError
  } = options;
  const { currentWorkspaceRequestIdentity, workspaceIdentityIsCurrent, runSharedMutation, runWorkspaceBoundAction } = requests;
  const { applyCombatToSnapshot, applyActorToSnapshot, reconcileStaleWriteConflict } = records;
  const [combatSetupOpen, setCombatSetupOpen] = useState(false);
  const combatSetupEncounterRef = useRef<string | undefined>(undefined);
  const combatRewardAttemptRef = useRef<CombatRewardAttempt<CombatRewardRequestPayload> | null>(null);
  const confirmationRef = useRef<CombatConfirmation | undefined>(undefined);
  const workspace = currentWorkspaceRequestIdentity();
  const sessionEpoch = getSessionTransportEpoch();

  useEffect(() => () => {
    confirmationRef.current = undefined;
  }, [workspace.campaignId, workspace.userId, sessionEpoch, activeCombat?.id]);

  useEffect(() => {
    if (activeCombat) setCombatSetupOpen(false);
  }, [activeCombat?.id]);

  function closeCombatSetup() {
    setCombatSetupOpen(false);
  }

  function openEncounterCombatSetup(encounterId?: string) {
    combatSetupEncounterRef.current = encounterId;
    setCombatSetupOpen(true);
  }

  function snapshotCombat(combat: Combat) {
    return snapshotRef.current.combats.find((candidate) => candidate.id === combat.id) ?? combat;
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
      showCombatTracker();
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
    const stillHere = () => workspaceIdentityIsCurrent(request) && realtimeSelectionRef.current.sceneId === requestSceneId;
    // Refresh the two inputs required by the start command without reloading
    // the entire campaign, map and all media during initiative review.
    const [campaign, tokens] = await Promise.all([
      apiGet<Campaign>(`/api/v1/campaigns/${encodeURIComponent(request.campaignId)}`),
      apiGet<Token[]>(`/api/v1/scenes/${encodeURIComponent(requestSceneId)}/tokens`)
    ]);
    if (!stillHere()) {
      throw new Error("The active scene changed. Review combatants again.");
    }
    const requestedTokenIds = new Set(input.tokenIds);
    const participantTokens = tokens.filter((token) => token.sceneId === requestSceneId && token.layer !== "map" && requestedTokenIds.has(token.id));
    if (participantTokens.length !== requestedTokenIds.size) {
      throw new Error("One or more selected tokens changed. Review combatants again.");
    }
    const tokenById = new Map(participantTokens.map((token) => [token.id, token]));
    const current = snapshotRef.current;
    const seat = input.characterRolls && activeTableSeat(current, request.campaignId, request.userId, getSessionTransportEpoch());
    const actors = seat && new Map(current.actors.map((actor) => [actor.id, actor]));
    const surprisedTokenIds = new Set(input.surprisedTokenIds);
    const participants = input.tokenIds.map((tokenId) => {
      const participant = { tokenId, ...(input.surpriseEnabled ? { surprised: surprisedTokenIds.has(tokenId) } : {}) };
      const initiative = input.manualInitiatives[tokenId];
      if (Number.isFinite(initiative)) return { ...participant, initiativeMode: "manual" as const, initiative };
      const character = input.characterRolls?.[tokenId];
      if (character) {
        const token = tokenById.get(tokenId);
        if (!token || token.actorId !== character.actorId || hiddenInitiative(token) !== character.hidden ||
            !canRollCharacterInitiative(actors?.get(character.actorId), seat)) {
          throw new Error("A character, its visibility or your access changed. Review combatants again.");
        }
        return { ...participant, initiativeMode: "character" as const, expectedTokenUpdatedAt: token.updatedAt };
      }
      if (!input.rollNpcInitiative) throw new Error(`Initiative is required for ${tokenById.get(tokenId)?.name ?? tokenId}.`);
      return { ...participant, initiativeMode: "server" as const };
    });
    if (campaign.id !== request.campaignId) throw new Error("Campaign changed while combat setup was open. Review and retry.");
    const combatPayload = {
      sceneId: requestSceneId,
      ...(combatSetupEncounterRef.current ? { encounterId: combatSetupEncounterRef.current } : {}),
      participants,
      manualTurnOrder: input.manualTurnOrder,
      ...(input.monsterPilot && { monsterPilot: input.monsterPilot }),
      expectedUpdatedAt: campaign.updatedAt
    };
    const result = await apiPost<{ combat: Combat; rolls: DiceRoll[]; chatMessages: ChatMessage[] }>(`/api/v1/campaigns/${request.campaignId}/combats/start`, combatPayload, { idempotencyKey: input.idempotencyKey });
    if (!stillHere()) return;
    const startedCombat = result.combat;
    applyCombatToSnapshot(startedCombat);
    setCombatSetupOpen(false);
    showCombatTracker();
    try {
      await refresh(request.campaignId, requestSceneId, { syncStatus: false });
    } catch (error) {
      if (!stillHere()) return;
      setStatus(`Combat started; refresh failed: ${errorMessage(error)}`);
      return;
    }
    if (!stillHere()) return;
    setStatus(`Combat started with ${formatNumber(startedCombat.combatants.length)} confirmed combatants`);
    selectCombatantToken(startedCombat.combatants[startedCombat.turnIndex] ?? startedCombat.combatants[0]);
  }

  async function updateCombat(combat: Combat, patch: Partial<Combat>) {
    const request = currentWorkspaceRequestIdentity();
    try {
      // Pin the revision used to compute this patch, including on a safe retry.
      const payload = { ...patch, expectedUpdatedAt: combat.updatedAt };
      const updated = await apiPatch<Combat>(`/api/v1/combats/${combat.id}`, payload, {
        idempotencyKey: sharedMutationIdempotencyKey(`combat:update:${combat.id}`, combat.updatedAt, payload)
      });
      if (!workspaceIdentityIsCurrent(request)) return;
      applyCombatToSnapshot(updated);
      // The turn banner already announces advancement. Keep its live status
      // without covering the next set of actions with a second notification.
      if (patch.combatants) setStatus(t("Combat roster updated"));
      else setQuietStatus("Combat updated");
      await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
      if (!workspaceIdentityIsCurrent(request)) return;
      selectCombatantToken(updated.combatants[updated.turnIndex] ?? updated.combatants[0]);
    } catch (error) {
      reportCombatError(request, error);
    }
  }

  async function advanceCombatTurn(combat: Combat, direction: 1 | -1) {
    if (combat.combatants.length === 0) return;
    const request = currentWorkspaceRequestIdentity();
    function pauseForReview(current: Combat) {
      if (!current.active || !hasCurrentCombatReview(current)) return false;
      showCombatTracker();
      setStatus("Turn paused for a new combat review. Resolve it or change the turn again to let it expire.");
      return true;
    }
    const attempted = snapshotCombat(combat);
    if (!attempted.active || !combatTurnAdvanceRetryIsSafe(combat, attempted)) {
      if (pauseForReview(attempted)) return;
      reportCombatError(request, new Error("The turn order changed. Review it before advancing."));
    }
    const next = nextCombatTurnPosition(attempted, direction);
    try {
      await updateCombat(attempted, next);
    } catch (error) {
      if (!workspaceIdentityIsCurrent(request)) return;
      // A saving throw falls due as this turn ends. The host can roll it.
      if (direction === 1 && error instanceof ApiError && error.status === 422) return endTurn(attempted);
      const refreshed = staleWriteCurrentCombat(error, combat.id);
      if (!refreshed?.active || refreshed.campaignId !== request.campaignId) throw error;
      // Realtime may already be ahead of the conflict response.
      const current = snapshotCombat(refreshed);
      if (current.updatedAt > refreshed.updatedAt) throw error;
      if (!combatTurnAdvanceRetryIsSafe(attempted, refreshed)) {
        if (pauseForReview(refreshed)) return;
        throw error;
      }
      await updateCombat(refreshed, next);
    }
  }

  /** Ends the current creature's turn, for whoever plays it. The host rolls any save that falls due. */
  async function endTurn(combat: Combat) {
    const request = currentWorkspaceRequestIdentity();
    const current = combatTurnCombatant(combat, "current");
    if (!current) return;
    try {
      const updated = await apiPost<Combat>(`/api/v1/combats/${encodeURIComponent(combat.id)}/end-turn`, { expectedCombatantId: current.id }, {
        idempotencyKey: sharedMutationIdempotencyKey(`combat:end-turn:${combat.id}`, combat.updatedAt, current.id)
      });
      if (!workspaceIdentityIsCurrent(request)) return;
      applyCombatToSnapshot(updated);
      setQuietStatus("Turn ended");
      await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
    } catch (error) {
      reportCombatError(request, error);
    }
  }

  /** Hands the monsters to the AI, or takes them back. */
  async function setMonsterPilot(combat: Combat, enabled: boolean, style?: MonsterPilotStyle) {
    const request = currentWorkspaceRequestIdentity();
    const payload = { enabled, ...(style && { style }) };
    try {
      const updated = await apiPost<Combat>(`/api/v1/combats/${encodeURIComponent(combat.id)}/monster-pilot`, payload, {
        idempotencyKey: sharedMutationIdempotencyKey(`combat:monster-pilot:${combat.id}`, combat.updatedAt, payload)
      });
      if (!workspaceIdentityIsCurrent(request)) return;
      applyCombatToSnapshot(updated);
      setStatus(enabled ? "The AI is playing the monsters" : "You are playing the monsters");
    } catch (error) {
      reportCombatError(request, error);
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
    const combatant: Combat["combatants"][number] = { id: `cmbt_${browserUuid()}`, tokenId: token.id, ...(actor ? { actorId: actor.id } : {}), name: token.name, initiative, defeated: false, readiness: "normal", conditions: [] };
    await updateCombat(latest, combatRosterPatch(latest, [...latest.combatants, combatant]));
  }

  async function removeCombatantFromActiveCombat(combat: Combat, combatantId: string): Promise<void> {
    const latest = snapshotCombat(combat);
    if (!latest.combatants.some((combatant) => combatant.id === combatantId)) return;
    await updateCombat(latest, combatRosterPatch(latest, latest.combatants.filter((combatant) => combatant.id !== combatantId)));
  }

  async function spendLegendaryAction(combat: Combat, prompt: CombatLegendaryActionPrompt, optionName: string, cost: number, choices?: LegendaryChoices) {
    const request = currentWorkspaceRequestIdentity();
    return recordLegendaryActionSpend({
      snapshot: snapshotRef.current, combat, prompt, optionName, cost, choices,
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

  async function defendCombatAction(combat: Combat, action: CombatAction, input: StrikeDefenseInput) {
    const request = currentWorkspaceRequestIdentity();
    if (request.userId !== input.expectedUserId || request.campaignId !== combat.campaignId ||
        combat.id !== action.combatId || action.campaignId !== combat.campaignId) return;
    const current = snapshotRef.current.combats.find(row => row.id === combat.id && row.active);
    const pending = current?.actions?.find(row => row.id === action.id && row.status === "pending_gm");
    if (!current || current.updatedAt !== input.expectedUpdatedAt || !pending?.defense || pending.defense.choice ||
        pending.expectedCombatUpdatedAt !== current.updatedAt) {
      setStatus("That defense changed. Check the latest combat review.");
      return;
    }
    const path = "/api/v1/combats/" + encodeURIComponent(combat.id) + "/actions/" + encodeURIComponent(action.id) + "/defense";
    const idempotencyKey = sharedMutationIdempotencyKey("combat-action:defense:" + combat.id + ":" + action.id, input.expectedUpdatedAt, input);
    try {
      await apiPost(path, input, { idempotencyKey });
    } catch (error) {
      if (!workspaceIdentityIsCurrent(request)) return;
      if (error instanceof ApiError && error.status === 409) {
        setStatus("That defense changed. Check the latest combat review.");
        await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
        return;
      }
      reportCombatError(request, error);
    }
    if (!workspaceIdentityIsCurrent(request)) return;
    setStatus("Defense sent for GM confirmation");
    // Even a successful retry may predate a GM's decision. Load the
    // current projection instead of restoring a superseded prompt.
    await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
  }

  async function confirmCombatAction(combat: Combat, action: CombatAction) {
    const request = workspace;
    const stillHere = () => workspaceIdentityIsCurrent(request) && getSessionTransportEpoch() === sessionEpoch;
    if (!stillHere()) return;
    if (request.campaignId !== combat.campaignId || action.combatId !== combat.id || action.campaignId !== combat.campaignId) return;
    const seat = confirmationSeat(snapshotRef.current, request);
    if (!seat) return;
    if (!action.preparedPreviewKey || !action.expectedCombatUpdatedAt || !action.expectedActorUpdatedAt || !action.expectedItemUpdatedAt) {
      setStatus("This legacy pending action must be reviewed and prepared again before it can be confirmed.");
      return;
    }
    const payload = {
      expectedUpdatedAt: action.expectedCombatUpdatedAt,
      expectedActorUpdatedAt: action.expectedActorUpdatedAt,
      expectedItemUpdatedAt: action.expectedItemUpdatedAt
    };
    const changed = "Combat changed. Check the latest pending actions.";
    const review = JSON.stringify([combat.id, action.id, action.preparedPreviewKey, payload]);
    const saved = confirmationRef.current?.review === review ? confirmationRef.current : undefined;
    if (saved && (saved.seat !== seat || !saved.receipt)) return;
    if (!saved) {
      // Undo restores the original pending action inside a new combat revision.
      // Never rebase a confirmation or a Retry button onto that revision.
      const current = snapshotRef.current.combats.find(row => row.id === combat.id && row.active);
      const pending = current?.actions?.find(row => row.id === action.id && row.status === "pending_gm");
      if (!current || !pending || current.updatedAt !== action.expectedCombatUpdatedAt ||
          pending.expectedCombatUpdatedAt !== current.updatedAt || (pending.defense && !pending.defense.choice)) {
        setStatus(changed);
        return;
      }
    }
    const attempt: CombatConfirmation = { review, seat, receipt: saved?.receipt };
    confirmationRef.current = attempt;
    const current = () => confirmationRef.current === attempt && stillHere() && confirmationSeat(snapshotRef.current, request) === seat;
    try {
      if (!attempt.receipt) {
        const { undo } = await apiPost<CommittedActorActionResponse>(`/api/v1/combats/${combat.id}/actions/${action.id}/confirm`, payload, {
          idempotencyKey: sharedMutationIdempotencyKey(`combat-action:confirm:${combat.id}:${action.id}`, payload.expectedUpdatedAt, payload)
        });
        if (!current()) return;
        // The spend is committed. Retry only the read, even if realtime has
        // already removed this review from the list of pending actions.
        attempt.receipt = { undo };
      }
      const { undo } = attempt.receipt;
      const synced = await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
      if (!current() || confirmationSeat(synced, request) !== seat) return;
      // A replayed receipt may predate an undo in another tab.
      const matches = (row: Combat) => row.id === combat.id && row.campaignId === request.campaignId;
      const loaded = synced.combats.find(matches);
      const live = snapshotRef.current.combats.find(matches);
      const latest = live && loaded && (live.updatedAt > loaded.updatedAt ? live : loaded);
      if (latest && undo?.expectedCombatUpdatedAt && latest.updatedAt < undo.expectedCombatUpdatedAt) {
        throw new Error("The latest combat revision has not arrived yet.");
      }
      confirmationRef.current = undefined;
      const confirmed = latest?.actions?.find(row => row.id === action.id && row.status === "confirmed");
      if (!latest?.active || !confirmed || (confirmed.confirmedByUserId && confirmed.confirmedByUserId !== request.userId) ||
          (undo && (!confirmed.confirmedAt || undo.expectedCombatUpdatedAt !== confirmed.confirmedAt))) {
        setStatus(changed);
        return;
      }
      // Automatic table effects may advance the tracker again. Keep the
      // original descriptor so the GM can reverse those effects, then undo.
      if (undo) setLastDndRulesUndo(undo);
      reportReviewResult(t("{0} confirmed", action.actionLabel));
    } catch (error) {
      if (!current()) return;
      if (attempt.receipt) {
        throw new CommittedActionRefreshError(`Retry refreshes combat to check Undo without repeating the action. ${errorMessage(error)}`);
      }
      confirmationRef.current = undefined;
      reportCombatError(request, error);
    }
  }

  async function rejectCombatAction(combat: Combat, action: CombatAction) {
    const request = currentWorkspaceRequestIdentity();
    const seat = confirmationSeat(snapshotRef.current, request);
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
    if (seat && sessionEpoch === getSessionTransportEpoch() && confirmationSeat(snapshotRef.current, request) === seat) {
      reportReviewResult(t("{0} rejected", action.actionLabel));
    }
    await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
  }

  async function awardCombatRewards(input: { totalXp?: number; totalGp?: number; loot?: string[]; note?: string }) {
    const current = snapshotRef.current;
    const combat = current.combats.find((candidate) => candidate.active);
    if (!combat) throw new Error("Start combat before recording encounter rewards");
    const party = campaignParty(current.actors, current.tokens);
    const awardsCurrency = (input.totalXp ?? 0) > 0 || (input.totalGp ?? 0) > 0;
    if (awardsCurrency && party.length === 0) throw new Error("No party actors to award rewards");
    const actorRevisions = party.map((actor): [string, string] => [actor.id, actor.updatedAt]);
    const fingerprint = combatRewardIntentFingerprint({
      combatId: combat.id,
      recipientActorIds: party.map((actor) => actor.id),
      ...input
    });
    const attempt = combatRewardAttemptForIntent(combatRewardAttemptRef.current, fingerprint, browserUuid, () => ({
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
          setSnapshot((snapshot) => mergeActorChanges(snapshot, result));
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
    advanceCombatTurn, endTurn, setMonsterPilot, updateCombatant, addCombatantToActiveCombat, removeCombatantFromActiveCombat,
    spendLegendaryAction, endCombat, confirmCombatAction, rejectCombatAction, defendCombatAction, awardPartyXp, awardPartyGold, recordCombatLoot
  };
}
