// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
import type { DiceRoll, DndRulesMutationUndoDescriptor, ID, Timestamps, VisionPoint } from "./domain-types.js";

/** A numeric slot (0 for a cantrip), Pact Magic, or one use of the
 * feature granted to this spell. Only the server determines its resource. */
export type AreaSpellSlot = number | "pact" | "feature";
export type AreaSpellCover = "none" | "half" | "three-quarters" | "total";
export type AreaSpellSave = "success" | "failure";

export interface AreaSpellAim {
  sceneId: ID;
  casterTokenId: ID;
  spellItemId: ID;
  point: VisionPoint;
  /** Additional impact centers for multi-point spells. */
  morePoints?: VisionPoint[];
  /** Wall of Fire can close into a ring around the point. */
  ring?: true;
  /** Turn the burning side of a wall the other way. */
  flip?: true;
  slot: AreaSpellSlot;
  /** Ordered allocations for a directed spell. Every token must be visible to the requesting player. */
  assignments?: Array<{ tokenId: ID; expectedUpdatedAt: string; count: number }>;
  expectedSceneUpdatedAt: string;
  expectedTokenUpdatedAt: string;
  expectedActorUpdatedAt: string;
  expectedItemUpdatedAt: string;
}

export interface AreaSpellDamage {
  damageType: string;
  amount: number;
}

export interface AreaSpellTargetRuling {
  actorId: ID;
  exclude?: boolean;
  cover?: AreaSpellCover;
  save?: AreaSpellSave | "sculpt";
  /** Damage after the save, before typed defenses. Enter split spells by type. */
  damage?: number;
  components?: AreaSpellDamage[];
  concentration?: AreaSpellSave;
  /** One-based index within this target's allocation. A manual d20 always includes its natural result. */
  strikes?: Array<{ index: number; natural?: number; total?: number; damage?: number; concentration?: AreaSpellSave }>;
}

export interface AreaSpellRulings {
  note?: string;
  allowPosition?: boolean;
  damage?: number;
  components?: AreaSpellDamage[];
  targets?: AreaSpellTargetRuling[];
  shields?: Array<{ actorId: ID; slot: AreaSpellSlot }>;
  separateDarts?: boolean;
  /** Try these reactions in order until one interrupts the spell. */
  counters?: Array<{ actorId: ID; slot: AreaSpellSlot; save?: AreaSpellSave }>;
}

interface ReviewVersion { id: ID; expectedUpdatedAt: string }

export type AreaSpellCommand = { expectedUserId: ID } & (
  | { action: "aim"; aim: AreaSpellAim }
  | ReviewVersion & (
    | { action: "invite"; actorIds: ID[]; reaction?: "shield" }
    | { action: "react"; reaction?: "shield"; actorId: ID; choice: AreaSpellSlot | "pass" }
    | { action: "roll"; rulings: AreaSpellRulings; applyNow: boolean }
    | { action: "apply" | "cancel" }
  )
);

export interface AreaSpellOffer {
  actorId: ID;
  slots: AreaSpellSlot[];
  dc?: number;
  reaction?: "shield";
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
  saveFormula?: string;
  strike?: { count: number; distance: number; ac?: number; formula?: string; laterFormula?: string; immune?: boolean; shielded?: boolean; threatened?: boolean };
  automaticFailure?: boolean;
  ignoresPartialCover?: boolean;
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
  save?: AreaSpellCheck;
  strikeIndex?: number;
  cover: AreaSpellCover;
  incoming: number;
  defense: string;
  components?: Array<AreaSpellDamage & { defense: string; adjustedAmount: number }>;
  condition?: AreaSpellCondition;
  /** What else the spell did to this creature, ready to read out. */
  note?: string;
  /** Top left corner after a forced move, in scene pixels. */
  pushed?: { feet: number; x: number; y: number };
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

export type AreaSpellCondition = "blinded" | "restrained" | "prone" | "immune" | "manual";

export type AreaSpellUnit = "attack" | "ray" | "beam" | "dart";

export interface AreaSpellStrike {
  actorId: ID;
  index: number;
  count: number;
  outcome: "hit" | "miss" | "critical-hit" | "shielded" | "immune" | "skipped";
  natural?: number;
  total?: number;
  ac?: number;
  formula?: string;
  damageFormula?: string;
}

export interface AreaSpellResult {
  countered: boolean;
  attempts: Array<{ actorId: ID; slot: AreaSpellSlot; save: AreaSpellCheck }>;
  damage?: number;
  components?: AreaSpellDamage[];
  impacts: AreaSpellImpact[];
  strikes?: AreaSpellStrike[];
  /** Assigned darts and actual hits that would allow a new Shield reaction. */
  shieldTargets?: ID[];
  shields?: Array<{ actorId: ID; slot: AreaSpellSlot }>;
}

export interface AreaSpellReview {
  aim: AreaSpellAim;
  casterId: ID;
  level: number;
  damageType: string;
  formula: string;
  components?: Array<{ damageType: string; formula: string }>;
  empoweredBonus?: number;
  potent?: boolean;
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
  directed?: { unit: AreaSpellUnit; shields: Array<AreaSpellOffer & { player: boolean }> };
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
  invitedSeats: Array<{ reaction?: "shield"; actorId: ID; actorRevision: string; userId: ID; memberId: ID; memberRevision: string; tokenId: ID; tokenRevision: string }>;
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
const slot = { oneOf: [integer(0, 9), choice("pact", "feature")] };
const react = { oneOf: [integer(1, 9), choice("pact", "feature", "pass")] };
const commonAim = {
  sceneId: id, casterTokenId: id, spellItemId: id, slot, point: object({ x: numeric, y: numeric }),
  expectedSceneUpdatedAt: date, expectedTokenUpdatedAt: date, expectedActorUpdatedAt: date, expectedItemUpdatedAt: date,
};
const aim = object({
  ...commonAim, morePoints: { ...array(object({ x: numeric, y: numeric }), 9), minItems: 1 },
  assignments: { ...array(object({ tokenId: id, expectedUpdatedAt: date, count: integer(1, 11) }), 11), minItems: 1 },
  ring: { const: true }, flip: { const: true },
}, Object.keys(commonAim));
const cover = choice("none", "half", "three-quarters", "total");
const save = choice("success", "failure");
const damage = integer(0, 9999);
const component = { damageType: text(50), amount: damage };
const components = { ...array(object(component), 2), minItems: 1 };
const shields = array(object({ actorId: id, slot }), 11);
const index = integer(1, 11);
const total = integer(-999, 9999);
const natural = integer(1, 20);
const rulings = object({
  note: text(240), allowPosition: flag, damage, components,
  targets: array(object({
    actorId: id, exclude: flag, cover, save: choice("success", "failure", "sculpt"), damage, components, concentration: save,
    strikes: array(object({ index, natural, total, damage, concentration: save }, ["index"]), 11),
  }, ["actorId"])),
  shields, separateDarts: flag,
  counters: array(object({ actorId: id, slot, save }, ["actorId", "slot"]), 16),
}, []);
const offer = { actorId: id, dc: numeric, reaction: choice("shield"), invited: flag, invitedAt: date, slots: array(slot, 11), choice: react };
const offerRequired = ["actorId", "slots", "invited"];
const gmOffer = object({ ...offer, player: flag }, [...offerRequired, "player"]);
const check = object({ passed: flag, dc: numeric, total: numeric, automatic: flag }, ["passed"]);
const impact = object({
  actorId: id, strikeIndex: index, save: check, cover, incoming: numeric, defense: text(80), damage: numeric,
  hpBefore: numeric, hpAfter: numeric, absorbed: numeric, lifeState: text(80), deathSaveFailures: numeric,
  components: array(object({ ...component, adjustedAmount: numeric, defense: text(80) }), 2),
  condition: choice("blinded", "restrained", "prone", "immune", "manual"), note: text(300),
  pushed: object({ feet: numeric, x: numeric, y: numeric }),
  massiveDamage: flag, concentration: check, linkedActorIds: { type: "array", items: id },
}, ["actorId", "cover", "incoming", "defense", "damage", "hpBefore", "hpAfter", "absorbed"]);
const result = object({
  countered: flag, attempts: array(object({ actorId: id, slot, save: check }), 16), damage, impacts: array(impact),
  strikes: array(object({
    actorId: id, index, count: index, outcome: choice("hit", "miss", "critical-hit", "shielded", "immune", "skipped"),
    natural, total, ac: numeric, formula: text(512), damageFormula: text(512),
  }, ["actorId", "index", "count", "outcome"]), 11),
  shields, shieldTargets: array(id, 11), components,
}, ["countered", "attempts", "impacts"]);
const review = {
  aim, casterId: id, level: numeric, formula: text(512), damageType: text(80), ability: text(80), dc: numeric,
  distance: numeric, range: numeric, blocked: flag, obscured: flag, inCombat: flag, ignored: numeric,
  targets: array(object({
    actorId: id, tokenId: id, cover, clear: integer(0, 5), visible: flag,
    saveFormula: text(512), automaticFailure: flag, ignoresPartialCover: flag, evasion: flag, sculpt: flag,
    strike: object({ count: index, distance: numeric, ac: numeric, formula: text(512), laterFormula: text(512), immune: flag, shielded: flag, threatened: flag }, ["count", "distance"]),
  }, ["actorId", "tokenId", "cover", "clear", "visible"])),
  counters: array(gmOffer, 16),
};
const version = { expectedUserId: id, id, expectedUpdatedAt: date };
const stages = ["aimed", "invited", "rolled"];
export const areaRuleSchema = { text, id, date, integer, numeric, flag, choice, object, array, cover, rulings, result };
export const areaSpellSchemas = {
  AreaSpellCommand: { oneOf: [
    object({ action: choice("aim"), expectedUserId: id, aim }),
    object({ ...version, action: choice("invite"), reaction: choice("shield"), actorIds: { ...array(id, 16), minItems: 1, uniqueItems: true } },
      [...Object.keys(version), "action", "actorIds"]),
    object({ ...version, action: choice("react"), reaction: choice("shield"), actorId: id, choice: react },
      [...Object.keys(version), "action", "actorId", "choice"]),
    object({ ...version, action: choice("roll"), rulings, applyNow: flag }),
    object({ ...version, action: choice("apply", "cancel") }),
  ] },
  AreaSpell: object({
    id, campaignId: id, createdAt: date, updatedAt: date, stage: choice(...stages), mine: { const: true }, spellName: text(512),
    offers: array(object(offer, offerRequired), 16), review: object({
      ...review, manualReason: text(512), rulings, result,
      components: array(object({ damageType: text(50), formula: text(512) }), 2), empoweredBonus: numeric, potent: flag,
      directed: object({ unit: choice("attack", "ray", "beam", "dart"), shields: array(gmOffer, 11) }),
    }, Object.keys(review)),
  }, ["id", "campaignId", "createdAt", "updatedAt", "stage"]),
  AreaSpellReceipt: object({
    id, status: choice(...stages, "applied", "countered", "cancelled"), result, undo: { $ref: "#/components/schemas/DndRulesMutationUndoDescriptor" },
  }, ["id", "status"]),
};
