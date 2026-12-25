import type { Combat } from "@open-tabletop/api-contracts";
import { DND_5E_SRD_MONSTER_STAT_BLOCKS, type Dnd5eSrdMonsterAction } from "./dnd-monster-stat-blocks.js";
import { draconicSpiritRoutine, monsterRoutine, type AttackRoutine, type AttackSlot } from "./dnd-multiattack-profiles.js";

type Data = Record<string, unknown>;
type Turn = Pick<Combat, "id" | "round">;
const record = (raw: unknown): Data => raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Data : {};

export interface MultiattackProgress {
  /** The stat block and committed choices are the authority. Recompute
   * remaining choices each time, including after a reload or Hasten. */
  source: string;
  picks: string[];
  next: string[];
  remaining: number;
}

export interface ResolvedMultiattack {
  source: string;
  summary: string;
  routines: readonly AttackRoutine[];
  spell?: string;
}

// Only these uses can affect multiple targets as one choice. Every attack
// requires a new roll and review, even against the same target.
const groups = new Set([
  "monster-fire-breath-damage", "monster-unsettling-visage-effect", "monster-blinding-spittle-effect",
  "monster-holy-burst-damage", "monster-weakening-breath-effect", "monster-sleep-breath-effect",
  "monster-slowing-breath-effect", "monster-paralyzing-breath-effect", "monster-repulsion-breath-effect",
  "monster-reel-effect", "monster-fling-damage", "monster-breath-weapon-damage",
]);

/** The quick roll that starts a stat block action. */
export function dnd5eSrdMonsterActionRollId(action: Pick<Dnd5eSrdMonsterAction, "name" | "attackBonus" | "damageFormula">) {
  const type = action.attackBonus !== undefined ? "attack" : action.damageFormula ? "damage" : "effect";
  return "monster-" + action.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") + "-" + type;
}

export function multiattackGroupUse(profile: ResolvedMultiattack, rollId: string) {
  return groups.has(rollId) || (profile.source === "sphinx-of-valor" && rollId === "monster-roar-damage");
}

const spellRoll = "monster-multiattack-spellcasting-effect";

/** Restrict a spell replacement to the named use in the stat block. A generic
 * Spellcasting action cannot stand in for it. Effects require adjudication. */
export function multiattackSpellAction(data: Data): Dnd5eSrdMonsterAction | undefined {
  const id = record(data.monster).threatId;
  if (typeof id !== "string" || !monsterRoutine(id)?.spell) return;
  const spell = resolveMultiattack(data)?.spell;
  if (!spell) return;
  const summary = "Use " + spell + " in Multiattack. Check casting limits and resolve the spell separately.";
  return { name: "Multiattack Spellcasting", kind: "action", effects: [summary], summary, summaryMetadata: true };
}

/** SRD combatants and reviewed Draconic Spirits only. Never derive rules
 * from prose, the name of a creature, or a player-supplied sequence. */
export function resolveMultiattack(data: Data, combat?: Turn): ResolvedMultiattack | undefined {
  if (!data.monster || data.familiarCannotAttack === true) return;
  const monster = record(data.monster);
  const stat = record(monster.statBlock);
  if (monster.variant || !Array.isArray(stat.actions)) return;
  const source = monster.threatId;
  const companion = record(data.dnd5eCompanion);
  if (companion.kind === "dragon" && monster.role === "dragon") {
    const level = companion.spellLevel;
    if (typeof level !== "number" || !Number.isInteger(level) || level < 5 || level > 9 ||
        stat.hitPoints !== level * 10 || !stat.actions.some((raw) => record(raw).name === "Rend" && record(raw).damageFormula === "1d6+" + (4 + level)) ||
        !stat.actions.some((raw) => record(raw).name === "Breath Weapon" && record(raw).damageFormula === "2d6")) return;
    return {
      source: "draconic-spirit-" + level,
      summary: "Make " + Math.floor(level / 2) + " Rend attacks and use Breath Weapon once.",
      routines: draconicSpiritRoutine(level).routines.map((routine) =>
        routine.map(([name]) => [name === "Rend" ? "monster-rend-attack" : "monster-breath-weapon-damage"])),
    };
  }
  if (typeof source !== "string" || !Object.hasOwn(DND_5E_SRD_MONSTER_STAT_BLOCKS, source)) return;
  const bonus = source === "clay-golem" && combat && record(record(record(record(data.rulesEngine).actionEconomy).bonusActions)[combat.id]);
  const plan = monsterRoutine(source, !!(bonus && bonus.round === combat?.round && bonus.rollId === "monster-hasten-effect"));
  if (!plan) return;
  const canonical = DND_5E_SRD_MONSTER_STAT_BLOCKS[source]!;
  const summary = canonical.actions.find((action) => action.name === "Multiattack")?.summary;
  if (stat.source !== canonical.source || !summary) return;
  const owned = new Map(stat.actions.map((raw) => [record(raw).name, record(raw)]));
  if (owned.size !== stat.actions.length || owned.get("Multiattack")?.kind !== "action") return;
  const ids = new Map<string, string>();
  for (const name of new Set(plan.routines.flat(2))) {
    const action = canonical.actions.find((row) => row.name === name);
    const actual = owned.get(name);
    if (!action || !actual || action.kind !== "action" || actual.kind !== action.kind ||
        actual.attackBonus !== action.attackBonus || actual.damageFormula !== action.damageFormula ||
        actual.damageType !== action.damageType || actual.recharge !== action.recharge ||
        actual.condition !== action.condition || actual.range !== action.range ||
        record(actual.save).ability !== action.save?.ability || record(actual.save).dc !== action.save?.dc ||
        record(actual.save).success !== action.save?.success) return;
    ids.set(name, name === "Spellcasting" && plan.spell ? spellRoll : dnd5eSrdMonsterActionRollId(action));
  }
  return {
    source, summary, ...(plan.spell ? { spell: plan.spell } : {}),
    routines: plan.routines.map((routine) => routine.map((slot) => slot.map((name) => ids.get(name)!))),
  };
}

/** Every complete Multiattack a monster may choose from. Each slot lists the quick rolls that may fill it. */
export function dnd5eSrdMonsterRoutines(data: Data): readonly AttackRoutine[] {
  const monster = record(data.monster);
  // A Hydra bites once per head. The count changes in play, so its Multiattack isn't guided, but it starts with five.
  if (monster.threatId === "hydra" && !monster.variant) return [Array<AttackSlot>(5).fill(["monster-bite-attack"])];
  return resolveMultiattack(data)?.routines ?? [];
}

/** Try every matching slot. Taking a Rend first must leave both the plain
 * and replacement slots possible. No routine has more than five slots. */
export function multiattackProgress(profile: ResolvedMultiattack, picks: string[]): MultiattackProgress | undefined {
  const next = new Set<string>();
  let remaining = -1;
  function match(routine: AttackRoutine, step: number) {
    if (step === picks.length) {
      remaining = Math.max(remaining, routine.length);
      for (const choice of routine.flat()) next.add(choice);
      return;
    }
    for (const [index, slot] of routine.entries()) {
      if (slot.includes(picks[step]!)) match(routine.filter((_, i) => i !== index), step + 1);
    }
  }
  for (const routine of profile.routines) match(routine, 0);
  if (remaining < 0) return;
  return { source: profile.source, picks, next: [...next], remaining };
}

export function restoreMultiattack(
  data: Data, combat: Turn, initialRollId: string, raw: unknown,
): MultiattackProgress | undefined {
  const { source, picks } = record(raw);
  if (typeof source !== "string" || !Array.isArray(picks) || picks.length > 5 ||
      picks[0] !== initialRollId || !picks.every((id): id is string => typeof id === "string")) return;
  const profile = resolveMultiattack(data, combat);
  return profile?.source === source ? multiattackProgress(profile, picks) : undefined;
}

export function monsterMultiattackSheet(data: Data) {
  const profile = resolveMultiattack(data);
  if (!profile) return;
  const initial = multiattackProgress(profile, [])!;
  return { ...initial, summary: profile.summary, ...(profile.spell ? { spell: profile.spell } : {}) };
}
