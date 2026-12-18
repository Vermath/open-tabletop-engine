import { expect, it, vi } from "vitest";
import type { RollableTable } from "@open-tabletop/core";
import type { Snapshot } from "./api.js";
import { newCreationKey } from "./creation-receipt.js";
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

it("binds a lost grouped result to the same attempt and identifies a replay for live chat", async () => {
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
  api.apiPost.mockImplementationOnce((_path, _body, { onReplay }) => { onReplay(); return receipt; }).mockResolvedValue(receipt);
  expect(await draw(grouped)).toEqual({ draw: receipt, replayed: true });
  const options = { idempotencyKey: attempt.idempotencyKey, signal: request.controller.signal, onReplay: expect.any(Function) };
  expect(api.apiPost).toHaveBeenLastCalledWith(path, { visibility: "gm_only", linked: grouped.linked, expectedUpdatedAt: "now" }, options);
  expect(complete).toHaveBeenCalledWith("rollable-table:draw:" + path, attempt);
  expect(await draw({ ...single, count: 3, expectedUpdatedAt: "edited" })).toEqual({ draw: receipt, replayed: false });
  expect(api.apiPost).toHaveBeenLastCalledWith(path, { visibility: "gm_only", count: 3, expectedUpdatedAt: "edited" }, options);
  await draw(single);
  expect(api.apiPost).toHaveBeenLastCalledWith(path, { visibility: "gm_only" }, options);
  complete.mockClear();
  for (const invalid of [{ campaignId: "other" }, { userId: "other" }, { visibility: "public" }, { rollableTableId: "other" }]) {
    api.apiPost.mockResolvedValueOnce({ ...receipt, ...invalid });
    await expect(draw(single)).rejects.toThrow("Could not confirm");
  }
  expect(complete).not.toHaveBeenCalled();
});

async function change(action: Exclude<TableMutation, { kind: "draw" }>) {
  const result = await submitTableMutation(request, action, () => ({ fingerprint: "intent", idempotencyKey: "key" }), vi.fn());
  if ("draw" in result) throw new Error("Expected a table collection change");
  return result;
}

it("reuses the exact table request after a lost response and checks the live version before confirming", async () => {
  const input = { name: "Gifts", category: "loot" as const, visibility: "gm_only" as const, entries: [{ text: "Ruby", weight: 1 }] };
  const table = { ...input, id: "gift", campaignId: request.campaignId, createdAt: "1", updatedAt: "1" };
  const changed = { ...table, name: "New name", updatedAt: "2" };
  const creation = { draftKey: "seat-key", idempotencyKey: newCreationKey() };
  const run = (replayOnly: boolean) => change({ kind: "create", input, creation: { ...creation, replayOnly } });
  api.apiPost.mockRejectedValueOnce(new Error("response lost"));
  await expect(run(false)).rejects.toThrow("response lost");
  const options = { idempotencyKey: creation.idempotencyKey, signal: request.controller.signal, onReplay: expect.any(Function) };
  const path = "/api/v1/campaigns/bar%20%2F%20bay/rollable-tables";
  expect(api.apiPost).toHaveBeenLastCalledWith(path, input, { ...options, replayOnly: false });
  for (const visible of [[], [changed]]) {
    api.apiPost.mockImplementationOnce((_path, _body, { onReplay }) => { onReplay(); return table; });
    api.apiGet.mockResolvedValueOnce(visible);
    if (!visible.length) await expect(run(true)).rejects.toThrow("available");
    else {
      const { update, createdId } = await run(true);
      expect(createdId).toBe(changed.id);
      expect(update(snapshot()).rollableTables).toEqual([changed]);
    }
    expect(api.apiPost).toHaveBeenLastCalledWith(path, input, { ...options, replayOnly: true });
  }
});

it("keeps table changes with the active GM and ignores replayed creations after deletion", async () => {
  const input = { name: "Private", category: "loot", visibility: "gm_only", entries: [{ text: "Ruby", weight: 1 }] } as const;
  const table: RollableTable = { ...input, entries: [...input.entries], id: "ruby", campaignId: request.campaignId, createdAt: "0", updatedAt: "1" };
  const create = { kind: "create", input: table } as const;
  api.apiPost.mockResolvedValueOnce(table);
  const { update: add } = await change(create);
  expect(add(snapshot()).rollableTables).toEqual([table]);
  for (const other of [snapshot([]), { ...snapshot(), membershipScope: { campaignId: "other", userId: request.userId, sessionEpoch: 1 } }]) {
    expect(add(other)).toBe(other);
  }
  api.apiPost.mockImplementationOnce((_path, _input, { onReplay }) => { onReplay(); return table; });
  api.apiGet.mockResolvedValueOnce([]);
  const deleted = snapshot();
  const missing = await change(create);
  expect(missing.createdId).toBeUndefined();
  expect(missing.update(deleted)).toBe(deleted);
  expect(api.apiGet).toHaveBeenCalledWith("/api/v1/campaigns/bar%20%2F%20bay/rollable-tables", { signal: request.controller.signal });
  api.apiPatch.mockResolvedValueOnce({ ...table, updatedAt: "2" });
  const { update } = await change({ kind: "update", tableId: table.id, expectedUpdatedAt: "1", input: table });
  api.apiDelete.mockResolvedValueOnce(table);
  const { update: remove } = await change({ kind: "delete", tableId: table.id, expectedUpdatedAt: "1" });
  const newer = snapshot(undefined, [{ ...table, updatedAt: "3" }]);
  for (const stale of [newer, deleted]) {
    expect(update(stale)).toBe(stale);
    expect(remove(stale)).toBe(stale);
  }
  const old = snapshot(undefined, [table]);
  expect(update(old).rollableTables).toEqual([{ ...table, updatedAt: "2" }]);
  expect(remove(old).rollableTables).toEqual([]);
});
