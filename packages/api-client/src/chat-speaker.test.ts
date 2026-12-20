import { openApiSpec, type ChatSpeaker } from "@open-tabletop/api-contracts";
import { expect, it } from "vitest";
import { OpenTabletopClient } from "./index.js";

it("combines the selected speaker with an exact private audience and retry key without supplying an alias", async () => {
  const speakAs: ChatSpeaker = { actorId: "hero", expectedActorUpdatedAt: "2026-12-18T00:00:00.000Z" };
  const data = { campaignId: "camp", expectedUserId: "writer", body: "Try this.",
    visibility: "whisper" as const, recipientUserIds: ["friend"], replyToMessageId: "parent", speakAs };
  const client = new OpenTabletopClient("https://api.test", { fetch: async (input, init) => {
    expect(String(input)).toBe("https://api.test/api/v1/chat/messages");
    expect(new Headers(init?.headers).get("idempotency-key")).toBe("character-request");
    expect(JSON.parse(String(init?.body))).toEqual(data);
    return Response.json({ id: "entry", userId: "writer", speakerName: "Olive" });
  } });
  const message = await client.sendChat(data, "character-request");
  expect(message.speakerName).toBe("Olive");
  expect(message.userId).toBe("writer");
  const schemas = openApiSpec.components.schemas;
  expect(schemas.ChatMessageCreateRequest.properties?.speakAs).toMatchObject({
    additionalProperties: false, required: ["actorId", "expectedActorUpdatedAt"],
  });
  expect(schemas.ChatMessageCreateRequest.properties).not.toHaveProperty("speakerName");
  expect(schemas.ChatMessage.properties?.speakerName).toMatchObject({ maxLength: 120 });
  expect(schemas.ChatMessage.properties).not.toHaveProperty("speakAs");
});
