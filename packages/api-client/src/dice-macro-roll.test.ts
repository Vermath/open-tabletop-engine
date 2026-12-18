import { openApiSpec, type DiceMacroReview } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import { OpenTabletopClient } from "./index.js";

const time = "2026-10-03T12:00:00.000Z";

describe("reviewed dice macro client", () => {
  it("keeps an invitation separate from a later reviewed response and carries the same revision", async () => {
    const requests: Array<{ path: string; body: unknown; key: string | null }> = [];
    const client = new OpenTabletopClient("https://api.test", {
      fetch: async (input, init) => {
        requests.push({ path: new URL(String(input)).pathname, body: JSON.parse(String(init?.body)), key: new Headers(init?.headers).get("idempotency-key") });
        return Response.json({ id: "invitation" });
      },
    });
    const macroInvite = { macroId: "macro", expectedMacroUpdatedAt: time };
    const invite = { campaignId: "c", expectedUserId: "gm", visibility: "public" as const, body: "Who stands watch?", macroInvite };
    const message = await client.sendChat(invite, "share");
    expect(requests).toEqual([{ path: "/api/v1/chat/messages", key: "share", body: invite }]);
    const review = { campaignId: "c", expectedUserId: "player", visibility: "public" as const, formula: "5d10>=8",
      macro: { ...macroInvite, inviteMessageId: message.id, visibility: "public" as const, inputs: [{ name: "dice", value: 5 }] } };
    await client.roll(review, "answer");
    expect(requests[1]).toEqual({ path: "/api/v1/dice/roll", key: "answer", body: review });
    const schemas = openApiSpec.components.schemas;
    for (const schema of [schemas.ChatMessage, schemas.ChatMessageCreateRequest]) {
      expect(schema.properties?.macroInvite).toMatchObject({ additionalProperties: false, required: ["macroId", "expectedMacroUpdatedAt"] });
    }
    expect(schemas.DiceMacroReview.properties?.inviteMessageId).toMatchObject({ type: "string" });
  });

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
