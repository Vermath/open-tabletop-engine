// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
import { dnd5eAbilities, type Dnd5eAbility } from "./domain-types.js";
import { homebrewDamageTypes } from "./dnd-homebrew.js";
import type { DndSpellBoost } from "./dnd-spell-effects.js";
import {
  choices, dndMechanicConditions, empty, flag, number, object, only, readDndBoost, whole,
  type DndMechanicCondition, type DndMechanicReport,
} from "./dnd-boosts.js";
import { dndDurationRounds } from "./dnd-spells.js";
import { dndTableRuleProblem } from "./table-rules.js";
import { gameRuleEvents, ruleProgramProblem, type GameRuleEvent, type RuleProgram } from "./rule-program.js";

// The rules pieces that campaign and book content can use. Everything is plain
// data with fixed limits: no scripts, paths, links or bindings into a sheet.
// Anything these pieces can't express stays readable text for the table.

export { dndDurationRounds };
export { dndMechanicConditions, readDndBoost, readDndPassive, type DndMechanicCondition, type DndMechanicReport, type DndPassive } from "./dnd-boosts.js";

export const dndAreaShapes = ["sphere", "cylinder", "cone", "line", "cube", "emanation"] as const;
export interface DndAreaEffect {
  shape: typeof dndAreaShapes[number];
  /** Radius, length or side. */
  sizeFt: number;
}

export const dndZoneTriggers = ["entry", "start", "end"] as const;
/** What an area keeps doing for its duration. */
export interface DndZoneEffect {
  triggers: Array<typeof dndZoneTriggers[number]>;
  difficultTerrain?: true;
  followsCaster?: true;
  /** Casting it does nothing yet. Creatures are reached later, on a turn. */
  waits?: true;
}

export interface DndResourceAmount { resource: string; amount: number }
export interface DndLevelStep { level: number; formula: string }

/** Extra behavior shared by spells and class abilities. */
export interface DndMechanics {
  areaEffect?: DndAreaEffect;
  /** Who an area reaches. Everyone, unless it says otherwise. */
  affects?: "allies" | "enemies";
  targetCount?: number;
  /** Further targets for each slot level above the spell's own. */
  targetsPerSlot?: number;
  /** Added for each slot level above the spell's own. */
  upcastFormula?: string;
  /** Replaces the dice from this character level (cantrips) or class level (abilities). */
  levelScaling?: DndLevelStep[];
  secondaryDamageFormula?: string;
  secondaryDamageType?: string;
  /** The healing dice grant temporary Hit Points instead. */
  temporaryHitPoints?: true;
  conditions?: DndMechanicCondition[];
  conditionDuration?: string;
  /** The target repeats its save at the end of each of its turns. */
  repeatSave?: true;
  conditionsEnded?: DndMechanicCondition[];
  boost?: DndSpellBoost;
  resistance?: string[];
  immunity?: string[];
  vulnerability?: string[];
  zone?: DndZoneEffect;
  /** Paid when used, instead of a spell slot. */
  resourceCost?: DndResourceAmount;
  /** Gained when used. */
  resourceGain?: DndResourceAmount;
}
export const dndMechanicKeys = [
  "areaEffect", "affects", "targetCount", "targetsPerSlot", "upcastFormula", "levelScaling", "secondaryDamageFormula", "secondaryDamageType",
  "temporaryHitPoints", "conditions", "conditionDuration", "repeatSave", "conditionsEnded", "boost", "resistance", "immunity",
  "vulnerability", "zone", "resourceCost", "resourceGain",
] as const satisfies ReadonlyArray<keyof DndMechanics>;

/** A pool such as Rage, Mana or Holy Power that a class, subclass, species or feat owns. */
export interface DndResourcePool {
  key: string;
  name: string;
  /** Points from each class level on. Species and feats count character levels. */
  maximum: Array<{ level: number; max: number }>;
  /** Adds this ability modifier, for a total of at least one. */
  ability?: Dnd5eAbility;
  recovery: "short" | "long" | "none";
  /** Rage and combo points build up from nothing. */
  startsEmpty?: true;
}

/** "When I do this, do that." The owner is always the program's source. */
export interface DndFeatureTrigger {
  event: GameRuleEvent;
  /** It happened to the owner instead. The program's target is whoever caused it. */
  received?: true;
  program: RuleProgram;
}

const dice = /^(?:[1-9]\d?)?d(?:4|6|8|10|12|20|100)(?:[+-]\d{1,3})?(?:\+@spellcasting)?$/i;
export const dndResourceKeyPattern = /^[a-z][a-zA-Z0-9]{0,39}$/;
const reservedKeys = new Set(["constructor", "prototype"]);

export function dndResourceKey(name: string): string {
  const words = name.normalize("NFKD").replace(/[^a-zA-Z0-9 ]+/g, "").trim().split(/\s+/);
  return words.map((word, index) => index ? word[0]!.toUpperCase() + word.slice(1).toLowerCase() : word.toLowerCase()).join("").slice(0, 40);
}

function formula(raw: unknown, path: string, report: DndMechanicReport): string | undefined {
  if (empty(raw)) return;
  const text = typeof raw === "string" ? raw.replace(/\s+/g, "") : "";
  if (text.length <= 40 && (dice.test(text) || /^[1-9]\d{0,2}(?:\+@spellcasting)?$/.test(text))) return text.toLowerCase();
  report(path, "Use dice like 2d8 or 2d8+3. Add +@spellcasting for the casting modifier.");
}

function damageType(raw: unknown, path: string, report: DndMechanicReport): string | undefined {
  if (empty(raw)) return;
  return choices([raw], homebrewDamageTypes, path, report)?.[0];
}

function duration(raw: unknown, path: string, report: DndMechanicReport): string | undefined {
  if (empty(raw)) return;
  const text = typeof raw === "string" ? raw.trim() : "";
  if (/^(?:up to )?[1-9]\d{0,3} (?:round|minute|hour|day)s?$/i.test(text)) return text.toLowerCase();
  report(path, "Use a length like 1 round, 1 minute or 8 hours.");
}

function area(raw: unknown, path: string, report: DndMechanicReport): DndAreaEffect | undefined {
  if (empty(raw)) return;
  const shape = object(raw) ? dndAreaShapes.find((entry) => entry === raw.shape) : undefined;
  if (!object(raw) || !shape || !whole(raw.sizeFt, 5, 500) || raw.sizeFt % 5) {
    report(path, "Choose " + dndAreaShapes.join(", ") + " and a sizeFt from 5 to 500 in steps of 5.");
    return;
  }
  only(raw, ["shape", "sizeFt"], path, report);
  return { shape, sizeFt: raw.sizeFt };
}

function amount(raw: unknown, path: string, report: DndMechanicReport): DndResourceAmount | undefined {
  if (empty(raw)) return;
  if (!object(raw) || typeof raw.resource !== "string" || !dndResourceKeyPattern.test(raw.resource) ||
      reservedKeys.has(raw.resource) || !whole(raw.amount, 1, 999)) {
    report(path, "Name a resource key like holyPower and an amount from 1 to 999.");
    return;
  }
  only(raw, ["resource", "amount"], path, report);
  return { resource: raw.resource, amount: raw.amount };
}

function scaling(raw: unknown, path: string, report: DndMechanicReport): DndLevelStep[] | undefined {
  if (empty(raw)) return;
  if (!Array.isArray(raw) || raw.length > 19) { report(path, "List up to 19 level steps."); return; }
  const rows = raw.flatMap((step, index) => {
    const at = path + "." + index;
    if (!object(step)) { report(at, "Give a level and dice."); return []; }
    only(step, ["level", "formula"], at, report);
    const level = number(step.level, 2, 20, at + ".level", report);
    const value = formula(step.formula, at + ".formula", report);
    if (!level || !value) { report(at, "Give a level from 2 to 20 and its dice."); return []; }
    return [{ level, formula: value }];
  });
  if (new Set(rows.map((row) => row.level)).size !== rows.length) report(path, "Use each level once.");
  return rows.sort((a, b) => a.level - b.level);
}

/** Read every shared field that is present. Problems name the exact field, so a
 * person or an importing model can repair one value without guessing. */
export function readDndMechanics(raw: Record<string, unknown>, path: string, report: DndMechanicReport): DndMechanics {
  const at = (key: keyof DndMechanics) => path + "." + key;
  const result: DndMechanics = {};
  const set = <K extends keyof DndMechanics>(key: K, value: DndMechanics[K] | undefined) => { if (value !== undefined) result[key] = value; };
  set("areaEffect", area(raw.areaEffect, at("areaEffect"), report));
  if (!empty(raw.affects)) {
    if (raw.affects !== "allies" && raw.affects !== "enemies") report(at("affects"), "Choose allies or enemies, or leave it out for everyone.");
    else {
      set("affects", raw.affects);
      if (!result.areaEffect) report(at("affects"), "Choose who is affected together with an areaEffect.");
    }
  }
  set("targetCount", number(raw.targetCount, 1, 20, at("targetCount"), report));
  set("targetsPerSlot", number(raw.targetsPerSlot, 1, 10, at("targetsPerSlot"), report));
  set("upcastFormula", formula(raw.upcastFormula, at("upcastFormula"), report));
  set("levelScaling", scaling(raw.levelScaling, at("levelScaling"), report));
  set("secondaryDamageFormula", formula(raw.secondaryDamageFormula, at("secondaryDamageFormula"), report));
  set("secondaryDamageType", damageType(raw.secondaryDamageType, at("secondaryDamageType"), report));
  if (!!result.secondaryDamageFormula !== !!result.secondaryDamageType) {
    report(at("secondaryDamageFormula"), "Give the second damage both dice and a type.");
  }
  if (result.secondaryDamageType && result.secondaryDamageType === String(raw.damageType ?? "").toLowerCase()) {
    report(at("secondaryDamageType"), "Add dice of the same type to damageFormula instead.");
  }
  set("temporaryHitPoints", flag(raw.temporaryHitPoints, at("temporaryHitPoints"), report));
  set("conditions", choices(raw.conditions, dndMechanicConditions, at("conditions"), report));
  set("conditionDuration", duration(raw.conditionDuration, at("conditionDuration"), report));
  set("repeatSave", flag(raw.repeatSave, at("repeatSave"), report));
  set("conditionsEnded", choices(raw.conditionsEnded, dndMechanicConditions, at("conditionsEnded"), report));
  set("boost", readDndBoost(raw.boost, at("boost"), report));
  for (const key of ["resistance", "immunity", "vulnerability"] as const) set(key, choices(raw[key], homebrewDamageTypes, at(key), report));
  if (!empty(raw.zone)) {
    if (!object(raw.zone)) report(at("zone"), "Say when the area acts.");
    else {
      only(raw.zone, ["triggers", "difficultTerrain", "followsCaster", "waits"], at("zone"), report);
      const zone: DndZoneEffect = { triggers: choices(raw.zone.triggers, dndZoneTriggers, at("zone") + ".triggers", report) ?? [] };
      for (const key of ["difficultTerrain", "followsCaster", "waits"] as const) {
        if (flag(raw.zone[key], at("zone") + "." + key, report)) zone[key] = true;
      }
      if (!zone.triggers.length && !zone.difficultTerrain) report(at("zone"), "Choose entry, start or end, or make it difficult terrain.");
      if (!result.areaEffect) report(at("zone"), "A lasting area needs an areaEffect.");
      if (result.areaEffect && ["cone", "line"].includes(result.areaEffect.shape)) report(at("zone"), "Only a sphere, cylinder, cube or emanation can stay on the map.");
      if (result.areaEffect?.shape === "cube" && /^self\b/i.test(String(raw.range ?? ""))) report(at("zone"), "A lasting cube needs a range, not Self.");
      if (!dndDurationRounds(raw.duration)) report(at("zone"), "A lasting area needs a duration like 1 minute.");
      if (!empty(raw.healingFormula)) report(at("zone"), "A lasting area can't heal by itself. Describe that part in the text.");
      if (result.secondaryDamageFormula) report(at("zone"), "Use one damage type for a lasting area.");
      if (!empty(raw.attackType)) report(at("zone"), "A lasting area uses a saving throw or none, not an attack.");
      if (zone.waits && !zone.triggers.length) report(at("zone") + ".waits", "Say when it acts later: entry, start or end.");
      if (zone.followsCaster && result.areaEffect?.shape !== "emanation") report(at("zone"), "Only an emanation follows its caster.");
      result.zone = zone;
    }
  }
  set("resourceCost", amount(raw.resourceCost, at("resourceCost"), report));
  set("resourceGain", amount(raw.resourceGain, at("resourceGain"), report));
  if (result.repeatSave && !result.conditions) report(at("repeatSave"), "A repeated save ends a condition. Name one.");
  return result;
}

export function readDndResourcePools(raw: unknown, path: string, report: DndMechanicReport): DndResourcePool[] {
  if (empty(raw)) return [];
  if (!Array.isArray(raw) || raw.length > 12) { report(path, "List up to 12 resource pools."); return []; }
  const pools = raw.flatMap((entry, index): DndResourcePool[] => {
    const at = path + "." + index;
    if (!object(entry)) { report(at, "Describe the pool as named fields."); return []; }
    only(entry, ["key", "name", "maximum", "ability", "recovery", "startsEmpty"], at, report);
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    if (!name || name.length > 60) { report(at + ".name", "Name the pool in up to 60 characters."); return []; }
    const key = typeof entry.key === "string" && entry.key ? entry.key : dndResourceKey(name);
    if (!dndResourceKeyPattern.test(key) || reservedKeys.has(key)) { report(at + ".key", "Use a key like holyPower."); return []; }
    const recovery = entry.recovery;
    if (recovery !== "short" && recovery !== "long" && recovery !== "none") { report(at + ".recovery", "Choose short, long or none."); return []; }
    const steps = Array.isArray(entry.maximum) ? entry.maximum : [];
    const maximum = steps.flatMap((step) => object(step) && whole(step.level, 1, 20) && whole(step.max, 0, 999) ? [{ level: step.level, max: step.max }] : []);
    if (!maximum.length || maximum.length !== steps.length || steps.length > 20 || new Set(maximum.map((step) => step.level)).size !== maximum.length) {
      report(at + ".maximum", "List each level from 1 to 20 at which the maximum changes, like {\"level\":1,\"max\":5}.");
      return [];
    }
    const ability = empty(entry.ability) ? undefined : choices([entry.ability], dnd5eAbilities, at + ".ability", report)?.[0];
    return [{
      key, name, maximum: maximum.sort((a, b) => a.level - b.level), recovery, ...(ability && { ability }),
      ...(flag(entry.startsEmpty, at + ".startsEmpty", report) && { startsEmpty: true as const }),
    }];
  });
  if (new Set(pools.map((pool) => pool.key)).size !== pools.length) report(path, "Use each resource key once.");
  return pools;
}

export function dndResourcePoolMaximum(pool: DndResourcePool, level: number, scores: Record<string, unknown> = {}): number {
  const base = pool.maximum.reduce((max, step) => step.level <= level ? step.max : max, 0);
  if (!pool.ability || pool.maximum[0]!.level > level) return base;
  const score = scores[pool.ability];
  return Math.max(1, base + Math.floor(((typeof score === "number" ? score : 10) - 10) / 2));
}

export function readDndTriggers(raw: unknown, path: string, report: DndMechanicReport): DndFeatureTrigger[] {
  if (empty(raw)) return [];
  if (!Array.isArray(raw) || raw.length > 4) { report(path, "Use up to four triggers on one feature."); return []; }
  return raw.flatMap((entry, index): DndFeatureTrigger[] => {
    const at = path + "." + index;
    if (!object(entry)) { report(at, "Choose an event and what it does."); return []; }
    only(entry, ["event", "received", "program"], at, report);
    const event = gameRuleEvents.find((name) => name === entry.event);
    if (!event) { report(at + ".event", "Choose from: " + gameRuleEvents.join(", ") + "."); return []; }
    const problem = ruleProgramProblem(entry.program);
    if (problem) { report(at + ".program", problem); return []; }
    const program = structuredClone(entry.program) as RuleProgram;
    const received = flag(entry.received, at + ".received", report);
    if (received && ["turnStart", "turnEnd", "shortRest", "longRest", "actionUsed"].includes(event)) {
      report(at + ".received", "Only hits, damage, healing and spells can be received.");
      return [];
    }
    const unknown = dndTableRuleProblem(program);
    if (unknown) { report(at + ".program", unknown); return []; }
    // Nobody is asked first, so a trigger can't spend anything.
    if (program.cost) { report(at + ".program.cost", "Triggers happen by themselves. Make a choice with a cost an ability instead."); return []; }
    // Book content can't know anybody's character, map or area.
    if (program.target === "actor" || program.predicates.some((test) => test.kind === "area")) {
      report(at + ".program", "Affect the owner or the targets of the action, and leave map areas out.");
      return [];
    }
    return [{ event, ...(received && { received }), program }];
  });
}
