import { openApiSpec, type DoorInteraction } from "@open-tabletop/api-contracts";
import { expect, it } from "vitest";
import { OpenTabletopClient } from "./index.js";

it("keeps door actions on revisioned wall PATCH and exposes access settings on ordinary edits only", async () => {
  const schema = openApiSpec.components.schemas;
  for (const type of [schema.Wall, schema.WallInput]) expect(type.properties).toMatchObject({
    playerAccess: { enum: ["gm", "ask", "operate"] },
    concealed: { type: "boolean" },
  });
  expect(schema.WallInput.properties).not.toHaveProperty("interaction");
  const edit = openApiSpec.paths["/api/v1/scenes/{sceneId}/walls/{wallId}"]!.patch!;
  expect(edit.requestBody).toMatchObject({ content: { "application/json": { schema: { oneOf: [
    { required: ["expectedUpdatedAt"] },
    { required: ["interaction", "expectedUpdatedAt"], additionalProperties: false,
      properties: { interaction: { $ref: "#/components/schemas/DoorInteraction" } } },
  ] } } } });
  expect(schema.VisionSnapshot.properties).toMatchObject({
    doorOffers: { items: { $ref: "#/components/schemas/DoorOffer" } },
    doorPrompts: { items: { $ref: "#/components/schemas/DoorPrompt" } },
  });
  const calls: Array<{ url: string; method?: string; body: unknown; key: string | null }> = [];
  const client = new OpenTabletopClient("https://api.test", {
    fetch: (async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: url.toString(), method: init?.method, body: JSON.parse(String(init?.body)),
        key: new Headers(init?.headers).get("Idempotency-Key") });
      return Response.json({});
    }) as typeof fetch,
  });
  const expectedUpdatedAt = "2026-07-17T12:00:00.000Z";
  const ask: DoorInteraction = { action: "ask", tokenId: "scout", open: true, expectedTokenUpdatedAt: expectedUpdatedAt };
  const approve: DoorInteraction = { action: "approve", requestId: "knock", unlock: true };
  const secret = { expectedUpdatedAt, kind: "door" as const, x1: 40, x2: 110, y1: 20, y2: 20, concealed: true };
  await client.createWall("upper", secret, "place");
  await client.updateWall("upper", "oak", { expectedUpdatedAt, playerAccess: "ask", concealed: false }, "setup");
  await client.updateWall("upper", "oak", { expectedUpdatedAt, interaction: ask }, "ask");
  await client.updateWall("upper", "oak", { expectedUpdatedAt, interaction: approve }, "yes");
  const url = "https://api.test/api/v1/scenes/upper/walls/oak";
  expect(calls).toEqual([
    { url: "https://api.test/api/v1/scenes/upper/walls", method: "POST", key: "place", body: secret },
    { url, method: "PATCH", key: "setup", body: { expectedUpdatedAt, playerAccess: "ask", concealed: false } },
    { url, method: "PATCH", key: "ask", body: { expectedUpdatedAt, interaction: ask } },
    { url, method: "PATCH", key: "yes", body: { expectedUpdatedAt, interaction: approve } },
  ]);
});
