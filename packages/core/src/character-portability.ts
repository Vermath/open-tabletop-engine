import { dnd5eAbilities } from "@open-tabletop/api-contracts/domain-types";
import type { CharacterImportDraft } from "@open-tabletop/api-contracts";

const fantasy = ["generic-fantasy", "dnd-5e-srd"];

export function supportsCharacterFiles(systemId?: string): boolean {
  return Boolean(systemId && (fantasy.includes(systemId) || systemId === "stellar-frontiers" || systemId === "mystic-noir"));
}

export function canTranslateCharacterFile(source: string, destination: string): boolean {
  return supportsCharacterFiles(source) && (source === destination || (fantasy.includes(source) && fantasy.includes(destination)));
}

type Fields = Record<string, unknown>;
function record(value: unknown): Fields {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
}

function string(value: unknown, limit = 96): string | undefined {
  if (typeof value !== "string") return;
  const trimmed = value.trim();
  if (trimmed && trimmed.length <= limit && !/[\u0000-\u001f\u007f]/u.test(trimmed)) return trimmed;
}

function number(value: unknown): number | undefined {
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) value = Number(value.trim());
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1_000_000 ? value : undefined;
}

function reference(value: unknown): string | undefined {
  const source = record(value);
  const candidate = string(value) ?? string(source.entryId) ?? string(record(source.data).compendiumId) ?? string(source.id);
  // A stored item's id only belongs to its campaign. Do not send it to a new table.
  if (candidate && !/^(?:campaign-item:|(?:act|itm|tok|usr|camp|ast|scn)_)/i.test(candidate)) return candidate;
}

function boundedArray(value: unknown, limit: number, label: string): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error(`${label} must be a list.`);
  if (value.length > limit) throw new Error(`Use at most ${limit} ${label.toLowerCase()} per character.`);
  return value;
}

/**
 * The browser filters untrusted files before sending a draft. The server repeats
 * the projection independently and also uses it to export stored characters.
 * Never spread user records into a portable file, even inside nested pools.
 */
export function projectCharacterDraft(input: unknown, systemId: string): {
  draft: CharacterImportDraft;
  omitted: string[];
} {
  if (!supportsCharacterFiles(systemId)) throw new Error("Choose a supported character rules system.");
  const source = record(input);
  const name = string(source.name, 120);
  if (!name) throw new Error("Enter a character name of 1 to 120 characters on a single line.");
  const raw = record(source.data);
  const omitted = new Set<string>();
  const known = new Set(["conditions", "items", "ruleset"]);
  const data: Fields = {};
  const calculated: CharacterImportDraft["calculated"] = {};

  function field(key: string, value: unknown) {
    known.add(key);
    if (value !== undefined) data[key] = value;
    else if (raw[key] !== undefined) omitted.add(key);
  }

  function numbers(path: string, value: unknown, keys: readonly string[], other: string[] = []) {
    const result: Record<string, number> = {};
    for (const [key, rawValue] of Object.entries(record(value))) {
      const n = number(rawValue);
      if (keys.includes(key) && n !== undefined) result[key] = n;
      else if (!other.includes(key)) omitted.add(path);
    }
    return result;
  }

  function scores(key: string, keys: readonly string[], value = raw[key]) {
    if (value === undefined) return;
    const result = numbers(key, value, keys);
    field(key, Object.keys(result).length ? result : undefined);
  }

  function pool(key: string) {
    const values = numbers(key, raw[key], ["current", "max"], key === "hitDice" ? ["size"] : []);
    const size = string(record(raw[key]).size);
    field(key, Object.keys(values).length || (key === "hitDice" && size)
      ? { ...values, ...(key === "hitDice" && size && /^d(4|6|8|10|12|20)$/.test(size) ? { size } : {}) }
      : undefined);
  }

  function pools(key: string) {
    if (raw[key] === undefined) return;
    const result: Fields = {};
    const entries = Object.entries(record(raw[key]));
    if (entries.length > 64) throw new Error(`Use at most 64 pools in ${key}.`);
    for (const [id, value] of entries) {
      if (!/^[a-z0-9][a-z0-9 _-]{0,47}$/i.test(id) || id in Object.prototype || (key === "spellSlots" && !/^(level)?[1-9]$/i.test(id))) {
        omitted.add(key);
        continue;
      }
      const scalar = number(value);
      const values = scalar !== undefined
        ? { current: scalar, max: scalar }
        : numbers(key, value, ["current", "max"], ["recovery"]);
      if (!Object.keys(values).length) {
        omitted.add(key);
        continue;
      }
      const recovery = string(record(value).recovery);
      result[id] = { ...values, ...(recovery === "short" || recovery === "long" ? { recovery } : {}) };
    }
    field(key, result);
  }

  function list(key: string, values = raw[key], spells = false) {
    if (values === undefined) return;
    const entries = boundedArray(values, 128, key);
    const selected = entries.flatMap((entry) => {
      const item = spells ? reference(entry) ?? string(record(entry).name) : string(entry);
      return item ? [item] : [];
    });
    if (entries.length !== selected.length) omitted.add(key);
    field(key, selected);
  }

  pools("resources");
  if (fantasy.includes(systemId)) {
    field("level", number(raw.level));
    field("class", string(raw.class));
    pool("hp");
    pool("hitDice");
    pools("spellSlots");
    list("features");
    known.add("abilities");
    const attributes = raw.attributes ?? raw.abilities;
    scores("attributes", dnd5eAbilities, attributes);
    if (raw.attributes !== undefined && raw.abilities !== undefined) omitted.add("abilities");
  } else {
    field("rank", number(raw.rank));
    if (systemId === "stellar-frontiers") {
      field("background", string(raw.background));
      pool("strain");
      scores("aptitudes", ["combat", "tech", "pilot", "science", "charm"]);
      list("milestones");
    } else {
      field("archetype", string(raw.archetype));
      pool("composure");
      scores("skills", ["investigation", "resolve", "influence", "stealth", "occult"]);
      list("breakthroughs");
    }
  }

  if (systemId === "dnd-5e-srd") {
    field("xp", number(raw.xp));
    for (const key of ["species", "background"]) field(key, string(raw[key]));
    for (const key of ["saveProficiencies", "skillProficiencies", "skillExpertise", "toolProficiencies", "toolExpertise", "feats"]) list(key);
    if (number(raw.currency) !== undefined) field("currency", number(raw.currency));
    else scores("currency", ["pp", "gp", "ep", "sp", "cp"]);
    known.add("spellcasting");
    for (const key of ["cantrips", "preparedSpells", "spellbook", "spellbookSpells"]) {
      list(key, raw[key] ?? record(raw.spellcasting)[key], true);
    }
    for (const key of ["armorClass", "proficiencyBonus", "effectiveSpeed"] as const) {
      known.add(key);
      const value = record(source.calculated)[key] ?? raw[key] ?? (key === "effectiveSpeed" ? raw.speed : undefined);
      const result = number(value);
      if (result !== undefined) calculated[key] = result;
      else if (value !== undefined) omitted.add(key);
    }
    known.add("speed");
  }

  for (const key of Object.keys(raw)) if (!known.has(key)) omitted.add(key);

  const items = boundedArray(source.items ?? raw.items, 256, "Items").flatMap((item) => {
    const entryId = reference(item);
    const row = record(item);
    const details = record(row.data);
    const quantity = number(row.quantity ?? details.quantity ?? 1);
    if (!entryId || quantity === undefined || quantity < 1 || !Number.isInteger(quantity) || quantity > 9999) {
      omitted.add("items");
      return [];
    }
    const equipped = row.equipped ?? details.equipped;
    if (row.attuned || details.attuned || row.charges || details.charges || row.uses || details.uses) omitted.add("item attunement and uses");
    return [{ entryId, quantity, ...(typeof equipped === "boolean" ? { equipped } : {}) }];
  });
  const conditions = boundedArray(source.conditions ?? raw.conditions, 64, "Conditions").flatMap((value) => {
    const id = reference(value);
    if ((number(record(value).level) ?? 0) > 1) omitted.add("condition levels");
    if (!id) omitted.add("conditions");
    return id ? [id] : [];
  });
  return { draft: { name, data, items, conditions, calculated }, omitted: [...omitted].sort() };
}
