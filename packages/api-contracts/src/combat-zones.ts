// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
import {
  areaRuleSchema, type AreaSpellCover, type AreaSpellResult, type AreaSpellRulings, type StoredAreaSpell,
} from "./area-spells.js";
import type { ID, Timestamps, Token, VisionPoint, DndRulesMutationUndoDescriptor } from "./domain-types.js";

export type CombatZoneTiming = "enter" | "end" | "both";
export type CombatZoneSource =
  | { kind: "moonbeam"; casterId: ID; itemId: ID; level: number; castRound: number; expiresAtRound: number; shared: boolean }
  | { kind: "hazard"; annotationId: ID; timing: CombatZoneTiming }
  | { kind: "spell"; casterId: ID; itemId: ID; level: number; castRound: number; expiresAtRound: number; shared: boolean };

export interface CombatZoneHit {
  actorId: ID;
  tokenId: ID;
  cover: AreaSpellCover;
}
export interface CombatZoneTrigger {
  id: ID;
  round: number;
  cause: "entry" | "start" | "end" | "beam";
  targets: CombatZoneHit[];
  rulings?: AreaSpellRulings;
  result?: AreaSpellResult;
}

export interface CombatZoneReview {
  combatId: ID;
  updatedAt: string;
  source: CombatZoneSource;
  label: string;
  ability: string;
  dc: number;
  formula: string;
  damageType: string;
  half: boolean;
  /** Put on a creature that fails the save. */
  condition?: "restrained" | "prone";
  pending: CombatZoneTrigger[];
  overflow?: true;
}

/** A shared beam projects only its location. Damage, observed movement,
 * eligible recipients and the existence of hidden hazards stay with the GM. */
export interface CombatZone {
  id: ID;
  sceneId: ID;
  point?: VisionPoint;
  /** Which spell stays here, so every screen draws and measures the same shape. */
  spell?: CombatZoneSpell;
  review?: CombatZoneReview;
}

/** The shape and rule of a campaign spell, saved with its area. Bundled spells look theirs up. */
export interface CustomSpellArea {
  shape: "circle" | "cube" | "emanation";
  length: number;
  height?: number;
  /** Half the width and the height, in feet, of the creature an emanation left behind. */
  origin?: { body: number; elevation: number };
  affects?: "allies" | "enemies";
  rule?: { rounds: number; concentration: boolean; triggers: Array<"entry" | "start" | "end">; terrain?: true; follows?: "caster" };
}

export interface CombatZoneSpell {
  id: string;
  custom?: CustomSpellArea;
  /** Far end of a wall. */
  end?: VisionPoint;
  ring?: true;
  flip?: true;
  /** The area moves with this piece, and `point` is only where it began. */
  anchorTokenId?: ID;
}

interface ZoneVersion { id: ID; expectedUpdatedAt: string }
export type CombatZoneCommand = {
  expectedUserId: ID;
  expectedCombatUpdatedAt: string;
  expectedSceneUpdatedAt: string;
} & (
  | { action: "arm"; combatId: ID; sceneId: ID; annotationId: ID; timing: CombatZoneTiming; half: boolean }
  | ZoneVersion & (
    | { action: "disarm" }
    | { action: "share"; shared: boolean }
    | { action: "move"; expectedActorUpdatedAt: string; point: VisionPoint }
    | { action: "skip" | "apply"; triggerId: ID }
    | { action: "review"; triggerId: ID; rulings: AreaSpellRulings }
  )
);

export interface CombatZoneReceipt {
  id: ID;
  status: "armed" | "disarmed" | "updated" | "moved" | "skipped" | "reviewed" | "applied";
  result?: AreaSpellResult;
  undo?: DndRulesMutationUndoDescriptor;
}

export interface StoredZoneTrigger extends CombatZoneTrigger {
  revision?: string;
  dice?: StoredAreaSpell["dice"];
}

export interface StoredCombatZone extends Omit<CombatZoneReview, "pending">, Timestamps {
  id: ID;
  campaignId: ID;
  sceneId: ID;
  point?: VisionPoint;
  spell?: CombatZoneSpell;
  /** A piece the spell put on the map. It leaves with the area and comes back with an undo. */
  summon?: Token;
  /** Starting a different concentration or editing the template ends this watch. */
  sourceStamp: string;
  mapStamp: string;
  pending: StoredZoneTrigger[];
  seen: Array<{ round: number; turn: ID; actorId: ID }>;
  undo?: { mutationId: ID; afterRevision: string; combatUpdatedAt: string; prior?: Pick<StoredCombatZone, "point" | "pending" | "seen" | "overflow"> };
}

const { text, id, date, integer, numeric, flag, choice, object, array, cover, rulings, result } = areaRuleSchema;
const point = object({ x: numeric, y: numeric });
const timing = choice("enter", "end", "both");
const hit = object({ actorId: id, tokenId: id, cover });
const round = integer(0, 1_000_000);
const event = object({ id, round, cause: choice("entry", "start", "end", "beam"), targets: array(hit), rulings, result },
  ["id", "round", "cause", "targets"]);
const source = { oneOf: [
  object({ kind: choice("moonbeam"), casterId: id, itemId: id, level: integer(2, 9), castRound: round, expiresAtRound: round, shared: flag }),
  object({ kind: choice("hazard"), annotationId: id, timing }),
  object({ kind: choice("spell"), casterId: id, itemId: id, level: integer(0, 9), castRound: round, expiresAtRound: round, shared: flag }),
] };
const custom = object({
  shape: choice("circle", "cube", "emanation"), length: integer(5, 500), height: integer(0, 500), origin: object({ body: numeric, elevation: numeric }), affects: choice("allies", "enemies"),
  rule: object({ rounds: integer(1, 144_000), concentration: flag, triggers: array(choice("entry", "start", "end"), 3), terrain: { const: true }, follows: choice("caster") },
    ["rounds", "concentration", "triggers"]),
}, ["shape", "length"]);
const spell = object({ id: text(120), custom, end: point, ring: { const: true }, flip: { const: true }, anchorTokenId: id }, ["id"]);
const review = {
  combatId: id, updatedAt: date, source, label: text(512), ability: text(24), dc: numeric, formula: text(512),
  damageType: text(80), half: flag, pending: array(event, 24),
};
const version = { expectedUserId: id, expectedCombatUpdatedAt: date, expectedSceneUpdatedAt: date };
const zone = { ...version, id, expectedUpdatedAt: date };
export const combatZoneSchemas = {
  CombatZone: object({ id, sceneId: id, point, spell, review: object({ ...review, condition: choice("restrained", "prone"), overflow: { const: true } }, Object.keys(review)) }, ["id", "sceneId"]),
  CombatZoneCommand: { oneOf: [
    object({ ...version, action: choice("arm"), combatId: id, sceneId: id, annotationId: id, timing, half: flag }),
    object({ ...zone, action: choice("disarm") }),
    object({ ...zone, action: choice("share"), shared: flag }),
    object({ ...zone, action: choice("move"), expectedActorUpdatedAt: date, point }),
    object({ ...zone, action: choice("skip", "apply"), triggerId: id }),
    object({ ...zone, action: choice("review"), triggerId: id, rulings }),
  ] },
  CombatZoneReceipt: object({
    id, status: choice("armed", "disarmed", "updated", "moved", "skipped", "reviewed", "applied"),
    result, undo: { $ref: "#/components/schemas/DndRulesMutationUndoDescriptor" },
  }, ["id", "status"]),
};
