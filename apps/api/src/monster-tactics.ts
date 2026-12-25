/**
 * What a monster does on its turn. Nothing here touches the dice or the rules: it only picks a legal target, a spot
 * to stand on and an attack, and the table's ordinary commands then check and roll all of it.
 *
 * The aim is a fight worth telling: monsters press hard while the party is healthy, spread out when somebody is
 * nearly down, never strike the fallen, and give up when they are beaten.
 */
import type { MonsterPilotStyle } from "@open-tabletop/api-contracts";
import {
  type ApproachOptions, type ApproachStep, type AttackApproach, attackApproach, monsterAttackRanges, sceneGridSize, tokenCenter, weaponCover, weaponDistance, weaponRanges,
  type Actor, type Item, type Scene, type Token, type WeaponRange,
} from "@open-tabletop/core";
import { dnd5eSrdActionKind, type QuickRoll } from "@open-tabletop/system-sdk";
import { isRecord } from "./route-input.js";
import { canThreaten } from "./weapon-targeting.js";

export interface PilotCreature {
  combatantId: string;
  token: Token;
  actor: Actor;
  hp: number;
  maxHp: number;
}

export interface MonsterAttack {
  rollId: string;
  label: string;
  ranges: WeaponRange[];
  average: number;
  /** The table can't check which shape a shape-shifter is in, so it leaves the reach to whoever plays it. */
  shapeShifter?: boolean;
}

export interface MonsterBlast {
  rollId: string;
  label: string;
  average: number;
  shape: "cone" | "line" | "emanation";
  feet: number;
  save: { ability: string; dc: number };
}

/** One creature's instructions from the game master's plan for the round. */
export interface MonsterOrder {
  targetActorId?: string;
  line?: string;
}

export function hitPointsOf(actor: Actor): { hp: number; maxHp: number } {
  const hp = isRecord(actor.data.hp) ? actor.data.hp : {};
  const current = typeof hp.current === "number" ? hp.current : 0;
  return { hp: current, maxHp: Math.max(1, typeof hp.max === "number" ? hp.max : current) };
}

function sumRoll(formula: string | undefined, die: (sides: number) => number): number {
  let total = 0;
  for (const [, sign, count, sides, flat] of (formula ?? "").replace(/\s/g, "").matchAll(/([+-]?)(?:(\d*)d(\d+)|(\d+))/gi)) {
    const value = sides ? Number(count || 1) * die(Number(sides)) : Number(flat);
    total += sign === "-" ? -value : value;
  }
  return total;
}

/** "2d6+4" is worth 11. Good enough to tell a dagger from a dragon. */
export const averageRoll = (formula: string | undefined) => sumRoll(formula, (sides) => (sides + 1) / 2);
/** The most "2d6+4" can come to is 16. */
export const highestRoll = (formula: string | undefined) => sumRoll(formula, (sides) => sides);

/** "reach 5 ft.; wolf or hybrid form only": in a fight, a lycanthrope is a hybrid and can do both. */
const formOnly = /; [a-z ]+ or hybrid form only$/i;

export function monsterAttacks(items: readonly Item[], rolls: readonly QuickRoll[]): MonsterAttack[] {
  return rolls.flatMap((roll) => {
    if (!roll.id.endsWith("-attack") || dnd5eSrdActionKind(roll) !== "action") return [];
    const stem = roll.id.slice(0, -"attack".length);
    const weapon = items.find((item) => item.type !== "spell" && stem === `item-${item.id}-`);
    const monster = roll.metadata?.attackType === "monster";
    if (!monster && !weapon) return [];
    const ranges = weapon ? weaponRanges(weapon) : monsterAttackRanges(String(roll.metadata?.range).replace(formOnly, ""));
    const average = averageRoll(rolls.find((row) => row.id === stem + "damage")?.formula);
    return ranges.length && average > 0 ? [{ rollId: roll.id, label: roll.label.replace(/ Attack$/, ""), ranges, average, ...(monster && formOnly.test(String(roll.metadata?.range)) && { shapeShifter: true }) }] : [];
  });
}

export function monsterBlasts(rolls: readonly QuickRoll[]): MonsterBlast[] {
  return rolls.flatMap((roll) => {
    const { save, range } = roll.metadata ?? {};
    if (!/^monster-.+-damage$/.test(roll.id) || dnd5eSrdActionKind(roll) !== "action" || !isRecord(save) || typeof range !== "string") return [];
    const area = /^(\d+)-foot (cone|line|emanation)$/i.exec(range);
    if (!area || typeof save.ability !== "string" || typeof save.dc !== "number") return [];
    return [{
      rollId: roll.id, label: roll.label.replace(/ Damage$/, ""), average: averageRoll(roll.formula),
      shape: area[2]!.toLowerCase() as MonsterBlast["shape"], feet: Number(area[1]), save: { ability: save.ability, dc: save.dc },
    }];
  });
}

/** Everyone caught when a blast is aimed at one foe. Cones are as wide as they are long. Walls stop them all. */
export function caughtInBlast(scene: Scene, source: Token, aim: Token, blast: MonsterBlast, everyone: readonly PilotCreature[]): PilotCreature[] {
  const from = tokenCenter(source), at = tokenCenter(aim);
  const reach = Math.hypot(at.x - from.x, at.y - from.y) || 1;
  const cell = sceneGridSize(scene);
  return everyone.filter(({ token }) => {
    if (token.id === source.id || weaponDistance(scene, source, token) > blast.feet || weaponCover(scene, source, token).level === "total") return false;
    if (blast.shape === "emanation" || token.id === aim.id) return true;
    const spot = tokenCenter(token), dx = spot.x - from.x, dy = spot.y - from.y;
    const along = (dx * (at.x - from.x) + dy * (at.y - from.y)) / reach;
    const across = Math.abs(dx * (at.y - from.y) - dy * (at.x - from.x)) / reach;
    return along > 0 && across <= (blast.shape === "cone" ? along / 2 + cell * .25 : cell * .75);
  });
}

export interface Battlefield {
  scene: Scene;
  self: PilotCreature;
  allies: PilotCreature[];
  /** Standing opponents this creature could go for. The fallen are never in here. */
  foes: PilotCreature[];
  /** How many monsters already went for each character this round. */
  pressure: ReadonlyMap<string, number>;
  style: MonsterPilotStyle;
  order?: MonsterOrder;
}

/** How badly the party is doing: 0 is a fair fight, 1 is trouble, 2 is nearly over. A hard fight never eases off. */
export function partyTrouble(field: Pick<Battlefield, "self" | "allies" | "foes" | "style">, partySize: number): 0 | 1 | 2 {
  if (field.style === "tough") return 0;
  const share = (group: PilotCreature[]) => group.reduce((sum, row) => sum + Math.max(0, row.hp), 0) / Math.max(1, group.reduce((sum, row) => sum + row.maxHp, 0));
  const party = share(field.foes) * field.foes.length / Math.max(1, partySize);
  if (field.style === "fair" && share([field.self, ...field.allies]) < party * .75) return 0;
  const limit = field.style === "gentle" ? .7 : .6;
  return party < limit * .7 ? 2 : party < limit ? 1 : 0;
}

/** With the party on the ropes, some monsters circle instead of striking. They take turns at it, so it never looks like luck. */
export function hesitates(trouble: 0 | 1 | 2, round: number, place: number): boolean {
  return trouble === 2 ? (round + place) % 3 !== 0 : trouble === 1 && (round + place) % 2 === 0;
}

/** How tempting a target is, before counting the walk to it. */
export function targetAppeal(field: Battlefield, foe: PilotCreature): number {
  const { style, order, pressure, foes, allies } = field;
  const health = foe.hp / foe.maxHp;
  const crowd = pressure.get(foe.actor.id) ?? 0;
  const fairShare = Math.max(1, Math.ceil((allies.length + 1) / Math.max(1, foes.length)));
  let appeal = order?.targetActorId === foe.actor.id ? 25 : 0;
  if (style === "tough") {
    // A hard fight finishes what it starts, but still doesn't dogpile one player all night.
    appeal += (1 - health) * 20 - Math.max(0, crowd - fairShare - 1) * 15;
  } else {
    // Hitting someone who can't fight back is no fun for anybody.
    if (!canThreaten(foe.actor)) appeal -= 45;
    if (health < (style === "gentle" ? .5 : .34)) appeal -= 45;
    appeal -= Math.max(0, crowd - fairShare + 1) * (style === "gentle" ? 30 : 20);
  }
  return appeal;
}

export interface AttackChoice {
  attack: MonsterAttack;
  foe: PilotCreature;
  approach: AttackApproach;
}

/** The best attack this creature can make now, counting any walk it still has the legs for.
 * A walk that would let somebody strike first is off the table. */
export function chooseAttack(
  field: Battlefield, attacks: readonly MonsterAttack[], options: ApproachOptions, provokes: (step: ApproachStep) => boolean = (step) => step.reactions.length > 0,
): AttackChoice | undefined {
  let best: { choice: AttackChoice; score: number } | undefined;
  const strongest = Math.max(1, ...attacks.map((row) => row.average));
  for (const foe of field.foes) {
    const appeal = targetAppeal(field, foe);
    // Attacks with the same reach stand on the same spot, so measure each reach once.
    const spots = new Map<string, AttackApproach | undefined>();
    for (const attack of attacks) {
      const key = JSON.stringify(attack.ranges);
      if (!spots.has(key)) {
        const found = attackApproach(field.scene, field.self.token, foe.token, attack.ranges, options);
        spots.set(key, found?.move && provokes(found.move) ? undefined : found);
      }
      const approach = spots.get(key);
      if (!approach) continue;
      const score = appeal + attack.average / strongest * 30 - (approach.move?.route.cost ?? 0) * .15 - approach.coverBonus * 2
        - (approach.longRange || approach.crowded ? 15 : 0);
      if (!best || score > best.score) best = { choice: { attack, foe, approach }, score };
    }
  }
  return best?.choice;
}

/** Aim a breath weapon where it is worth it, never at one creature it would simply erase. */
export function chooseBlast(field: Battlefield, blasts: readonly MonsterBlast[]): { blast: MonsterBlast; caught: PilotCreature[] } | undefined {
  const { scene, self, allies, foes, style } = field;
  const standing = [...allies, ...foes];
  let best: { blast: MonsterBlast; caught: PilotCreature[]; worth: number } | undefined;
  for (const blast of blasts) for (const aim of foes) {
    const caught = caughtInBlast(scene, self.token, aim.token, blast, standing);
    if (!caught.length || caught.some((row) => allies.includes(row)) || !caught.includes(aim)) continue;
    const overkill = caught.filter((row) => blast.average >= row.hp).length;
    if (style !== "tough" && overkill > (style === "gentle" ? 0 : 1)) continue;
    const worth = caught.length * blast.average;
    if ((caught.length > 1 || foes.length === 1) && (!best || worth > best.worth)) best = { blast, caught, worth };
  }
  return best && { blast: best.blast, caught: best.caught };
}

const fearless = /\b(undead|construct|ooze|plant|elemental)\b/i;

/** Beaten monsters stop fighting. The mindless and the hard-fought battles go to the end. */
export function givesUp(field: Pick<Battlefield, "self" | "allies" | "style">, sideSize: number): "surrender" | "flee" | undefined {
  const { self, allies, style } = field;
  if (style === "tough" || sideSize < 2 || self.hp / self.maxHp > .5) return;
  if ((allies.length + 1) / sideSize > (style === "gentle" ? .5 : .34)) return;
  const monster = isRecord(self.actor.data.monster) ? self.actor.data.monster : {};
  const block = isRecord(monster.statBlock) ? monster.statBlock : {};
  if (fearless.test(String(block.creatureType ?? ""))) return;
  const attributes = isRecord(self.actor.data.attributes) ? self.actor.data.attributes : {};
  return typeof attributes.intelligence === "number" && attributes.intelligence >= 6 ? "surrender" : "flee";
}
