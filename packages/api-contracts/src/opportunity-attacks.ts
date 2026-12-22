// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
import type { DiceRoll, DndRulesMutationUndoDescriptor, ID, Timestamps, TokenMoveBatchRequest, VisionPoint } from "./domain-types.js";

export type OpportunityPass = "cancel" | "pass" | "disengage" | "teleport" | "forced" | "manual";
export type OpportunityMode = "normal" | "advantage" | "disadvantage";

interface Version { id: ID; expectedUpdatedAt: string }
export type OpportunityCommand = { expectedUserId: ID } & (
  | { action: "review"; sceneId: ID; expectedCombatUpdatedAt: string; move: TokenMoveBatchRequest }
  | Version & (
    | { action: "roll"; option: number; mode: OpportunityMode; ownerAgreed?: boolean }
    | { action: "apply" }
    | { action: "dismiss"; reason: OpportunityPass }
  )
);

export interface OpportunityOption {
  tokenId: ID;
  name: string;
  player: boolean;
  /** First step crossing this weapon's reach. The strike happens just before it. */
  step: number;
  reach: number;
  weapon: string;
  formula: string;
  damage: string;
  damageType: string;
  extra?: boolean;
}

export interface OpportunityResult {
  option: number;
  mode: OpportunityMode;
  formula: string;
  natural: number;
  total: number;
  ac: number;
  outcome: "hit" | "miss" | "critical-hit";
  damageFormula?: string;
  raw?: number;
  /** Increase to raw damage from kept 1s and 2s, before defenses. */
  greatWeaponBonus?: number;
  damage?: number;
  absorbed?: number;
  hpAfter?: number;
  lifeState?: string;
  concentration?: { passed: boolean; dc?: number; total?: number };
}

export interface OpportunityReview {
  mover: string;
  route: VisionPoint[];
  options: OpportunityOption[];
  manualReason?: string;
  result?: OpportunityResult;
}

/** The mover can withdraw their own request. Only a GM can see the review,
 * including whether anyone could react or has rolled yet. */
export interface OpportunityAttack extends Timestamps {
  id: ID;
  campaignId: ID;
  sceneId: ID;
  moverTokenId: ID;
  mine?: true;
  review?: OpportunityReview;
}

export interface OpportunityReceipt {
  id: ID;
  status: "requested" | "rolled" | "applied" | "remaining" | "closed";
  undo?: DndRulesMutationUndoDescriptor;
}

/** Host only. Neither campaign archives nor players receive this record. */
export interface StoredOpportunityAttack extends Omit<OpportunityAttack, "mine" | "review"> {
  authorId: ID;
  memberId: ID;
  memberRevision: string;
  revision: string;
  request: Extract<OpportunityCommand, { action: "review" }>;
  review: OpportunityReview;
  firstStep: number;
  dice: DiceRoll[];
  /** Whose dice were rolled, if the review reached that point. */
  rolledActorId?: ID;
}

const text = (maxLength: number) => ({ type: "string", minLength: 1, maxLength });
const id = text(256);
const date = { type: "string", format: "date-time" };
const number = { type: "number" };
const flag = { type: "boolean" };
const choice = (...values: string[]) => ({ type: "string", enum: values });
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) =>
  ({ type: "object", additionalProperties: false, properties, required });
const ref = (name: string) => ({ $ref: "#/components/schemas/" + name });
const version = { expectedUserId: id, id, expectedUpdatedAt: date };
const mode = choice("normal", "advantage", "disadvantage");
const option = { type: "integer", minimum: 0, maximum: 95 };
const fields = { tokenId: id, name: text(160), player: flag, step: number, reach: number, weapon: text(160),
  formula: text(512), damage: text(512), damageType: text(80) };
const attack = { option, mode, formula: text(512), natural: number, total: number, ac: number, outcome: choice("hit", "miss", "critical-hit") };
const result = object({ ...attack, damageFormula: text(512), raw: number, greatWeaponBonus: number, damage: number, absorbed: number, hpAfter: number,
  lifeState: text(80), concentration: object({ passed: flag, dc: number, total: number }, ["passed"]) }, Object.keys(attack));
const review = object({
  mover: text(160), route: { type: "array", items: ref("VisionPoint"), maxItems: 256 },
  options: { type: "array", items: object({ ...fields, extra: flag }, Object.keys(fields)), maxItems: 96 },
  manualReason: text(256), result,
}, ["mover", "route", "options"]);
const identity = { id, campaignId: id, sceneId: id, moverTokenId: id, createdAt: date, updatedAt: date };
export const opportunitySchemas = {
  OpportunityCommand: { oneOf: [
    object({ action: choice("review"), expectedUserId: id, sceneId: id, expectedCombatUpdatedAt: date, move: ref("TokenMoveBatchRequest") }),
    object({ action: choice("roll"), ...version, option, mode, ownerAgreed: flag }, ["action", ...Object.keys(version), "option", "mode"]),
    object({ action: choice("apply"), ...version }),
    object({ action: choice("dismiss"), ...version, reason: choice("cancel", "pass", "disengage", "teleport", "forced", "manual") }),
  ] },
  OpportunityAttack: object({ ...identity, mine: { const: true }, review }, Object.keys(identity)),
  OpportunityReceipt: object({ id, status: choice("requested", "rolled", "applied", "remaining", "closed"),
    undo: ref("DndRulesMutationUndoDescriptor") }, ["id", "status"]),
};
