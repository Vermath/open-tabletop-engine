import type { Actor, Item, PermissionName } from "@open-tabletop/core";
import { type DragEvent as ReactDragEvent, useState } from "react";
import { apiPatch, apiPost, type Snapshot } from "./api.js";
import { hasItemDropData, readItemDropData } from "./token-drag.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import type { ActorRecords } from "./use-actor-records.js";
import type { SnapshotUpdates, WorkspaceRequests } from "./use-workspace-requests.js";

interface InventoryOptions {
  snapshot: Pick<Snapshot, "items">;
  snapshotRef: SnapshotUpdates["snapshotRef"];
  selectedActor?: Actor;
  canUpdateSelectedActor: boolean;
  hasPermission(permission: PermissionName): boolean;
  runWorkspaceBoundAction: WorkspaceRequests["runWorkspaceBoundAction"];
  records: Pick<ActorRecords, "applyActorToSnapshot" | "applyItemToSnapshot">;
  setStatus(message: string): void;
  reportError(error: unknown): void;
}

/** Keep party rail drops and sheet actions on the same revision-checked item commands. */
export function useInventoryActions(options: InventoryOptions) {
  const {
    snapshot, snapshotRef, selectedActor, canUpdateSelectedActor, hasPermission, runWorkspaceBoundAction,
    records, setStatus, reportError
  } = options;
  const { applyActorToSnapshot, applyItemToSnapshot } = records;
  const [partyDropTargetActorId, setPartyDropTargetActorId] = useState("");

  async function updateItemData(item: Item, patch: Record<string, unknown>) {
    await runWorkspaceBoundAction(
      (request) => {
        const latest = snapshotRef.current.items.find((candidate) => candidate.id === item.id) ?? item;
        const payload = {
          data: { ...latest.data, ...patch },
          expectedUpdatedAt: latest.updatedAt,
          ...(latest.systemId === "dnd-5e-srd" ? { manualOverrideReason: "Manual character-sheet item state correction" } : {})
        };
        return apiPatch<Item>(`/api/v1/items/${item.id}`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`item:data:${item.id}`, latest.updatedAt, payload) });
      },
      (updated) => {
        applyItemToSnapshot(updated);
        setStatus(`${item.name} updated`);
      }
    );
  }

  async function changeActorAttunement(actor: Actor, item: Item, attuned: boolean, options?: { breakCurse?: boolean; overrideReason?: string }) {
    await runWorkspaceBoundAction(
      (request) => {
        const latest = snapshotRef.current.actors.find((candidate) => candidate.id === actor.id) ?? actor;
        return apiPost<{ actor: Actor; item: Item }>(`/api/v1/campaigns/${request.campaignId}/systems/${latest.systemId}/actors/${latest.id}/attunement`, {
          itemId: item.id,
          attuned,
          expectedUpdatedAt: latest.updatedAt,
          ...(options?.breakCurse ? { breakCurse: true } : {}),
          ...(options?.overrideReason ? { overrideReason: options.overrideReason } : {})
        }, {
          signal: request.controller.signal,
          idempotencyKey: `attunement:${latest.id}:${item.id}:${attuned}:${options?.breakCurse ? "break-curse" : "standard"}:${latest.updatedAt}`
        });
      },
      (updated) => {
        applyActorToSnapshot(updated.actor);
        applyItemToSnapshot(updated.item);
        setStatus(`${item.name} ${attuned ? "attuned" : options?.breakCurse ? "curse broken and unattuned" : "unattuned"}`);
      }
    );
  }

  async function assignItemToActor(item: Item, actor: Actor) {
    await runWorkspaceBoundAction(
      (request) => {
        const latest = snapshotRef.current.items.find((candidate) => candidate.id === item.id) ?? item;
        const payload = {
          actorId: actor.id,
          expectedUpdatedAt: latest.updatedAt,
          ...(latest.systemId === "dnd-5e-srd" ? { manualOverrideReason: "Manual inventory reassignment" } : {})
        };
        return apiPatch<Item>(`/api/v1/items/${item.id}`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`item:assign:${item.id}`, latest.updatedAt, payload) });
      },
      (updated) => {
        applyItemToSnapshot(updated);
        setStatus(`Gave ${item.name} to ${actor.name}`);
      }
    );
  }

  function canAssignItemFromSheet(item: Item) {
    return hasPermission("actor.update") || (item.actorId === selectedActor?.id && canUpdateSelectedActor);
  }

  function handleRailItemDragOver(event: ReactDragEvent<HTMLButtonElement>, actor: Actor) {
    if (!hasItemDropData(event.dataTransfer)) return;
    const itemId = readItemDropData(event.dataTransfer);
    const item = snapshot.items.find((candidate) => candidate.id === itemId);
    if (!item) return;
    if (!canAssignItemFromSheet(item)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setPartyDropTargetActorId(actor.id);
  }

  function handleRailItemDragLeave(event: ReactDragEvent<HTMLButtonElement>, actor: Actor) {
    if (partyDropTargetActorId !== actor.id) return;
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setPartyDropTargetActorId("");
  }

  function giveDroppedItemToActor(event: ReactDragEvent<HTMLButtonElement>, actor: Actor) {
    setPartyDropTargetActorId("");
    const itemId = readItemDropData(event.dataTransfer);
    const item = snapshot.items.find((candidate) => candidate.id === itemId);
    if (!item || !canAssignItemFromSheet(item)) return;
    event.preventDefault();
    void assignItemToActor(item, actor).catch((error) => reportError(error));
  }

  return {
    updateItemData, changeActorAttunement, assignItemToActor, partyDropTargetActorId,
    handleRailItemDragOver, handleRailItemDragLeave, giveDroppedItemToActor
  };
}
