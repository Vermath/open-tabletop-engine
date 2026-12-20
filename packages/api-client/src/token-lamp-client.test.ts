import { openApiSpec, type TokenLamp, type TokenLampControl } from "@open-tabletop/api-contracts";
import { expect, it } from "vitest";
import { OpenTabletopClient } from "./index.js";

it("exposes the light on token creation and keeps owner controls narrower than editor settings", async () => {
  const schema = openApiSpec.components.schemas;
  const lampRef = { $ref: "#/components/schemas/TokenLamp" };
  for (const type of [schema.Token, schema.TokenCreateRequest]) expect(type.properties).toMatchObject({ lamp: lampRef });
  expect(schema.TokenPatchRequest.properties).toMatchObject({
    lamp: { oneOf: [lampRef, { type: "null" }] }, lampControl: { $ref: "#/components/schemas/TokenLampControl" },
  });
  expect(schema.TokenLampControl.additionalProperties).toBe(false);
  expect(Object.keys(schema.TokenLampControl.properties).sort()).toEqual(["facing", "lit"]);
  expect(schema.VisionPolygon.properties.lamp).toMatchObject({ required: ["x", "y", "animation"] });

  const calls: Array<{ url: string; method?: string; body: unknown; key: string | null }> = [];
  const client = new OpenTabletopClient("https://api.test", {
    fetch: (async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: url.toString(), method: init?.method, body: JSON.parse(String(init?.body)),
        key: new Headers(init?.headers).get("Idempotency-Key") });
      return Response.json({});
    }) as typeof fetch,
  });
  const expectedUpdatedAt = "2026-07-17T12:00:00.000Z";
  const lamp: TokenLamp = {
    lit: true, ownerControl: true, angle: 45, facing: 30, brightRadius: 80, dimRadius: 160, animation: "pulse", color: "#66ccff",
  };
  const lampControl: TokenLampControl = { facing: 90 };
  await client.createToken("map", { expectedUpdatedAt, lamp }, "attach");
  await client.updateToken("traveller", { expectedUpdatedAt, lampControl }, "aim");
  await client.updateToken("traveller", { expectedUpdatedAt, lamp: null }, "remove");
  const url = "https://api.test/api/v1/tokens/traveller";
  expect(calls).toEqual([
    { url: "https://api.test/api/v1/scenes/map/tokens", method: "POST", key: "attach", body: { expectedUpdatedAt, lamp } },
    { url, method: "PATCH", key: "aim", body: { expectedUpdatedAt, lampControl } },
    { url, method: "PATCH", key: "remove", body: { expectedUpdatedAt, lamp: null } },
  ]);
});
