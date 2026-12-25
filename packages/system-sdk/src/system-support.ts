/** Small readers and shared rules bookkeeping used by every bundled system. */
import type { Actor, CompendiumProvenance, Item } from "@open-tabletop/api-contracts";
import { normalizeConditionRecords, type NormalizedConditionRecord } from "./dnd-condition-lifecycle.js";
import type {
  AppliedCondition, CharacterImportInput, CharacterTemplateItem, EncounterPlan, EncounterThreat, EncounterThreatSelection,
  RulesCompendiumEntry, SystemActionConsumption, SystemActionConsumptionType, SystemRestType,
} from "./index.js";

export function bundledExampleCompendiumProvenance(systemId: string, sourceName: string): CompendiumProvenance {
  return {
    sourceKind: "bundled",
    sourceName,
    sourceVersion: "0.1.0",
    contentVersion: "0.1.0",
    systemId,
    systemVersion: "0.1.0",
    rulesVersion: `${sourceName} 0.1.0`,
    license: {
      name: "MIT",
      usage: "open",
      attribution: "Open Tabletop Engine example system content."
    }
  };
}

export function withCompendiumProvenance<T extends RulesCompendiumEntry>(
  entries: Array<Omit<T, "provenance"> | T>,
  provenance: CompendiumProvenance
): T[] {
  return entries.map((entry) => ({
    ...entry,
    provenance: { ...provenance, license: { ...provenance.license } }
  } as T));
}

export function formatSignedNumber(value: number): string {
  return value >= 0 ? `+${value}` : String(value);
}

export function appendFormulaBonus(formula: string, bonus: number): string {
  return `${formula}${formatSignedNumber(bonus)}`;
}

export function appendFormulaTerm(formula: string, term: string): string {
  return term.startsWith("-") ? `${formula}${term}` : `${formula}+${term}`;
}

export function slugId(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "action";
}

export function itemBelongsToActor(actor: Actor, item: Item): boolean {
  return item.actorId === actor.id;
}

export function itemQuantity(data: Record<string, unknown>): number {
  return Math.max(0, numericValue(data.quantity, 1));
}

export function numericValue(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function booleanValue(value: unknown): boolean {
  return value === true;
}

export function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

export function normalizeStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)];
}

export function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

// JSON round-trip, not structuredClone: canonicalizes (drops undefined members) so persisted actor data stays JSON-canonical for stableJson diffing.
export function cloneJsonRecord(value: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
}

export function importSource(input: CharacterImportInput): Record<string, unknown> {
  return { ...recordValue(input.data), ...recordValue(input) };
}

export function clampInteger(value: unknown, min: number, max: number, fallback: number): number {
  const numeric = numericValue(value, fallback);
  return Math.max(min, Math.min(max, Math.floor(numeric)));
}

export function normalizeNumberRecord(value: unknown, defaults: Record<string, number>): Record<string, number> {
  const source = recordValue(value);
  return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => [key, numericValue(source[key], fallback)]));
}

export function normalizePool(value: unknown, defaultMax: number): { current: number; max: number } {
  const source = recordValue(value);
  const max = Math.max(1, numericValue(source.max, defaultMax));
  const current = Math.max(0, Math.min(max, numericValue(source.current, max)));
  return { current, max };
}

export function normalizeResourcePools(
  value: unknown,
  defaults: Record<string, Record<string, unknown>> = {},
  options: { raiseMaxToDefault?: boolean } = {}
): Record<string, Record<string, unknown> & { current: number; max: number }> {
  const source = recordValue(value);
  const keys = new Set([...Object.keys(defaults), ...Object.keys(source)]);
  return Object.fromEntries(
    [...keys].map((key) => {
      const fallback = recordValue(defaults[key]);
      const currentSource = recordValue(source[key]);
      const fallbackMax = numericValue(fallback.max, 0);
      const sourceMax = numericValue(currentSource.max, fallbackMax);
      const max = Math.max(0, options.raiseMaxToDefault ? Math.max(sourceMax, fallbackMax) : sourceMax);
      const current = Math.max(0, Math.min(max, numericValue(currentSource.current, numericValue(fallback.current, max))));
      return [key, { ...fallback, ...currentSource, current, max }];
    })
  );
}

/** Normalize only the declared pool keys, preventing one slot system from leaking into another. */
export function normalizeExactResourcePools(
  value: unknown,
  defaults: Record<string, Record<string, unknown>>,
  options: { raiseMaxToDefault?: boolean } = {}
): Record<string, Record<string, unknown> & { current: number; max: number }> {
  const normalized = normalizeResourcePools(value, defaults, options);
  return Object.fromEntries(Object.keys(defaults).map((key) => [key, normalized[key]!]));
}

export function recoverResourcePools(value: unknown, restType: SystemRestType): { value: Record<string, Record<string, unknown> & { current: number; max: number }>; recovered: Record<string, number> } {
  const pools = normalizeResourcePools(value);
  const recovered: Record<string, number> = {};
  for (const [key, pool] of Object.entries(pools)) {
    // Rage-like pools build up in a fight and drain away with rest.
    if (pool.startsEmpty === true) { pools[key] = { ...pool, current: 0 }; continue; }
    const canRecover = (restType === "long" && pool.recovery !== "none") || stringValue(pool.recovery) === "short";
    if (!canRecover) continue;
    const delta = pool.max - pool.current;
    if (delta > 0) {
      pool.current = pool.max;
      recovered[key] = delta;
    }
  }
  return { value: pools, recovered };
}

export function consumeResourcePool(
  value: unknown,
  key: string,
  amount: number,
  label: string,
  type: SystemActionConsumptionType
): { pools: Record<string, Record<string, unknown> & { current: number; max: number }>; consumed: SystemActionConsumption } {
  const pools = normalizeResourcePools(value);
  const pool = pools[key];
  if (!pool || pool.current < amount) throw new Error(`Insufficient ${label.toLowerCase()}`);
  pool.current -= amount;
  return {
    pools,
    consumed: {
      type,
      key,
      label,
      amount,
      remaining: pool.current
    }
  };
}

export function conditionsAfterRest(
  actor: Actor,
  lookup: (entryId: string) => RulesCompendiumEntry | undefined,
  restType: SystemRestType
): { conditions: NormalizedConditionRecord[]; removed: AppliedCondition[] } {
  const conditions = normalizeConditionRecords(actor.data.conditions);
  const kept: NormalizedConditionRecord[] = [];
  const removed: AppliedCondition[] = [];
  for (const condition of conditions) {
    const entry = lookup(condition.id);
    if (entry && conditionClearsOnRest(entry, restType)) {
      removed.push({ id: condition.id, name: entry.name, summary: entry.summary, appliedAt: condition.appliedAt });
    } else {
      kept.push(condition);
    }
  }
  return { conditions: kept, removed };
}

function conditionClearsOnRest(entry: RulesCompendiumEntry, restType: SystemRestType): boolean {
  const data = recordValue(entry.data);
  if (restType === "long") return booleanValue(data.longRestClears) || booleanValue(data.shortRestClears);
  return booleanValue(data.shortRestClears);
}

export function actionItemForRoll(actor: Actor, items: Item[], rollId: string, prefixes: string[]): Item | undefined {
  // Imported identifiers can contain dashes. A shorter prefix must not spend a different stack.
  let matched: Item | undefined;
  for (const item of items) {
    if (matched && item.id.length <= matched.id.length) continue;
    if (!itemBelongsToActor(actor, item) || item.campaignId !== actor.campaignId || item.systemId !== actor.systemId) continue;
    if (prefixes.some((prefix) => rollId.startsWith(`${prefix}-${item.id}-`))) matched = item;
  }
  return matched;
}

export function titleCaseWords(value: string): string {
  return value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_]/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function normalizeImportConditions(value: unknown, lookup: (entryId: string) => RulesCompendiumEntry | undefined, warnings: string[]): string[] {
  const conditions: string[] = [];
  for (const id of normalizeImportIds(value)) {
    const entry = lookup(id);
    if (!entry || entry.type !== "condition") {
      warnings.push(`Unknown condition skipped: ${id}`);
      continue;
    }
    if (!conditions.includes(id)) conditions.push(id);
  }
  return conditions;
}

export function normalizeImportItems(value: unknown, lookup: (entryId: string) => RulesCompendiumEntry | undefined, warnings: string[], conditions: string[]): CharacterTemplateItem[] {
  const items: CharacterTemplateItem[] = [];
  for (const selection of normalizeImportSelections(value)) {
    const entry = lookup(selection.entryId);
    if (!entry) {
      warnings.push(`Unknown compendium entry skipped: ${selection.entryId}`);
      continue;
    }
    if (entry.type === "condition") {
      if (!conditions.includes(entry.id)) conditions.push(entry.id);
      continue;
    }
    items.push(selection);
  }
  return items;
}

function normalizeImportIds(value: unknown): string[] {
  return normalizeImportSelections(value).map((selection) => selection.entryId);
}

function normalizeImportSelections(value: unknown): CharacterTemplateItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item === "string" && item.trim().length > 0) return [{ entryId: item.trim() }];
    const record = recordValue(item);
    const entryId = stringValue(record.entryId) ?? stringValue(record.id);
    if (!entryId) return [];
    return [{ entryId, quantity: Math.max(1, Math.floor(numericValue(record.quantity, 1))) }];
  });
}

export function buildEncounterPlan(input: {
  systemId: string;
  partyRating: number;
  threats: EncounterThreat[];
  selections: EncounterThreatSelection[];
  difficultyBudgets?: EncounterPlan["difficultyBudgets"];
  difficultyForBudget?: (budget: number) => EncounterPlan["difficulty"];
  budgetLabel?: string;
}): EncounterPlan {
  const requested = input.selections.length > 0 ? input.selections : [{ id: input.threats[0]?.id ?? "", count: 1 }];
  const threats = requested.flatMap((selection) => {
    const threat = input.threats.find((item) => item.id === selection.id);
    if (!threat) return [];
    const count = Math.max(1, Math.floor(numericValue(selection.count, 1)));
    return [
      {
        id: threat.id,
        name: threat.name,
        role: threat.role,
        count,
        budgetEach: threat.budget,
        budgetTotal: threat.budget * count,
        challengeRating: threat.challengeRating,
        data: threat.data
      }
    ];
  });
  const threatBudget = threats.reduce((total, threat) => total + threat.budgetTotal, 0);
  const ratio = input.partyRating > 0 ? threatBudget / input.partyRating : 99;
  const difficulty = input.difficultyForBudget?.(threatBudget) ?? encounterDifficulty(ratio);
  const budgetLabel = input.budgetLabel ?? "budget";
  const budgetSummary = input.difficultyBudgets
    ? `${threatBudget}/${input.partyRating} ${budgetLabel}; easy ${input.difficultyBudgets.easy}, standard ${input.difficultyBudgets.standard}, hard ${input.difficultyBudgets.hard}`
    : `${threatBudget}/${input.partyRating} ${budgetLabel}`;
  return {
    systemId: input.systemId,
    partyRating: input.partyRating,
    threatBudget,
    difficulty,
    difficultyBudgets: input.difficultyBudgets,
    threats,
    summary: `${difficulty} encounter: ${threats.map((threat) => `${threat.count}x ${threat.name}`).join(", ") || "no threats"} (${budgetSummary})`
  };
}

function encounterDifficulty(ratio: number): EncounterPlan["difficulty"] {
  if (ratio <= 0.25) return "trivial";
  if (ratio <= 0.6) return "easy";
  if (ratio <= 1.1) return "standard";
  if (ratio <= 1.6) return "hard";
  return "deadly";
}
