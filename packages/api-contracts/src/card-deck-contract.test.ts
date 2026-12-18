import { describe, expect, it } from "vitest";
import { openApiSpec, routes } from "./index.js";

describe("card deck contract", () => {
  it("keeps blind selections, answer ownership and mutable scores out of deck definitions", () => {
    const { CardDeck, CardDeckInput, CardDeckActionRequest } = openApiSpec.components.schemas;
    expect(CardDeckInput.properties).not.toHaveProperty("round");
    expect(CardDeckInput.properties).not.toHaveProperty("scores");
    const [choosing, reveal] = CardDeck.properties.round.oneOf;
    expect(choosing?.properties).toHaveProperty("selectedCardId");
    expect(choosing?.properties).not.toHaveProperty("choices");
    expect(reveal?.properties).toMatchObject({ answers: { items: { required: ["id", "face"], additionalProperties: false } } });
    expect(reveal?.properties).not.toHaveProperty("winnerId");
    const actions = CardDeckActionRequest.properties.action.oneOf;
    expect(actions.find(({ properties }) => properties.type.enum[0] === "round.choose")).toMatchObject({
      required: ["type", "cardId"], additionalProperties: false,
    });
  });

  it("requires an idempotency key and exact revision, and encodes campaign and deck IDs", () => {
    expect(routes.cardDeckActions("camp/a", "deck/b")).toBe("/api/v1/campaigns/camp%2Fa/card-decks/deck%2Fb/actions");
    const path = "/api/v1/campaigns/{campaignId}/card-decks";
    const create = openApiSpec.paths[path]?.post;
    const act = openApiSpec.paths[path + "/{deckId}/actions"]?.post;
    const remove = openApiSpec.paths[path + "/{deckId}"]?.delete;
    for (const operation of [create, act, remove]) {
      expect(operation?.parameters).toContainEqual(expect.objectContaining({ in: "header", name: "Idempotency-Key", required: true }));
    }
    expect(remove?.parameters).toContainEqual(expect.objectContaining({ in: "query", name: "expectedUpdatedAt", required: true }));
    expect(act?.requestBody).toMatchObject({ content: { "application/json": { schema: { $ref: "#/components/schemas/CardDeckActionRequest" } } } });
    expect(openApiSpec.components.schemas.CardDeckActionRequest.required).toEqual(["expectedUpdatedAt", "action"]);
    expect(act?.responses["200"]).toMatchObject({ content: { "application/json": { schema: { $ref: "#/components/schemas/CardDeck" } } } });
  });

  it("exposes a seat-specific deck and reserves chat provenance for server responses", () => {
    const { schemas } = openApiSpec.components;
    expect(schemas.CardDeck.required).not.toContain("contents");
    expect(schemas.CardDeck.required).toContain("viewerUserId");
    expect(schemas.CardDeck.properties).not.toHaveProperty("game");
    expect(schemas.CardDeck.properties).not.toHaveProperty("drawPile");
    expect(schemas.CardDeckInput.properties).not.toHaveProperty("hand");
    expect(schemas.ChatMessage.properties).toHaveProperty("cardDeckId");
    expect(schemas.ChatMessageCreateRequest.properties).not.toHaveProperty("cardDeckId");
  });
});
