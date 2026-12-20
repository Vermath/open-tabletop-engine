import { openApiSpec } from "@open-tabletop/api-contracts";
import { expect, it } from "vitest";
import { OpenTabletopClient, type PartyRollCreate } from "./index.js";

it("sends reviewed checks and revision-bound closure as separate, keyed commands", async () => {
  const requests: object[] = [];
  const client = new OpenTabletopClient("https://engine.test", {
    fetch: async (url, init) => {
      requests.push({ path: new URL(String(url)).pathname, method: init?.method,
        key: new Headers(init?.headers).get("idempotency-key"), body: JSON.parse(String(init?.body)) });
      return Response.json({ id: "request" });
    },
  });
  const path = "/api/v1/campaigns/camp%2Fone/party-roll-requests";
  const create: PartyRollCreate = {
    rollId: "skill-perception", actorIds: ["hero"], instruction: "Listen at the door.",
    challenge: { dc: 14, rule: "half", audience: "gm_only" },
    expectedRecipients: [{ actorId: "hero", recipientVersion: "b".repeat(64) }],
  };
  const expectedUpdatedAt = "2026-12-01T00:00:00.000Z";
  const { id } = await client.requestPartyRoll("camp/one", create, "first");
  expect(await client.closePartyRoll("camp/one", id, expectedUpdatedAt, "close")).toEqual({ id });
  expect(requests).toEqual([
    { path, method: "POST", key: "first", body: create },
    { path, method: "POST", key: "close", body: { action: "close", requestId: id, expectedUpdatedAt } },
  ]);
  expect(openApiSpec.components.schemas).toMatchObject({
    PartyRollClose: { required: ["action", "requestId", "expectedUpdatedAt"] },
    PartyRollChallenge: { required: ["dc", "rule", "audience"] },
  });
});
