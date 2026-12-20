import type { RollableTableDraw } from "@open-tabletop/api-contracts/rollable-table-draw";
import type { ChatMessage, RollableTable, RollableTableInput } from "@open-tabletop/core";
import { apiDelete, apiPatch, apiPost, type Snapshot } from "./api.js";
import type { AppendMutationAttempt } from "./append-mutation-idempotency.js";
import { createCollectionRecord } from "./collection-create-request.js";
import type { CollectionCreation } from "./creation-receipt.js";
import { removeRealtimeRecord, upsertNewestRealtimeRecord } from "./realtime-snapshot-delta.js";
import { mutationReceipt } from "./shared-mutation.js";
import { activeTableSeat } from "./table-seat.js";
import type { WorkspaceBoundRequest } from "./workspace-bound-action.js";

export type TableMutation =
  | { kind: "create"; input: RollableTableInput; creation?: CollectionCreation }
  | { kind: "update"; tableId: string; expectedUpdatedAt: string; input: Omit<RollableTableInput, "entries"> & { entries?: RollableTableInput["entries"] } }
  | { kind: "delete"; tableId: string; expectedUpdatedAt: string }
  | ({ kind: "draw"; tableId: string } & RollableTableDraw);

type TableMutationResult =
  | { draw: ChatMessage; replayed: boolean }
  | { update(current: Snapshot): Snapshot; createdId?: string };

export async function submitTableMutation(
  request: WorkspaceBoundRequest, mutation: TableMutation,
  begin: (scope: string, intent: unknown) => AppendMutationAttempt,
  complete: (scope: string, attempt: AppendMutationAttempt) => void,
): Promise<TableMutationResult> {
  const { campaignId, userId } = request;
  const collection = `/api/v1/campaigns/${encodeURIComponent(campaignId)}/rollable-tables`;
  const resource = mutation.kind === "create" ? collection : `${collection}/${encodeURIComponent(mutation.tableId)}`;
  const path = mutation.kind === "draw" ? resource + "/draw" : resource;
  const scope = `rollable-table:${mutation.kind}:${path}`;
  const attempt = (mutation.kind === "create" ? mutation.creation : undefined) ?? begin(scope, { userId, mutation });
  const finish = () => { if ("fingerprint" in attempt) complete(scope, attempt); };
  const options = { idempotencyKey: attempt.idempotencyKey, signal: request.controller.signal };
  if (mutation.kind === "draw") {
    const { kind: _kind, tableId: _tableId, ...draw } = mutation;
    const { value: message, replayed } = await mutationReceipt((onReplay) =>
      apiPost<ChatMessage>(path, draw, { ...options, onReplay }));
    if (message?.campaignId !== campaignId || message.userId !== userId ||
        message.rollableTableId !== mutation.tableId || message.visibility !== draw.visibility) {
      throw new Error("Could not confirm this draw. Check chat before retrying.");
    }
    finish();
    // Moderation can precede even the first HTTP response. Only live chat can supply the row.
    return { draw: message, replayed };
  }
  let table: RollableTable;
  if (mutation.kind === "delete") table = await apiDelete(`${path}?${new URLSearchParams({ expectedUpdatedAt: mutation.expectedUpdatedAt })}`, options);
  else if (mutation.kind === "update") table = await apiPatch(path, { ...mutation.input, expectedUpdatedAt: mutation.expectedUpdatedAt }, options);
  else {
    const { live } = await createCollectionRecord<RollableTable>(request, path, mutation.input, attempt,
      (item) => Array.isArray(item.entries) && item.entries.length > 0);
    if (!live) { finish(); return { update: (current) => current }; }
    table = live;
  }
  finish();
  const update = (current: Snapshot) => {
    if (table.campaignId !== campaignId || !activeTableSeat(current, campaignId, userId)?.permissions.includes("campaign.update")) return current;
    const tables = current.rollableTables ?? [];
    if (mutation.kind !== "create" && (table.id !== mutation.tableId ||
        tables.find((item) => item.id === table.id)?.updatedAt !== mutation.expectedUpdatedAt)) return current;
    const rollableTables = mutation.kind === "delete" ? removeRealtimeRecord(tables, table.id) : upsertNewestRealtimeRecord(tables, table);
    return tables === rollableTables ? current : { ...current, rollableTables };
  };
  return mutation.kind === "create" ? { update, createdId: table.id } : { update };
}
