import { expect, it } from "vitest";
import { OpenTabletopClient } from "./index.js";

it("sends the opened revision without asking the caller for another reader's identity", async () => {
  const requests: unknown[] = [];
  const client = new OpenTabletopClient("https://api.test", {
    fetch: async (input, init) => {
      requests.push({ path: new URL(String(input)).pathname, method: init?.method, body: JSON.parse(String(init?.body)) });
      return Response.json({ id: "clue" });
    },
  });
  const expectedUpdatedAt = "2026-12-18T05:34:00.000Z";
  await client.markHandoutRead("clue", expectedUpdatedAt);
  await client.markHandoutRead("clue");
  const expected = { method: "POST", path: "/api/v1/handouts/clue/read" };
  expect(requests).toEqual([{ ...expected, body: { expectedUpdatedAt } }, { ...expected, body: {} }]);
});
