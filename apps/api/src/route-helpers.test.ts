import { apiContractPolicy } from "@open-tabletop/api-contracts";
import { emptyState } from "@open-tabletop/core";
import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";
import { countBy, topCountEntries } from "./collection-counts.js";
import { normalizeListPagination, paginateList } from "./list-pagination.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { normalizeBoundedText, normalizedStringIds, opaqueHeaderText, optionalJsonObjectBody } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";

describe("shared API route helpers", () => {
  it("counts arbitrary labels as own properties and sorts ties by label", () => {
    const rows = ["foo", "toString", "__proto__", "foo", "constructor", "bar", "bar", "constructor"];
    const counts = countBy(rows, (label) => label);
    expect(counts).toStrictEqual({ foo: 2, toString: 1, ["__proto__"]: 1, constructor: 2, bar: 2 });
    expect(topCountEntries(counts, 2)).toEqual([{ code: "bar", count: 2 }, { code: "constructor", count: 2 }]);
    expect(countBy([], String)).toStrictEqual({});
  });

  it("preserves opaque header values and validates lists before normalizing them", () => {
    expect(opaqueHeaderText(["a%20b", "second"])).toBe("a%20b");
    expect(opaqueHeaderText("")).toBeUndefined();
    expect(normalizeBoundedText(" ok ", 4)).toBe("ok");
    expect(normalizeBoundedText(" ok ", 3)).toBeUndefined();
    expect(normalizedStringIds([" one", "two", "one "])).toEqual(["one", "two"]);
    expect(normalizedStringIds(["one", "one"], 1)).toBeUndefined();
    expect(optionalJsonObjectBody(undefined)).toEqual({});
    expect(optionalJsonObjectBody([])).toBeUndefined();
  });

  it("round-trips a cursor without changing the shape of unpaginated requests", () => {
    const rows = ["a", "b", "c"];
    expect(normalizeListPagination({})).toEqual({ requested: false });
    const first = paginateList(rows, { requested: true, limit: 2, offset: 0 });
    expect(first.items).toEqual(["a", "b"]);
    const query = normalizeListPagination({ cursor: first.pagination.nextCursor });
    if ("error" in query || !query.requested) throw new Error("Cursor rejected");
    expect(query).toEqual({ requested: true, limit: apiContractPolicy.pagination.defaultLimit, offset: 2 });
    expect(paginateList(rows, query)).toEqual({
      items: ["c"], pagination: { limit: query.limit, offset: 2, totalCount: 3 }
    });
    expect(normalizeListPagination({ cursor: first.pagination.nextCursor, offset: "0" })).toHaveProperty("error");
    expect(normalizeListPagination({ cursor: "broken" })).toHaveProperty("error");
    expect(normalizeListPagination({ limit: String(apiContractPolicy.pagination.maxLimit + 1) })).toHaveProperty("error");
  });

  it("requires an exact revision and only includes the supplied public record in conflicts", async () => {
    const app = Fastify();
    const currentUpdatedAt = "2026-08-01T11:12:13.000Z";
    const current = { id: "entry", title: "Journal title" };
    app.patch<{ Body: { expectedUpdatedAt?: string } }>("/journal", async (request, reply) => {
      const check = requireExpectedRevision(reply, {
        resourceType: "journal", resourceId: current.id, currentUpdatedAt,
        expectedUpdatedAt: request.body.expectedUpdatedAt, current, label: "Journal"
      });
      return check === true ? { accepted: true } : check;
    });
    try {
      const submit = (expectedUpdatedAt?: string) => app.inject({ method: "PATCH", url: "/journal", payload: { expectedUpdatedAt } });
      expect((await submit()).statusCode).toBe(400);
      expect((await submit("invalid")).statusCode).toBe(400);
      const previous = "2026-08-01T11:12:12.000Z";
      const stale = await submit(previous);
      expect(stale.statusCode).toBe(409);
      expect(stale.json()).toEqual({
        error: "conflict", code: "stale_write",
        message: "Journal entry changed after this action was prepared. Review the latest state and retry.",
        resourceType: "journal", resourceId: current.id, currentUpdatedAt, expectedUpdatedAt: previous, current
      });
      expect((await submit(currentUpdatedAt)).json()).toEqual({ accepted: true });
    } finally {
      await app.close();
    }
  });

  it("appends a user audit without independently committing the transaction", () => {
    const store = { state: emptyState(), save: vi.fn(), replace: vi.fn() };
    const input = { campaignId: "one", action: "entry.update", targetType: "entry", targetId: "entry", before: 1, after: 2 };
    const log = appendServerAuditLog(store, "gm", input);
    expect(log).toMatchObject({ ...input, actorUserId: "gm", actorType: "user" });
    expect(store.state.auditLogs).toEqual([log]);
    expect(store.save).not.toHaveBeenCalled();
  });
});
