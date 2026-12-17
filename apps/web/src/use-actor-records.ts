import type { Actor, Combat, Item } from "@open-tabletop/core";
import { useRef, type RefObject } from "react";
import { ApiError } from "./api.js";
import { changesRealtimeRecord, upsertNewestRealtimeRecord } from "./realtime-snapshot-delta.js";
import { recordValue } from "./sheet-format.js";
import type { SnapshotUpdates, WorkspaceSelection } from "./use-workspace-requests.js";

interface ActorRecordOptions extends SnapshotUpdates {
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  invalidateInFlightRefreshes(): void;
  setStatus(message: string): void;
}

export type ActorRecords = ReturnType<typeof useActorRecords>;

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
      const combat = current as unknown as Combat;
      if (combat.campaignId === realtimeSelectionRef.current.campaignId) {
        invalidateInFlightRefreshes();
        setSnapshot((snapshot) => ({
          ...snapshot,
          combats: snapshot.combats.some((item) => item.id === combat.id)
            ? snapshot.combats.map((item) => (item.id === combat.id ? combat : item))
            : [...snapshot.combats, combat]
        }));
      }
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
    applyCombatToSnapshot, reconcileStaleWriteConflict,
    forgetActor(actorId: string) { actorSheetAuthoritativeRef.current.delete(actorId); },
    clearActorRecords() { actorSheetAuthoritativeRef.current.clear(); }
  };
}
