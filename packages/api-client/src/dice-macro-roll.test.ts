import { openApiSpec, type DiceMacroReview } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import { OpenTabletopClient } from "./index.js";

const time = "2026-10-03T12:00:00.000Z";

describe("reviewed dice macro client", () => {
  it("uses the ordinary roll route with both revisions, the reviewed audience and exact retry key", async () => {
    const requests: Array<{ url: string; body: unknown; key: string | null }> = [];
    const client = new OpenTabletopClient("https://api.test", {
      fetch: async (path, init) => {
        requests.push({ url: String(path), body: JSON.parse(String(init?.body)), key: new Headers(init?.headers).get("idempotency-key") });
        return Response.json({ id: "roll" });
      },
    });
    const macro: DiceMacroReview = {
      macroId: "check", expectedMacroUpdatedAt: time, actorId: "character", expectedActorUpdatedAt: time,
      d20: "advantage", visibility: "gm_only", inputs: [{ name: "bonuses", value: -1 }],
    };
    const input = { campaignId: "campaign", expectedUserId: "player", visibility: macro.visibility, formula: "2d20kh1+2-1", macro };
    await client.roll(input, "macro-request");
    expect(requests).toEqual([{ url: "https://api.test/api/v1/dice/roll", key: "macro-request", body: input }]);
    const schemas = openApiSpec.components.schemas;
    expect(schemas.DiceRollRequest.properties?.macro).toEqual({ $ref: "#/components/schemas/DiceMacroReview" });
    expect(schemas.DiceMacroReview).toMatchObject({
      required: ["visibility", "inputs"], additionalProperties: false,
      properties: { inputs: { maxItems: 6 }, template: { maxLength: 4096 }, actorId: {}, expectedActorUpdatedAt: {} },
    });
  });
});
