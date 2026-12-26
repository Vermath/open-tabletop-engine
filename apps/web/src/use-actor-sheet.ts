import { browserUuid } from "./browser-uuid.js";
import type { Actor, Combat, Dnd5eSrdCombatVitalsKind, Dnd5eSrdCombatVitalsMutationResult, DndRulesMutationUndoDescriptor } from "@open-tabletop/core";
import { useRef, type RefObject } from "react";
import { apiDelete, apiPatch, apiPost } from "./api.js";
import { isVaultDemoActor } from "./ember-vault-actors.js";
import type { WorkspaceBoundRequest } from "./workspace-bound-action.js";
import { actorHitPoints } from "./actor-sheet-data.js";
import { formatActorConditions, parseActorConditions } from "./actor-conditions.js";
import { errorMessage, formatNumber, numericValue } from "./sheet-format.js";
import { opaqueMutationKey, sharedMutationIdempotencyKey } from "./shared-mutation.js";
import { KeyedMutationQueue } from "./keyed-mutation-queue.js";
import type { ActorRecords } from "./use-actor-records.js";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";

interface ActorSheetOptions {
  localDemo?: boolean;
  snapshotRef: SnapshotUpdates["snapshotRef"];
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  requests: Pick<WorkspaceRequests,
    "beginWorkspaceBoundRequest" | "workspaceBoundRequestIsCurrent" | "finishWorkspaceBoundRequest" |
    "cancelWorkspaceBoundRequest" | "runWorkspaceBoundAction" | "runSharedMutation" |
    "currentWorkspaceRequestIdentity" | "workspaceIdentityIsCurrent">;
  records: ActorRecords;
  refresh: RefreshWorkspace;
  selectedActor?: Actor;
  nextLevelXp?: number;
  setLastDndRulesUndo(undo: DndRulesMutationUndoDescriptor | undefined): void;
  setStatus(message: string): void;
  reportError(error: unknown): void;
  onDeleted(nextActorId: string): void;
}

/** Serialize sheet edits per actor. Retain confirmed revisions while React applies snapshot updates. */
export function useActorSheet(options: ActorSheetOptions) {
  const {
    snapshotRef, realtimeSelectionRef, requests, records, refresh, selectedActor, nextLevelXp, localDemo,
    setLastDndRulesUndo, setStatus, reportError, onDeleted
  } = options;
  const {
    beginWorkspaceBoundRequest, workspaceBoundRequestIsCurrent, finishWorkspaceBoundRequest,
    cancelWorkspaceBoundRequest, runWorkspaceBoundAction, runSharedMutation,
    currentWorkspaceRequestIdentity, workspaceIdentityIsCurrent
  } = requests;
  const {
    applyActorToSnapshot, latestAuthoritativeActor, reconcileStaleWriteConflict,
    applyActorHpToSnapshot, applyCombatToSnapshot
  } = records;
  const hpAdjustRef = useRef<Map<string, { current: number; max: number; timer: number; request: WorkspaceBoundRequest }>>(new Map());
  const actorConditionQueueRef = useRef<Map<string, Promise<Actor | undefined>>>(new Map());
  const actorSheetMutationQueueRef = useRef(new KeyedMutationQueue());

  function clearActorQueues() {
    for (const pending of hpAdjustRef.current.values()) window.clearTimeout(pending.timer);
    hpAdjustRef.current.clear();
    actorConditionQueueRef.current.clear();
    actorSheetMutationQueueRef.current.clear();
    records.clearActorRecords();
  }

  async function enqueueSheetMutation(actorId: string, request: WorkspaceBoundRequest, task: () => Promise<void>) {
    try {
      await actorSheetMutationQueueRef.current.enqueue(actorId, async () => {
        if (workspaceBoundRequestIsCurrent(request)) await task();
      });
    } finally {
      if (hpAdjustRef.current.get(actorId)?.request === request) hpAdjustRef.current.delete(actorId);
      finishWorkspaceBoundRequest(request);
    }
  }

  async function commitDndCombatVitals(actor: Actor, kind: Dnd5eSrdCombatVitalsKind, amount: number, combat?: Combat, signal?: AbortSignal): Promise<Dnd5eSrdCombatVitalsMutationResult> {
    const latestActor = snapshotRef.current.actors.find((candidate) => candidate.id === actor.id) ?? actor;
    const latestCombat = snapshotRef.current.combats.find((candidate) => candidate.active && candidate.combatants.some((entry) => entry.actorId === actor.id)) ?? combat;
    const payload = { kind, amount, expectedActorUpdatedAt: latestActor.updatedAt, ...(latestCombat ? { expectedCombatUpdatedAt: latestCombat.updatedAt } : {}) };
    const result = await apiPost<Dnd5eSrdCombatVitalsMutationResult>(`/api/v1/campaigns/${latestActor.campaignId}/systems/${latestActor.systemId}/actors/${latestActor.id}/combat-vitals`, payload, { idempotencyKey: `combat-vitals:${browserUuid()}`, signal });
    applyActorToSnapshot(result.actor);
    if (result.combat) applyCombatToSnapshot(result.combat);
    setLastDndRulesUndo(result.undo);
    return result;
  }

  async function adjustCombatVitals(actor: Actor, kind: Dnd5eSrdCombatVitalsKind, amount: number, combat: Combat): Promise<void> {
    const request = currentWorkspaceRequestIdentity();
    try {
      const result = await commitDndCombatVitals(actor, kind, amount, combat);
      if (!workspaceIdentityIsCurrent(request)) return;
      setStatus(kind === "healing" ? `${actor.name} healed ${formatNumber(result.adjustment.appliedAmount)} HP` : `${actor.name} temporary HP set to ${formatNumber(result.adjustment.after)}`);
    } catch (error) {
      if (workspaceIdentityIsCurrent(request) && !reconcileStaleWriteConflict(error)) setStatus(`Combat vitals failed: ${errorMessage(error)}`);
      throw error;
    }
  }

  async function persistActorHp(actor: Actor, hp: { current: number; max: number }, request: WorkspaceBoundRequest) {
    try {
      const latest = latestAuthoritativeActor(actor);
      if (latest.systemId === "dnd-5e-srd") {
        const current = actorHitPoints(latest)?.current ?? 0;
        if (hp.current < current) throw new Error("D&D damage is rules-managed. Open Stats, then use Reviewed typed damage to review damage type, defenses, temporary HP, death saves, and combat state before applying it.");
        if (hp.current > current) await commitDndCombatVitals(latest, "healing", hp.current - current, undefined, request.controller.signal);
        return;
      }
      const payload = {
        data: { ...latest.data, hp },
        expectedUpdatedAt: latest.updatedAt
      };
      const updated = await apiPatch<Actor>(`/api/v1/actors/${actor.id}`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`actor:hp:${actor.id}`, latest.updatedAt, payload) });
      if (workspaceBoundRequestIsCurrent(request)) applyActorToSnapshot(updated);
    } catch (error) {
      if (workspaceBoundRequestIsCurrent(request)) {
        if (!reconcileStaleWriteConflict(error)) reportError(error);
        void refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
      }
    }
  }

  function updateTrialActor(actor: Actor, patch: Record<string, unknown>) {
    const latest = latestAuthoritativeActor(actor);
    // Keep same-tick clicks ordered even before the next React render.
    const updatedAt = new Date(Math.max(Date.now(), Date.parse(latest.updatedAt) + 1)).toISOString();
    applyActorToSnapshot({ ...latest, data: { ...latest.data, ...patch }, updatedAt });
    setStatus(`${actor.name} updated for this demo tab`);
  }

  // Steppers accumulate a running total in a ref (so rapid clicks add up even
  // before React re-renders), apply optimistically for instant feedback, and
  // debounce a single PATCH instead of one blocking full refresh per click.
  function adjustActorHp(actor: Actor, delta: number) {
    if (localDemo && isVaultDemoActor(actor)) {
      const hp = actorHitPoints(latestAuthoritativeActor(actor));
      if (hp) void updateActorHp(actor, hp.current + delta);
      return;
    }
    if (actor.systemId === "dnd-5e-srd" && delta < 0) { setStatus("D&D damage is rules-managed. Open Stats, then use Reviewed typed damage."); return; }
    const pending = hpAdjustRef.current.get(actor.id);
    const base = pending ?? actorHitPoints(actor) ?? { current: 0, max: 0 };
    const max = base.max > 0 ? base.max : Number.MAX_SAFE_INTEGER;
    const nextCurrent = Math.max(0, Math.min(max, base.current + delta));
    const next = { current: nextCurrent, max: base.max };
    if (actor.systemId !== "dnd-5e-srd") applyActorHpToSnapshot(actor.id, next);
    if (pending) {
      window.clearTimeout(pending.timer);
      cancelWorkspaceBoundRequest(pending.request);
    }
    const request = beginWorkspaceBoundRequest();
    const timer = window.setTimeout(() => {
      void enqueueSheetMutation(actor.id, request, () => persistActorHp(actor, next, request));
    }, 220);
    hpAdjustRef.current.set(actor.id, { ...next, timer, request });
  }

  async function updateActorHp(actor: Actor, current: number) {
    // Ignore non-finite values while a number is partially entered.
    if (!Number.isFinite(current)) return;
    const hp = actorHitPoints(actor);
    const safeCurrent = Math.max(0, Math.floor(current));
    if (localDemo && isVaultDemoActor(actor)) {
      const limit = actorHitPoints(latestAuthoritativeActor(actor))?.max ?? safeCurrent;
      return updateTrialActor(actor, { hp: { current: Math.min(limit, safeCurrent), max: limit } });
    }
    const next = { current: safeCurrent, max: hp?.max ?? safeCurrent };
    if (actor.systemId !== "dnd-5e-srd") applyActorHpToSnapshot(actor.id, next);
    const request = beginWorkspaceBoundRequest();
    await enqueueSheetMutation(actor.id, request, () => persistActorHp(actor, next, request));
  }

  async function updateActorData(actor: Actor, patch: Record<string, unknown>) {
    if (localDemo && isVaultDemoActor(actor)) return updateTrialActor(actor, patch);
    // Apply the authoritative response immediately so sheet edits (conditions,
    // attributes) reflect on the board without waiting on a snapshot reload.
    const queuedRequest = beginWorkspaceBoundRequest();
    try {
      await enqueueSheetMutation(actor.id, queuedRequest, async () => {
        await runWorkspaceBoundAction(
          (request) => {
            const latest = latestAuthoritativeActor(actor);
            const payload = {
              data: { ...latest.data, ...patch },
              expectedUpdatedAt: latest.updatedAt,
              ...(latest.systemId === "dnd-5e-srd" ? { manualOverrideReason: "Manual character-sheet state correction" } : {})
            };
            return apiPatch<Actor>(`/api/v1/actors/${actor.id}`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`actor:data:${actor.id}`, latest.updatedAt, payload) });
          },
          (updated) => {
            applyActorToSnapshot(updated);
            setStatus(`${actor.name} sheet updated`);
          }
        );
      });
    } catch (error) {
      if (workspaceBoundRequestIsCurrent(queuedRequest)) reportError(error);
    }
  }

  async function awardActorXp(actor: Actor, amount: number) {
    if (!Number.isFinite(amount) || amount === 0) return;
    const latestActor = snapshotRef.current.actors.find((candidate) => candidate.id === actor.id) ?? actor;
    const currentXp = Math.max(0, Math.floor(numericValue(latestActor.data.xp, 0)));
    const nextXp = Math.max(0, currentXp + Math.floor(amount));
    await runWorkspaceBoundAction(
      (request) => {
        const latest = snapshotRef.current.actors.find((candidate) => candidate.id === actor.id) ?? latestActor;
        const payload = {
          data: { ...latest.data, xp: nextXp },
          expectedUpdatedAt: latest.updatedAt,
          ...(latest.systemId === "dnd-5e-srd" ? { manualOverrideReason: "Manual character-sheet XP adjustment" } : {})
        };
        return apiPatch<Actor>(`/api/v1/actors/${actor.id}`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`actor:xp:${actor.id}`, latest.updatedAt, payload) });
      },
      (updated) => {
        applyActorToSnapshot(updated);
        if (actor.id === selectedActor?.id && nextLevelXp !== undefined && nextXp >= nextLevelXp) {
          setStatus(`${actor.name} has enough XP to level up!`);
        } else {
          setStatus(`${actor.name} ${amount > 0 ? "gained" : "lost"} ${formatNumber(Math.abs(Math.floor(amount)))} XP`);
        }
      }
    );
  }

  // Condition toggles queue per actor and recompute from the latest known
  // actor revision at execution time. Applications use a stable retry key.
  // Removals carry the same optimistic revision in the query string.
  function toggleActorCondition(actor: Actor, conditionId: string, options?: { overrideReason?: string }) {
    if (localDemo && isVaultDemoActor(actor)) {
      const active = parseActorConditions(formatActorConditions(latestAuthoritativeActor(actor)));
      const conditions = active.includes(conditionId) ? active.filter((id) => id !== conditionId) : [...active, conditionId];
      return updateTrialActor(actor, { conditions });
    }
    const previous = actorConditionQueueRef.current.get(actor.id) ?? Promise.resolve(undefined);
    const request = beginWorkspaceBoundRequest();
    const run = previous.then(async (previousActor) => {
      if (!workspaceBoundRequestIsCurrent(request)) return undefined;
      const latest = previousActor ?? snapshotRef.current.actors.find((item) => item.id === actor.id) ?? actor;
      const active = parseActorConditions(formatActorConditions(latest));
      const removing = active.includes(conditionId);
      const conditionPath = `/api/v1/campaigns/${latest.campaignId}/systems/${latest.systemId}/actors/${latest.id}/conditions`;
      const payload = {
        conditionId,
        expectedUpdatedAt: latest.updatedAt,
        ...(!removing && options?.overrideReason ? { overrideReason: options.overrideReason } : {})
      };
      const idempotencyKey = opaqueMutationKey("condition", [latest.id, removing, payload]);
      const result = removing
        ? await apiDelete<{ actor: Actor }>(`${conditionPath}/${encodeURIComponent(conditionId)}?expectedUpdatedAt=${encodeURIComponent(latest.updatedAt)}`, { signal: request.controller.signal, idempotencyKey })
        : await apiPost<{ actor: Actor }>(conditionPath, payload, { signal: request.controller.signal, idempotencyKey });
      const updated = result.actor;
      if (!workspaceBoundRequestIsCurrent(request)) return undefined;
      applyActorToSnapshot(updated);
      setStatus(`${updated.name} conditions updated`);
      return updated;
    });
    const settled = run.catch((error) => {
      if (workspaceBoundRequestIsCurrent(request) && !reconcileStaleWriteConflict(error)) reportError(error);
      return undefined;
    }).finally(() => {
      finishWorkspaceBoundRequest(request);
      if (actorConditionQueueRef.current.get(actor.id) === settled) actorConditionQueueRef.current.delete(actor.id);
    });
    actorConditionQueueRef.current.set(actor.id, settled);
  }

  async function deleteActor(actor: Actor) {
    const request = currentWorkspaceRequestIdentity();
    const { deleteCampaignActor } = await import("./actor-lifecycle-client.js");
    await deleteCampaignActor({
      actor, actors: snapshotRef.current.actors, sceneId: realtimeSelectionRef.current.sceneId,
      runMutation: runSharedMutation, isCurrent: () => workspaceIdentityIsCurrent(request),
      onDeleted(nextActorId) {
        records.forgetActor(actor.id);
        onDeleted(nextActorId);
        setStatus(actor.name + " deleted; linked records cleaned up");
      },
      onError: reportError,
      refresh: () => refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false })
    });
  }

  return {
    clearActorQueues, adjustActorHp, updateActorHp, updateActorData, awardActorXp,
    toggleActorCondition, adjustCombatVitals, deleteActor
  };
}
