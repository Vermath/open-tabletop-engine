import type { DndControlledCreatureActionHandoff } from "@open-tabletop/api-contracts";
import { homebrewLevel } from "@open-tabletop/api-contracts/dnd-homebrew-rows";
import { dndDurationRounds, type DndMechanicReport } from "@open-tabletop/api-contracts/dnd-mechanics";
import type { CompanionCaster } from "./dnd-companion-forms.js";
import { dnd5eMonsterActorData } from "./dnd-monster-variants.js";

type Fields = Record<string, unknown>;
type Form = NonNullable<DndControlledCreatureActionHandoff["forms"]>[number];
const fields = (value: unknown): Fields => value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};

/** A creature that a spell or ability calls, or the form its user takes. */
export interface DndCalledCreature {
  kind: "summon" | "companion" | "transformation";
  /** Stat blocks in the same shape as a campaign monster. A transformation has one. */
  forms: Array<{ name: string; statBlock: Fields }>;
  /** Acts on its own count. By default it shares its caller's. */
  ownInitiative?: true;
  /** What its owner spends to command it. By default nothing. */
  command?: "action" | "bonus_action";
  /** Attacks and save DCs use the caller's numbers instead of the stat block's. */
  usesCallerBonus?: true;
  /** Added for each slot level, or class level for an ability, above `above`. */
  perLevel?: { above: number; hitPoints?: number; armorClass?: number; damage?: number };
  /** Transformations only. By default the form brings its own Hit Points and gear stops working. */
  keepsHitPoints?: true;
  keepsEquipment?: true;
}

/** Checks one stat block and returns its clean version. */
export type DndStatBlockReader = (raw: Fields, path: string) => Fields;

const keys = ["kind", "forms", "ownInitiative", "command", "usesCallerBonus", "perLevel", "keepsHitPoints", "keepsEquipment"];

export function readDndCalledCreature(raw: unknown, action: Fields, path: string, report: DndMechanicReport, statBlock: DndStatBlockReader): DndCalledCreature | undefined {
  if (raw === undefined || raw === null) return;
  const source = fields(raw);
  let failed = false;
  const note: DndMechanicReport = (at, message) => { failed = true; report(at, message); };
  for (const key of Object.keys(source)) if (!keys.includes(key)) note(path + "." + key, "This field isn't part of the rules pieces. Remove it.");
  const kind = (["summon", "companion", "transformation"] as const).find((entry) => entry === source.kind);
  if (!kind) note(path + ".kind", "Choose summon, companion or transformation.");
  const flag = (key: string) => {
    if (source[key] !== undefined && source[key] !== null && typeof source[key] !== "boolean") note(path + "." + key, "Use true or false.");
    return source[key] === true;
  };
  const rows = Array.isArray(source.forms) ? source.forms : [];
  const most = kind === "transformation" ? 1 : 12;
  if (!rows.length || rows.length > most) note(path + ".forms", most === 1 ? "Give one form. Make another ability for each further form." : "Give 1 to 12 creatures to choose from.");
  const forms = rows.slice(0, most).flatMap((entry, index) => {
    const row = fields(entry), at = path + ".forms." + index;
    const name = typeof row.name === "string" ? row.name.trim().slice(0, 120) : "";
    if (!name) { note(at + ".name", "Name this creature."); return []; }
    for (const key of Object.keys(row)) if (key !== "name" && key !== "statBlock") note(at + "." + key, "This field isn't part of the rules pieces. Remove it.");
    return [{ name, statBlock: statBlock(fields(row.statBlock), at + ".statBlock") }];
  });
  if (new Set(forms.map((form) => form.name.toLowerCase())).size !== forms.length) note(path + ".forms", "Give each creature its own name.");
  const command = (["action", "bonus_action"] as const).find((entry) => entry === source.command);
  if (source.command && !command) note(path + ".command", "Choose action or bonus_action, or leave it out.");
  let perLevel: DndCalledCreature["perLevel"];
  if (source.perLevel !== undefined && source.perLevel !== null) {
    const row = fields(source.perLevel);
    const count = (key: string, low: number, high: number) => {
      const value = row[key];
      if (value === undefined || value === null) return;
      if (typeof value === "number" && Number.isInteger(value) && value >= low && value <= high) return value;
      note(path + ".perLevel." + key, "Use a whole number from " + low + " to " + high + ".");
    };
    for (const key of Object.keys(row)) if (!["above", "hitPoints", "armorClass", "damage"].includes(key)) note(path + ".perLevel." + key, "This field isn't part of the rules pieces. Remove it.");
    const above = count("above", 0, 20), hitPoints = count("hitPoints", 1, 100), armorClass = count("armorClass", 1, 3), damage = count("damage", 1, 10);
    if (above === undefined) note(path + ".perLevel.above", "Say from which level this counts.");
    else if (!hitPoints && !armorClass && !damage) note(path + ".perLevel", "Say what grows: hitPoints, armorClass or damage.");
    else perLevel = { above, ...(hitPoints && { hitPoints }), ...(armorClass && { armorClass }), ...(damage && { damage }) };
  }
  if (kind !== "transformation" && (source.keepsHitPoints || source.keepsEquipment)) note(path + ".kind", "Only a transformation keeps Hit Points or equipment.");
  if (kind === "transformation" && flag("keepsHitPoints") && perLevel?.hitPoints) note(path + ".perLevel.hitPoints", "This form keeps its user's Hit Points.");
  if (kind === "companion" && action.concentration === true) note(path + ".kind", "A companion stays until dismissed. Use summon for concentration.");
  if (["areaEffect", "damageFormula", "healingFormula", "attackType", "saveAbility", "conditions", "boost"].some((key) => action[key] !== undefined && action[key] !== null && action[key] !== "")) {
    note(path, "Calling a creature is its own ability. Move the damage, healing or effect to another one, or to the creature's actions.");
  }
  if (failed || !kind) return;
  return {
    kind, forms, ...(flag("ownInitiative") && { ownInitiative: true as const }), ...(command && { command }),
    ...(flag("usesCallerBonus") && { usesCallerBonus: true as const }), ...(perLevel && { perLevel }),
    ...(flag("keepsHitPoints") && { keepsHitPoints: true as const }), ...(flag("keepsEquipment") && { keepsEquipment: true as const }),
  };
}

const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

/** The same review that bundled summons and transformations go through. */
export function calledCreatureDescriptor(data: Fields): Fields | undefined {
  const creature = fields(data.creature) as unknown as DndCalledCreature;
  if (!creature.kind || !Array.isArray(creature.forms)) return;
  const rounds = dndDurationRounds(data.duration);
  const duration = creature.kind === "companion" ? { mode: "persistent" }
    : !rounds ? { mode: "until_dismissed" } : rounds < 10 ? { mode: "rounds", amount: rounds } : { mode: "minutes", amount: rounds / 10 };
  const form = creature.kind === "transformation";
  return {
    profile: "homebrew", kind: creature.kind === "companion" ? "persistent_companion" : creature.kind,
    duration, concentration: data.concentration === true, initiative: { mode: creature.ownInitiative ? "independent" : "shared" },
    command: { required: !!creature.command, action: creature.command ?? "none" },
    ...(form && { transformation: { hpCarryover: creature.keepsHitPoints ? "preserve" : "replace", equipmentCarryover: creature.keepsEquipment ? "preserve" : "suppress" } }),
  };
}

function plus(formula: unknown, extra: number): unknown {
  if (typeof formula !== "string" || !extra) return formula;
  const tail = /^(.*?)([+-]\d+)$/.exec(formula);
  const total = extra + Number(tail?.[2] ?? 0);
  return (tail?.[1] ?? formula) + (total ? (total > 0 ? "+" : "") + total : "");
}

/** Works out the numbers at review time, from the caller's level, slot and casting bonus. */
export function calledCreatureForms(data: Fields, source: Fields, actor: Fields, spellLevel: number | undefined, caster?: CompanionCaster): Form[] | undefined {
  const creature = fields(data.creature) as unknown as DndCalledCreature;
  if (!creature.kind || !Array.isArray(creature.forms)) return;
  const level = data.homebrewAbility ? homebrewLevel(actor, typeof data.scalingClass === "string" ? data.scalingClass : undefined) : (data.resourceCost ? undefined : spellLevel) ?? Number(data.level ?? 0);
  const { above = 0, hitPoints = 0, armorClass = 0, damage = 0 } = creature.perLevel ?? {};
  const steps = Math.max(0, level - above);
  const bonus = creature.usesCallerBonus ? caster?.(typeof data.spellcastingAbility === "string" ? data.spellcastingAbility : "intelligence") : undefined;
  const ids = new Set<string>();
  return creature.forms.map(({ name, statBlock }) => {
    // "Fire Wolf" and "Fire-Wolf" are two forms, and so are two names without any Latin letters.
    const base = slug(name) || "form";
    let id = base;
    for (let number = 2; ids.has(id); number++) id = base + "-" + number;
    ids.add(id);
    const grown: Fields = {
      ...statBlock, hitPoints: Number(statBlock.hitPoints) + hitPoints * steps, armorClass: Number(statBlock.armorClass) + armorClass * steps,
      actions: (Array.isArray(statBlock.actions) ? statBlock.actions : []).map(fields).map((action) => ({
        ...action, damageFormula: plus(action.damageFormula, damage * steps),
        ...(bonus && action.attackBonus !== undefined && { attackBonus: bonus.attackBonus }),
        ...(bonus && action.save !== undefined && { save: { ...fields(action.save), dc: bonus.saveDc } }),
      })),
    };
    const summary = String(statBlock.manualAdjudication ?? "") || (Array.isArray(statBlock.traits) ? statBlock.traits : []).map(fields).map((row) => row.name + ": " + row.description).join(" ").slice(0, 600);
    const built = dnd5eMonsterActorData({ id: "called:" + id, summary, rulesVersion: String(source.rulesVersion ?? ""), data: grown });
    const walk = Number(fields(statBlock.speed).walk);
    return {
      id, name, summary, types: [String(fields(fields(built.monster).statBlock).creatureType)],
      data: { ...source, ...built, xp: 0, ...(Number.isFinite(walk) && { speed: walk }),
        dnd5eCompanion: { kind: "homebrew", formId: id, ...(typeof data.homebrewAbility === "string" && { ability: data.homebrewAbility }) } },
    };
  });
}
