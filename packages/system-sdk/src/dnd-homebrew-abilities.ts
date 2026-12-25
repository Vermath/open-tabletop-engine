import type { Actor, Item } from "@open-tabletop/api-contracts";
import { homebrewDamageTypes } from "@open-tabletop/api-contracts/dnd-homebrew";
import { homebrewRows, homebrewSources, type HomebrewRow } from "@open-tabletop/api-contracts/dnd-homebrew-rows";
import {
  dndMechanicKeys, dndResourcePoolMaximum, readDndMechanics, readDndPassive, readDndResourcePools, readDndTriggers,
  type DndAreaEffect, type DndFeatureTrigger, type DndMechanicReport, type DndMechanics, type DndPassive,
} from "@open-tabletop/api-contracts/dnd-mechanics";
import { calledCreatureDescriptor, readDndCalledCreature, type DndCalledCreature, type DndStatBlockReader } from "./dnd-homebrew-creatures.js";
import { DND_5E_SRD_ABILITIES } from "./dnd-standard-array.js";

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields => value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};

/** An action that a feature, trait or feat gives its owner. */
export interface DndFeatureAbility extends DndMechanics {
  timing: "action" | "bonus" | "reaction";
  range: string;
  duration?: string;
  concentration?: true;
  attackType?: "melee" | "ranged";
  saveAbility?: string;
  saveSuccess?: "half" | "none";
  /** Sets the save DC and attack bonus. Defaults to the class's own casting ability. */
  spellcastingAbility?: string;
  damageFormula?: string;
  damageType?: string;
  healingFormula?: string;
  /** Calls a creature, or turns its user into one. */
  creature?: DndCalledCreature;
}

export interface DndRowMechanics { ability?: DndFeatureAbility; passive?: DndPassive; triggers?: DndFeatureTrigger[] }

const abilityKeys = ["timing", "range", "duration", "concentration", "attackType", "saveAbility", "saveSuccess", "spellcastingAbility",
  "damageFormula", "damageType", "healingFormula", "creature", ...dndMechanicKeys];
const dice = /^(?:(?:[1-9]\d?)?d(?:4|6|8|10|12|20|100)(?:[+-]\d{1,3})?|[1-9]\d{0,2})(?:\+@spellcasting)?$/i;

/** Range text the map and the sheet both understand. */
export function dndRangeText(value: string): string {
  const text = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (/^self\b/.test(text)) return "self";
  if (/^touch\b/.test(text)) return "touch";
  const feet = /^(\d{1,5})[ -]?(?:feet|foot|ft\.?)$/.exec(text)?.[1];
  return feet ? feet + " ft" : text;
}

/** Pinned entries were checked when the DM saved them. */
const checked: DndStatBlockReader = (raw) => raw;

function ability(raw: unknown, path: string, report: DndMechanicReport, statBlock = checked): DndFeatureAbility | undefined {
  if (raw === undefined || raw === null) return;
  const source = fields(raw);
  let failed = false;
  const note: DndMechanicReport = (at, message) => { failed = true; report(at, message); };
  for (const key of Object.keys(source)) if (!abilityKeys.includes(key)) note(path + "." + key, "This field isn't part of the rules pieces. Remove it.");
  const pick = <T extends string>(key: string, values: readonly T[]): T | undefined => {
    if (source[key] === undefined || source[key] === null || source[key] === "") return;
    const found = values.find((entry) => entry === source[key]);
    if (!found) note(path + "." + key, "Choose from: " + values.join(", ") + ".");
    return found;
  };
  const formula = (key: string) => {
    const value = source[key];
    if (value === undefined || value === null || value === "") return;
    const text = typeof value === "string" ? value.replace(/\s+/g, "").toLowerCase() : "";
    if (text.length <= 40 && dice.test(text)) return text;
    note(path + "." + key, "Use dice like 2d8 or 2d8+3. Add +@spellcasting for the casting modifier.");
  };
  const timing = pick("timing", ["action", "bonus", "reaction"]);
  const range = typeof source.range === "string" ? dndRangeText(source.range) : "";
  if (!timing) note(path + ".timing", "Choose action, bonus or reaction.");
  if (!/^(?:self|touch|\d{1,5} ft)$/.test(range)) note(path + ".range", "Use Self, Touch or a distance like 60 ft.");
  const damageFormula = formula("damageFormula"), healingFormula = formula("healingFormula");
  const damageType = pick("damageType", homebrewDamageTypes);
  if (!!damageFormula !== !!damageType) note(path + ".damageFormula", "Damage needs both dice and a type.");
  if (damageFormula && healingFormula) note(path + ".healingFormula", "One ability can deal damage or heal. Use a trigger for the other.");
  const attackType = pick("attackType", ["melee", "ranged"]);
  const saveAbility = pick("saveAbility", DND_5E_SRD_ABILITIES);
  const saveSuccess = pick("saveSuccess", ["half", "none"]);
  const castingAbility = pick("spellcastingAbility", DND_5E_SRD_ABILITIES);
  if (attackType && saveAbility) note(path + ".saveAbility", "Use an attack roll or a saving throw, not both.");
  if (attackType && !damageFormula) note(path + ".damageFormula", "An attack needs damage.");
  let duration: string | undefined;
  if (typeof source.duration === "string" && source.duration.trim()) duration = source.duration.trim().toLowerCase().slice(0, 60);
  else if (source.duration !== undefined && source.duration !== null && source.duration !== "") note(path + ".duration", "Use a length like 1 minute.");
  if (source.concentration !== undefined && typeof source.concentration !== "boolean") note(path + ".concentration", "Use true or false.");
  const mechanics = readDndMechanics(source, path, note);
  if (mechanics.upcastFormula || mechanics.targetsPerSlot) note(path + ".upcastFormula", "Abilities don't use spell slots. Scale them by level instead.");
  if (mechanics.zone && !source.concentration && !duration) note(path + ".duration", "A lasting area needs a duration.");
  const creature = readDndCalledCreature(source.creature, source, path + ".creature", note, statBlock);
  if (failed || !timing) return;
  return {
    timing, range, ...(duration && { duration }), ...(source.concentration === true && { concentration: true as const }),
    ...(attackType && { attackType }), ...(saveAbility && { saveAbility }), ...(saveSuccess && { saveSuccess }),
    ...(castingAbility && { spellcastingAbility: castingAbility }), ...(damageFormula && { damageFormula }), ...(damageType && { damageType }),
    ...(healingFormula && { healingFormula }), ...(creature && { creature }), ...mechanics,
  };
}

/** The working parts of one feature, trait or benefit row. */
export function readDndRowMechanics(row: Fields, path: string, report: DndMechanicReport, statBlock?: DndStatBlockReader): DndRowMechanics {
  const action = ability(row.ability, path + ".ability", report, statBlock);
  const passive = readDndPassive(row.passive, path + ".passive", report);
  const triggers = readDndTriggers(row.triggers, path + ".triggers", report);
  return { ...(action && { ability: action }), ...(passive && { passive }), ...(triggers.length && { triggers }) };
}

function areaText({ shape, sizeFt }: DndAreaEffect): string {
  switch (shape) {
    case "sphere": return sizeFt + "-foot-radius sphere";
    case "cylinder": return sizeFt + "-foot-radius, 40-foot-high cylinder";
    case "line": return sizeFt + "-foot line, 5 feet wide";
    default: return sizeFt + "-foot " + shape;
  }
}

const title = (value: string) => value[0]!.toUpperCase() + value.slice(1);

/** Express the rules pieces in the same fields as a bundled spell, so one resolver runs both. */
export function dndCastFields(data: Fields): Fields {
  const mechanics = readDndMechanics(data, "data", () => {});
  const { areaEffect, targetCount, targetsPerSlot, conditions, repeatSave, conditionsEnded, conditionDuration, temporaryHitPoints } = mechanics;
  const controlledCreature = calledCreatureDescriptor(data);
  const time = String(data.castingTime ?? "").trim().toLowerCase();
  const action = /^(?:1 )?bonus(?: action)?$/.test(time) ? "bonus" : /^(?:1 )?reaction\b/.test(time) ? "reaction" : /^(?:1 )?action$/.test(time) ? "action" : time;
  return {
    ...(action && { action }),
    ...(typeof data.range === "string" && { range: dndRangeText(data.range) }),
    ...(areaEffect && { area: areaText(areaEffect) }),
    ...(targetsPerSlot && { upcastTargets: { base: targetCount ?? 1, perSlotAbove: targetsPerSlot } }),
    ...(temporaryHitPoints && { healing: "temporaryHitPoints" }),
    ...(conditions && {
      condition: title(conditions[0]!), ...(conditions.length > 1 && { additionalConditions: conditions.slice(1).map(title) }),
      ...(conditionDuration && { conditionDuration }), ...(repeatSave && { repeatSave: "end of each target turn" }),
    }),
    ...(controlledCreature && { controlledCreature }),
    ...(conditionsEnded && { conditionsEnded: conditionsEnded.map(title) }),
  };
}

export const homebrewAbilityId = ({ source, index }: Pick<HomebrewRow, "source" | "index">) => source.id + ":" + index;

/** Everything the character has earned that has its own action, as items for the sheet. */
export function homebrewAbilityItems(actor: Pick<Actor, "data">, castingAbility: (className?: string) => string): Array<Pick<Item, "name" | "type" | "data">> {
  return homebrewRows(actor.data).flatMap((row) => {
    const rules = ability(row.row.ability, "ability", () => {});
    if (!rules) return [];
    const { source, name } = row;
    const { timing, saveAbility, saveSuccess, attackType, spellcastingAbility, ...rest } = rules;
    const className = source.type === "class" ? source.name : source.type === "subclass" ? String(source.rules.parentClass) : undefined;
    const data: Fields = {
      ...rest, castingTime: timing, level: 0, classes: [], components: { verbal: false, somatic: false },
      description: row.row.description, summary: String(row.row.description ?? "").slice(0, 600),
      homebrewAbility: homebrewAbilityId(row), homebrewSource: source.name, ...(className && { scalingClass: className }),
      spellcastingAbility: spellcastingAbility ?? castingAbility(className),
      ...(attackType && { attackType, spellAttack: true }),
      ...(saveAbility && { save: { ability: saveAbility, ...(saveSuccess === "half" && { success: "half" }) } }),
      prepared: true, alwaysPrepared: true, customContentKind: "spell", builderSchemaVersion: "1.0.0",
    };
    return [{ type: "spell", name, data: { ...data, ...dndCastFields(data), compendiumId: homebrewAbilityId(row), compendiumProvenance: structuredClone(row.source.rules.provenance ?? undefined) } }];
  });
}

/** Class pools at the levels in `data`, with a fresh character's starting points. */
export function homebrewResourcePools(data: Fields): Record<string, { current: number; max: number; recovery: string; label: string; startsEmpty?: true }> {
  const pools: ReturnType<typeof homebrewResourcePools> = {};
  for (const source of homebrewSources(data)) {
    for (const pool of readDndResourcePools(source.rules.resources, "resources", () => {})) {
      const max = dndResourcePoolMaximum(pool, source.level, fields(data.attributes));
      if (!max) continue;
      pools[pool.key] = {
        current: pool.startsEmpty ? 0 : max, max, label: pool.name,
        recovery: pool.startsEmpty ? "none" : pool.recovery, ...(pool.startsEmpty && { startsEmpty: true }),
      };
    }
  }
  return pools;
}

export interface DndActorTrigger extends DndFeatureTrigger { id: string; name: string }

/** "When you hit…" lines from everything the character has earned. */
export function homebrewTriggers(actor: Pick<Actor, "id" | "data">): DndActorTrigger[] {
  return homebrewRows(actor.data).flatMap((row) => readDndTriggers(row.row.triggers, "triggers", () => {}).map((trigger, index) => ({
    ...trigger, id: ["feature", actor.id, homebrewAbilityId(row), index].join(":"), name: row.name,
  })));
}

/** Resistances and immunities that always apply. */
export function homebrewPassives(data: Fields): DndPassive[] {
  return homebrewRows(data).flatMap(({ row }) => (row.passive === undefined ? undefined : readDndPassive(row.passive)) ?? []);
}
