import { randomInt } from "node:crypto";
import { rollableTableLimits, tableResultKey } from "@open-tabletop/api-contracts";
import { createEvent, type EngineEvent } from "@open-tabletop/core";
import type { StateStore } from "./store.js";
import type { RollableTable, RollableTableEntry, RollableTableInput } from "@open-tabletop/core";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validTableEntries(entries: unknown): entries is RollableTableEntry[] {
  return Array.isArray(entries) && entries.length >= 1 && entries.length <= rollableTableLimits.rows && entries.every((entry: unknown) =>
    record(entry) && typeof entry.text === "string" && entry.text.trim().length > 0 && entry.text.length <= rollableTableLimits.text
    && typeof entry.weight === "number" && Number.isInteger(entry.weight) && entry.weight >= 1 && entry.weight <= rollableTableLimits.weight);
}

export function validatedTable(input: unknown): RollableTableInput | undefined {
  if (!record(input) || typeof input.name !== "string" || !input.name.trim() || input.name.length > 100) return;
  if (input.category !== "loot" && input.category !== "encounter" && input.category !== "rumor") return;
  if (input.visibility !== "public" && input.visibility !== "gm_only") return;
  if (!validTableEntries(input.entries)) return;
  return {
    name: input.name.trim(), category: input.category, visibility: input.visibility,
    entries: input.entries.map(({ text, weight }) => ({ text: text.trim(), weight })),
  };
}

export function visibleRollableTables(tables: RollableTable[], campaignId: string, canManage: boolean) {
  return tables.filter((table) => table.campaignId === campaignId && (canManage || table.visibility === "public"));
}

export function publishTableChange(store: StateStore, campaignId: string, userId: string, broadcast: (event: EngineEvent) => void) {
  const campaign = store.state.campaigns.find((item) => item.id === campaignId)!;
  store.save();
  broadcast(createEvent({ campaignId, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: campaign }));
}

/** Each integer ticket belongs to exactly one entry's half-open interval. */
export function drawTableEntry(entries: RollableTableEntry[], randomBelow: (max: number) => number = randomInt): RollableTableEntry {
  let ticket = randomBelow(entries.reduce((sum, entry) => sum + entry.weight, 0));
  for (const entry of entries) {
    if (ticket < entry.weight) return entry;
    ticket -= entry.weight;
  }
  throw new RangeError("Weighted ticket outside table");
}

/** Equal text contributes every ticket to the first pick. After a hit, remove
 * every matching ticket so no result can repeat within this draw. */
export function drawDistinctResults(
  entries: RollableTableEntry[], count: number, randomBelow: (max: number) => number = randomInt,
): string[] | undefined {
  if (!Number.isInteger(count) || count < 2 || count > rollableTableLimits.unique || count > new Set(entries.map(tableResultKey)).size) return;
  let pool = entries;
  const results = [];
  for (let i = 0; i < count; i++) {
    const hit = drawTableEntry(pool, randomBelow);
    results.push(hit.text);
    const key = tableResultKey(hit);
    pool = pool.filter((entry) => tableResultKey(entry) !== key);
  }
  return results;
}
