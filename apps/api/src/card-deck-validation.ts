import { cardBacks, cardDeckLimits, cardSymbols } from "@open-tabletop/api-contracts";
import type { CardDeckAction, CardDeckContents, CardDeckInput, CustomCard } from "@open-tabletop/core";

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function only(value: Record<string, unknown>, ...keys: string[]) {
  return Object.keys(value).every((key) => keys.includes(key));
}

function choice<T extends string>(value: unknown, choices: readonly T[]): value is T {
  return typeof value === "string" && choices.some((item) => item === value);
}

function bounded(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max;
}

function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function label(value: unknown): value is string {
  return nonempty(value) && value.length <= cardDeckLimits.name && !/[\r\n]/.test(value);
}

function readContents(input: unknown): CardDeckContents | undefined {
  if (!record(input)) return;
  if (input.kind === "standard" && typeof input.jokers === "boolean" && only(input, "kind", "jokers")) {
    return { kind: "standard", jokers: input.jokers };
  }
  if (input.kind !== "custom" || !only(input, "kind", "cards") || !Array.isArray(input.cards) ||
      !bounded(input.cards.length, cardDeckLimits.cards)) return;
  const cards: CustomCard[] = [];
  let total = 0;
  for (const card of input.cards as unknown[]) {
    if (!record(card) || !only(card, "name", "text", "symbol", "copies") || !label(card.name) ||
        !choice(card.symbol, cardSymbols) || !bounded(card.copies, cardDeckLimits.cards)) return;
    if (card.text !== undefined && (typeof card.text !== "string" || card.text.length > cardDeckLimits.text)) return;
    total += card.copies;
    if (total > cardDeckLimits.cards) return;
    cards.push({ name: card.name.trim(), symbol: card.symbol, copies: card.copies, ...(card.text?.trim() ? { text: card.text.trim() } : {}) });
  }
  return { kind: "custom", cards };
}

export function readCardDeckInput(input: unknown): CardDeckInput | undefined {
  if (!record(input) || !only(input, "name", "back", "visibility", "allowPlayerDraw", "contents") ||
      !label(input.name) || !choice(input.back, cardBacks) || typeof input.allowPlayerDraw !== "boolean" ||
      (input.visibility !== "public" && input.visibility !== "gm_only")) return;
  const contents = readContents(input.contents);
  if (!contents) return;
  return { name: input.name.trim(), back: input.back, visibility: input.visibility, allowPlayerDraw: input.allowPlayerDraw, contents };
}

/** Portable files contain a definition, never client-supplied hands, order, or retry metadata. */
export function validArchivedCardDeck(input: Record<string, unknown>): boolean {
  return only(input, "id", "campaignId", "input", "createdAt", "updatedAt") && Boolean(readCardDeckInput(input.input));
}

export function readCardDeckAction(value: unknown): CardDeckAction | undefined {
  if (!record(value) || !only(value, "expectedUpdatedAt", "action") || !record(value.action)) return;
  const action = value.action;
  const { type, cardId, userIds, userId, count, from, faceDown } = action;
  switch (type) {
    case "edit": {
      const input = readCardDeckInput(action.input);
      if (input && only(action, "type", "input")) return { type, input };
      break;
    }
    case "shuffle":
    case "revealAll":
      if (only(action, "type")) return { type };
      break;
    case "recall":
      if (only(action, "type", "from") && choice(from, ["all", "hands", "table", "discard"] as const)) return { type, from };
      break;
    case "deal":
      if (only(action, "type", "count", "userIds") && bounded(count, cardDeckLimits.count) &&
          Array.isArray(userIds) && bounded(userIds.length, cardDeckLimits.cards) && userIds.every(nonempty) &&
          new Set(userIds).size === userIds.length) return { type, count, userIds };
      break;
    case "draw":
      if (only(action, "type", "count") && bounded(count, cardDeckLimits.count)) return { type, count };
      break;
    case "give":
      if (only(action, "type", "cardId", "userId") && nonempty(cardId) && nonempty(userId)) return { type, cardId, userId };
      break;
    case "play":
      if (only(action, "type", "cardId", "faceDown") && nonempty(cardId) && typeof faceDown === "boolean") return { type, cardId, faceDown };
      break;
    case "take":
    case "reveal":
      if (only(action, "type", "cardId") && nonempty(cardId)) return { type, cardId };
      break;
    case "discard":
      if (only(action, "type", "cardId", "from") && nonempty(cardId) && (from === "hand" || from === "table")) return { type, cardId, from };
      break;
  }
}
