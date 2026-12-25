// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
import { dnd5eAbilities, type Dnd5eAbility } from "./domain-types.js";
import { homebrewDamageTypes } from "./dnd-homebrew.js";
import type { DndSpellAbilityMode, DndSpellBoost, DndSpellRollMode } from "./dnd-spell-effects.js";

// Lasting bonuses in campaign and book content. Every open sheet reads these,
// so the larger checks for new content stay in dnd-mechanics.

export const dndMechanicConditions = [
  "blinded", "charmed", "deafened", "frightened", "grappled", "incapacitated", "invisible", "paralyzed", "petrified",
  "poisoned", "prone", "restrained", "stunned", "unconscious",
] as const;
export type DndMechanicCondition = typeof dndMechanicConditions[number];

/** Always on while its owner has the feature. */
export interface DndPassive {
  boost?: DndSpellBoost;
  resistance?: string[];
  immunity?: string[];
  conditionImmunity?: DndMechanicCondition[];
}

export type DndMechanicReport = (path: string, message: string) => void;

export const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
export const empty = (value: unknown) => value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length);
export const whole = (value: unknown, low: number, high: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= low && value <= high;
const abilityList: readonly string[] = dnd5eAbilities;

export function only(raw: Record<string, unknown>, keys: readonly string[], path: string, report: DndMechanicReport) {
  for (const key of Object.keys(raw)) if (!keys.includes(key)) report(path + "." + key, "This field isn't part of the rules pieces. Remove it.");
}

export function flag(raw: unknown, path: string, report: DndMechanicReport): true | undefined {
  if (raw === undefined || raw === null || raw === false) return;
  if (raw === true) return true;
  report(path, "Use true or false.");
}

export function number(raw: unknown, low: number, high: number, path: string, report: DndMechanicReport): number | undefined {
  if (empty(raw)) return;
  if (whole(raw, low, high)) return raw;
  report(path, "Use a whole number from " + low + " to " + high + ".");
}

export function choices<T extends string>(raw: unknown, allowed: readonly T[], path: string, report: DndMechanicReport): T[] | undefined {
  if (empty(raw)) return;
  const values = Array.isArray(raw) ? raw : undefined;
  const found = values?.map((value) => allowed.find((choice) => typeof value === "string" && choice === value.trim().toLowerCase()));
  if (found && found.every((value) => value !== undefined) && found.length <= allowed.length) return [...new Set(found as T[])];
  report(path, "Choose from: " + allowed.join(", ") + ".");
}

const dieBonus = (raw: unknown, path: string, report: DndMechanicReport): string | undefined => {
  if (empty(raw)) return;
  if (typeof raw === "string" && /^-?1d(?:4|6|8|10|12)$/i.test(raw.trim())) return raw.trim().toLowerCase();
  report(path, "Use one die like 1d4 or -1d4.");
};
const rollMode = (raw: unknown, path: string, report: DndMechanicReport): DndSpellRollMode | undefined => {
  if (empty(raw)) return;
  if (raw === "advantage" || raw === "disadvantage") return raw;
  report(path, "Choose advantage or disadvantage.");
};

function abilityMode(raw: unknown, path: string, report: DndMechanicReport): DndSpellAbilityMode | undefined {
  if (empty(raw)) return;
  if (!object(raw)) { report(path, "Choose a mode and which abilities it covers."); return; }
  only(raw, ["mode", "abilities", "death"], path, report);
  const mode = rollMode(raw.mode, path + ".mode", report);
  const abilities = raw.abilities === "all" ? "all" as const : choices(raw.abilities, dnd5eAbilities, path + ".abilities", report);
  if (!mode || !abilities) { report(path, "Choose a mode and which abilities it covers."); return; }
  return { mode, abilities, ...(flag(raw.death, path + ".death", report) && { death: true as const }) };
}

const boostKeys = [
  "armorClass", "armorClassFloor", "unarmoredBase", "attackDie", "saveDie", "checkDie", "skill", "saves", "savesBy", "attackMode",
  "saveMode", "checkMode", "attacksAgainst", "speed", "speedMultiplier", "noOpportunityAttacks", "noHealing", "noInvisibility",
];

/** Numbers a sheet applies by itself, within the range the bundled rules use. */
export function readDndBoost(raw: unknown, path = "boost", report: DndMechanicReport = () => {}): DndSpellBoost | undefined {
  if (empty(raw)) return;
  if (!object(raw)) { report(path, "Describe the bonus as named fields."); return; }
  let failed = false;
  const note: DndMechanicReport = (at, message) => { failed = true; report(at, message); };
  only(raw, boostKeys, path, note);
  const at = (key: string) => path + "." + key;
  const result: DndSpellBoost = {};
  const armorClass = number(raw.armorClass, -10, 10, at("armorClass"), note);
  const armorClassFloor = number(raw.armorClassFloor, 11, 25, at("armorClassFloor"), note);
  const unarmoredBase = number(raw.unarmoredBase, 11, 20, at("unarmoredBase"), note);
  const saves = number(raw.saves, -10, 10, at("saves"), note);
  const speed = number(raw.speed, -60, 120, at("speed"), note);
  if (armorClass) result.armorClass = armorClass;
  if (armorClassFloor) result.armorClassFloor = armorClassFloor;
  if (unarmoredBase) result.unarmoredBase = unarmoredBase;
  if (saves) result.saves = saves;
  if (speed) result.speed = speed;
  if (!empty(raw.speedMultiplier)) {
    if (raw.speedMultiplier === 2 || raw.speedMultiplier === 0.5) result.speedMultiplier = raw.speedMultiplier;
    else note(at("speedMultiplier"), "Speed can double (2) or halve (0.5).");
  }
  for (const key of ["attackDie", "saveDie", "checkDie"] as const) {
    const die = dieBonus(raw[key], at(key), note);
    if (die) result[key] = die;
  }
  if (!empty(raw.skill)) {
    const skill = typeof raw.skill === "string" ? raw.skill.trim().toLowerCase().replace(/ /g, "-") : "";
    if (!/^[a-z][a-z-]{2,29}$/.test(skill) || !result.checkDie) note(at("skill"), "Name one skill together with checkDie.");
    else result.skill = skill;
  }
  if (!empty(raw.savesBy)) {
    const rows = object(raw.savesBy) ? Object.entries(raw.savesBy) : [];
    if (!rows.length || rows.some(([key, value]) => !abilityList.includes(key) || !whole(value, -10, 10) || !value)) {
      note(at("savesBy"), "Give an ability and a bonus from -10 to 10.");
    } else result.savesBy = Object.fromEntries(rows) as Partial<Record<Dnd5eAbility, number>>;
  }
  const attackMode = rollMode(raw.attackMode, at("attackMode"), note);
  const attacksAgainst = rollMode(raw.attacksAgainst, at("attacksAgainst"), note);
  const saveMode = abilityMode(raw.saveMode, at("saveMode"), note);
  const checkMode = abilityMode(raw.checkMode, at("checkMode"), note);
  if (attackMode) result.attackMode = attackMode;
  if (attacksAgainst) result.attacksAgainst = attacksAgainst;
  if (saveMode) result.saveMode = saveMode;
  if (checkMode) result.checkMode = checkMode;
  for (const key of ["noOpportunityAttacks", "noHealing", "noInvisibility"] as const) {
    if (flag(raw[key], at(key), note)) result[key] = true;
  }
  if (!failed && !Object.keys(result).length) note(path, "Add at least one bonus or penalty.");
  return failed ? undefined : result;
}

export function readDndPassive(raw: unknown, path = "passive", report: DndMechanicReport = () => {}): DndPassive | undefined {
  if (empty(raw)) return;
  if (!object(raw)) { report(path, "Describe the lasting bonus as named fields."); return; }
  only(raw, ["boost", "resistance", "immunity", "conditionImmunity"], path, report);
  const boost = readDndBoost(raw.boost, path + ".boost", report);
  const resistance = choices(raw.resistance, homebrewDamageTypes, path + ".resistance", report);
  const immunity = choices(raw.immunity, homebrewDamageTypes, path + ".immunity", report);
  const conditionImmunity = choices(raw.conditionImmunity, dndMechanicConditions, path + ".conditionImmunity", report);
  if (!boost && !resistance && !immunity && !conditionImmunity) { report(path, "Add at least one bonus, resistance or immunity."); return; }
  return { ...(boost && { boost }), ...(resistance && { resistance }), ...(immunity && { immunity }), ...(conditionImmunity && { conditionImmunity }) };
}
