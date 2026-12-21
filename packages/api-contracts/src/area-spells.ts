// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
import type { DiceRoll, DndRulesMutationUndoDescriptor, ID, Timestamps, VisionPoint } from "./domain-types.js";

export type AreaSpellSlot = number | "pact";
export type AreaSpellCover = "none" | "half" | "three-quarters" | "total";
export type AreaSpellSave = "success" | "failure";

export interface AreaSpellAim {
  sceneId: ID;
  casterTokenId: ID;
  spellItemId: ID;
  point: VisionPoint;
  slot: AreaSpellSlot;
  expectedSceneUpdatedAt: string;
  expectedTokenUpdatedAt: string;
  expectedActorUpdatedAt: string;
  expectedItemUpdatedAt: string;
}

export interface AreaSpellTargetRuling {
  actorId: ID;
  exclude?: boolean;
  cover?: AreaSpellCover;
  save?: AreaSpellSave | "sculpt";
  /** Damage after the save, before typed defenses. */
  damage?: number;
  concentration?: AreaSpellSave;
}

export interface AreaSpellRulings {
  note?: string;
  allowPosition?: boolean;
  damage?: number;
  targets?: AreaSpellTargetRuling[];
  /** Try these reactions in order until one interrupts the spell. */
  counters?: Array<{ actorId: ID; slot: AreaSpellSlot; save?: AreaSpellSave }>;
}

interface ReviewVersion { id: ID; expectedUpdatedAt: string }

export type AreaSpellCommand = { expectedUserId: ID } & (
  | { action: "aim"; aim: AreaSpellAim }
  | ReviewVersion & (
    | { action: "invite"; actorIds: ID[] }
    | { action: "react"; actorId: ID; choice: AreaSpellSlot | "pass" }
    | { action: "roll"; rulings: AreaSpellRulings; applyNow: boolean }
    | { action: "apply" | "cancel" }
  )
);

export interface AreaSpellOffer {
  actorId: ID;
  slots: AreaSpellSlot[];
  dc: number;
  invited: boolean;
  /** The per-character revision used to reply to concurrent invitations. */
  invitedAt?: string;
  choice?: AreaSpellSlot | "pass";
}

export interface AreaSpellTarget {
  actorId: ID;
  tokenId: ID;
  cover: AreaSpellCover;
  /** Clear paths out of five from the burst to the target's footprint. */
  clear: number;
  visible: boolean;
  saveFormula: string;
  automaticFailure?: boolean;
  evasion?: boolean;
  sculpt?: boolean;
}

export interface AreaSpellCheck {
  passed: boolean;
  dc?: number;
  total?: number;
  automatic?: boolean;
}

export interface AreaSpellImpact {
  actorId: ID;
  save: AreaSpellCheck;
  cover: AreaSpellCover;
  incoming: number;
  defense: string;
  damage: number;
  hpBefore: number;
  hpAfter: number;
  absorbed: number;
  lifeState?: string;
  deathSaveFailures?: number;
  massiveDamage?: boolean;
  concentration?: AreaSpellCheck;
  linkedActorIds?: ID[];
}

export interface AreaSpellResult {
  countered: boolean;
  attempts: Array<{ actorId: ID; slot: AreaSpellSlot; save: AreaSpellCheck }>;
  damage?: number;
  impacts: AreaSpellImpact[];
}

export interface AreaSpellReview {
  aim: AreaSpellAim;
  casterId: ID;
  level: number;
  damageType: string;
  formula: string;
  ability: string;
  dc: number;
  distance: number;
  range: number;
  blocked: boolean;
  obscured: boolean;
  inCombat: boolean;
  ignored: number;
  manualReason?: string;
  targets: AreaSpellTarget[];
  counters: Array<AreaSpellOffer & { player: boolean }>;
  rulings?: AreaSpellRulings;
  result?: AreaSpellResult;
}

/** A seat sees only its own proposal, its own invitations, or the GM review.
 * An invitation alone discloses neither the spell nor any targets. */
export interface AreaSpell extends Timestamps {
  id: ID;
  campaignId: ID;
  stage: "aimed" | "invited" | "rolled";
  mine?: true;
  spellName?: string;
  offers?: AreaSpellOffer[];
  review?: AreaSpellReview;
}

export interface AreaSpellReceipt {
  id: ID;
  status: AreaSpell["stage"] | "applied" | "countered" | "cancelled";
  /** Only a GM applying the spell receives the resolved impacts. */
  result?: AreaSpellResult;
  undo?: DndRulesMutationUndoDescriptor;
}

/** Live installation only. Never send the revision, seat identity or roll cache. */
export interface StoredAreaSpell extends Pick<AreaSpell, "id" | "campaignId" | "stage" | "createdAt" | "updatedAt"> {
  authorId: ID;
  memberId: ID;
  memberRevision: string;
  invitedSeats: Array<{ actorId: ID; actorRevision: string; userId: ID; memberId: ID; memberRevision: string; tokenId: ID; tokenRevision: string }>;
  revision: string;
  spellName: string;
  review: AreaSpellReview;
  dice: Array<{ key: string; roll: DiceRoll }>;
}

const text = (maxLength: number) => ({ type: "string", minLength: 1, maxLength });
const id = text(256);
const date = { type: "string", format: "date-time" };
const integer = (minimum: number, maximum: number) => ({ type: "integer", minimum, maximum });
const numeric = { type: "number" };
const flag = { type: "boolean" };
const choice = (...values: string[]) => ({ type: "string", enum: values });
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) =>
  ({ type: "object", additionalProperties: false, properties, required });
const array = (items: unknown, maxItems = 48) => ({ type: "array", items, maxItems });
const slot = { oneOf: [integer(0, 9), choice("pact")] };
const react = { oneOf: [integer(1, 9), choice("pact", "pass")] };
const aim = object({
  sceneId: id, casterTokenId: id, spellItemId: id, slot, point: object({ x: numeric, y: numeric }),
  expectedSceneUpdatedAt: date, expectedTokenUpdatedAt: date, expectedActorUpdatedAt: date, expectedItemUpdatedAt: date,
});
const cover = choice("none", "half", "three-quarters", "total");
const save = choice("success", "failure");
const damage = integer(0, 9999);
const rulings = object({
  note: text(240), allowPosition: flag, damage,
  targets: array(object({ actorId: id, exclude: flag, cover, save: choice("success", "failure", "sculpt"), damage, concentration: save }, ["actorId"])),
  counters: array(object({ actorId: id, slot, save }, ["actorId", "slot"]), 16),
}, []);
const offer = { actorId: id, dc: numeric, invited: flag, invitedAt: date, slots: array(slot, 10), choice: react };
const offerRequired = ["actorId", "dc", "slots", "invited"];
const check = object({ passed: flag, dc: numeric, total: numeric, automatic: flag }, ["passed"]);
const impact = object({
  actorId: id, save: check, cover, incoming: numeric, defense: text(80), damage: numeric,
  hpBefore: numeric, hpAfter: numeric, absorbed: numeric, lifeState: text(80), deathSaveFailures: numeric,
  massiveDamage: flag, concentration: check, linkedActorIds: { type: "array", items: id },
}, ["actorId", "save", "cover", "incoming", "defense", "damage", "hpBefore", "hpAfter", "absorbed"]);
const result = object({
  countered: flag, attempts: array(object({ actorId: id, slot, save: check }), 16), damage, impacts: array(impact),
}, ["countered", "attempts", "impacts"]);
const review = {
  aim, casterId: id, level: numeric, formula: text(512), damageType: text(80), ability: text(80), dc: numeric,
  distance: numeric, range: numeric, blocked: flag, obscured: flag, inCombat: flag, ignored: numeric,
  targets: array(object({
    actorId: id, tokenId: id, cover, clear: integer(0, 5), visible: flag,
    saveFormula: text(512), automaticFailure: flag, evasion: flag, sculpt: flag,
  }, ["actorId", "tokenId", "cover", "clear", "visible", "saveFormula"])),
  counters: array(object({ ...offer, player: flag }, [...offerRequired, "player"]), 16),
};
const version = { expectedUserId: id, id, expectedUpdatedAt: date };
const stages = ["aimed", "invited", "rolled"];
export const areaRuleSchema = { text, id, date, integer, numeric, flag, choice, object, array, cover, rulings, result };
export const areaSpellSchemas = {
  AreaSpellCommand: { oneOf: [
    object({ action: choice("aim"), expectedUserId: id, aim }),
    object({ ...version, action: choice("invite"), actorIds: { ...array(id, 16), minItems: 1, uniqueItems: true } }),
    object({ ...version, action: choice("react"), actorId: id, choice: react }),
    object({ ...version, action: choice("roll"), rulings, applyNow: flag }),
    object({ ...version, action: choice("apply", "cancel") }),
  ] },
  AreaSpell: object({
    id, campaignId: id, createdAt: date, updatedAt: date, stage: choice(...stages), mine: { const: true }, spellName: text(512),
    offers: array(object(offer, offerRequired), 16), review: object({ ...review, manualReason: text(512), rulings, result }, Object.keys(review)),
  }, ["id", "campaignId", "createdAt", "updatedAt", "stage"]),
  AreaSpellReceipt: object({
    id, status: choice(...stages, "applied", "countered", "cancelled"), result, undo: { $ref: "#/components/schemas/DndRulesMutationUndoDescriptor" },
  }, ["id", "status"]),
};
