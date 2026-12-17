import { cardBacks, cardDeckLimits, cardSymbols } from "@open-tabletop/api-contracts";
import type { CardDeckContents, CardDeckInput, CustomCard } from "@open-tabletop/core";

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
