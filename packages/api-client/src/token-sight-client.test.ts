import { openApiSpec, type TokenSense, type TokenVisionCone } from "@open-tabletop/api-contracts";
import { expect, it } from "vitest";
import { OpenTabletopClient } from "./index.js";

it("types creation and editing of a directional eye and allows clearing its angle without changing senses", async () => {
  const schema = openApiSpec.components.schemas;
  const reference = { $ref: "#/components/schemas/TokenVisionCone" };
  for (const type of [schema.Token, schema.TokenCreateRequest]) expect(type.properties).toMatchObject({ visionCone: reference });
  expect(schema.TokenPatchRequest.properties).toMatchObject({ visionCone: { oneOf: [reference, { type: "null" }] } });
  expect(schema.TokenVisionCone).toMatchObject({
    additionalProperties: false, required: ["angle", "facing"],
    properties: { angle: { minimum: 15, maximum: 180 }, facing: { minimum: 0, exclusiveMaximum: 360 } },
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
  const visionCone: TokenVisionCone = { angle: 90, facing: 0 };
  const senses: TokenSense[] = [{ type: "darkvision", range: 600 }, { type: "blindsight", range: 100 }];
  await client.createToken("map", { expectedUpdatedAt, visionCone }, "watch");
  await client.updateToken("eye", { expectedUpdatedAt, visionCone, senses }, "aim");
  await client.updateToken("eye", { expectedUpdatedAt, visionCone: null }, "clear");
  const url = "https://api.test/api/v1/tokens/eye";
  expect(calls).toEqual([
    { url: "https://api.test/api/v1/scenes/map/tokens", method: "POST", key: "watch", body: { expectedUpdatedAt, visionCone } },
    { url, method: "PATCH", key: "aim", body: { expectedUpdatedAt, visionCone, senses } },
    { url, method: "PATCH", key: "clear", body: { expectedUpdatedAt, visionCone: null } },
  ]);
});
