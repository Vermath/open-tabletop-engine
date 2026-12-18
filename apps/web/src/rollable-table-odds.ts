import { rollableTableLimits as limits, tableResultKey } from "@open-tabletop/api-contracts/rollable-table-draw";
import type { RollableTableEntry } from "@open-tabletop/core";

export function validTableEntry({ text, weight }: RollableTableEntry) {
  return Boolean(text.trim()) && text.length <= limits.text && Number.isInteger(weight) && weight >= 1 && weight <= limits.weight;
}

export function probabilityLabel(weight: number, total: number) {
  const percent = 100 * weight / total;
  if (percent < 0.01) return "<0.01%";
  if (percent > 99.99 && weight < total) return ">99.99%";
  return Number(percent.toFixed(2)) + "%";
}

type Outcome = { text: string; weight: number; ranges: string[] };

export function tableOdds(entries: RollableTableEntry[]) {
  const grouped = new Map<string, Outcome>();
  let total = 0;
  let incomplete = 0;
  for (const entry of entries) {
    if (!validTableEntry(entry)) { incomplete++; continue; }
    const start = total + 1;
    total += entry.weight;
    const key = tableResultKey(entry);
    const outcome = grouped.get(key) ?? { text: key, weight: 0, ranges: [] };
    outcome.weight += entry.weight;
    outcome.ranges.push(start === total ? String(start) : start + "–" + total);
    grouped.set(key, outcome);
  }
  const outcomes = [...grouped.values()].map((outcome) => ({
    ...outcome, chance: probabilityLabel(outcome.weight, total),
  }));
  return { total, outcomes, incomplete, duplicates: entries.length - incomplete - outcomes.length };
}
