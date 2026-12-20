import type { Actor, Combat, Dnd5eSrdSpellPreparationMutationResult, Item } from "@open-tabletop/core";
import { useRef, type RefObject } from "react";
import { ApiError } from "./api.js";
import { changesRealtimeRecord, upsertNewestRealtimeRecord, upsertNewestRealtimeRecords } from "./realtime-snapshot-delta.js";
import { ownedSpell } from "./spellbook/spells.js";
import { recordValue } from "./sheet-format.js";
import type { SnapshotUpdates, WorkspaceSelection } from "./use-workspace-requests.js";

interface ActorRecordOptions extends SnapshotUpdates {
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  invalidateInFlightRefreshes(): void;
  setStatus(message: string): void;
}

export type ActorRecords = ReturnType<typeof useActorRecords>;

/** Append only reviewed new class grants. A delayed response must not
 * recreate a removed character or restore a previously owned spell. */
export function mergePreparedSpells<T extends { actors: Actor[]; items: Item[] }>(
  current: T, { actor, items, plan }: Dnd5eSrdSpellPreparationMutationResult
): T {
  const known = current.actors.find((entry) => entry.id === actor.id && entry.campaignId === actor.campaignId);
  if (!known || known.updatedAt > actor.updatedAt || actor.id !== plan.actorId) return current;
  const allowed = new Set(current.items.filter((entry) => ownedSpell(actor, entry)).map((entry) => entry.id));
  for (const change of plan.changes) if (change.grant) allowed.add(change.itemId);
  const spells = items.filter((entry) => allowed.has(entry.id) && ownedSpell(actor, entry));
  const next = upsertNewestRealtimeRecords(current.items, spells);
  const actors = upsertNewestRealtimeRecord(current.actors, actor);
  return next === current.items && actors === current.actors ? current : { ...current, actors, items: next };
}

/** Actor, item and combat results may arrive from the sheet, realtime or a stale write response. */
export function useActorRecords(options: ActorRecordOptions) {
  const { snapshotRef, setSnapshot, realtimeSelectionRef, invalidateInFlightRefreshes, setStatus } = options;
  const actorSheetAuthoritativeRef = useRef<Map<string, Actor>>(new Map());

  function applyActorToSnapshot(actor: Actor) {
    if (actor.campaignId !== realtimeSelectionRef.current.campaignId) return;
    const queuedActor = actorSheetAuthoritativeRef.current.get(actor.id);
    const snapshotActor = snapshotRef.current.actors.find((candidate) => candidate.id === actor.id);
    const knownActor = queuedActor && snapshotActor
      ? (queuedActor.updatedAt >= snapshotActor.updatedAt ? queuedActor : snapshotActor)
      : queuedActor ?? snapshotActor;
    if (!changesRealtimeRecord(knownActor, actor)) return;
    actorSheetAuthoritativeRef.current.set(actor.id, actor);
    invalidateInFlightRefreshes();
    setSnapshot((current) => {
      const actors = upsertNewestRealtimeRecord(current.actors, actor);
      return actors === current.actors ? current : { ...current, actors };
    });
  }

  function latestAuthoritativeActor(actor: Actor): Actor {
    const snapshotActor = snapshotRef.current.actors.find((candidate) => candidate.id === actor.id && candidate.campaignId === actor.campaignId);
    const queuedActor = actorSheetAuthoritativeRef.current.get(actor.id);
    if (!queuedActor || queuedActor.campaignId !== actor.campaignId) return snapshotActor ?? actor;
    if (!snapshotActor || queuedActor.updatedAt >= snapshotActor.updatedAt) return queuedActor;
    return snapshotActor;
  }

  function reconcileStaleWriteConflict(error: unknown): boolean {
    if (!(error instanceof ApiError) || error.status !== 409) return false;
    const body = recordValue(error.body);
    if (body.code !== "stale_write") return false;
    const current = recordValue(body.current);
    const hasRevision = typeof current.id === "string" && typeof current.campaignId === "string" && typeof current.updatedAt === "string";
    if (body.resourceType === "actor" && hasRevision) {
      applyActorToSnapshot(current as unknown as Actor);
    } else if (body.resourceType === "item" && hasRevision) {
      applyItemToSnapshot(current as unknown as Item);
    } else if (body.resourceType === "combat" && hasRevision && Array.isArray(current.combatants)) {
      applyCombatToSnapshot(current as unknown as Combat);
    }
    setStatus(`${error.message} Latest state loaded; review and retry.`);
    return true;
  }

  function applyActorHpToSnapshot(actorId: string, hp: { current: number; max: number }) {
    if (!snapshotRef.current.actors.some((actor) => actor.id === actorId && actor.campaignId === realtimeSelectionRef.current.campaignId)) return;
    invalidateInFlightRefreshes();
    setSnapshot((current) => ({
      ...current,
      actors: current.actors.map((item) => (item.id === actorId ? { ...item, data: { ...item.data, hp } } : item))
    }));
  }

  function applyCombatToSnapshot(combat: Combat) {
    if (combat.campaignId !== realtimeSelectionRef.current.campaignId) return;
    invalidateInFlightRefreshes();
    setSnapshot((current) => ({ ...current, combats: upsertNewestRealtimeRecord(current.combats, combat) }));
  }

  function applyPreparedSpells(result: Dnd5eSrdSpellPreparationMutationResult) {
    const { actor } = result;
    if (actor.campaignId !== realtimeSelectionRef.current.campaignId ||
        !snapshotRef.current.actors.some((entry) => entry.id === actor.id && entry.campaignId === actor.campaignId) ||
        latestAuthoritativeActor(actor).updatedAt > actor.updatedAt) return;
    invalidateInFlightRefreshes();
    actorSheetAuthoritativeRef.current.set(actor.id, actor);
    setSnapshot((current) => mergePreparedSpells(current, result));
  }

  function applyItemToSnapshot(item: Item) {
    if (item.campaignId !== realtimeSelectionRef.current.campaignId) return;
    invalidateInFlightRefreshes();
    setSnapshot((current) => ({
      ...current,
      items: upsertNewestRealtimeRecord(current.items, item)
    }));
  }

  return {
    applyActorToSnapshot, applyActorHpToSnapshot, latestAuthoritativeActor, applyItemToSnapshot,
    applyCombatToSnapshot, applyPreparedSpells, reconcileStaleWriteConflict,
    forgetActor(actorId: string) { actorSheetAuthoritativeRef.current.delete(actorId); },
    clearActorRecords() { actorSheetAuthoritativeRef.current.clear(); }
  };
}
