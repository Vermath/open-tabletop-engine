/** What the creature whose turn it is can do from where it stands, or after a few steps. */
import {
  attackApproach, monsterAttackRanges, playedByPerson, turnMovementUsed, weaponDistance, weaponRanges,
  type Actor, type AttackApproach, type Combat, type Combatant, type Item, type MovementVision, type Scene, type Token, type WeaponRange,
} from "@open-tabletop/core";
import type { ReadyAction } from "./action-bar.js";
import { actorHitPoints, type ActorSheetQuickRoll } from "./actor-sheet-data.js";
import { combatTurnCombatant } from "./combat-order.js";
import { initialMovementBudget } from "./movement-controls.js";
import { recordValue } from "./sheet-format.js";

export interface TurnSeat { userId: string; permissions: readonly string[] }
export interface Turn {
  combatant: Combatant;
  token: Token;
  actor: Actor;
  /** Who acts: this person, a player the GM can step in for, the AI, or somebody else. */
  who: "me" | "player" | "ai" | "other";
  key: string;
}

export function currentTurn(combat: Combat | undefined, scene: Scene, tokens: readonly Token[], actors: readonly Actor[], seat: TurnSeat): Turn | undefined {
  const combatant = combat?.active ? combatTurnCombatant(combat, "current") : undefined;
  const token = combatant && tokens.find((row) => row.id === combatant.tokenId && row.sceneId === scene.id);
  const actor = token && actors.find((row) => row.id === token.actorId);
  if (!combat || !combatant || !token || !actor) return;
  const manages = seat.permissions.includes("combat.manage") && seat.permissions.includes("actor.update");
  const owned = actor.ownerUserId === seat.userId || Boolean(token.ownerUserIds?.includes(seat.userId));
  const played = playedByPerson(combat, token, actor);
  const ai = Boolean(combat.monsterPilot && !combat.monsterPilot.problem) && !played;
  return {
    combatant, token, actor, key: [combat.id, combat.round, combatant.id].join(":"),
    who: ai ? "ai" : owned || (manages && !played) ? "me" : manages ? "player" : "other",
  };
}

/** Creatures this seat knows are out of the fight. Nobody needs to be told how hurt a monster is. */
export function fallen(combat: Combat | undefined, tokens: readonly Token[], actors: readonly Actor[]): Set<string> {
  const out = new Set(combat?.combatants.flatMap((row) => row.defeated && row.tokenId ? [row.tokenId] : []));
  for (const token of tokens) {
    const actor = token.actorId ? actors.find((row) => row.id === token.actorId) : undefined;
    const hp = actor && actorHitPoints(actor);
    if (hp && hp.max > 0 && hp.current <= 0) out.add(token.id);
  }
  return out;
}

export interface TurnTarget { token: Token; feet: number; foe: boolean }

/** Standing opponents by distance, then friends. */
export function turnTargets(scene: Scene, self: Token, tokens: readonly Token[], down: ReadonlySet<string>): TurnTarget[] {
  return tokens.filter((row) => row.id !== self.id && row.sceneId === scene.id && row.actorId && (row.layer ?? "player") === "player")
    .map((token) => ({ token, foe: token.disposition !== self.disposition, feet: scene.gridType === "gridless" ? 0 : weaponDistance(scene, self, token) }))
    .filter((row) => !(row.foe && down.has(row.token.id)))
    .sort((a, b) => Number(b.foe) - Number(a.foe) || Number(b.token.disposition === "hostile") - Number(a.token.disposition === "hostile") || a.feet - b.feet);
}

/** The person's marked creature, then the one they tapped, then the nearest foe. */
export function pickTarget(targets: readonly TurnTarget[], userId: string, picked?: string): TurnTarget | undefined {
  return targets.find((row) => row.token.id === picked)
    ?? targets.find((row) => row.foe && row.token.targetedByUserIds?.includes(userId))
    ?? targets.find((row) => row.foe);
}

export interface AttackReach { ranges: WeaponRange[]; /** The host measures this one itself. */ measured: boolean }

/** How far an attack reaches. A spell's distance is only a guide, since the host leaves it to the table. */
export function attackReach(actor: Actor, items: readonly Item[], roll: ActorSheetQuickRoll): AttackReach {
  if (roll.metadata?.attackType === "monster") return { ranges: monsterAttackRanges(roll.metadata.range), measured: true };
  const weapon = items.find((row) => row.actorId === actor.id && roll.id === `item-${row.id}-attack`);
  if (weapon) return { ranges: weaponRanges(weapon), measured: true };
  const spell = items.find((row) => row.actorId === actor.id && row.type === "spell" && roll.id.startsWith(`spell-${row.id}-`));
  const range = String(roll.metadata?.range ?? spell?.data.range ?? "");
  const feet = /touch|^self$/i.test(range) || (!range && roll.id.startsWith("unarmed-strike")) ? 5 : Number(/(\d+)\s*(?:ft|feet|foot)/i.exec(range)?.[1]);
  if (!(feet > 0)) return { ranges: [], measured: false };
  return { ranges: [{ mode: feet <= 5 ? "melee" : "ranged", normal: feet, maximum: feet }], measured: false };
}

export interface TurnMovementLeft {
  speed: number;
  left: number;
  dashing: boolean;
  /** Whether there is still something to pay for a Dash with. */
  canDash: boolean;
  /** The action goes on running, so it can't be an attack as well. */
  dashTookAction: boolean;
}

/** Features that Dash without an action. */
const quickDashes = ["feature-step-of-the-wind", "species-orc-adrenaline-rush"];

/** Walking further than a creature's speed is a Dash, whether or not anybody pressed the button. */
export function movementLeft(combat: Combat, scene: Scene, token: Token, actor: Actor, wantsDash: boolean): TurnMovementLeft {
  const speed = initialMovementBudget(scene, token, actor), walked = turnMovementUsed(combat, token);
  const { actionsLeft, bonusRollId } = turnSpent(actor, combat);
  const free = quickDashes.includes(bonusRollId), ran = walked > speed + .5;
  const canDash = ran || free || actionsLeft > 0, dashing = ran || (wantsDash && canDash);
  return { speed, left: Math.max(0, speed * (dashing ? 2 : 1) - walked), dashing, canDash, dashTookAction: dashing && !free && actionsLeft === 1 };
}

export interface TurnSpent { action: boolean; bonus: boolean; attacksLeft: number; actionsLeft: number; bonusRollId: string }

/** What the sheet says has been spent. The host has the last word. */
export function turnSpent(actor: Actor, combat: Combat): TurnSpent {
  const economy = recordValue(recordValue(actor.data.rulesEngine).actionEconomy);
  const bonus = recordValue(recordValue(economy.bonusActions)[combat.id]);
  const turn = recordValue(recordValue(economy.standardActions)[combat.id]);
  const bonusRollId = bonus.round === combat.round ? String(bonus.rollId ?? "") : "", spentBonus = Boolean(bonusRollId);
  if (turn.round !== combat.round || turn.actorId !== actor.id) return { action: false, bonus: spentBonus, attacksLeft: 0, actionsLeft: 1, bonusRollId };
  // Attacks left over from one action survive a second one.
  const attacksLeft = (Array.isArray(turn.uses) ? turn.uses : []).reduce((sum: number, use) => {
    const attack = recordValue(recordValue(use).attack), routine = recordValue(recordValue(use).multiattack);
    return sum + (Number(routine.remaining) > 0 ? Number(routine.remaining) : Math.max(0, (Number(attack.limit) || 0) - (Number(attack.used) || 0)));
  }, 0);
  const actionsLeft = Math.max(0, 1 + (Number(turn.actionSurgeGrants) || 0) - (Number(turn.actionsUsed) || 0));
  return { action: !actionsLeft && !attacksLeft, bonus: spentBonus, attacksLeft, actionsLeft, bonusRollId };
}

export interface TurnAttack extends AttackReach { action: ReadyAction; approach?: AttackApproach }

export function turnAttacks(input: {
  scene: Scene; token: Token; actor: Actor; target?: Token; tokens: readonly Token[]; items: readonly Item[];
  actions: readonly ReadyAction[]; rolls: readonly ActorSheetQuickRoll[]; left: number; down: ReadonlySet<string>; vision?: MovementVision;
}): TurnAttack[] {
  const { scene, token, actor, target, tokens, items, actions, rolls, left, down, vision } = input;
  // A dagger and a shortsword reach equally far, so measure once.
  const measured = new Map<string, AttackApproach | undefined>();
  return actions.flatMap((action) => {
    const roll = action.rollId.endsWith("-attack") ? rolls.find((row) => row.id === action.rollId) : undefined;
    if (!roll) return [];
    const reach = attackReach(actor, items, roll);
    const key = JSON.stringify(reach.ranges);
    if (target && reach.ranges.length && !measured.has(key)) {
      measured.set(key, attackApproach(scene, token, target, reach.ranges, { budget: left, tokens, down, ...(vision && { vision }) }));
    }
    return [{ ...reach, action, approach: measured.get(key) }];
  });
}
