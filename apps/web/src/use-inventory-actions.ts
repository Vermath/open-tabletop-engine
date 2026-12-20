import { isDndCustomLibraryItem, type Actor, type Item, type PermissionName } from "@open-tabletop/core";
import { dnd5eInventoryItem, dnd5eInventoryMetadata, dnd5eInventoryOwner } from "@open-tabletop/api-contracts/dnd-gear";
import { type DragEvent as ReactDragEvent, useState } from "react";
import { apiPatch, apiPost, type Snapshot } from "./api.js";
import { hasItemDropData, readItemDropData } from "./token-drag.js";
import { opaqueMutationKey, sharedMutationIdempotencyKey } from "./shared-mutation.js";
import type { ActorRecords } from "./use-actor-records.js";
import type { SnapshotUpdates, WorkspaceRequests } from "./use-workspace-requests.js";

interface InventoryOptions {
  snapshot: Pick<Snapshot, "actors" | "items">;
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
        if (latest.updatedAt !== item.updatedAt) throw new Error("The item changed. Check it before editing again.");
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
        if (latest.updatedAt !== actor.updatedAt) throw new Error("The character changed. Check attunement again.");
        const payload = {
          itemId: item.id,
          attuned,
          expectedUpdatedAt: latest.updatedAt,
          expectedItemUpdatedAt: item.updatedAt,
          ...(options?.breakCurse ? { breakCurse: true } : {}),
          ...(options?.overrideReason ? { overrideReason: options.overrideReason } : {})
        };
        return apiPost<{ actor: Actor; item: Item }>(`/api/v1/campaigns/${request.campaignId}/systems/${latest.systemId}/actors/${latest.id}/attunement`, payload, {
          signal: request.controller.signal,
          idempotencyKey: opaqueMutationKey("attunement", [latest.id, payload])
        });
      },
      (updated) => {
        applyActorToSnapshot(updated.actor);
        applyItemToSnapshot(updated.item);
        setStatus(`${item.name} ${attuned ? "attuned" : options?.breakCurse ? "curse broken and unattuned" : "unattuned"}`);
      }
    );
  }

  async function assignItemToActor(item: Item, actor: Actor, quantity?: number) {
    type Transfer = { source: Actor; destination: Actor; movedItems: Item[]; remainingItem?: Item };
    await runWorkspaceBoundAction(
      (request): Promise<Item | Transfer> => {
        const latest = snapshotRef.current.items.find((candidate) => candidate.id === item.id) ?? item;
        if (latest.updatedAt !== item.updatedAt || request.campaignId !== item.campaignId || actor.campaignId !== item.campaignId) {
          throw new Error("The item changed. Review the current inventory before moving it.");
        }
        if (!canAssignItemFromSheet(item, actor)) throw new Error("Choose a character whose inventory you can edit.");
        if (item.actorId && dnd5eInventoryItem(item)) {
          const source = snapshot.actors.find((candidate) => candidate.id === item.actorId);
          if (!source) throw new Error("Check the source character before moving inventory.");
          const transfer = {
            destination: { kind: "actor", actorId: actor.id },
            quantity: quantity ?? dnd5eInventoryMetadata(item).quantity,
            expectedUpdatedAt: item.updatedAt,
            expectedSourceUpdatedAt: source.updatedAt,
            expectedDestinationUpdatedAt: actor.updatedAt
          };
          return apiPost<Transfer>(`/api/v1/campaigns/${request.campaignId}/dnd/inventory/items/${encodeURIComponent(item.id)}/transfer`, transfer, {
            signal: request.controller.signal, idempotencyKey: opaqueMutationKey("inventory:give", [item.id, transfer])
          });
        }
        const payload = {
          actorId: actor.id,
          expectedUpdatedAt: latest.updatedAt,
          ...(latest.systemId === "dnd-5e-srd" ? { manualOverrideReason: "Manual inventory reassignment" } : {})
        };
        return apiPatch<Item>(`/api/v1/items/${item.id}`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`item:assign:${item.id}`, latest.updatedAt, payload) });
      },
      (updated) => {
        if ("movedItems" in updated) {
          applyActorToSnapshot(updated.source);
          applyActorToSnapshot(updated.destination);
          if (updated.remainingItem) applyItemToSnapshot(updated.remainingItem);
          for (const moved of updated.movedItems) applyItemToSnapshot(moved);
        } else {
          applyItemToSnapshot(updated);
        }
        setStatus(`Gave ${item.name} to ${actor.name}`);
      }
    );
  }

  function canAssignItemFromSheet(item: Item, target: Actor) {
    if (item.actorId === target.id || item.campaignId !== target.campaignId || item.systemId !== target.systemId ||
      isDndCustomLibraryItem(item) || dnd5eInventoryOwner(item)?.kind === "party_stash") return false;
    if (hasPermission("actor.update")) return true;
    return item.actorId === selectedActor?.id && canUpdateSelectedActor &&
      (item.systemId !== "dnd-5e-srd" || (dnd5eInventoryItem(item) && selectedActor?.ownerUserId &&
        selectedActor.ownerUserId === target.ownerUserId && hasPermission("actor.updateOwned")));
  }

  function handleRailItemDragOver(event: ReactDragEvent<HTMLButtonElement>, actor: Actor) {
    if (!hasItemDropData(event.dataTransfer)) return;
    if (!hasPermission("actor.update") && (!canUpdateSelectedActor || !selectedActor ||
        selectedActor.id === actor.id || (actor.systemId === "dnd-5e-srd" && selectedActor.ownerUserId !== actor.ownerUserId))) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setPartyDropTargetActorId(actor.id);
  }

  function handleRailItemDragLeave(event: ReactDragEvent<HTMLButtonElement>, actor: Actor) {
    if (partyDropTargetActorId !== actor.id) return;
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setPartyDropTargetActorId("");
  }

  function giveDroppedItemToActor(event: ReactDragEvent<HTMLButtonElement>, actor: Actor) {
    setPartyDropTargetActorId("");
    if (!hasItemDropData(event.dataTransfer)) return;
    event.preventDefault();
    const item = readItemDropData(event.dataTransfer, snapshot.items);
    if (!item) return setStatus("The item changed. Drag the current item again.");
    void assignItemToActor(item, actor).catch((error) => reportError(error));
  }

  return {
    updateItemData, changeActorAttunement, assignItemToActor, partyDropTargetActorId,
    handleRailItemDragOver, handleRailItemDragLeave, giveDroppedItemToActor
  };
}
