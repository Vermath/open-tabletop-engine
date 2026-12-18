import type { ChatMessage, RollableTableDraw } from "@open-tabletop/api-contracts";
import { expect, expectTypeOf, it } from "vitest";
import { OpenTabletopClient } from "./index.js";

it("sends one keyed table request with the original audience signature or a typed batch", async () => {
  const requests: object[] = [];
  const client = new OpenTabletopClient("https://engine.test", {
    fetch: (async (url: URL | RequestInfo, init?: RequestInit) => {
      requests.push({
        path: new URL(String(url)).pathname, method: init?.method,
        key: new Headers(init?.headers).get("idempotency-key"), body: JSON.parse(String(init?.body)),
      });
      return Response.json({ id: "message" });
    }) as typeof fetch,
  });
  const path = "/api/v1/campaigns/first%2Fsecond/rollable-tables/table%3Fname/draw";
  const expectedUpdatedAt = "2026-12-01T00:00:00.000Z";
  const group: RollableTableDraw = { visibility: "gm_only", expectedUpdatedAt, linked: [{ tableId: "towns", expectedUpdatedAt }] };
  const unique: RollableTableDraw = { visibility: "public", expectedUpdatedAt, count: 4 };
  const draw = (choice: RollableTableDraw | "public", key: string) => client.drawRollableTable("first/second", "table?name", choice, key);
  expectTypeOf(await draw("public", "single")).toEqualTypeOf<ChatMessage>();
  await draw(unique, "unique");
  await draw(group, "group");
  expect(requests).toEqual([
    { path, method: "POST", key: "single", body: { visibility: "public" } },
    { path, method: "POST", key: "unique", body: unique },
    { path, method: "POST", key: "group", body: group },
  ]);
});
