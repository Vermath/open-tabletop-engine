import { canonicalDndSpellId } from "./dnd-spells.js";
import { dnd5eAbilities, type Dnd5eAbility } from "./domain-types.js";
import { homebrewRows } from "./dnd-homebrew-rows.js";
import { readDndBoost, readDndPassive } from "./dnd-boosts.js";

/** Numbers and roll modes that an SRD spell gives its target while it lasts.
 * Only effects the sheet can apply without a ruling belong here. */
export interface DndSpellBoost {
  armorClass?: number;
  /** Barkskin: Armor Class can't be lower. */
  armorClassFloor?: number;
  /** Mage Armor: replaces 10 as the base while no armor is worn. */
  unarmoredBase?: number;
  /** A die such as "1d4" or "-1d4". */
  attackDie?: string;
  saveDie?: string;
  /** Limited to `skill`, or to every ability check. */
  checkDie?: string;
  skill?: string;
  saves?: number;
  savesBy?: Partial<Record<Dnd5eAbility, number>>;
  attackMode?: DndSpellRollMode;
  saveMode?: DndSpellAbilityMode;
  checkMode?: DndSpellAbilityMode;
  attacksAgainst?: DndSpellRollMode;
  speed?: number;
  speedMultiplier?: number;
  /** Shocking Grasp. */
  noOpportunityAttacks?: true;
  /** Chill Touch. */
  noHealing?: true;
  /** Starry Wisp: being Invisible stops helping. */
  noInvisibility?: true;
  /** A condition the effect puts on the sheet and takes away again. */
  condition?: "poisoned";
}

export type DndSpellRollMode = "advantage" | "disadvantage";
/** Death saves have no ability, so only "all" or `death` reaches them. */
export interface DndSpellAbilityMode { mode: DndSpellRollMode; abilities: "all" | readonly Dnd5eAbility[]; death?: true }

const skills = [
  "Acrobatics", "Animal Handling", "Arcana", "Athletics", "Deception", "History", "Insight", "Intimidation", "Investigation",
  "Medicine", "Nature", "Perception", "Performance", "Persuasion", "Religion", "Sleight of Hand", "Stealth", "Survival",
] as const;
const label = (value: string) => value[0]!.toUpperCase() + value.slice(1);

const boosts: Record<string, DndSpellBoost> = {
  bane: { attackDie: "-1d4", saveDie: "-1d4" },
  barkskin: { armorClassFloor: 17 },
  "beacon-of-hope": { saveMode: { mode: "advantage", abilities: ["wisdom"], death: true } },
  bless: { attackDie: "1d4", saveDie: "1d4" },
  blur: { attacksAgainst: "disadvantage" },
  "faerie-fire": { attacksAgainst: "advantage" },
  foresight: {
    attackMode: "advantage", attacksAgainst: "disadvantage",
    saveMode: { mode: "advantage", abilities: "all" }, checkMode: { mode: "advantage", abilities: "all" },
  },
  haste: { armorClass: 2, speedMultiplier: 2, saveMode: { mode: "advantage", abilities: ["dexterity"] } },
  "holy-aura": { attacksAgainst: "disadvantage", saveMode: { mode: "advantage", abilities: "all" } },
  longstrider: { speed: 10 },
  "mage-armor": { unarmoredBase: 13 },
  "shield-of-faith": { armorClass: 2 },
  slow: { armorClass: -2, speedMultiplier: 0.5, savesBy: { dexterity: -2 } },
  "warding-bond": { armorClass: 1, saves: 1 },
};

/** What a hit leaves behind. Ordinary castings never start one of these by themselves:
 * the map cast adds it to a creature the attack hit, and the tracker ends it. */
export interface DndSpellRider {
  boost: DndSpellBoost;
  /** The next turn, of the caster or of the creature hit, that ends it. */
  until: { turn: "caster" | "target"; edge: "start" | "end" };
  /** Guiding Bolt helps a single attack. */
  once?: true;
}

const riders: Record<string, DndSpellRider> = {
  "chill-touch": { boost: { noHealing: true }, until: { turn: "caster", edge: "end" } },
  "guiding-bolt": { boost: { attacksAgainst: "advantage" }, until: { turn: "caster", edge: "end" }, once: true },
  "ray-of-frost": { boost: { speed: -10 }, until: { turn: "caster", edge: "start" } },
  "ray-of-sickness": { boost: { condition: "poisoned" }, until: { turn: "caster", edge: "end" } },
  "shocking-grasp": { boost: { noOpportunityAttacks: true }, until: { turn: "target", edge: "start" } },
  "starry-wisp": { boost: { noInvisibility: true }, until: { turn: "caster", edge: "end" } },
};

/** The caster names one of these with the action, and the target gets only that boost. */
const choices: Record<string, Record<string, DndSpellBoost>> = {
  "enhance-ability": Object.fromEntries(dnd5eAbilities.filter((ability) => ability !== "constitution")
    .map((ability) => [label(ability), { checkMode: { mode: "advantage", abilities: [ability] } } satisfies DndSpellBoost])),
  enlargereduce: Object.fromEntries((["Enlarge", "Reduce"] as const).map((name) => {
    const mode = { mode: name === "Enlarge" ? "advantage" : "disadvantage", abilities: ["strength"] } as const;
    return [name, { saveMode: mode, checkMode: mode } satisfies DndSpellBoost];
  })),
  guidance: Object.fromEntries(skills.map((name) => [name, { checkDie: "1d4", skill: name.toLowerCase().replace(/ /g, "-") }])),
};

const own = <T>(record: Record<string, T>, key: unknown): T | undefined =>
  typeof key === "string" && Object.hasOwn(record, key) ? record[key] : undefined;

export function dndSpellBoostChoices(spellId: unknown): string[] {
  return Object.keys(own(choices, canonicalDndSpellId(spellId)) ?? {});
}

export function dndSpellBoost(spellId: unknown, choice?: unknown): DndSpellBoost | undefined {
  const options = own(choices, canonicalDndSpellId(spellId));
  return options ? own(options, choice) : own(boosts, spellId);
}

export function dndSpellRider(spellId: unknown): DndSpellRider | undefined {
  return own(riders, spellId);
}

export interface DndSpellEffect {
  id: string;
  spellId: string;
  name: string;
  boost: DndSpellBoost;
  concentration: boolean;
  duration?: string;
  expiresAtRound?: number;
  hitPointMaximum?: number;
  /** Always on, from a class feature or trait. It can't be ended. */
  passive?: true;
}

const text = (value: unknown) => typeof value === "string" && value ? value : undefined;
const finite = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : undefined;

/** The stored row names a spell and choice, and its numbers come from the table above.
 * Campaign content carries its own, held to the limits of the rules pieces. */
export function dndSpellEffect(value: unknown): DndSpellEffect | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const row = value as Record<string, unknown>;
  const id = text(row.id), spellId = text(row.boostSpellId);
  if (row.kind !== "spellBoost" || !id || !spellId) return;
  const added = spellId === "aid" ? finite(row.hitPointMaximum) : undefined;
  const boost = (row.customBoost !== undefined ? readDndBoost(row.customBoost) : undefined) ?? dndSpellBoost(spellId, row.effectChoice) ?? dndSpellRider(spellId)?.boost ?? (added ? {} : undefined);
  if (!boost) return;
  return {
    id, spellId, boost, name: text(row.name) ?? spellId, concentration: row.concentration === true,
    ...(text(row.duration) && { duration: text(row.duration) }),
    ...(finite(row.expiresAtRound) && { expiresAtRound: finite(row.expiresAtRound) }),
    ...(added && added > 0 && { hitPointMaximum: added }),
  };
}

/** Two castings of one spell don't add together. The latest one counts. */
export function dndSpellEffects(data: Record<string, unknown> | undefined): DndSpellEffect[] {
  const rules = data?.rulesEngine;
  const rows = rules && typeof rules === "object" && "activeEffects" in rules && Array.isArray(rules.activeEffects) ? rules.activeEffects : [];
  const effects = new Map<string, DndSpellEffect>();
  for (const row of rows) {
    const effect = dndSpellEffect(row);
    if (effect) effects.set(effect.spellId === "guidance" ? `${effect.spellId}:${effect.boost.skill}` : effect.spellId, effect);
  }
  return data ? [...effects.values(), ...passiveEffects(data)] : [];
}

function passiveEffects(data: Record<string, unknown>): DndSpellEffect[] {
  return homebrewRows(data).flatMap(({ source, index, name, row }) => {
    const boost = row.passive === undefined ? undefined : readDndPassive(row.passive)?.boost;
    const id = source.id + ":" + index;
    return boost ? [{ id, spellId: id, name, boost, concentration: false, passive: true as const }] : [];
  });
}

const signed = (value: number) => value < 0 ? String(value) : `+${value}`;
const mode = (value: DndSpellAbilityMode, kind: string) => {
  const names = value.abilities === "all" ? "all" : value.abilities.map(label).join(" and ");
  return `${label(value.mode)} on ${names} ${kind}${value.death ? " and death saves" : ""}`;
};

export function dndSpellBoostSummary({ boost, hitPointMaximum }: Pick<DndSpellEffect, "boost" | "hitPointMaximum">): string {
  const die = (value: string) => value.startsWith("-") ? value : `+${value}`;
  return [
    hitPointMaximum && `+${hitPointMaximum} maximum HP`,
    boost.armorClass && `${signed(boost.armorClass)} AC`,
    boost.armorClassFloor && `AC at least ${boost.armorClassFloor}`,
    boost.unarmoredBase && `AC ${boost.unarmoredBase} + Dexterity without armor`,
    boost.attackDie && `${die(boost.attackDie)} on attacks`,
    boost.saveDie && `${die(boost.saveDie)} on saves`,
    boost.checkDie && `${die(boost.checkDie)} on ${skills.find((name) => name.toLowerCase().replace(/ /g, "-") === boost.skill) ?? "ability"} checks`,
    boost.saves && `${signed(boost.saves)} on saves`,
    ...Object.entries(boost.savesBy ?? {}).map(([ability, amount]) => `${signed(amount)} on ${label(ability)} saves`),
    boost.attackMode && `${label(boost.attackMode)} on attacks`,
    boost.saveMode && mode(boost.saveMode, "saves"),
    boost.checkMode && mode(boost.checkMode, "checks"),
    boost.attacksAgainst && `Attacks against you have ${boost.attacksAgainst}`,
    boost.speed && `${signed(boost.speed)} ft speed`,
    boost.speedMultiplier && (boost.speedMultiplier === 2 ? "Speed doubled" : "Speed halved"),
    boost.noOpportunityAttacks && "No Opportunity Attacks",
    boost.noHealing && "Can't regain Hit Points",
    boost.noInvisibility && "No benefit from being Invisible",
    boost.condition && label(boost.condition),
  ].filter(Boolean).join(" · ");
}
