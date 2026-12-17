import { expect, it } from "vitest";
import { OpenTabletopClient, type TableDisplayResponse } from "./index.js";

it("loads a read-only table display, including a campaign with no active scene", async () => {
  const body = { readOnly: true, campaignId: "a/b" } satisfies TableDisplayResponse;
  const client = new OpenTabletopClient("https://api.test", {
    fetch: (async (input, init) => {
      expect(String(input)).toBe("https://api.test/api/v1/campaigns/a%2Fb/table-display");
      expect(init?.method ?? "GET").toBe("GET");
      return Response.json(body);
    }) as typeof fetch,
  });
  expect(await client.campaignTableDisplay("a/b")).toEqual(body);
});
