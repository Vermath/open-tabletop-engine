import { expect, it, vi } from "vitest";
import type { Snapshot } from "./api.js";
import { submitTableMutation, type TableMutation } from "./rollable-table-actions.js";

const api = vi.hoisted(() => ({ apiPost: vi.fn(), apiPatch: vi.fn(), apiDelete: vi.fn() }));
vi.mock("./api.js", () => api);

it("binds a lost grouped result to the same attempt and reconciles one chat entry", async () => {
  const request = { campaignId: "bar / bay", userId: "gm", campaignUpdatedAt: "0", controller: new AbortController() };
  const path = "/api/v1/campaigns/bar%20%2F%20bay/rollable-tables/table%2F1/draw";
  const attempt = { fingerprint: "batch", idempotencyKey: "same draw" };
  const begin = vi.fn(() => attempt), complete = vi.fn();
  const draw = (action: TableMutation) => submitTableMutation(request, action, begin, complete);
  const single = { kind: "draw", tableId: "table/1", visibility: "gm_only" } as const;
  const grouped = { ...single, expectedUpdatedAt: "now", linked: [{ tableId: "who", expectedUpdatedAt: "then" }] };
  const receipt = { id: "message", updatedAt: "now", createdAt: "now", body: "A: One\nB: Two" };
  api.apiPost.mockRejectedValueOnce(new Error("unreachable"));
  await expect(draw(grouped)).rejects.toThrow("unreachable");
  expect(complete).not.toHaveBeenCalled();
  expect(begin).toHaveBeenCalledWith("rollable-table:draw:" + path, { userId: request.userId, mutation: grouped });
  api.apiPost.mockResolvedValue(receipt);
  const update = await draw(grouped);
  const options = { idempotencyKey: attempt.idempotencyKey, signal: request.controller.signal };
  expect(api.apiPost).toHaveBeenLastCalledWith(path, { visibility: "gm_only", linked: grouped.linked, expectedUpdatedAt: "now" }, options);
  expect(complete).toHaveBeenCalledWith("rollable-table:draw:" + path, attempt);
  const current = { chat: [] } as unknown as Snapshot;
  expect(update(update(current)).chat).toEqual([receipt]);
  await draw({ ...single, count: 3, expectedUpdatedAt: "edited" });
  expect(api.apiPost).toHaveBeenLastCalledWith(path, { visibility: "gm_only", count: 3, expectedUpdatedAt: "edited" }, options);
  await draw(single);
  expect(api.apiPost).toHaveBeenLastCalledWith(path, { visibility: "gm_only" }, options);
});
