import type { Actor, Combat, Token, VisionPoint } from "./types.js";

type TurnToken = Pick<Token, "id" | "x" | "y" | "metadata">;
type Turn = Pick<Combat, "id" | "round" | "turnIndex" | "combatants" | "active">;

interface TurnMovement {
  /** A creature's own turn. Initiative positions can change, so use its row. */
  turn: string;
  feet: number;
  /** How far each of the latest steps was, newest last, so an undo can give one back. Never
   * where it began: anyone who sees the piece can read this. */
  steps?: number[];
}

export const TURN_MOVEMENT_KEY = "turnMovement";

function turnKey(combat: Turn | undefined, tokenId: string) {
  const current = combat?.active ? combat.combatants[combat.turnIndex] : undefined;
  return combat && current?.tokenId === tokenId ? combat.id + ":" + combat.round + ":" + current.id : undefined;
}

function recorded(token: TurnToken, turn: string): TurnMovement | undefined {
  const saved = token.metadata?.[TURN_MOVEMENT_KEY] as Partial<TurnMovement> | undefined;
  return saved && saved.turn === turn && typeof saved.feet === "number" && saved.feet >= 0 ? saved as TurnMovement : undefined;
}

/** Whether someone at the table plays this creature. A GM owns the monsters they
 * make, so the GM who handed the fight over doesn't count, except for creatures they summoned to control. */
export function playedByPerson(combat: Pick<Combat, "monsterPilot">, token: Pick<Token, "ownerUserIds" | "metadata">, actor: Pick<Actor, "type">): boolean {
  if (actor.type === "character") return true;
  const own = token.metadata?.dnd5eControlledCreatureId ? undefined : combat.monsterPilot?.userId;
  return Boolean(token.ownerUserIds?.some((id) => id !== own));
}

/** Feet this creature has walked since its turn began. Nothing is counted
 * outside its own turn, when a move is the GM placing a piece. */
export function turnMovementUsed(combat: Turn | undefined, token: TurnToken): number {
  const turn = turnKey(combat, token.id);
  return turn ? recorded(token, turn)?.feet ?? 0 : 0;
}

/** The metadata to save beside a move, or undefined when it isn't their turn.
 * Walking back costs as much as walking out. Only an actual Undo gives distance back. */
export function recordTurnMovement(combat: Turn | undefined, token: TurnToken, to: VisionPoint, feet: number, undo = false): Record<string, unknown> | undefined {
  const turn = turnKey(combat, token.id);
  if (!turn || (token.x === to.x && token.y === to.y)) return;
  const before = recorded(token, turn);
  const steps = Array.isArray(before?.steps) ? before.steps : [];
  const last = steps.at(-1);
  const walked = Math.round(Math.max(0, feet) * 100) / 100;
  const total = (sum: number) => Math.round(Math.max(0, (before?.feet ?? 0) + sum) * 100) / 100;
  // The straight line back is never longer than the way there.
  const next: TurnMovement = undo && typeof last === "number" && walked <= last + .01
    ? { turn, feet: total(-last), steps: steps.slice(0, -1) }
    : { turn, feet: total(walked), steps: [...steps, walked].slice(-20) };
  return { ...token.metadata, [TURN_MOVEMENT_KEY]: next };
}

/** The next creature still standing, skipping anyone who is down for good. */
export function nextCombatTurnPosition(combat: Pick<Combat, "round" | "turnIndex" | "combatants">, direction: 1 | -1): { turnIndex: number; round: number } {
  const { combatants } = combat;
  const stay = { turnIndex: combat.turnIndex, round: combat.round };
  if (combatants.length === 0) return { turnIndex: 0, round: combat.round };
  if (combatants.every((combatant) => combatant.defeated)) return stay;
  let { turnIndex, round } = combat;
  for (let step = 0; step < combatants.length; step += 1) {
    turnIndex += direction;
    if (turnIndex >= combatants.length) {
      turnIndex = 0;
      round += 1;
    } else if (turnIndex < 0) {
      if (round <= 1) return stay;
      turnIndex = combatants.length - 1;
      round -= 1;
    }
    if (!combatants[turnIndex]?.defeated) return { turnIndex, round };
  }
  return stay;
}

/** A creature's walking speed in feet: the worked-out sheet first, then a stat block's "40 ft., Fly 80 ft.". */
export function walkingSpeed(data: Record<string, unknown> | undefined): number {
  const speed = data?.effectiveSpeed ?? data?.speed;
  const walk = speed && typeof speed === "object" && "walk" in speed ? speed.walk : speed;
  const number = typeof walk === "string" && walk.trim() ? Number.parseFloat(walk) : walk;
  if (typeof number === "number" && Number.isFinite(number) && number >= 0) return number;
  const monster = data?.monster as { statBlock?: { speed?: unknown } } | undefined;
  const listed = typeof monster?.statBlock?.speed === "string" ? [...monster.statBlock.speed.matchAll(/(\d+)\s*ft/g)].map((row) => Number(row[1])) : [];
  // Something that only crawls on land gets about by swimming or flying.
  return listed.length ? listed[0]! >= 15 ? listed[0]! : Math.max(...listed) : 30;
}
