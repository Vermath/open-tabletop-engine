import { openApiSpec } from "@open-tabletop/api-contracts";
import { expect, it } from "vitest";
import { OpenTabletopClient } from "./index.js";

it("opts into one inline roll on the chat route and reserves the result for the server", async () => {
  const body = "I spend [[1d4]] gold.";
  const input = { campaignId: "market", expectedUserId: "player", visibility: "whisper", recipientUserIds: ["fox"], body, inlineRoll: true } as const;
  const client = new OpenTabletopClient("https://api.test", {
    fetch: async (path, init) => {
      expect(String(path)).toBe("https://api.test/api/v1/chat/messages");
      expect(new Headers(init?.headers).get("idempotency-key")).toBe("inline-retry");
      expect(JSON.parse(String(init?.body))).toEqual(input);
      return Response.json({ id: "chat", rollId: "roll", inlineRollAt: 8 });
    },
  });
  const result = await client.sendChat({ ...input, recipientUserIds: [...input.recipientUserIds] }, "inline-retry");
  expect(result.inlineRollAt).toBe(8);
  const { ChatMessage, ChatMessageCreateRequest } = openApiSpec.components.schemas;
  expect(ChatMessageCreateRequest.properties.inlineRoll.type).toBe("boolean");
  expect(ChatMessageCreateRequest.properties).not.toHaveProperty("inlineRollAt");
  expect(ChatMessage.properties.inlineRollAt.minimum).toBe(0);
});
