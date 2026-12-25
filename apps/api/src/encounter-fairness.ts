/** Estimates what a drafted fight costs a D&D party, from everyone's own numbers. It chooses monsters; it never touches a roll. */
import { type Actor, createTimestamped, type Item } from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID, dnd5eSrdMonsterActionRollId, dnd5eSrdMonsterActorData, dnd5eSrdMonsterRoutines, type EncounterThreat } from "@open-tabletop/system-sdk";
import { rested } from "./fight-simulation.js";
import { averageRoll, hitPointsOf } from "./monster-tactics.js";
import { isRecord } from "./route-input.js";
import { systemSheet } from "./system-catalog.js";

export interface ThreatGroup {
  threat: EncounterThreat;
  count: number;
}

interface Fighter {
  hp: number;
  armor: number;
  /** Damage of one ordinary hit. */
  blow: number;
  /** Damage in a turn when everything lands. */
  turn: number;
  hits: number;
}

const heroHits = 5;
const chance = (bonus: number, armor: number) => Math.min(0.95, Math.max(0.05, (21 + bonus - armor) / 20));
const mean = (values: number[]) => values.reduce((total, value) => total + value, 0) / Math.max(1, values.length);
const levelOf = (actor: Actor) => Math.max(1, Number(actor.data.level) || 1);

/** The number on the sheet. */
function armorOf(actor: Actor, items: Item[]): number {
  const armor = systemSheet(rested(actor), items).data.armorClass;
  return typeof armor === "number" ? armor : 10;
}

const known = new Map<string, Fighter | undefined>();

function monster(threat: EncounterThreat): Fighter | undefined {
  if (known.has(threat.id)) return known.get(threat.id);
  const data = threat.systemId === DND_5E_SRD_SYSTEM_ID ? dnd5eSrdMonsterActorData(threat.id) : undefined;
  const stat = isRecord(data?.monster) && isRecord(data.monster.statBlock) ? data.monster.statBlock : undefined;
  let fighter: Fighter | undefined;
  if (data && stat) {
    const actor = createTimestamped("act", { campaignId: "", systemId: threat.systemId, type: "monster", name: threat.name, data, permissions: {} }) satisfies Actor as Actor;
    const actions = (Array.isArray(stat.actions) ? stat.actions : []).filter(isRecord)
      .filter((action) => action.kind === "action" && typeof action.damageFormula === "string")
      .map((action) => {
        const hits = typeof action.attackBonus === "number" ? action.attackBonus : undefined;
        const id = dnd5eSrdMonsterActionRollId({ name: String(action.name), damageFormula: String(action.damageFormula), ...(hits === undefined ? {} : { attackBonus: hits }) });
        return { id, blow: averageRoll(String(action.damageFormula)), hits };
      });
    const attacks = actions.filter((action) => action.hits !== undefined).sort((left, right) => right.blow - left.blow);
    const blow = Math.max(0, ...actions.map((action) => action.blow));
    // Two claws and a sting are not three stings.
    const routines = dnd5eSrdMonsterRoutines(actor.data).map((routine) =>
      routine.reduce((total, slot) => total + Math.max(0, ...attacks.filter((attack) => slot.includes(attack.id)).map((attack) => attack.blow)), 0));
    fighter = { hp: hitPointsOf(actor).maxHp, armor: armorOf(actor, []), blow, turn: Math.max(blow, ...routines), hits: attacks[0]?.hits ?? 5 };
  }
  known.set(threat.id, fighter);
  return fighter;
}

/** What a party brings to a fight. */
export interface PartyStrength {
  size: number;
  level: number;
  armor: number;
  health: number;
  weakest: number;
}

export function partyStrength(party: readonly Actor[], items: readonly Item[] = []): PartyStrength {
  const health = party.map((actor) => hitPointsOf(actor).maxHp);
  return {
    size: party.length,
    level: mean(party.map(levelOf)),
    armor: mean(party.map((actor) => armorOf(actor, items.filter((item) => item.actorId === actor.id)))),
    health: health.reduce((total, hp) => total + hp, 0),
    // A sheet nobody has filled in yet says 1 or nothing.
    weakest: Math.min(...health.filter((hp) => hp > 1), party.length ? Infinity : 10),
  };
}

/** What one ordinary hit from this creature does. */
export function typicalBlow(threat: EncounterThreat): number {
  return monster(threat)?.blow ?? 0;
}

/**
 * The share of the party's hit points a fight should cost if everyone just trades blows: 0.5 leaves them at half.
 * Monsters fall one after another, so each one more also keeps the others standing longer. That is what makes a crowd
 * so much worse than its budget. Unknown for creatures without D&D numbers.
 */
export function expectedToll(party: PartyStrength, groups: readonly ThreatGroup[]): number | undefined {
  const foes = groups.flatMap(({ threat, count }) => {
    const foe = monster(threat);
    return foe ? Array.from({ length: count }, () => foe) : [];
  });
  if (!party.size || !foes.length) return undefined;
  const skill = heroHits + party.level / 3;
  // A second attack comes at level 5. One swing fells one creature at most, however few hit points it has.
  const swings = party.level >= 5 ? 2 : 1;
  const heroBlow = (5 + 3 * party.level) / swings;
  const lasting = foes.map((foe) => ({ rounds: Math.max(1, foe.hp / heroBlow) / (party.size * swings * chance(skill, foe.armor)), harm: foe.turn * chance(foe.hits, party.armor) }))
    .sort((left, right) => left.rounds / Math.max(0.1, left.harm) - right.rounds / Math.max(0.1, right.harm));
  let clock = 0;
  let toll = 0;
  for (const foe of lasting) {
    clock += foe.rounds;
    toll += foe.harm * clock;
  }
  return toll / party.health;
}
