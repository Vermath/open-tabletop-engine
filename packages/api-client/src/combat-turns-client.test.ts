import { expect, it } from "vitest";
import { OpenTabletopClient } from "./index.js";

it("ends turns, hands over monsters and dresses characters with retryable commands", async () => {
  const sent: unknown[] = [];
  const client = new OpenTabletopClient("https://api.test", {
    fetch: async (url, init) => {
      const headers = new Headers(init?.headers);
      sent.push([init?.method, String(url).slice("https://api.test/api/v1".length), init?.body, headers.get("content-type"), headers.get("Idempotency-Key")]);
      return Response.json({});
    }
  });
  const picture = new Blob(["picture"]);
  await client.endCombatTurn("fight/one", "rook", "turn-1");
  await client.setMonsterPilot("fight/one", { enabled: true, style: "gentle" }, "pilot-1");
  await client.uploadActorArt("hero/one", picture, { contentType: "image/png", idempotencyKey: "art-1" });
  await client.setActorArt("hero/one", null, "art-2");
  expect(sent).toEqual([
    ["POST", "/combats/fight%2Fone/end-turn", JSON.stringify({ expectedCombatantId: "rook" }), "application/json", "turn-1"],
    ["POST", "/combats/fight%2Fone/monster-pilot", JSON.stringify({ enabled: true, style: "gentle" }), "application/json", "pilot-1"],
    ["POST", "/actors/hero%2Fone/art", picture, "image/png", "art-1"],
    ["PUT", "/actors/hero%2Fone/art", JSON.stringify({ imageAssetId: null }), "application/json", "art-2"],
  ]);
});
