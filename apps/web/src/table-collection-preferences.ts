import { rollableTableLimits } from "@open-tabletop/api-contracts/rollable-table-draw";
import type { CardDeck, CardDeckTrade, RollableTable } from "@open-tabletop/core";

// Visibility binds the selection to the version of the audience the user saw.
// Always derive the draw audience and available actions from current records.
export type CollectionChoice = Pick<RollableTable, "id" | "visibility">;
export type DrawSetup =
  | { mode: "One" }
  | { mode: "Unique"; count: number }
  | { mode: "Mix"; second?: CollectionChoice; third?: CollectionChoice };
export interface TableChoice { primary: CollectionChoice; setup: DrawSetup }

export function choice({ id, visibility }: CollectionChoice): CollectionChoice {
  return { id, visibility };
}

export function matchingChoice<T extends CollectionChoice>(items: T[], saved?: CollectionChoice | null) {
  return saved ? items.find((item) => item.id === saved.id && item.visibility === saved.visibility) : undefined;
}

export function tradeNeedsAnswer(trade: CardDeckTrade) {
  return trade.role === "sender" ? Boolean(trade.theirFace) : !trade.yourCardId;
}

/** Pick up a live round or pending choice first. Neither a hand nor an automatic selection is stored. */
export function openingDeck(decks: CardDeck[], saved: CollectionChoice | null) {
  const active = decks.find((deck) => deck.round) ?? decks.find((deck) => deck.trades?.some(tradeNeedsAnswer));
  if (active) return choice(active);
  if (saved) return saved;
  const initial = decks.find((deck) => deck.hand.length) ?? decks[0];
  return initial && choice(initial);
}

function validChoice(value: unknown): value is CollectionChoice {
  const row = value as CollectionChoice;
  return typeof row?.id === "string" && /^[\w.-]{1,180}$/.test(row.id) && Object.keys(row).length === 2 &&
    (row.visibility === "public" || row.visibility === "gm_only");
}

export function validDeckChoice(value: unknown): value is CollectionChoice | null {
  return value === null || validChoice(value);
}

export function validTableChoice(value: unknown): value is TableChoice | null {
  if (value === null) return true;
  const item = value as TableChoice;
  if (!validChoice(item?.primary) || Object.keys(item).length !== 2) return false;
  const setup = item.setup;
  switch (setup?.mode) {
    case "One": return Object.keys(setup).length === 1;
    case "Unique": return Object.keys(setup).length === 2 && Number.isInteger(setup.count)
      && setup.count >= 2 && setup.count <= rollableTableLimits.unique;
    case "Mix": {
      if (Object.keys(setup).some((field) => !["mode", "second", "third"].includes(field))) return false;
      const { second, third } = setup;
      if (second === undefined) return third === undefined;
      if (!validChoice(second) || second.id === item.primary.id) return false;
      return third === undefined || validChoice(third) && third.id !== second.id && third.id !== item.primary.id;
    }
    default: return false;
  }
}
