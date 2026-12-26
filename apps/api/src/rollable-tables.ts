import { randomInt } from "node:crypto";
import { rollableTableLimits, tableResultKey, validResultLink, type TableDrawReceipt } from "@open-tabletop/api-contracts";
import { createEvent, type EngineEvent, type RollableTable, type RollableTableEntry, type RollableTableInput } from "@open-tabletop/core";
import { rollFormula } from "@open-tabletop/dice-engine";
import type { StateStore } from "./store.js";
import { journalLinkTargetVisibleToUser } from "./campaign-record-access.js";
import { isRecord } from "./route-input.js";

export function validTableEntries(entries: unknown): entries is RollableTableEntry[] {
  return Array.isArray(entries) && entries.length >= 1 && entries.length <= rollableTableLimits.rows && entries.every((entry: unknown) =>
    isRecord(entry) && (entry.link === undefined || validResultLink(entry.link))
    && typeof entry.text === "string" && entry.text.trim().length > 0 && entry.text.length <= rollableTableLimits.text
    && typeof entry.weight === "number" && Number.isInteger(entry.weight) && entry.weight >= 1 && entry.weight <= rollableTableLimits.weight);
}

export function validatedTable(input: unknown): RollableTableInput | undefined {
  if (!isRecord(input) || typeof input.name !== "string" || !input.name.trim() || input.name.length > 100) return;
  if (input.category !== "loot" && input.category !== "encounter" && input.category !== "rumor") return;
  if (input.visibility !== "public" && input.visibility !== "gm_only") return;
  if (!validTableEntries(input.entries)) return;
  return {
    name: input.name.trim(), category: input.category, visibility: input.visibility,
    entries: input.entries.map(({ text, weight, link }) => ({ text: text.trim(), weight, ...(link && { link }) })),
  };
}

function readableLink(store: StateStore, userId: string, campaignId: string, { link }: RollableTableEntry) {
  return !link || journalLinkTargetVisibleToUser(store, userId, campaignId, link.kind, link.id);
}

export function canUseTableLinks(store: StateStore, userId: string, campaignId: string, input: RollableTableInput) {
  return input.entries.every((entry) => readableLink(store, userId, campaignId, entry));
}

// A result row retains its position and weight even when the record becomes
// private or is removed. Never redact the stored table in place.
export function tableForUser(store: StateStore, userId: string, table: RollableTable): RollableTable {
  if (!table.entries.some((entry) => entry.link)) return table;
  const entries = table.entries.map((entry) => readableLink(store, userId, table.campaignId, entry)
    ? entry : { text: entry.text, weight: entry.weight });
  return { ...table, entries };
}

export function visibleRollableTables(store: StateStore, campaignId: string, userId: string, canManage: boolean) {
  return store.state.rollableTables
    .filter((table) => table.campaignId === campaignId && (canManage || table.visibility === "public"))
    .map((table) => tableForUser(store, userId, table));
}

export function publishTableChange(store: StateStore, campaignId: string, userId: string, broadcast: (event: EngineEvent) => void) {
  const campaign = store.state.campaigns.find((item) => item.id === campaignId)!;
  store.save();
  broadcast(createEvent({ campaignId, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: campaign }));
}

type DrawSource = Pick<RollableTable, "id" | "updatedAt" | "entries">;
type TablePick = { text: string; receipt: TableDrawReceipt };

export function drawTableEntry(
  table: DrawSource, randomBelow: (max: number) => number = randomInt, pool = [...table.entries.entries()],
): TablePick {
  const ticketCount = pool.reduce((sum, [, entry]) => sum + entry.weight, 0);
  // Feed the dice engine the midpoint of a uniformly sampled integer's bin.
  // A boundary fraction can round down one face when scaled back by the die.
  const ticket = ticketCount === 1 ? 1 : rollFormula(`1d${ticketCount}`, {
    rng: () => (randomBelow(ticketCount) + 0.5) / ticketCount,
  }).total;
  let end = 0;
  for (const [entryIndex, { text, weight }] of pool) {
    end += weight;
    if (ticket <= end) {
      return { text, receipt: { tableId: table.id, tableUpdatedAt: table.updatedAt, entryIndex, ticket, ticketCount } };
    }
  }
  throw new RangeError("Weighted ticket outside table");
}

/** Equal text contributes every ticket to the first pick. After a hit, remove
 * every matching ticket so no result can repeat within this draw. */
export function drawDistinctResults(
  table: DrawSource, count: number, randomBelow: (max: number) => number = randomInt,
): TablePick[] | undefined {
  if (!Number.isInteger(count) || count < 2 || count > rollableTableLimits.unique) return;
  const keys = table.entries.map(tableResultKey);
  if (count > new Set(keys).size) return;
  let pool = [...table.entries.entries()];
  const results = [];
  for (let i = 0; i < count; i++) {
    const hit = drawTableEntry(table, randomBelow, pool);
    results.push(hit);
    if (i + 1 < count) {
      const key = keys[hit.receipt.entryIndex];
      pool = pool.filter(([entryIndex]) => keys[entryIndex] !== key);
    }
  }
  return results;
}
