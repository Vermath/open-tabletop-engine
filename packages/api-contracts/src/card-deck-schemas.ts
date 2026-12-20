import type { CardBack, CardDeckAction, CardSymbol } from "./domain-types.js";

export const cardBacks = ["indigo", "crimson", "jade", "slate"] as const satisfies readonly CardBack[];
export const cardSymbols = ["star", "moon", "sun", "leaf", "flame", "eye", "key", "crown", "sword", "gem"] as const satisfies readonly CardSymbol[];
export const cardDeckLimits = { cards: 200, count: 20, name: 80, text: 240 } as const;

const name = { type: "string", minLength: 1, maxLength: cardDeckLimits.name, pattern: "\\S" };
const id = { type: "string", minLength: 1 };
const timestamp = { type: "string", format: "date-time" };
const count = { type: "integer", minimum: 1, maximum: cardDeckLimits.count };
const size = { type: "integer", minimum: 1, maximum: cardDeckLimits.cards };
const bool = { type: "boolean" };
const customFace = { name, text: { type: "string", maxLength: cardDeckLimits.text }, symbol: { type: "string", enum: cardSymbols } };
const settings = {
  name,
  visibility: { type: "string", enum: ["public", "gm_only"] },
  allowPlayerDraw: bool,
  back: { type: "string", enum: cardBacks },
};
const contents = { $ref: "#/components/schemas/CardDeckContents" };
const face = { $ref: "#/components/schemas/CardFace" };

function object<T extends Record<string, unknown>>(properties: T, required = Object.keys(properties)) {
  return { type: "object", additionalProperties: false, properties, required };
}

function list(items: Record<string, unknown>) {
  return { type: "array", items, maxItems: cardDeckLimits.cards };
}

const actionFields = {
  edit: { input: { $ref: "#/components/schemas/CardDeckInput" } },
  shuffle: {},
  recall: { from: { type: "string", enum: ["all", "table", "discard", "hands"] } },
  deal: { count, userIds: { ...list(id), minItems: 1, uniqueItems: true } },
  draw: { count },
  give: { cardId: id, userId: id },
  play: { cardId: id, faceDown: bool },
  reveal: { cardId: id },
  revealAll: {},
  take: { cardId: id },
  discard: { cardId: id, from: { type: "string", enum: ["hand", "table"] } },
} satisfies Record<CardDeckAction["type"], Record<string, unknown>>;

export const cardDeckSchemas = {
  CardDeckContents: {
    oneOf: [
      object({ kind: { type: "string", enum: ["standard"] }, jokers: bool }),
      object({
        kind: { type: "string", enum: ["custom"] },
        cards: {
          ...list(object({ ...customFace, copies: size }, ["name", "symbol", "copies"])),
          minItems: 1,
          description: "The sum of all copies must be at most 200.",
        },
      }),
    ],
  },
  CardDeckInput: object({ ...settings, contents }),
  CardFace: {
    oneOf: [
      object(customFace, ["name", "symbol"]),
      object({
        name,
        suit: { type: "string", enum: ["clubs", "diamonds", "hearts", "spades"] },
        rank: { type: "string", enum: ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] },
      }),
      object({ name, suit: { type: "string", enum: ["joker"] }, rank: { type: "string", enum: ["Red", "Black"] } }),
    ],
  },
  CardDeck: {
    ...object({
      ...settings, id, campaignId: id, viewerUserId: id,
      createdAt: timestamp, updatedAt: timestamp,
      kind: { type: "string", enum: ["standard", "custom"] },
      size, drawCount: { ...size, minimum: 0 },
      handCounts: list(object({ userId: id, count: size })),
      hand: list(object({ id, face })),
      table: list(object({ id, userId: id, face }, ["id", "userId"])),
      discard: list(object({ id, face }, ["id"])),
      contents,
    }, [...Object.keys(settings), "id", "campaignId", "viewerUserId", "createdAt", "updatedAt", "kind", "size", "drawCount", "handCounts", "hand", "table", "discard"]),
    description: "Only your hand has faces. Other hands are counts. Face-down table cards and private discards omit their face. Only campaign managers receive contents.",
  },
  CardDeckActionRequest: object({
    expectedUpdatedAt: timestamp,
    action: { oneOf: Object.entries(actionFields).map(([type, fields]) => object({ type: { type: "string", enum: [type] }, ...fields })) },
  }),
};
