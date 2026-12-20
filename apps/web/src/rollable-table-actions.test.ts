import { expect, it, vi } from "vitest";
import type { RollableTable } from "@open-tabletop/core";
import type { Snapshot } from "./api.js";
import { submitTableMutation, type TableMutation } from "./rollable-table-actions.js";

const api = vi.hoisted(() => ({ apiPost: vi.fn(), apiPatch: vi.fn(), apiDelete: vi.fn(), apiGet: vi.fn() }));
vi.mock("./api.js", () => api);

const request = { campaignId: "bar / bay", userId: "gm", campaignUpdatedAt: "0", controller: new AbortController() };
function snapshot(permissions = ["campaign.update", "chat.read"], tables: RollableTable[] = []) {
  const { userId, campaignId } = request;
  return {
    membershipScope: { userId, campaignId, sessionEpoch: 1 }, session: { user: { id: userId } },
    members: [{ user: { id: userId }, campaignId, active: true, permissions }], chat: [], rollableTables: tables,
  } as unknown as Snapshot;
}

it("binds a lost grouped result to the same attempt and reconciles one chat entry", async () => {
  const path = "/api/v1/campaigns/bar%20%2F%20bay/rollable-tables/table%2F1/draw";
  const attempt = { fingerprint: "batch", idempotencyKey: "same draw" };
  const begin = vi.fn(() => attempt), complete = vi.fn();
  const draw = (action: TableMutation) => submitTableMutation(request, action, begin, complete);
  const single = { kind: "draw", tableId: "table/1", visibility: "gm_only" } as const;
  const grouped = { ...single, expectedUpdatedAt: "now", linked: [{ tableId: "who", expectedUpdatedAt: "then" }] };
  const receipt = { id: "message", campaignId: request.campaignId, userId: request.userId, visibility: "gm_only", rollableTableId: single.tableId,
    updatedAt: "now", createdAt: "now", body: "A: One\nB: Two" };
  api.apiPost.mockRejectedValueOnce(new Error("unreachable"));
  await expect(draw(grouped)).rejects.toThrow("unreachable");
  expect(complete).not.toHaveBeenCalled();
  expect(begin).toHaveBeenCalledWith("rollable-table:draw:" + path, { userId: request.userId, mutation: grouped });
  api.apiPost.mockResolvedValue(receipt);
  const update = await draw(grouped);
  const options = { idempotencyKey: attempt.idempotencyKey, signal: request.controller.signal };
  expect(api.apiPost).toHaveBeenLastCalledWith(path, { visibility: "gm_only", linked: grouped.linked, expectedUpdatedAt: "now" }, options);
  expect(complete).toHaveBeenCalledWith("rollable-table:draw:" + path, attempt);
  const current = update(snapshot());
  expect(current.chat).toEqual([receipt]);
  expect(update(current)).toBe(current);
  for (const other of [snapshot(["chat.read"]), snapshot(["campaign.update"]), { ...snapshot(), session: undefined }, { ...snapshot(), members: [] }]) {
    expect(update(other)).toBe(other);
  }
  await draw({ ...single, count: 3, expectedUpdatedAt: "edited" });
  expect(api.apiPost).toHaveBeenLastCalledWith(path, { visibility: "gm_only", count: 3, expectedUpdatedAt: "edited" }, options);
  await draw(single);
  expect(api.apiPost).toHaveBeenLastCalledWith(path, { visibility: "gm_only" }, options);
});

it("keeps table changes with the active GM and ignores replayed creations after deletion", async () => {
  const input = { name: "Private", category: "loot", visibility: "gm_only", entries: [{ text: "Ruby", weight: 1 }] } as const;
  const table: RollableTable = { ...input, entries: [...input.entries], id: "ruby", campaignId: request.campaignId, createdAt: "0", updatedAt: "1" };
  const run = (action: TableMutation) => submitTableMutation(request, action, () => ({ fingerprint: "intent", idempotencyKey: "key" }), vi.fn());
  const create = { kind: "create", input: table } as const;
  api.apiPost.mockResolvedValueOnce(table);
  const add = await run(create);
  expect(add(snapshot()).rollableTables).toEqual([table]);
  for (const other of [snapshot([]), { ...snapshot(), membershipScope: { campaignId: "other", userId: request.userId, sessionEpoch: 1 } }]) {
    expect(add(other)).toBe(other);
  }
  api.apiPost.mockImplementationOnce((_path, _input, { onReplay }) => { onReplay(); return table; });
  api.apiGet.mockResolvedValueOnce([]);
  const deleted = snapshot();
  expect((await run(create))(deleted)).toBe(deleted);
  expect(api.apiGet).toHaveBeenCalledWith("/api/v1/campaigns/bar%20%2F%20bay/rollable-tables", { signal: request.controller.signal });
  api.apiPatch.mockResolvedValueOnce({ ...table, updatedAt: "2" });
  const update = await run({ kind: "update", tableId: table.id, expectedUpdatedAt: "1", input: table });
  api.apiDelete.mockResolvedValueOnce(table);
  const remove = await run({ kind: "delete", tableId: table.id, expectedUpdatedAt: "1" });
  const newer = snapshot(undefined, [{ ...table, updatedAt: "3" }]);
  for (const stale of [newer, deleted]) {
    expect(update(stale)).toBe(stale);
    expect(remove(stale)).toBe(stale);
  }
  const old = snapshot(undefined, [table]);
  expect(update(old).rollableTables).toEqual([{ ...table, updatedAt: "2" }]);
  expect(remove(old).rollableTables).toEqual([]);
});
