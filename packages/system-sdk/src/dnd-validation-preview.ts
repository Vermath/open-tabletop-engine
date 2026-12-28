import { canonicalDndSpellId, dnd5eIndependentSpellOrigin } from "@open-tabletop/api-contracts/dnd-spells";
import { dnd5eFightingStyleChoices, dnd5eLearnedFightingStyles } from "@open-tabletop/api-contracts/dnd-gear";
import { dnd5eSrdAdvancementSkillPool } from "./dnd-advancement-skills.js";
import { reviewAdvancementSkills, type AdvancementTrainingSelection, type AdvancementWizardBook } from "@open-tabletop/api-contracts/character-progression";
import { dnd5eSrdActorClassLevels, dnd5eSrdClassLevel, dnd5eSrdCharacterLevel } from "./dnd-class-levels.js";
import { dnd5eSrdActorIsDead } from "./dnd-condition-lifecycle.js";
import { DND_5E_SRD_ABILITIES } from "./dnd-standard-array.js";
import type { Actor, Dnd5eSrdConcentrationCheck, Item } from "@open-tabletop/api-contracts";
import { dnd5eSrdAdvancementSpellGrants, dnd5eSrdSpellcastingClassProfile, type Dnd5eSrdSpellAcquisitionMode, type Dnd5eSrdSpellcastingAbility, type Dnd5eSrdSpellcastingClassName } from "./dnd-spell-grants.js";
import { dnd5eSrdCurrentSpellGrant, dnd5eSrdWizardSpellOrigin, dnd5eSrdPreparedSpellIdsForClass, dnd5eSrdSpellReplacementCount, dnd5eSrdSpellReplacementLimit } from "./dnd-spell-preparation.js";
import {
  DND_5E_SRD_SYSTEM_ID,
  DND_5E_SRD_VERSION,
  applyDnd5eSrdAdvancement,
  applyDnd5eSrdFeat,
  applyDnd5eSrdMulticlassLevel,
  applyDnd5eSrdRest,
  dnd5eSrdAdvancementFeatGrant,
  dnd5eSrdAdvancementFeatEligibility,
  dnd5eSrdAdvancementClassName,
  dnd5eSrdAdvancementSpells,
  dnd5eSrdAdvancementCantrips,
  dnd5eSrdKnownClassCantrips,
  dnd5eSrdClassAdvancementProfile,
  dnd5eSrdClassHitDieSize,
  dnd5eSrdCompendiumEntry,
  dnd5eSrdCanMulticlassInto,
  dnd5eSrdHitDicePools,
  dnd5eSrdMulticlassTraining,
  dnd5eSrdStoredSubclassId,
  dnd5eSrdStoredWeaponMasteryIds,
  dnd5eSrdSubclassOptionsForActor,
  dnd5eSrdWeaponMasteryChoiceCount,
  dnd5eSrdWeaponMasteryEligibleWeaponIds,
  dnd5eSrdResolveDamageComponents,
  type Dnd5eSrdDamageComponent,
  resolveDnd5eSrdAction,
  resolveDnd5eSrdConcentrationDamage,
  type RulesResolutionPendingSave,
  type SystemRestOptions,
  type SystemRestType
} from "./system-rules.js";

/**
 * These versions identify the SDK data contracts, independently of the SRD
 * rules version. Bumping them is required for a breaking validation or preview
 * envelope change; unknown/homebrew data fields remain forward-compatible.
 */
export const DND_5E_SRD_ACTOR_SCHEMA_VERSION = "1.0.0";
export const DND_5E_SRD_ITEM_SCHEMA_VERSION = "1.0.0";
export const DND_5E_SRD_RULES_PREVIEW_VERSION = "1.0.0";
export const DND_5E_SRD_REPAIR_PREVIEW_VERSION = "1.0.0";

export type Dnd5eSrdAbilityName = "strength" | "dexterity" | "constitution" | "intelligence" | "wisdom" | "charisma";
export type Dnd5eSrdLifeState = "conscious" | "unconscious" | "stable" | "dead" | "defeated";

export interface Dnd5eSrdManagedPool extends Record<string, unknown> {
  current: number;
  max: number;
}

export interface Dnd5eSrdManagedHitDicePool extends Dnd5eSrdManagedPool {
  className: string;
  size: string;
}

export interface Dnd5eSrdManagedClassLevel extends Record<string, unknown> {
  className?: string;
  /** Legacy spelling retained losslessly by the compatible parser. */
  class?: string;
  level: number;
}

/**
 * Typed view of the flat Actor.data roots currently owned by reviewed D&D
 * rules operations. The index signature deliberately preserves untouched
 * homebrew and future-system fields.
 */
export interface Dnd5eSrdActorManagedData extends Record<string, unknown> {
  ruleset?: string;
  class?: string;
  level?: number;
  classes?: Dnd5eSrdManagedClassLevel[];
  attributes?: Partial<Record<Dnd5eSrdAbilityName, number>> & Record<string, unknown>;
  hp?: Dnd5eSrdManagedPool;
  hitDice?: Dnd5eSrdManagedPool & { size?: string };
  hitDicePools?: Dnd5eSrdManagedHitDicePool[];
  temporaryHitPoints?: number | ({ current: number } & Record<string, unknown>);
  temporaryHp?: number | ({ current: number } & Record<string, unknown>);
  tempHp?: number | ({ current: number } & Record<string, unknown>);
  deathSaves?: { successes: number; failures: number } & Record<string, unknown>;
  lifeState?: Dnd5eSrdLifeState;
  defeated?: boolean;
  conditions?: unknown[];
  resources?: Record<string, unknown>;
  spellSlots?: Record<string, unknown>;
  rulesEngine?: Record<string, unknown>;
  heroicInspiration?: boolean;
  weaponMasteries?: unknown[];
  weaponMasteriesByClass?: Record<string, unknown>;
  armorClass?: number;
}

/** Typed view of Item.data roots consumed by current D&D rules resolvers. */
export interface Dnd5eSrdItemManagedData extends Record<string, unknown> {
  quantity?: number;
  equipped?: boolean;
  prepared?: boolean;
  alwaysPrepared?: boolean;
  requiresAttunement?: boolean;
  attuned?: boolean;
  charges?: number | Record<string, unknown>;
  uses?: number | Record<string, unknown>;
  damageType?: string;
  secondaryDamageType?: string;
  armorType?: string;
  category?: string;
  equipmentCategory?: string;
  ability?: string;
  mastery?: string;
}

export interface Dnd5eSrdManagedDataSource {
  entityKind: "actor" | "item";
  entityId: string;
  systemId: typeof DND_5E_SRD_SYSTEM_ID;
  rulesVersion: typeof DND_5E_SRD_VERSION;
  /** Existing durable records are flat and did not carry a data-schema version. */
  sourceSchemaVersion: "legacy-unversioned";
  schemaVersion: string;
}

export interface Dnd5eSrdManagedDataView<T extends Record<string, unknown>> {
  source: Dnd5eSrdManagedDataSource;
  migration: {
    from: "legacy-unversioned";
    to: string;
    lossless: true;
  };
  data: T;
  warnings: Dnd5eSrdValidationIssue[];
}

export type Dnd5eSrdManagedDataParseResult<T extends Record<string, unknown>> =
  | { ok: true; value: Dnd5eSrdManagedDataView<T> }
  | { ok: false; source: Dnd5eSrdManagedDataSource; issues: Dnd5eSrdValidationIssue[] };

export type Dnd5eSrdValidationSeverity = "error" | "warning";

export interface Dnd5eSrdValidationIssue {
  /** RFC 6901 JSON Pointer into the entity. */
  path: string;
  severity: Dnd5eSrdValidationSeverity;
  code: string;
  message: string;
}

export interface Dnd5eSrdValidationReport {
  entityKind: "actor" | "item";
  entityId: string;
  systemId: typeof DND_5E_SRD_SYSTEM_ID;
  rulesVersion: typeof DND_5E_SRD_VERSION;
  schemaVersion: string;
  valid: boolean;
  issues: Dnd5eSrdValidationIssue[];
}

export interface Dnd5eSrdRepairPatch {
  operation: "add" | "remove" | "replace";
  /** RFC 6901 JSON Pointer into the entity. */
  path: string;
  before?: unknown;
  after?: unknown;
}

export interface Dnd5eSrdRepairCandidate extends Dnd5eSrdRepairPatch {
  id: string;
  entityKind: "actor" | "item";
  entityId: string;
  confidence: "deterministic";
  application: "confirmation_required";
  issue: Dnd5eSrdValidationIssue;
  rationale: string;
  /** Applying this patch returns the proposed entity to the exact prior value. */
  inverse: Dnd5eSrdRepairPatch;
  source: {
    systemId: typeof DND_5E_SRD_SYSTEM_ID;
    rulesVersion: typeof DND_5E_SRD_VERSION;
    schemaVersion: string;
    previewVersion: typeof DND_5E_SRD_REPAIR_PREVIEW_VERSION;
  };
}

export interface Dnd5eSrdRepairPreview<T extends Actor | Item> {
  previewVersion: typeof DND_5E_SRD_REPAIR_PREVIEW_VERSION;
  entityKind: "actor" | "item";
  entityId: string;
  status: "no_changes" | "changes_available";
  readOnly: true;
  candidates: Dnd5eSrdRepairCandidate[];
  manualIssues: Dnd5eSrdValidationIssue[];
  /** A lossless clone with every listed candidate applied for inspection only. */
  proposedEntity?: T;
}

/** Validation describes the original entity. Manual issues describe the proposed result. */
export interface Dnd5eSrdRepairAssessment<T extends Actor | Item> {
  validation: Dnd5eSrdValidationReport;
  repairPreview: Dnd5eSrdRepairPreview<T>;
}

export interface Dnd5eSrdPreviewChange {
  /** RFC 6901 JSON Pointer into the actor data object. */
  path: string;
  operation: "add" | "remove" | "replace";
  before?: unknown;
  after?: unknown;
  source: {
    systemId: typeof DND_5E_SRD_SYSTEM_ID;
    rulesVersion: typeof DND_5E_SRD_VERSION;
    schemaVersion: typeof DND_5E_SRD_ACTOR_SCHEMA_VERSION;
    rule: "advancement" | "rest" | "typed-damage";
  };
}

export interface Dnd5eSrdPreviewBlocker {
  path: string;
  code: string;
  message: string;
}

export interface Dnd5eSrdServerRollRequirement {
  id: string;
  path: string;
  formula: string;
  reason: string;
}

export interface Dnd5eSrdAdvancementPreviewRequest extends AdvancementTrainingSelection {
  operation: "advancement";
  actor: Actor;
  optionId?: string;
  /** Explicit because a client must never silently choose fixed versus rolled HP. */
  hitPointMode?: "fixed" | "roll";
  /** A server-authoritative result. Required when hitPointMode is roll. */
  hitPointRoll?: number;
  /** Selects a new or existing class; omit to advance the SDK-selected primary class. */
  className?: string;
  subclassId?: string;
  /** Complete replacement list when this class gains or is missing Weapon Mastery selections. */
  weaponMasteryChoices?: string[];
  featId?: string;
  abilityChoices?: Record<string, number>;
  /** New cantrips gained at this class level, excluding earlier and free grants. */
  classCantripChoices?: string[];
  /** Canonical Wizard spells gained when this advancement raises Wizard level. */
  wizardSpellbookAdditions?: string[];
  /** Prior Wizard spells for an explicitly offered book repair. */
  wizardSpellbookRecovery?: string[];
  /** Complete normal prepared-spell list for the class after this advancement. */
  classPreparedSpellChoices?: string[];
  /** Server-derived actor-owned spells that do not consume normal preparation capacity. */
  serverAlwaysPreparedSpellIds?: string[];
}

export interface Dnd5eSrdSpellAdvancementPlan extends Record<string, unknown>, ReturnType<typeof dnd5eSrdAdvancementSpellGrants> {
  className: Dnd5eSrdSpellcastingClassName;
  classLevel: number;
  spellcastingAbility: Dnd5eSrdSpellcastingAbility;
  acquisitionMode: Dnd5eSrdSpellAcquisitionMode;
  maxSpellLevel: number;
  preparedSpellCapacity: number;
  preparedSpellIds: string[];
  cantripIds?: string[];
  wizardSpellbookAdditions: string[];
  wizardSpellbookRecovery?: string[];
  resultingSpellbookSpellIds: string[];
}

export interface Dnd5eSrdRestHitDiePreviewSelection {
  className?: string;
  /** A server-authoritative result. Omit to receive a server-roll requirement. */
  roll?: number;
}

export interface Dnd5eSrdRestPreviewRequest {
  operation: "rest";
  actor: Actor;
  restType: SystemRestType;
  hitDice?: Dnd5eSrdRestHitDiePreviewSelection[];
  arcaneRecovery?: Record<string, number>;
}

export interface Dnd5eSrdTypedDamagePreviewRequest {
  operation: "typed-damage";
  actor: Actor;
  items?: Item[];
  /** A critical hit against a creature already at 0 HP causes two failed Death Saves. */
  criticalHit?: boolean;
  /** The already rolled, server-authoritative total for this one component. */
  amount?: number;
  /** Used only to declare the roll required when amount is omitted. */
  formula?: string;
  /** Backward-compatible single-component damage type. */
  damageType?: string | string[];
  /** Typed components are resolved independently before their results are combined. */
  components?: Array<{ amount: number; damageType: string }>;
  /** A recorded save can retain concentration, never silently end a linked effect. */
  successfulConcentrationSave?: Dnd5eSrdConcentrationCheck;
}

export type Dnd5eSrdRulesPreviewRequest =
  | Dnd5eSrdAdvancementPreviewRequest
  | Dnd5eSrdRestPreviewRequest
  | Dnd5eSrdTypedDamagePreviewRequest;

export interface Dnd5eSrdRulesPreviewEnvelope {
  previewVersion: typeof DND_5E_SRD_RULES_PREVIEW_VERSION;
  rulesVersion: typeof DND_5E_SRD_VERSION;
  actorSchemaVersion: typeof DND_5E_SRD_ACTOR_SCHEMA_VERSION;
  itemSchemaVersion: typeof DND_5E_SRD_ITEM_SCHEMA_VERSION;
  operation: Dnd5eSrdRulesPreviewRequest["operation"];
  actorId: string;
  status: "ready" | "blocked";
  blockers: Dnd5eSrdPreviewBlocker[];
  serverRolls: Dnd5eSrdServerRollRequirement[];
  validation: {
    actor: Dnd5eSrdValidationReport;
    items: Dnd5eSrdValidationReport[];
  };
  changes: Dnd5eSrdPreviewChange[];
  /** Proposed actor data only. Calling this contract never applies it. */
  proposedData?: Record<string, unknown>;
  details?: Record<string, unknown>;
}

const DND_DAMAGE_TYPES = new Set(["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"]);
const DND_HIT_DICE = new Set(["d6", "d8", "d10", "d12"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map((entry) => cloneValue(entry)) as T;
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, cloneValue(entry)])) as T;
  return value;
}

function pointerSegment(value: string): string {
  return value.replace(/~/g, "~0").replace(/\//g, "~1");
}

function pointerSegments(path: string): string[] {
  if (!path.startsWith("/")) return [];
  return path.slice(1).split("/").map((segment) => segment.replace(/~1/g, "/").replace(/~0/g, "~"));
}

function setPointerValue(root: unknown, path: string, value: unknown): void {
  const segments = pointerSegments(path);
  if (segments.length === 0) return;
  let cursor = root as Record<string, unknown> | unknown[];
  for (let index = 0; index < segments.length - 1; index += 1) {
    const segment = segments[index]!;
    const next = Array.isArray(cursor) ? cursor[Number(segment)] : cursor[segment];
    if (!isRecord(next) && !Array.isArray(next)) return;
    cursor = next;
  }
  const finalSegment = segments[segments.length - 1]!;
  if (Array.isArray(cursor)) cursor[Number(finalSegment)] = cloneValue(value);
  else cursor[finalSegment] = cloneValue(value);
}

function issue(path: string, severity: Dnd5eSrdValidationSeverity, code: string, message: string): Dnd5eSrdValidationIssue {
  return { path, severity, code, message };
}

function sortedIssues(issues: Dnd5eSrdValidationIssue[]): Dnd5eSrdValidationIssue[] {
  return issues.sort((left, right) => left.path.localeCompare(right.path) || left.code.localeCompare(right.code) || left.message.localeCompare(right.message));
}

function validateFiniteInteger(
  issues: Dnd5eSrdValidationIssue[],
  value: unknown,
  path: string,
  options: { minimum?: number; maximum?: number; required?: boolean } = {}
): void {
  if (value === undefined) {
    if (options.required) issues.push(issue(path, "error", "schema.required", "A value is required."));
    return;
  }
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
    issues.push(issue(path, "error", "schema.integer", "Expected a finite whole number."));
    return;
  }
  if (options.minimum !== undefined && value < options.minimum) issues.push(issue(path, "error", "schema.minimum", `Expected a value of at least ${options.minimum}.`));
  if (options.maximum !== undefined && value > options.maximum) issues.push(issue(path, "error", "schema.maximum", `Expected a value no greater than ${options.maximum}.`));
}

function validateFiniteNumber(
  issues: Dnd5eSrdValidationIssue[],
  value: unknown,
  path: string,
  options: { minimum?: number; maximum?: number; required?: boolean } = {}
): void {
  if (value === undefined) {
    if (options.required) issues.push(issue(path, "error", "schema.required", "A value is required."));
    return;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    issues.push(issue(path, "error", "schema.number", "Expected a finite number."));
    return;
  }
  if (options.minimum !== undefined && value < options.minimum) issues.push(issue(path, "error", "schema.minimum", `Expected a value of at least ${options.minimum}.`));
  if (options.maximum !== undefined && value > options.maximum) issues.push(issue(path, "error", "schema.maximum", `Expected a value no greater than ${options.maximum}.`));
}

function validatePool(issues: Dnd5eSrdValidationIssue[], value: unknown, path: string, required: boolean): void {
  if (value === undefined) {
    if (required) issues.push(issue(path, "error", "schema.required", "A current/maximum pool is required."));
    return;
  }
  if (!isRecord(value)) {
    issues.push(issue(path, "error", "schema.object", "Expected an object."));
    return;
  }
  validateFiniteInteger(issues, value.current, `${path}/current`, { minimum: 0, required: true });
  validateFiniteInteger(issues, value.max, `${path}/max`, { minimum: 0, required: true });
  if (typeof value.current === "number" && typeof value.max === "number" && value.current > value.max) {
    issues.push(issue(`${path}/current`, "error", "rules.pool_above_maximum", "Current value cannot exceed the maximum."));
  }
}

function validateClassLevels(issues: Dnd5eSrdValidationIssue[], value: unknown): void {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    issues.push(issue("/data/classes", "error", "schema.array", "Class levels must be an array."));
    return;
  }
  const seen = new Set<string>();
  value.forEach((entry, index) => {
    const path = `/data/classes/${index}`;
    if (!isRecord(entry)) {
      issues.push(issue(path, "error", "schema.object", "Expected a class-level object."));
      return;
    }
    const className = typeof entry.className === "string" ? entry.className : typeof entry.class === "string" ? entry.class : undefined;
    if (!className?.trim()) issues.push(issue(`${path}/className`, "error", "schema.required", "Class name is required."));
    else {
      const key = className.trim().toLowerCase();
      if (seen.has(key)) issues.push(issue(`${path}/className`, "error", "rules.duplicate_class", "Each class can have only one class-level entry."));
      seen.add(key);
    }
    validateFiniteInteger(issues, entry.level, `${path}/level`, { minimum: 1, maximum: 20, required: true });
  });
}

function validateTemporaryHitPoints(issues: Dnd5eSrdValidationIssue[], data: Record<string, unknown>): void {
  for (const key of ["temporaryHitPoints", "temporaryHp", "tempHp"] as const) {
    const value = data[key];
    if (value === undefined) continue;
    const path = `/data/${key}`;
    if (isRecord(value)) validateFiniteInteger(issues, value.current, `${path}/current`, { minimum: 0, required: true });
    else validateFiniteInteger(issues, value, path, { minimum: 0 });
  }
}

function validateDeathSaves(issues: Dnd5eSrdValidationIssue[], value: unknown): void {
  if (value === undefined) return;
  if (!isRecord(value)) {
    issues.push(issue("/data/deathSaves", "error", "schema.object", "Death Saves must be an object."));
    return;
  }
  validateFiniteInteger(issues, value.successes, "/data/deathSaves/successes", { minimum: 0, maximum: 3, required: true });
  validateFiniteInteger(issues, value.failures, "/data/deathSaves/failures", { minimum: 0, maximum: 3, required: true });
}

function validateManagedPoolMap(issues: Dnd5eSrdValidationIssue[], value: unknown, path: string): void {
  if (value === undefined) return;
  if (!isRecord(value)) {
    issues.push(issue(path, "error", "schema.object", "Expected a resource-pool object."));
    return;
  }
  for (const [key, rawPool] of Object.entries(value)) {
    if (!isRecord(rawPool) || (!("current" in rawPool) && !("max" in rawPool))) continue;
    const poolPath = `${path}/${pointerSegment(key)}`;
    validateFiniteInteger(issues, rawPool.current, `${poolPath}/current`, { minimum: 0, required: true });
    validateFiniteInteger(issues, rawPool.max, `${poolPath}/max`, { minimum: 0, required: true });
    if (typeof rawPool.current === "number" && typeof rawPool.max === "number" && rawPool.current > rawPool.max) {
      issues.push(issue(`${poolPath}/current`, "error", "rules.pool_above_maximum", "Current value cannot exceed the maximum."));
    }
  }
}

function validateActorManagedSubroots(issues: Dnd5eSrdValidationIssue[], data: Record<string, unknown>): void {
  validateClassLevels(issues, data.classes);
  validateTemporaryHitPoints(issues, data);
  validateDeathSaves(issues, data.deathSaves);
  validateManagedPoolMap(issues, data.resources, "/data/resources");
  validateManagedPoolMap(issues, data.spellSlots, "/data/spellSlots");
  if (data.rulesEngine !== undefined && !isRecord(data.rulesEngine)) issues.push(issue("/data/rulesEngine", "error", "schema.object", "Rules-engine state must be an object."));
  if (data.weaponMasteries !== undefined && !Array.isArray(data.weaponMasteries)) issues.push(issue("/data/weaponMasteries", "error", "schema.array", "Weapon Masteries must be an array."));
  if (data.weaponMasteriesByClass !== undefined && !isRecord(data.weaponMasteriesByClass)) issues.push(issue("/data/weaponMasteriesByClass", "error", "schema.object", "Weapon Masteries by class must be an object."));
  if (data.heroicInspiration !== undefined && typeof data.heroicInspiration !== "boolean") issues.push(issue("/data/heroicInspiration", "error", "schema.boolean", "Heroic Inspiration must be true or false."));
  if (data.armorClass !== undefined) validateFiniteInteger(issues, data.armorClass, "/data/armorClass", { minimum: 0 });
  if (data.defeated !== undefined && typeof data.defeated !== "boolean") issues.push(issue("/data/defeated", "error", "schema.boolean", "Defeated must be true or false."));
  if (data.lifeState !== undefined && (typeof data.lifeState !== "string" || !["conscious", "unconscious", "stable", "dead", "defeated"].includes(data.lifeState.toLowerCase()))) {
    issues.push(issue("/data/lifeState", "error", "schema.enum", "Life state must be conscious, unconscious, stable, dead, or defeated."));
  }
}

function validateOptionalUsePool(issues: Dnd5eSrdValidationIssue[], value: unknown, path: string): void {
  if (value === undefined) return;
  if (typeof value === "number") {
    validateFiniteInteger(issues, value, path, { minimum: 0 });
    return;
  }
  if (!isRecord(value)) {
    issues.push(issue(path, "error", "schema.object", "Expected a use-pool object."));
    return;
  }
  if ("current" in value || "max" in value) validatePool(issues, value, path, true);
}

/** Read-only, forward-compatible validation for the D&D actor envelope and known SRD fields. */
export function validateDnd5eSrdActor(actor: Actor, options: { requireCharacterCore?: boolean } = {}): Dnd5eSrdValidationReport {
  const issues: Dnd5eSrdValidationIssue[] = [];
  if (!actor || typeof actor !== "object") {
    issues.push(issue("", "error", "schema.object", "Expected an actor object."));
    return actorReport("", issues);
  }
  if (typeof actor.id !== "string" || !actor.id.trim()) issues.push(issue("/id", "error", "schema.required", "Actor id is required."));
  if (typeof actor.campaignId !== "string" || !actor.campaignId.trim()) issues.push(issue("/campaignId", "error", "schema.required", "Campaign id is required."));
  if (actor.systemId !== DND_5E_SRD_SYSTEM_ID) issues.push(issue("/systemId", "error", "system.unsupported", `Expected ${DND_5E_SRD_SYSTEM_ID}.`));
  if (typeof actor.type !== "string" || !actor.type.trim()) issues.push(issue("/type", "error", "schema.required", "Actor type is required."));
  if (typeof actor.name !== "string" || !actor.name.trim()) issues.push(issue("/name", "error", "schema.required", "Actor name is required."));
  if (!isRecord(actor.data)) {
    issues.push(issue("/data", "error", "schema.object", "Actor data must be an object."));
    return actorReport(typeof actor.id === "string" ? actor.id : "", issues);
  }

  const data = actor.data;
  if (data.ruleset === undefined) issues.push(issue("/data/ruleset", "warning", "rules.version_missing", `Rules version is not recorded; previews use ${DND_5E_SRD_VERSION}.`));
  else if (data.ruleset !== DND_5E_SRD_VERSION) issues.push(issue("/data/ruleset", "warning", "rules.version_mismatch", `Stored rules version does not match ${DND_5E_SRD_VERSION}.`));

  const isCharacter = typeof actor.type === "string" && actor.type.toLowerCase() === "character";
  const requireCharacterCore = isCharacter && options.requireCharacterCore !== false;
  if (isCharacter) validateFiniteInteger(issues, data.level, "/data/level", { minimum: 1, maximum: 20, required: requireCharacterCore });
  else validateFiniteNumber(issues, data.level, "/data/level", { minimum: 0 });
  if (isCharacter && (requireCharacterCore || data.class !== undefined)) {
    if (typeof data.class !== "string" || !data.class.trim()) issues.push(issue("/data/class", "error", requireCharacterCore ? "schema.required" : "schema.string", requireCharacterCore ? "A character class is required." : "Character class must be a non-empty string."));
    else if (!dnd5eSrdClassAdvancementProfile(actor, data.class)) {
      issues.push(issue("/data/class", "warning", "rules.homebrew_class", "This class is not automated by the SRD rules helper; its fields are preserved."));
    }
  }

  if (data.attributes === undefined) {
    if (requireCharacterCore) issues.push(issue("/data/attributes", "error", "schema.required", "Character ability scores are required."));
  } else if (!isRecord(data.attributes)) {
    issues.push(issue("/data/attributes", "error", "schema.object", "Ability scores must be an object."));
  } else {
    for (const ability of DND_5E_SRD_ABILITIES) {
      validateFiniteInteger(issues, data.attributes[ability], `/data/attributes/${ability}`, { minimum: 0, maximum: 30, required: requireCharacterCore });
    }
  }

  validatePool(issues, data.hp, "/data/hp", requireCharacterCore);
  if (isRecord(data.hp) && typeof data.hp.current === "number" && data.hp.current < 0) {
    issues.push(issue("/data/hp/current", "error", "rules.hit_points_negative", "Hit Points cannot be negative."));
  }
  validatePool(issues, data.hitDice, "/data/hitDice", requireCharacterCore);
  if (isRecord(data.hitDice) && data.hitDice.size !== undefined && (typeof data.hitDice.size !== "string" || !DND_HIT_DICE.has(data.hitDice.size.toLowerCase()))) {
    issues.push(issue("/data/hitDice/size", "error", "rules.hit_die_unsupported", "Expected d6, d8, d10, or d12."));
  }
  if (data.hitDicePools !== undefined) validateHitDicePools(issues, data.hitDicePools);
  if (data.conditions !== undefined && !Array.isArray(data.conditions)) issues.push(issue("/data/conditions", "error", "schema.array", "Conditions must be an array."));
  validateActorManagedSubroots(issues, data);
  return actorReport(actor.id, issues);
}

function validateHitDicePools(issues: Dnd5eSrdValidationIssue[], value: unknown): void {
  if (!Array.isArray(value)) {
    issues.push(issue("/data/hitDicePools", "error", "schema.array", "Hit Point Dice pools must be an array."));
    return;
  }
  const seen = new Set<string>();
  value.forEach((entry, index) => {
    const path = `/data/hitDicePools/${index}`;
    if (!isRecord(entry)) {
      issues.push(issue(path, "error", "schema.object", "Expected a Hit Point Dice pool object."));
      return;
    }
    if (typeof entry.className !== "string" || !entry.className.trim()) issues.push(issue(`${path}/className`, "error", "schema.required", "Class name is required."));
    else {
      const key = entry.className.trim().toLowerCase();
      if (seen.has(key)) issues.push(issue(`${path}/className`, "error", "rules.duplicate_hit_dice_pool", "Each class can have only one Hit Point Dice pool."));
      seen.add(key);
    }
    validateFiniteInteger(issues, entry.current, `${path}/current`, { minimum: 0, required: true });
    validateFiniteInteger(issues, entry.max, `${path}/max`, { minimum: 0, required: true });
    if (typeof entry.current === "number" && typeof entry.max === "number" && entry.current > entry.max) issues.push(issue(`${path}/current`, "error", "rules.pool_above_maximum", "Current value cannot exceed the maximum."));
    if (typeof entry.size !== "string" || !DND_HIT_DICE.has(entry.size.toLowerCase())) issues.push(issue(`${path}/size`, "error", "rules.hit_die_unsupported", "Expected d6, d8, d10, or d12."));
  });
}

function actorReport(entityId: string, issues: Dnd5eSrdValidationIssue[]): Dnd5eSrdValidationReport {
  const ordered = sortedIssues(issues);
  return {
    entityKind: "actor",
    entityId,
    systemId: DND_5E_SRD_SYSTEM_ID,
    rulesVersion: DND_5E_SRD_VERSION,
    schemaVersion: DND_5E_SRD_ACTOR_SCHEMA_VERSION,
    valid: !ordered.some((entry) => entry.severity === "error"),
    issues: ordered
  };
}

/** Read-only, forward-compatible validation for the D&D item envelope and known SRD fields. */
export function validateDnd5eSrdItem(item: Item): Dnd5eSrdValidationReport {
  const issues: Dnd5eSrdValidationIssue[] = [];
  if (!item || typeof item !== "object") {
    issues.push(issue("", "error", "schema.object", "Expected an item object."));
    return itemReport("", issues);
  }
  if (typeof item.id !== "string" || !item.id.trim()) issues.push(issue("/id", "error", "schema.required", "Item id is required."));
  if (typeof item.campaignId !== "string" || !item.campaignId.trim()) issues.push(issue("/campaignId", "error", "schema.required", "Campaign id is required."));
  if (item.systemId !== DND_5E_SRD_SYSTEM_ID) issues.push(issue("/systemId", "error", "system.unsupported", `Expected ${DND_5E_SRD_SYSTEM_ID}.`));
  if (typeof item.type !== "string" || !item.type.trim()) issues.push(issue("/type", "error", "schema.required", "Item type is required."));
  if (typeof item.name !== "string" || !item.name.trim()) issues.push(issue("/name", "error", "schema.required", "Item name is required."));
  if (!isRecord(item.data)) {
    issues.push(issue("/data", "error", "schema.object", "Item data must be an object."));
    return itemReport(typeof item.id === "string" ? item.id : "", issues);
  }
  validateFiniteInteger(issues, item.data.quantity, "/data/quantity", { minimum: 0 });
  if (item.data.equipped !== undefined && typeof item.data.equipped !== "boolean") issues.push(issue("/data/equipped", "error", "schema.boolean", "Equipped must be true or false."));
  if (item.data.prepared !== undefined && typeof item.data.prepared !== "boolean") issues.push(issue("/data/prepared", "error", "schema.boolean", "Prepared must be true or false."));
  if (item.data.alwaysPrepared !== undefined && typeof item.data.alwaysPrepared !== "boolean") issues.push(issue("/data/alwaysPrepared", "error", "schema.boolean", "Always prepared must be true or false."));
  if (item.data.alwaysPrepared === true && item.data.prepared === false) issues.push(issue("/data/prepared", "error", "rules.always_prepared", "An always-prepared spell cannot be unprepared."));
  if (item.data.requiresAttunement !== undefined && typeof item.data.requiresAttunement !== "boolean") issues.push(issue("/data/requiresAttunement", "error", "schema.boolean", "Requires attunement must be true or false."));
  if (item.data.attuned !== undefined && typeof item.data.attuned !== "boolean") issues.push(issue("/data/attuned", "error", "schema.boolean", "Attuned must be true or false."));
  validateOptionalUsePool(issues, item.data.charges, "/data/charges");
  validateOptionalUsePool(issues, item.data.uses, "/data/uses");
  for (const key of ["armorType", "category", "equipmentCategory", "ability", "mastery"] as const) {
    if (item.data[key] !== undefined && (typeof item.data[key] !== "string" || !item.data[key].trim())) issues.push(issue(`/data/${key}`, "error", "schema.string", `${key} must be a non-empty string.`));
  }
  for (const key of ["damageType", "secondaryDamageType"] as const) {
    const value = item.data[key];
    if (value === undefined) continue;
    if (typeof value !== "string" || !value.trim()) {
      issues.push(issue(`/data/${key}`, "error", "schema.string", `${key} must be a non-empty string.`));
      continue;
    }
    for (const damageType of value.toLowerCase().split(/[\/,]/).map((entry) => entry.trim()).filter(Boolean)) {
      if (!DND_DAMAGE_TYPES.has(damageType) && damageType !== "choice" && damageType !== "weapon") {
        issues.push(issue(`/data/${key}`, "warning", "rules.homebrew_damage_type", `Damage type ${damageType} is not an SRD automated type; the value is preserved.`));
      }
    }
  }
  return itemReport(item.id, issues);
}

function itemReport(entityId: string, issues: Dnd5eSrdValidationIssue[]): Dnd5eSrdValidationReport {
  const ordered = sortedIssues(issues);
  return {
    entityKind: "item",
    entityId,
    systemId: DND_5E_SRD_SYSTEM_ID,
    rulesVersion: DND_5E_SRD_VERSION,
    schemaVersion: DND_5E_SRD_ITEM_SCHEMA_VERSION,
    valid: !ordered.some((entry) => entry.severity === "error"),
    issues: ordered
  };
}

function managedDataSource(entityKind: "actor" | "item", entityId: string): Dnd5eSrdManagedDataSource {
  return {
    entityKind,
    entityId,
    systemId: DND_5E_SRD_SYSTEM_ID,
    rulesVersion: DND_5E_SRD_VERSION,
    sourceSchemaVersion: "legacy-unversioned",
    schemaVersion: entityKind === "actor" ? DND_5E_SRD_ACTOR_SCHEMA_VERSION : DND_5E_SRD_ITEM_SCHEMA_VERSION
  };
}

function managedDataParseResult<T extends Record<string, unknown>>(
  source: Dnd5eSrdManagedDataSource,
  data: Record<string, unknown>,
  report: Dnd5eSrdValidationReport
): Dnd5eSrdManagedDataParseResult<T> {
  const errors = report.issues.filter((entry) => entry.severity === "error");
  if (errors.length > 0) return { ok: false, source, issues: cloneValue(errors) };
  return {
    ok: true,
    value: {
      source,
      migration: { from: "legacy-unversioned", to: source.schemaVersion, lossless: true },
      data: cloneValue(data) as T,
      warnings: cloneValue(report.issues.filter((entry) => entry.severity === "warning"))
    }
  };
}

/**
 * Parses only managed roots that are present. Missing legacy roots remain
 * valid so generic/homebrew actors can keep loading; strict character review
 * continues to use validateDnd5eSrdActor's default required-core mode.
 */
export function parseDnd5eSrdActorManagedData(actor: Actor): Dnd5eSrdManagedDataParseResult<Dnd5eSrdActorManagedData> {
  const source = managedDataSource("actor", typeof actor?.id === "string" ? actor.id : "");
  const report = validateDnd5eSrdActor(actor, { requireCharacterCore: false });
  return managedDataParseResult(source, isRecord(actor?.data) ? actor.data : {}, report);
}

/** Item counterpart to parseDnd5eSrdActorManagedData. */
export function parseDnd5eSrdItemManagedData(item: Item): Dnd5eSrdManagedDataParseResult<Dnd5eSrdItemManagedData> {
  const source = managedDataSource("item", typeof item?.id === "string" ? item.id : "");
  const report = validateDnd5eSrdItem(item);
  return managedDataParseResult(source, isRecord(item?.data) ? item.data : {}, report);
}

/** Returns a fresh flat record for storage/API compatibility. */
export function dnd5eSrdManagedDataRecord<T extends Record<string, unknown>>(view: Dnd5eSrdManagedDataView<T>): Record<string, unknown> {
  return cloneValue(view.data);
}

export function formatDnd5eSrdManagedDataError(result: Dnd5eSrdManagedDataParseResult<Record<string, unknown>>): string | undefined {
  if (result.ok) return undefined;
  const first = result.issues[0];
  if (!first) return `D&D ${result.source.entityKind} data did not match schema ${result.source.schemaVersion}.`;
  return `D&D ${result.source.entityKind} ${result.source.entityId || "(unknown)"} schema ${result.source.schemaVersion} validation failed at ${first.path || "/"} (${first.code}): ${first.message}`;
}

function repairCandidate(
  report: Dnd5eSrdValidationReport,
  path: string,
  issueCode: string,
  before: unknown,
  after: unknown,
  rationale: string
): Dnd5eSrdRepairCandidate {
  const operation = before === undefined ? "add" : "replace";
  const validationIssue = report.issues.find((entry) => entry.path === path && entry.code === issueCode)
    ?? issue(path, "error", issueCode, rationale);
  const schemaVersion = report.entityKind === "actor" ? DND_5E_SRD_ACTOR_SCHEMA_VERSION : DND_5E_SRD_ITEM_SCHEMA_VERSION;
  return {
    id: `${report.entityKind}:${report.entityId}:${issueCode}:${path}`,
    entityKind: report.entityKind,
    entityId: report.entityId,
    confidence: "deterministic",
    application: "confirmation_required",
    operation,
    path,
    ...(before === undefined ? {} : { before: cloneValue(before) }),
    after: cloneValue(after),
    issue: cloneValue(validationIssue),
    rationale,
    inverse: operation === "add"
      ? { operation: "remove", path, before: cloneValue(after) }
      : { operation: "replace", path, before: cloneValue(after), after: cloneValue(before) },
    source: {
      systemId: DND_5E_SRD_SYSTEM_ID,
      rulesVersion: DND_5E_SRD_VERSION,
      schemaVersion,
      previewVersion: DND_5E_SRD_REPAIR_PREVIEW_VERSION
    }
  };
}

function poolRepairCandidate(
  report: Dnd5eSrdValidationReport,
  pool: Record<string, unknown>,
  path: string,
  negativeIssueCode = "schema.minimum"
): Dnd5eSrdRepairCandidate | undefined {
  const current = pool.current;
  const maximum = pool.max;
  if (typeof current !== "number" || !Number.isFinite(current) || !Number.isInteger(current)) return undefined;
  if (current < 0) {
    return repairCandidate(report, `${path}/current`, negativeIssueCode, current, 0, "Clamp the finite current pool value to the validated minimum of 0.");
  }
  if (typeof maximum !== "number" || !Number.isFinite(maximum) || !Number.isInteger(maximum) || maximum < 0 || current <= maximum) return undefined;
  return repairCandidate(report, `${path}/current`, "rules.pool_above_maximum", current, maximum, "Clamp the current pool value to its recorded maximum.");
}

function finalizeRepairPreview<T extends Actor | Item>(
  original: T,
  report: Dnd5eSrdValidationReport,
  candidates: Dnd5eSrdRepairCandidate[],
  validate: (entity: T) => Dnd5eSrdValidationReport
): Dnd5eSrdRepairPreview<T> {
  const ordered = candidates.sort((left, right) => left.path.localeCompare(right.path) || left.id.localeCompare(right.id));
  if (ordered.length === 0) {
    return {
      previewVersion: DND_5E_SRD_REPAIR_PREVIEW_VERSION,
      entityKind: report.entityKind,
      entityId: report.entityId,
      status: "no_changes",
      readOnly: true,
      candidates: [],
      manualIssues: cloneValue(report.issues)
    };
  }
  const proposedEntity = cloneValue(original);
  for (const candidate of ordered) setPointerValue(proposedEntity, candidate.path, candidate.after);
  return {
    previewVersion: DND_5E_SRD_REPAIR_PREVIEW_VERSION,
    entityKind: report.entityKind,
    entityId: report.entityId,
    status: "changes_available",
    readOnly: true,
    candidates: ordered,
    manualIssues: cloneValue(validate(proposedEntity).issues),
    proposedEntity
  };
}

/** Validate once, then check the proposed result if any reversible changes are available. */
export function assessDnd5eSrdActorRepairs(actor: Actor): Dnd5eSrdRepairAssessment<Actor> {
  const report = validateDnd5eSrdActor(actor);
  const candidates: Dnd5eSrdRepairCandidate[] = [];
  if (isRecord(actor.data)) {
    if (actor.data.ruleset === undefined) {
      candidates.push(repairCandidate(report, "/data/ruleset", "rules.version_missing", undefined, DND_5E_SRD_VERSION, `Record the rules version used by this preview (${DND_5E_SRD_VERSION}).`));
    }
    if (isRecord(actor.data.hp)) {
      const candidate = poolRepairCandidate(report, actor.data.hp, "/data/hp", "rules.hit_points_negative");
      if (candidate) candidates.push(candidate);
    }
    if (isRecord(actor.data.hitDice)) {
      const candidate = poolRepairCandidate(report, actor.data.hitDice, "/data/hitDice");
      if (candidate) candidates.push(candidate);
    }
    if (Array.isArray(actor.data.hitDicePools)) {
      actor.data.hitDicePools.forEach((pool, index) => {
        if (!isRecord(pool)) return;
        const candidate = poolRepairCandidate(report, pool, `/data/hitDicePools/${index}`);
        if (candidate) candidates.push(candidate);
      });
    }
  }
  return { validation: report, repairPreview: finalizeRepairPreview(actor, report, candidates, validateDnd5eSrdActor) };
}

/** Read-only item counterpart to assessDnd5eSrdActorRepairs. */
export function assessDnd5eSrdItemRepairs(item: Item): Dnd5eSrdRepairAssessment<Item> {
  const report = validateDnd5eSrdItem(item);
  const candidates: Dnd5eSrdRepairCandidate[] = [];
  if (isRecord(item.data) && item.data.alwaysPrepared === true && item.data.prepared === false) {
    candidates.push(repairCandidate(report, "/data/prepared", "rules.always_prepared", false, true, "Restore the prepared flag required by this always-prepared spell."));
  }
  return { validation: report, repairPreview: finalizeRepairPreview(item, report, candidates, validateDnd5eSrdItem) };
}

/**
 * Builds a lossless, read-only repair proposal. Only mechanically reversible
 * invariants are candidates. Intent-sensitive D&D choices remain manual.
 */
export function previewDnd5eSrdActorRepairs(actor: Actor): Dnd5eSrdRepairPreview<Actor> {
  return assessDnd5eSrdActorRepairs(actor).repairPreview;
}

/** Read-only item counterpart to previewDnd5eSrdActorRepairs. */
export function previewDnd5eSrdItemRepairs(item: Item): Dnd5eSrdRepairPreview<Item> {
  return assessDnd5eSrdItemRepairs(item).repairPreview;
}

function changeSource(rule: Dnd5eSrdPreviewChange["source"]["rule"]): Dnd5eSrdPreviewChange["source"] {
  return {
    systemId: DND_5E_SRD_SYSTEM_ID,
    rulesVersion: DND_5E_SRD_VERSION,
    schemaVersion: DND_5E_SRD_ACTOR_SCHEMA_VERSION,
    rule
  };
}

function diffData(before: unknown, after: unknown, rule: Dnd5eSrdPreviewChange["source"]["rule"], path = ""): Dnd5eSrdPreviewChange[] {
  if (Object.is(before, after)) return [];
  if (Array.isArray(before) && Array.isArray(after)) {
    if (JSON.stringify(before) === JSON.stringify(after)) return [];
    return [{ path: path || "", operation: "replace", before: cloneValue(before), after: cloneValue(after), source: changeSource(rule) }];
  }
  if (isRecord(before) && isRecord(after)) {
    const changes: Dnd5eSrdPreviewChange[] = [];
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort((left, right) => left.localeCompare(right));
    for (const key of keys) {
      const childPath = `${path}/${pointerSegment(key)}`;
      if (!(key in before)) changes.push({ path: childPath, operation: "add", after: cloneValue(after[key]), source: changeSource(rule) });
      else if (!(key in after)) changes.push({ path: childPath, operation: "remove", before: cloneValue(before[key]), source: changeSource(rule) });
      else changes.push(...diffData(before[key], after[key], rule, childPath));
    }
    return changes;
  }
  return [{ path: path || "", operation: "replace", before: cloneValue(before), after: cloneValue(after), source: changeSource(rule) }];
}

function validationBlockers(report: Dnd5eSrdValidationReport): Dnd5eSrdPreviewBlocker[] {
  return report.issues.filter((entry) => entry.severity === "error").map(({ path, code, message }) => ({ path, code, message }));
}

function baseEnvelope(request: Dnd5eSrdRulesPreviewRequest): Dnd5eSrdRulesPreviewEnvelope {
  const actor = validateDnd5eSrdActor(request.actor);
  const rawItems = request.operation === "typed-damage" ? (request as { items?: unknown }).items : undefined;
  const items = request.operation === "typed-damage" && Array.isArray(rawItems) ? rawItems.map((item) => validateDnd5eSrdItem(item as Item)) : [];
  const blockers = [...validationBlockers(actor), ...items.flatMap(validationBlockers)];
  if (request.operation === "typed-damage" && rawItems !== undefined && !Array.isArray(rawItems)) {
    blockers.push({ path: "/items", code: "schema.array", message: "Items must be an array." });
  }
  return {
    previewVersion: DND_5E_SRD_RULES_PREVIEW_VERSION,
    rulesVersion: DND_5E_SRD_VERSION,
    actorSchemaVersion: DND_5E_SRD_ACTOR_SCHEMA_VERSION,
    itemSchemaVersion: DND_5E_SRD_ITEM_SCHEMA_VERSION,
    operation: request.operation,
    actorId: request.actor?.id ?? "",
    status: blockers.length ? "blocked" : "ready",
    blockers,
    serverRolls: [],
    validation: { actor, items },
    changes: []
  };
}

function block(envelope: Dnd5eSrdRulesPreviewEnvelope, path: string, code: string, message: string): void {
  envelope.blockers.push({ path, code, message });
  envelope.status = "blocked";
}

function finalize(envelope: Dnd5eSrdRulesPreviewEnvelope): Dnd5eSrdRulesPreviewEnvelope {
  envelope.blockers.sort((left, right) => left.path.localeCompare(right.path) || left.code.localeCompare(right.code) || left.message.localeCompare(right.message));
  envelope.serverRolls.sort((left, right) => left.id.localeCompare(right.id));
  envelope.changes.sort((left, right) => left.path.localeCompare(right.path));
  envelope.status = envelope.blockers.length > 0 || envelope.serverRolls.length > 0 ? "blocked" : "ready";
  return envelope;
}

function normalizedSpellId(value: string): string {
  return canonicalDndSpellId(value.trim().toLowerCase());
}

/** Match the proposed class's ability at the level being gained. A class
 * feature may also appear in the sheet's flat list. Only remove that
 * legacy entry if the owned spell identifies the other granting class. */
export function dnd5eSrdAdvancementAlwaysPrepared(
  actor: Actor, spellItems: readonly Item[], ability: Dnd5eSrdSpellcastingAbility, serverIds: readonly string[] = [],
): Set<string> {
  const casting = isRecord(actor.data.spellcasting) ? actor.data.spellcasting : {};
  const legacy = new Set<string>();
  if (Array.isArray(casting.alwaysPreparedSpells)) {
    for (const id of casting.alwaysPreparedSpells) if (typeof id === "string" && id.trim()) legacy.add(normalizedSpellId(id));
  }
  const free = new Set(serverIds.map(normalizedSpellId));
  const level = dnd5eSrdCharacterLevel(actor) + 1;
  for (const item of spellItems) {
    if (item.type !== "spell" || item.actorId !== actor.id || item.campaignId !== actor.campaignId || item.systemId !== actor.systemId) continue;
    const { data } = dnd5eSrdCurrentSpellGrant(actor, item, level);
    const entry = data.compendiumId ?? data.compendiumEntryId;
    if (data.alwaysPrepared !== true || typeof entry !== "string" || !entry.trim() ||
        (typeof data.minimumCharacterLevel === "number" && data.minimumCharacterLevel > level)) continue;
    const id = normalizedSpellId(entry);
    if (dnd5eIndependentSpellOrigin(data, ability)) continue;
    if ((data.classSpell === true || data.preparedForClass || data.spellcastingClass) &&
        typeof data.spellcastingAbility === "string" && data.spellcastingAbility !== ability) {
      if (Array.isArray(data.spellSources) && data.spellSources.some((source) =>
        isRecord(source) && source.kind === "class" && source.selection === "always-prepared" &&
        source.className === (data.preparedForClass ?? data.spellcastingClass) &&
        source.spellcastingAbility === data.spellcastingAbility)) legacy.delete(id);
      continue;
    }
    free.add(id);
  }
  for (const id of legacy) free.add(id);
  return free;
}

/** Repair only when the usual two additions cannot fill a normal prepared
 * list. A fresh Wizard starts with six spells. On older sheets fill just
 * the preparation gap, never awarding an extra level's spell choices. */
export function dnd5eSrdAdvancementWizardBook(
  actor: Actor, spellItems: readonly Item[] = [], freeIds: readonly string[] = [],
): AdvancementWizardBook | undefined {
  const level = dnd5eSrdClassLevel(actor, "Wizard");
  if (level < 1 || level >= 20) return;
  const prior = dnd5eSrdSpellcastingClassProfile("Wizard", level)!;
  const next = dnd5eSrdSpellcastingClassProfile("Wizard", level + 1)!;
  const eligible = new Set(dnd5eSrdAdvancementSpells("Wizard", prior.maxSpellLevel).map(({ id }) => id));
  const casting = isRecord(actor.data.spellcasting) ? actor.data.spellcasting : {};
  const stored = casting.spellbookSpells ?? actor.data.spellbookSpells ?? [];
  const book = new Set<string>();
  if (!Array.isArray(stored) || stored.some((id) => typeof id !== "string" || !eligible.has(normalizedSpellId(id)))) {
    return { spellIds: [], issue: "The existing book contains an unknown or ineligible Wizard spell. Review the spellbook with your GM before advancing." };
  }
  for (const id of stored) book.add(normalizedSpellId(id));
  const free = dnd5eSrdAdvancementAlwaysPrepared(actor, spellItems, prior.spellcastingAbility, freeIds);
  const missing = () => next.preparedSpellCapacity - next.spellbookAdditions - [...book].filter((id) => !free.has(id)).length;
  if (missing() <= 0) return { spellIds: [...book] };

  // Older templates sometimes kept the prepared list or individual spells
  // without a book. Preserve those choices before offering anything new.
  for (const id of dnd5eSrdPreparedSpellIdsForClass(actor, "Wizard")) {
    if (eligible.has(id) && !free.has(id)) book.add(id);
  }
  for (const item of spellItems) {
    if (item.type !== "spell" || item.campaignId !== actor.campaignId || item.actorId !== actor.id || item.systemId !== actor.systemId) continue;
    const value = item.data.compendiumId ?? item.data.compendiumEntryId;
    const id = typeof value === "string" ? normalizedSpellId(value) : "";
    if (eligible.has(id) && !free.has(id) && dnd5eSrdWizardSpellOrigin(actor, item.data)) book.add(id);
  }
  const spellIds = [...book];
  const gap = missing();
  if (gap <= 0) return { spellIds };
  const count = level === 1 ? Math.max(gap, prior.spellbookAdditions - book.size) : gap;
  if (count + book.size > 6 + 2 * (level - 1)) {
    return { spellIds, issue: "Too many entries in this book are always prepared. Review the spell grants with your GM before advancing." };
  }
  return { spellIds, recovery: { count, maxSpellLevel: prior.maxSpellLevel } };
}

function spellAdvancementPlan(
  request: Dnd5eSrdAdvancementPreviewRequest,
  className: string,
  nextClassLevel: number,
  envelope: Dnd5eSrdRulesPreviewEnvelope,
  spellItems: readonly Item[],
): Dnd5eSrdSpellAdvancementPlan | undefined {
  const requested = request.wizardSpellbookRecovery !== undefined || request.classCantripChoices !== undefined || request.wizardSpellbookAdditions !== undefined || request.classPreparedSpellChoices !== undefined;
  const profile = dnd5eSrdSpellcastingClassProfile(className, nextClassLevel);
  if (!profile) {
    if (!requested) return undefined;
    if (request.wizardSpellbookRecovery !== undefined) block(envelope, "/wizardSpellbookRecovery", "rules.choice_not_available", "Only an incomplete existing Wizard spellbook can be restored.");
    if (request.classCantripChoices !== undefined) block(envelope, "/classCantripChoices", "rules.choice_not_available", `${className} does not gain a class cantrip here.`);
    if (request.wizardSpellbookAdditions !== undefined) block(envelope, "/wizardSpellbookAdditions", "rules.choice_not_available", `${className} does not gain Wizard spellbook additions.`);
    if (request.classPreparedSpellChoices !== undefined) block(envelope, "/classPreparedSpellChoices", "rules.choice_not_available", `${className} is not an SRD spellcasting class.`);
    return undefined;
  }
  const { className: canonicalClassName, preparedSpellCapacity, maxSpellLevel } = profile;
  const alwaysPrepared = dnd5eSrdAdvancementAlwaysPrepared(request.actor, spellItems, profile.spellcastingAbility, request.serverAlwaysPreparedSpellIds);
  for (const id of profile.alwaysPreparedSpellIds) alwaysPrepared.add(id);
  const cantripIds = (request.classCantripChoices ?? []).map(normalizedSpellId);
  if (request.classCantripChoices !== undefined) {
    const choices = dnd5eSrdAdvancementCantrips(request.actor, canonicalClassName, nextClassLevel, [...alwaysPrepared]);
    if (!choices) block(envelope, "/classCantripChoices", "rules.choice_not_available", `${canonicalClassName} level ${nextClassLevel} does not add cantrips.`);
    else if (cantripIds.length !== choices.additions) block(envelope, "/classCantripChoices", "rules.invalid_count", `Choose exactly ${choices.additions} new ${canonicalClassName} cantrip(s).`);
    else if (new Set(cantripIds).size !== cantripIds.length) block(envelope, "/classCantripChoices", "rules.duplicate_spell", "Cantrip choices cannot repeat a spell.");
    else if (cantripIds.some((id) => !choices.options.some((option) => option.id === id))) {
      block(envelope, "/classCantripChoices", "rules.choice_not_available", `Choose new cantrips from the ${canonicalClassName} list. Existing grants do not count.`);
    }
  }
  const preparedSpellIds = (request.classPreparedSpellChoices ?? []).map(normalizedSpellId);
  const wizardSpellbookAdditions = (request.wizardSpellbookAdditions ?? []).map(normalizedSpellId);
  if (request.classPreparedSpellChoices === undefined) {
    block(envelope, "/classPreparedSpellChoices", "rules.choice_required", `${canonicalClassName} level ${nextClassLevel} requires a complete prepared-spell list of ${preparedSpellCapacity} spells.`);
  } else if (preparedSpellIds.length !== preparedSpellCapacity) {
    block(envelope, "/classPreparedSpellChoices", "rules.invalid_count", `Choose exactly ${preparedSpellCapacity} normal ${canonicalClassName} prepared spells.`);
  }
  if (new Set(preparedSpellIds).size !== preparedSpellIds.length) {
    block(envelope, "/classPreparedSpellChoices", "rules.duplicate_spell", "Prepared-spell choices cannot repeat a spell.");
  }

  if (profile.spellbookAdditions > 0) {
    if (request.wizardSpellbookAdditions === undefined) {
      block(envelope, "/wizardSpellbookAdditions", "rules.choice_required", `Wizard level ${nextClassLevel} requires exactly ${profile.spellbookAdditions} new spellbook spells.`);
    } else if (wizardSpellbookAdditions.length !== profile.spellbookAdditions) {
      block(envelope, "/wizardSpellbookAdditions", "rules.invalid_count", `Choose exactly ${profile.spellbookAdditions} new Wizard spellbook spells.`);
    }
    if (new Set(wizardSpellbookAdditions).size !== wizardSpellbookAdditions.length) {
      block(envelope, "/wizardSpellbookAdditions", "rules.duplicate_spell", "Wizard spellbook additions cannot repeat a spell.");
    }
  } else if (request.wizardSpellbookAdditions !== undefined) {
    block(envelope, "/wizardSpellbookAdditions", "rules.choice_not_available", "Only Wizard advancement gains spellbook additions.");
  }

  const validateClassSpell = (spellId: string, path: string): void => {
    const entry = dnd5eSrdCompendiumEntry(spellId);
    if (entry?.type !== "spell") {
      block(envelope, path, "rules.unknown_spell", `${spellId || "The selected spell"} is not a canonical D&D 5.5e SRD spell.`);
      return;
    }
    const classes = Array.isArray(entry.data.classes) ? entry.data.classes.filter((value): value is string => typeof value === "string") : [];
    if (!classes.some((value) => value.toLowerCase() === canonicalClassName.toLowerCase())) {
      block(envelope, path, "rules.outside_class_list", `${entry.name} is not a ${canonicalClassName} spell.`);
    }
    const level = typeof entry.data.level === "number" && Number.isInteger(entry.data.level) ? entry.data.level : -1;
    if (level < 1 || level > maxSpellLevel) {
      block(envelope, path, "rules.spell_level_unavailable", `${entry.name} is not an available level 1-${maxSpellLevel} ${canonicalClassName} spell.`);
    }
  };
  preparedSpellIds.forEach((spellId, index) => validateClassSpell(spellId, `/classPreparedSpellChoices/${index}`));
  wizardSpellbookAdditions.forEach((spellId, index) => validateClassSpell(spellId, `/wizardSpellbookAdditions/${index}`));

  const book = canonicalClassName === "Wizard"
    ? dnd5eSrdAdvancementWizardBook(request.actor, spellItems, request.serverAlwaysPreparedSpellIds)
    : undefined;
  const currentSpellbook = new Set(book?.spellIds);
  const recovery = (request.wizardSpellbookRecovery ?? []).map(normalizedSpellId);
  if (book?.issue) block(envelope, "/wizardSpellbookRecovery", "rules.invalid_spellbook", book.issue);
  else if (book?.recovery) {
    const { count, maxSpellLevel: limit } = book.recovery;
    if (recovery.length !== count) {
      block(envelope, "/wizardSpellbookRecovery", request.wizardSpellbookRecovery ? "rules.invalid_count" : "rules.choice_required", `Restore exactly ${count} prior Wizard spell(s) of level ${limit} or lower.`);
    }
    const eligible = new Set(dnd5eSrdAdvancementSpells("Wizard", limit).map(({ id }) => id));
    for (const [index, id] of recovery.entries()) {
      if (!eligible.has(id) || alwaysPrepared.has(id) || currentSpellbook.has(id)) {
        block(envelope, `/wizardSpellbookRecovery/${index}`, "rules.choice_not_available", "Choose distinct, missing Wizard spells available before this level. Always-prepared spells cannot fill the gap.");
      }
      currentSpellbook.add(id);
    }
  } else if (request.wizardSpellbookRecovery !== undefined) {
    block(envelope, "/wizardSpellbookRecovery", "rules.choice_not_available", "Only an incomplete existing Wizard spellbook can be restored.");
  }
  for (const [index, spellId] of wizardSpellbookAdditions.entries()) {
    if (currentSpellbook.has(spellId)) block(envelope, `/wizardSpellbookAdditions/${index}`, "rules.spell_already_known", `${spellId} is already in this Wizard's spellbook.`);
  }
  const resultingSpellbookSpellIds = canonicalClassName === "Wizard"
    ? [...new Set([...currentSpellbook, ...wizardSpellbookAdditions])]
    : [];
  if (canonicalClassName === "Wizard") {
    const resultingBook = new Set(resultingSpellbookSpellIds);
    preparedSpellIds.forEach((spellId, index) => {
      if (!resultingBook.has(spellId)) block(envelope, `/classPreparedSpellChoices/${index}`, "rules.wizard_spellbook_required", `${spellId} is not in the resulting Wizard spellbook.`);
    });
  }

  preparedSpellIds.forEach((spellId, index) => {
    if (alwaysPrepared.has(spellId)) block(envelope, `/classPreparedSpellChoices/${index}`, "rules.always_prepared_excluded", `${spellId} is always prepared and does not consume normal preparation capacity.`);
  });

  const replacementLimit = dnd5eSrdSpellReplacementLimit(canonicalClassName);
  if (typeof replacementLimit === "number" && nextClassLevel > 1) {
    const currentSpellIds = dnd5eSrdPreparedSpellIdsForClass(request.actor, canonicalClassName).filter((id) => !alwaysPrepared.has(id));
    const replacementCount = dnd5eSrdSpellReplacementCount(currentSpellIds, preparedSpellIds, preparedSpellCapacity);
    if (replacementCount > replacementLimit) {
      block(
        envelope,
        "/classPreparedSpellChoices",
        "rules.spell_replacement_limit",
        profile.acquisitionMode === "prepared-class-level"
          ? `${canonicalClassName} can replace only one known spell when gaining a class level; this list replaces ${replacementCount}.`
          : `${canonicalClassName} can replace one prepared spell per Long Rest. Keep at least ${Math.max(0, currentSpellIds.length - replacementLimit)} current spells.`
      );
    }
  }

  if (envelope.blockers.length > 0) return undefined;
  return {
    className: canonicalClassName,
    classLevel: nextClassLevel,
    spellcastingAbility: profile.spellcastingAbility,
    acquisitionMode: profile.acquisitionMode,
    maxSpellLevel,
    preparedSpellCapacity,
    preparedSpellIds,
    ...(cantripIds.length ? { cantripIds } : {}),
    wizardSpellbookAdditions,
    ...(recovery.length ? { wizardSpellbookRecovery: recovery } : {}),
    resultingSpellbookSpellIds,
    ...dnd5eSrdAdvancementSpellGrants(profile, preparedSpellIds, resultingSpellbookSpellIds, cantripIds)
  };
}

function previewAdvancement(request: Dnd5eSrdAdvancementPreviewRequest, envelope: Dnd5eSrdRulesPreviewEnvelope, spellItems: readonly Item[]): Dnd5eSrdRulesPreviewEnvelope {
  if (envelope.blockers.length > 0) return finalize(envelope);
  const raw = request as unknown as Record<string, unknown>;
  if (raw.optionId !== undefined && typeof raw.optionId !== "string") block(envelope, "/optionId", "schema.string", "Advancement option id must be a string.");
  if (raw.className !== undefined && typeof raw.className !== "string") block(envelope, "/className", "schema.string", "Class name must be a string.");
  if (raw.subclassId !== undefined && typeof raw.subclassId !== "string") block(envelope, "/subclassId", "schema.string", "Subclass id must be a string.");
  if (raw.weaponMasteryChoices !== undefined && (!Array.isArray(raw.weaponMasteryChoices) || raw.weaponMasteryChoices.some((value) => typeof value !== "string"))) {
    block(envelope, "/weaponMasteryChoices", "schema.string_array", "Weapon Mastery choices must be a list of weapon identifiers.");
  }
  if (raw.classCantripChoices !== undefined && (!Array.isArray(raw.classCantripChoices) || raw.classCantripChoices.some((value) => typeof value !== "string" || !value.trim()))) {
    block(envelope, "/classCantripChoices", "schema.string_array", "New cantrip choices must be a list of non-empty spell identifiers.");
  }
  if (raw.wizardSpellbookRecovery !== undefined && (!Array.isArray(raw.wizardSpellbookRecovery) || raw.wizardSpellbookRecovery.some((id) => typeof id !== "string" || !id.trim()))) {
    block(envelope, "/wizardSpellbookRecovery", "schema.string_array", "Wizard spellbook recovery must be a list of non-empty spell identifiers.");
  }
  if (raw.wizardSpellbookAdditions !== undefined && (!Array.isArray(raw.wizardSpellbookAdditions) || raw.wizardSpellbookAdditions.some((value) => typeof value !== "string" || !value.trim()))) {
    block(envelope, "/wizardSpellbookAdditions", "schema.string_array", "Wizard spellbook additions must be a list of non-empty spell identifiers.");
  }
  if (raw.classPreparedSpellChoices !== undefined && (!Array.isArray(raw.classPreparedSpellChoices) || raw.classPreparedSpellChoices.some((value) => typeof value !== "string" || !value.trim()))) {
    block(envelope, "/classPreparedSpellChoices", "schema.string_array", "Prepared-spell choices must be a list of non-empty spell identifiers.");
  }
  if (raw.serverAlwaysPreparedSpellIds !== undefined && (!Array.isArray(raw.serverAlwaysPreparedSpellIds) || raw.serverAlwaysPreparedSpellIds.some((value) => typeof value !== "string" || !value.trim()))) {
    block(envelope, "/serverAlwaysPreparedSpellIds", "schema.string_array", "Server-derived always-prepared spells must be a list of non-empty spell identifiers.");
  }
  if (raw.featId !== undefined && typeof raw.featId !== "string") block(envelope, "/featId", "schema.string", "Feat id must be a string.");
  if (raw.hitPointRoll !== undefined && typeof raw.hitPointRoll !== "number") block(envelope, "/hitPointRoll", "schema.number", "Hit Point roll must be a number.");
  if (raw.abilityChoices !== undefined && (!isRecord(raw.abilityChoices) || Object.values(raw.abilityChoices).some((value) => typeof value !== "number"))) {
    block(envelope, "/abilityChoices", "schema.number_map", "Ability choices must map ability names to numbers.");
  }
  if (envelope.blockers.length > 0) return finalize(envelope);
  const optionId = typeof request.optionId === "string" ? request.optionId : "level-up";
  if (request.hitPointMode !== "fixed" && request.hitPointMode !== "roll") block(envelope, "/hitPointMode", "rules.choice_required", "Choose fixed or rolled Hit Points.");
  const requestedClassName = request.className?.trim() || dnd5eSrdAdvancementClassName(request.actor);
  const classProfile = dnd5eSrdClassAdvancementProfile(request.actor, requestedClassName);
  if (!classProfile) {
    block(envelope, "/className", "rules.unsupported_class", `${requestedClassName} has no reviewed advancement progression attached to this actor.`);
    return finalize(envelope);
  }
  const className = classProfile.name;
  const eligibility = dnd5eSrdCanMulticlassInto(request.actor, className);
  if (!eligibility.eligible) {
    block(envelope, "/className", "rules.class_ineligible", eligibility.reasons.join("; "));
    return finalize(envelope);
  }
  const nextClassLevel = dnd5eSrdClassLevel(request.actor, className) + 1;
  const nextCharacterLevel = dnd5eSrdCharacterLevel(request.actor) + 1;
  const featGrant = dnd5eSrdAdvancementFeatGrant(className, nextClassLevel, request.actor);
  const grantsFeat = featGrant !== undefined;
  const subclassId = dnd5eSrdStoredSubclassId(request.actor, className) ?? request.subclassId;
  const styles = dnd5eFightingStyleChoices(className, nextClassLevel, subclassId, dnd5eLearnedFightingStyles(request.actor.data));
  const style = styles?.find(({ id }) => id === request.fightingStyle);
  if (request.fightingStyle !== undefined && !style) {
    block(envelope, "/fightingStyle", "rules.choice_not_available", styles?.length
      ? "Choose a new Fighting Style: " + styles.map(({ name }) => name).join(", ") + "."
      : `${className} level ${nextClassLevel} has no new Fighting Style available.`);
  }
  const training = dnd5eSrdMulticlassTraining(request.actor, className);
  for (const [field, options, label] of [
    ["multiclassSkillId", training?.skillChoices, "skill"],
    ["multiclassToolId", training?.toolChoices, "instrument"]
  ] as const) {
    const selection = request[field];
    if (selection === undefined && options?.length) block(envelope, `/${field}`, "rules.choice_required", `Choose a new ${className} ${label} proficiency.`);
    if (selection !== undefined && !options?.includes(selection)) block(envelope, `/${field}`, "rules.choice_not_available", `That ${label} is not an available ${className} multiclass proficiency.`);
  }
  const needsSubclass = nextClassLevel >= classProfile.subclassSelectionLevel && !dnd5eSrdStoredSubclassId(request.actor, className);
  if (needsSubclass && !request.subclassId) block(envelope, "/subclassId", "rules.choice_required", `${className} level ${nextClassLevel} requires an explicit subclass choice.`);
  if (!needsSubclass && request.subclassId) block(envelope, "/subclassId", "rules.choice_not_available", `Choose a subclass once, at ${className} level ${classProfile.subclassSelectionLevel}.`);
  if (request.subclassId) {
    const selected = request.subclassId.toLowerCase();
    if (!dnd5eSrdSubclassOptionsForActor(request.actor, className).some((option) => option.selectionLevel <= nextClassLevel && (option.id.toLowerCase() === selected || option.name.toLowerCase() === selected))) {
      block(envelope, "/subclassId", "rules.unknown_subclass", `${request.subclassId} is not an available subclass for ${className}.`);
    }
  }
  if (request.skillExpertiseChoices !== undefined || request.bonusSkillChoices !== undefined) {
    const { issue } = reviewAdvancementSkills(dnd5eSrdAdvancementSkillPool(request.actor), className, nextClassLevel, subclassId, request);
    if (issue) block(envelope, "/" + issue.field, "rules.choice_not_available", issue.message);
  }
  const priorMasteryCount = dnd5eSrdWeaponMasteryChoiceCount(className, nextClassLevel - 1);
  const requiredMasteryCount = dnd5eSrdWeaponMasteryChoiceCount(className, nextClassLevel);
  const storedMasteryIds = dnd5eSrdStoredWeaponMasteryIds(request.actor, className);
  const needsMasterySelection = requiredMasteryCount > 0 && (requiredMasteryCount !== priorMasteryCount || storedMasteryIds.length !== requiredMasteryCount);
  if (needsMasterySelection && request.weaponMasteryChoices === undefined) {
    block(envelope, "/weaponMasteryChoices", "rules.choice_required", `${className} level ${nextClassLevel} requires an explicit complete selection of ${requiredMasteryCount} Weapon Mastery weapons.`);
  } else if (!needsMasterySelection && request.weaponMasteryChoices !== undefined) {
    block(envelope, "/weaponMasteryChoices", "rules.choice_not_available", `${className} level ${nextClassLevel} does not gain or require a Weapon Mastery selection.`);
  }
  if (request.weaponMasteryChoices !== undefined) {
    const normalized = request.weaponMasteryChoices.map((weaponId) => weaponId.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));
    if (normalized.length !== requiredMasteryCount) block(envelope, "/weaponMasteryChoices", "rules.invalid_count", `Choose exactly ${requiredMasteryCount} ${className} Weapon Mastery weapons.`);
    if (new Set(normalized).size !== normalized.length) block(envelope, "/weaponMasteryChoices", "rules.duplicate_weapon", "Weapon Mastery choices cannot repeat a weapon.");
    const eligible = new Set(dnd5eSrdWeaponMasteryEligibleWeaponIds(className));
    if (normalized.some((weaponId) => !eligible.has(weaponId))) block(envelope, "/weaponMasteryChoices", "rules.outside_proficiency", `Choose weapons eligible for ${className} Weapon Mastery.`);
  }
  if (grantsFeat && !request.featId) block(envelope, "/featId", "rules.choice_required", `${className} level ${nextClassLevel} requires a feat or Ability Score Improvement choice.`);
  if (!grantsFeat && request.featId) block(envelope, "/featId", "rules.choice_not_available", `${className} level ${nextClassLevel} does not grant a feat or Ability Score Improvement.`);
  if (!grantsFeat && request.abilityChoices !== undefined) block(envelope, "/abilityChoices", "rules.choice_not_available", "Ability choices are only valid at a feat-granting class level.");
  if (grantsFeat && request.featId) {
    const eligibility = dnd5eSrdAdvancementFeatEligibility(request.actor, request.featId, { nextClassLevel, nextCharacterLevel });
    if (!eligibility.eligible) block(envelope, "/featId", "rules.feat_ineligible", eligibility.reasons.join("; "));
  }
  if (request.hitPointMode === "fixed" && request.hitPointRoll !== undefined) block(envelope, "/hitPointRoll", "rules.roll_not_allowed", "A fixed Hit Point advancement cannot include a roll result.");
  if (request.hitPointMode === "roll" && request.hitPointRoll === undefined) {
    envelope.serverRolls.push({ id: "advancement.hit-points", path: "/hitPointRoll", formula: `1${dnd5eSrdClassHitDieSize(className, request.actor)}`, reason: `Roll ${className} Hit Points on the server.` });
  }
  const spellPlan = spellAdvancementPlan(request, className, nextClassLevel, envelope, spellItems);
  if (envelope.blockers.length > 0 || envelope.serverRolls.length > 0) return finalize(envelope);
  try {
    const actor = cloneValue(request.actor);
    const choices = {
      ...(request.hitPointMode === "roll" ? { hitPointRoll: request.hitPointRoll } : {}),
      ...(request.subclassId ? { subclassId: request.subclassId } : {}),
      ...(request.multiclassSkillId ? { multiclassSkillId: request.multiclassSkillId } : {}),
      skillExpertiseChoices: request.skillExpertiseChoices,
      bonusSkillChoices: request.bonusSkillChoices,
      ...(style ? { fightingStyle: style.id } : {}),
      ...(request.multiclassToolId ? { multiclassToolId: request.multiclassToolId } : {}),
      ...(request.weaponMasteryChoices ? { weaponMasteryChoices: [...request.weaponMasteryChoices] } : {})
    };
    const defaultClassName = dnd5eSrdAdvancementClassName(actor);
    let proposedData = request.className && className.toLowerCase() !== defaultClassName.toLowerCase()
      ? applyDnd5eSrdMulticlassLevel(actor, className, choices)
      : applyDnd5eSrdAdvancement(actor, optionId, choices);
    if (request.featId) proposedData = applyDnd5eSrdFeat(
      { ...actor, data: proposedData },
      request.featId,
      { abilities: cloneValue(request.abilityChoices), advancement: { nextClassLevel, nextCharacterLevel } }
    );
    if (spellPlan) {
      const spellcasting = isRecord(proposedData.spellcasting) ? cloneValue(proposedData.spellcasting) : {};
      const preparedSpellCapacityByClass = isRecord(spellcasting.preparedSpellCapacityByClass) ? cloneValue(spellcasting.preparedSpellCapacityByClass) : {};
      const preparedSpellsByClass = isRecord(spellcasting.preparedSpellsByClass) ? cloneValue(spellcasting.preparedSpellsByClass) : {};
      const spellcastingAbilityByClass = isRecord(spellcasting.spellcastingAbilityByClass) ? cloneValue(spellcasting.spellcastingAbilityByClass) : {};
      // Preserve the first caster's legacy flat list on entry to a second
      // class. Subsequent swaps and class-level limits use the keyed lists.
      for (const current of dnd5eSrdActorClassLevels(actor)) {
        const previous = dnd5eSrdSpellcastingClassProfile(current.className, current.level);
        if (!previous) continue;
        const storedName = Object.keys(preparedSpellsByClass).find((key) => key.toLowerCase() === previous.className.toLowerCase());
        if (storedName && storedName !== previous.className) delete preparedSpellsByClass[storedName];
        preparedSpellsByClass[previous.className] = dnd5eSrdPreparedSpellIdsForClass(actor, previous.className);
        preparedSpellCapacityByClass[previous.className] ??= { classLevel: previous.classLevel, capacity: previous.preparedSpellCapacity };
        spellcastingAbilityByClass[previous.className] ??= previous.spellcastingAbility;
      }
      preparedSpellCapacityByClass[spellPlan.className] = { classLevel: spellPlan.classLevel, capacity: spellPlan.preparedSpellCapacity };
      preparedSpellsByClass[spellPlan.className] = [...spellPlan.preparedSpellIds];
      spellcastingAbilityByClass[spellPlan.className] = spellPlan.spellcastingAbility;
      if (spellPlan.alwaysPreparedSpellIds) {
        const held = Array.isArray(spellcasting.alwaysPreparedSpells) ? spellcasting.alwaysPreparedSpells : [];
        spellcasting.alwaysPreparedSpells = [...new Set([...held, ...spellPlan.alwaysPreparedSpellIds])];
      }
      const multiclass = dnd5eSrdActorClassLevels({ data: proposedData }).length > 1;
      if (spellPlan.cantripIds?.length) {
        const cantripsByClass = isRecord(spellcasting.cantripsByClass) ? cloneValue(spellcasting.cantripsByClass) : {};
        for (const { className } of dnd5eSrdActorClassLevels(actor)) {
          const held = dnd5eSrdKnownClassCantrips(actor, className);
          if (held.length) cantripsByClass[className] = held;
        }
        const updated = [...dnd5eSrdKnownClassCantrips(actor, spellPlan.className), ...spellPlan.cantripIds];
        cantripsByClass[spellPlan.className] = updated;
        spellcasting.cantripsByClass = cantripsByClass;
        if (!multiclass || spellcasting.className === spellPlan.className) spellcasting.cantrips = [...updated];
      }
      proposedData = {
        ...proposedData,
        spellcasting: {
          ...spellcasting,
          preparedSpellCapacityByClass,
          preparedSpellsByClass,
          spellcastingAbilityByClass,
          ...(!multiclass ? {
            preparedSpellCapacity: spellPlan.preparedSpellCapacity,
            preparedSpellCapacityLevel: spellPlan.classLevel,
            preparedSpells: [...spellPlan.preparedSpellIds],
            ability: spellPlan.spellcastingAbility,
            className: spellPlan.className
          } : {}),
          ...(spellPlan.className === "Wizard" ? { spellbookSpells: [...spellPlan.resultingSpellbookSpellIds] } : {})
        }
      };
    }
    envelope.proposedData = cloneValue(proposedData);
    envelope.changes = diffData(request.actor.data, proposedData, "advancement");
    envelope.details = { optionId, className, nextClassLevel, grantsFeat, featGrant, hitPointMode: request.hitPointMode, ...(style ? { fightingStyle: style.id } : {}), ...(request.subclassId ? { subclassId: request.subclassId } : {}), ...(request.weaponMasteryChoices ? { weaponMasteryChoices: [...request.weaponMasteryChoices] } : {}), ...(request.featId ? { featId: request.featId } : {}), ...(spellPlan ? { spellAdvancement: cloneValue(spellPlan) } : {}) };
  } catch (error) {
    block(envelope, "", "rules.preview_rejected", error instanceof Error ? error.message : "Advancement preview failed.");
  }
  return finalize(envelope);
}

function previewRest(request: Dnd5eSrdRestPreviewRequest, envelope: Dnd5eSrdRulesPreviewEnvelope): Dnd5eSrdRulesPreviewEnvelope {
  if (envelope.blockers.length > 0) return finalize(envelope);
  const raw = request as unknown as Record<string, unknown>;
  if (raw.hitDice !== undefined && !Array.isArray(raw.hitDice)) block(envelope, "/hitDice", "schema.array", "Hit Point Dice selections must be an array.");
  if (raw.arcaneRecovery !== undefined && (!isRecord(raw.arcaneRecovery) || Object.values(raw.arcaneRecovery).some((value) => typeof value !== "number"))) {
    block(envelope, "/arcaneRecovery", "schema.number_map", "Arcane Recovery must map slot levels to numbers.");
  }
  if (envelope.blockers.length > 0) return finalize(envelope);
  if (request.restType !== "short" && request.restType !== "long") block(envelope, "/restType", "rules.rest_type", "Rest type must be short or long.");
  const selections = Array.isArray(request.hitDice) ? request.hitDice : [];
  if (request.restType === "long" && selections.length > 0) block(envelope, "/hitDice", "rules.choice_not_available", "Hit Point Dice can only be spent during a Short Rest.");
  if (selections.length > 20) block(envelope, "/hitDice", "rules.selection_limit", "A Short Rest can spend at most 20 Hit Point Dice at once.");
  const pools = dnd5eSrdHitDicePools(request.actor);
  const fallbackClass = dnd5eSrdAdvancementClassName(request.actor);
  const poolSelections = new Map<string, number>();
  selections.forEach((selection, index) => {
    if (!isRecord(selection)) {
      block(envelope, `/hitDice/${index}`, "schema.object", "Each Hit Point Die selection must be an object.");
      return;
    }
    if (selection.className !== undefined && typeof selection.className !== "string") {
      block(envelope, `/hitDice/${index}/className`, "schema.string", "Class name must be a string.");
      return;
    }
    if (selection.roll !== undefined && typeof selection.roll !== "number") {
      block(envelope, `/hitDice/${index}/roll`, "schema.number", "Hit Point Die result must be a number.");
      return;
    }
    const selectedClass = typeof selection.className === "string" ? selection.className.trim() : undefined;
    if (pools.length > 1 && !selectedClass) {
      block(envelope, `/hitDice/${index}/className`, "rules.choice_required", "Choose the class Hit Point Dice pool.");
      return;
    }
    const pool = selectedClass ? pools.find((entry) => entry.className.toLowerCase() === selectedClass.toLowerCase()) : pools[0];
    const className = pool?.className ?? selectedClass ?? fallbackClass;
    const dieSize = pool?.size ?? dnd5eSrdClassHitDieSize(className);
    if (!pool && pools.length > 0) block(envelope, `/hitDice/${index}/className`, "rules.hit_dice_pool_missing", `No Hit Point Dice pool exists for ${className}.`);
    if (pool) {
      const count = (poolSelections.get(pool.className) ?? 0) + 1;
      poolSelections.set(pool.className, count);
      if (count > pool.current) block(envelope, `/hitDice/${index}`, "rules.hit_dice_exhausted", `${pool.className} has only ${pool.current} Hit Point Dice remaining.`);
    }
    if (selection.roll === undefined) envelope.serverRolls.push({ id: `rest.hit-die.${index}`, path: `/hitDice/${index}/roll`, formula: `1${dieSize}`, reason: `Roll the selected ${className} Hit Point Die on the server.` });
  });
  if (envelope.blockers.length > 0 || envelope.serverRolls.length > 0) return finalize(envelope);
  try {
    const hitDice: NonNullable<SystemRestOptions["hitDice"]> = selections.map((selection) => ({ ...(selection.className ? { className: selection.className } : {}), roll: selection.roll! }));
    const result = applyDnd5eSrdRest(cloneValue(request.actor), request.restType, { ...(request.arcaneRecovery ? { arcaneRecovery: cloneValue(request.arcaneRecovery) } : {}), ...(request.restType === "short" ? { hitDice } : {}) });
    envelope.proposedData = cloneValue(result.data);
    envelope.changes = diffData(request.actor.data, result.data, "rest");
    envelope.details = { restType: request.restType, recovered: cloneValue(result.recovered), removedConditions: cloneValue(result.removedConditions) };
  } catch (error) {
    block(envelope, "", "rules.preview_rejected", error instanceof Error ? error.message : "Rest preview failed.");
  }
  return finalize(envelope);
}

/** A successful concentration save leaves the pending proposal unchanged, including temporary HP. */
function reviewDamageSaves(
  request: Dnd5eSrdTypedDamagePreviewRequest,
  envelope: Dnd5eSrdRulesPreviewEnvelope,
  damage: number,
  pending: RulesResolutionPendingSave[]
) {
  const { actor, successfulConcentrationSave: reported } = request;
  const save = pending.length === 1 ? pending[0] : undefined;
  const check = save?.actorId === actor.id && save.ability === "constitution" && typeof save.dc === "number" &&
    isRecord(actor.data.rulesEngine) && isRecord(actor.data.rulesEngine.concentration) && damage > 0
    ? { actorId: actor.id, expectedActorUpdatedAt: actor.updatedAt, damage, dc: save.dc }
    : undefined;
  const passed = Boolean(check && reported && reported.actorId === check.actorId &&
    reported.expectedActorUpdatedAt === check.expectedActorUpdatedAt && reported.damage === check.damage && reported.dc === check.dc);
  if (reported !== undefined && !passed) {
    block(envelope, "/successfulConcentrationSaves", "rules.concentration_check_changed", "The recorded save no longer matches the character or hit. Review the damage again.");
  }
  if (!passed) for (const save of pending) block(envelope, "", "rules.save_required", save.reason);
  return { pendingSaves: passed ? [] : cloneValue(pending), ...(check ? { concentrationCheck: { ...check, passed } } : {}) };
}

/** Resolve an incoming hit before any concentration effects are removed. A
 * simultaneous batch must evaluate every defense against the pre-hit state. */
export function applyDnd5eSrdDamageComponents(
  actor: Actor, items: Item[], components: readonly Dnd5eSrdDamageComponent[],
  options: { criticalHit?: boolean; now: string },
) {
  if (!components.length || components.some(({ damageType, amount }) =>
    !DND_DAMAGE_TYPES.has(damageType.trim().toLowerCase()) || !Number.isSafeInteger(amount) || amount < 0
  )) throw new Error("Each component requires a supported damage type and nonnegative whole amount");
  const result = dnd5eSrdResolveDamageComponents(actor, items, components, { criticalHit: options.criticalHit === true });
  const hp = isRecord(actor.data.hp) ? actor.data.hp : {};
  const temporaryKey = ["temporaryHitPoints", "temporaryHp", "tempHp"].find((key) => key in actor.data) ?? "temporaryHitPoints";
  const temporaryValue = actor.data[temporaryKey];
  if (!result.totalDamage) return { result, damaged: actor.data };
  const temporaryChange = result.absorbedByTemporaryHitPoints > 0 ? {
    [temporaryKey]: isRecord(temporaryValue) ? { ...temporaryValue, current: result.temporaryHitPointsAfter } : result.temporaryHitPointsAfter,
  } : {};
  // Keep counters, condition timestamps and stability when only temporary HP changed.
  if (result.totalDamage === result.absorbedByTemporaryHitPoints) {
    return { result, damaged: { ...actor.data, ...temporaryChange } };
  }
  const conditions = (Array.isArray(actor.data.conditions) ? actor.data.conditions : []).filter((condition) => {
    const id = typeof condition === "string" ? condition : isRecord(condition) && typeof condition.id === "string" ? condition.id : undefined;
    return id !== "unconscious" && id !== "stable" && id !== "dead";
  });
  for (const conditionId of result.lifecycle.conditionIds) conditions.push({ id: conditionId, appliedAt: options.now });
  const damaged = {
    ...actor.data, ...temporaryChange,
    hp: { ...hp, current: result.hitPointsAfter },
    conditions,
    deathSaves: { successes: result.lifecycle.deathSaveSuccesses, failures: result.lifecycle.deathSaveFailures },
    lifeState: result.lifecycle.state,
    ...(result.lifecycle.state === "defeated" || result.lifecycle.state === "dead" ? { defeated: true } : {})
  };
  return { result, damaged };
}

function previewTypedDamage(request: Dnd5eSrdTypedDamagePreviewRequest, envelope: Dnd5eSrdRulesPreviewEnvelope): Dnd5eSrdRulesPreviewEnvelope {
  if (envelope.blockers.length > 0) return finalize(envelope);
  // A standalone damage request must have an eligible target, even when
  // the amount still needs a roll. It has no prior hit to finish resolving.
  if (dnd5eSrdActorIsDead(request.actor)) {
    block(envelope, "", "rules.preview_rejected", "Exclude characters who are already dead or defeated before applying damage.");
    return finalize(envelope);
  }
  const rawCriticalHit = (request as unknown as Record<string, unknown>).criticalHit;
  if (rawCriticalHit !== undefined && typeof rawCriticalHit !== "boolean") {
    block(envelope, "/criticalHit", "schema.boolean", "Critical hit must be true or false.");
  }
  const rawComponents = (request as unknown as Record<string, unknown>).components;
  const hasComponents = Array.isArray(rawComponents);
  if (rawComponents !== undefined && !Array.isArray(rawComponents)) block(envelope, "/components", "schema.array", "Damage components must be an array.");
  const components = Array.isArray(rawComponents) ? rawComponents.flatMap((value, index) => {
    if (!isRecord(value) || typeof value.damageType !== "string" || typeof value.amount !== "number") {
      block(envelope, `/components/${index}`, "schema.damage_component", "Each component requires a numeric amount and string damage type.");
      return [];
    }
    const damageType = value.damageType.trim().toLowerCase();
    if (!DND_DAMAGE_TYPES.has(damageType)) block(envelope, `/components/${index}/damageType`, "rules.damage_type_unsupported", `${damageType || "The damage type"} is not an automated SRD damage type.`);
    if (!Number.isInteger(value.amount) || value.amount < 0) block(envelope, `/components/${index}/amount`, "rules.damage_amount", "Damage component amounts must be non-negative whole numbers.");
    return [{ amount: value.amount, damageType }];
  }) : [];
  if (hasComponents && components.length === 0) block(envelope, "/components", "rules.selection_required", "Provide at least one typed damage component.");
  if (hasComponents && (request.amount !== undefined || request.damageType !== undefined || request.formula !== undefined)) {
    block(envelope, "", "rules.exclusive_shape", "Use either components or the backward-compatible single amount/damageType fields, not both.");
  }
  const rawDamageType = (request as unknown as Record<string, unknown>).damageType;
  if (!hasComponents && typeof rawDamageType !== "string" && (!Array.isArray(rawDamageType) || rawDamageType.some((value) => typeof value !== "string"))) {
    block(envelope, "/damageType", "schema.string_or_array", "Damage type must be a string or an array of strings.");
  }
  const types = (Array.isArray(rawDamageType) ? rawDamageType : typeof rawDamageType === "string" ? [rawDamageType] : []).map((value) => value.trim().toLowerCase()).filter(Boolean);
  if (!hasComponents && types.length > 1) block(envelope, "/damageType", "rules.manual_resolution_required", "Multiple damage types require an authoritative amount for each component.");
  else if (!hasComponents && types.length !== 1) block(envelope, "/damageType", "rules.damage_type_required", "A single-component preview requires exactly one damage type.");
  else if (!hasComponents && !DND_DAMAGE_TYPES.has(types[0]!)) block(envelope, "/damageType", "rules.damage_type_unsupported", `${types[0] || "The damage type"} is not an automated SRD damage type.`);
  if (!hasComponents && request.amount === undefined) {
    if (typeof request.formula === "string" && request.formula.trim()) envelope.serverRolls.push({ id: "damage.total", path: "/amount", formula: request.formula.trim(), reason: "Roll the damage total on the server before previewing its effects." });
    else block(envelope, "/amount", "rules.roll_result_required", "A server-authoritative damage amount or roll formula is required.");
  } else if (!hasComponents && (!Number.isFinite(request.amount) || !Number.isInteger(request.amount) || (request.amount ?? -1) < 0)) {
    block(envelope, "/amount", "rules.damage_amount", "Damage amount must be a non-negative whole number.");
  }
  if (envelope.blockers.length > 0 || envelope.serverRolls.length > 0) return finalize(envelope);
  try {
    const actor = cloneValue(request.actor);
    const items = cloneValue(request.items ?? []);
    if (hasComponents) {
      const { result, damaged } = applyDnd5eSrdDamageComponents(actor, items, components, {
        criticalHit: request.criticalHit === true, now: "1970-01-01T00:00:00.000Z"
      });
      const concentration = result.totalDamage > 0
        ? resolveDnd5eSrdConcentrationDamage({ ...actor, data: damaged }, result.totalDamage, undefined, "1970-01-01T00:00:00.000Z", "preview-typed-damage")
        : undefined;
      const proposedData = concentration?.data ?? damaged;
      envelope.proposedData = cloneValue(proposedData);
      envelope.changes = diffData(request.actor.data, proposedData, "typed-damage");
      envelope.details = {
        components: cloneValue(result.components), totalDamage: result.totalDamage,
        absorbedByTemporaryHitPoints: result.absorbedByTemporaryHitPoints, criticalHit: request.criticalHit === true,
        ...(result.totalDamage > 0 ? { lifecycle: cloneValue(result.lifecycle) } : {}),
        ...reviewDamageSaves(request, envelope, result.totalDamage, concentration?.pendingSave ? [concentration.pendingSave] : [])
      };
      return finalize(envelope);
    }
    const damageType = types[0]!;
    const result = resolveDnd5eSrdAction({
      actor,
      roll: { id: "preview-typed-damage", label: `${damageType} Damage`, formula: String(request.amount), metadata: { damageType, criticalHit: request.criticalHit === true } },
      targets: [{ actor, items, rollTotal: request.amount }],
      options: { applyEffect: true, commit: false, criticalHit: request.criticalHit === true, ignoreSourceActionRestrictions: true },
      now: "1970-01-01T00:00:00.000Z"
    });
    if (result.blocked) block(envelope, "", "rules.action_blocked", result.blocked.reason);
    if (result.pendingChoice) block(envelope, "/damageType", "rules.choice_required", result.pendingChoice.reason);
    if (result.manualResolutionRequired) block(envelope, "", "rules.manual_resolution_required", result.manualResolutionRequired.reason);
    const damage = result.effects.find((entry) => entry.targetActorId === actor.id && entry.type === "damage")?.amount ?? 0;
    const update = result.actorUpdates.find((entry) => entry.actorId === actor.id);
    const proposedData = update?.after ?? actor.data;
    envelope.proposedData = cloneValue(proposedData);
    envelope.changes = diffData(request.actor.data, proposedData, "typed-damage");
    envelope.details = {
      amount: request.amount!, damageType, criticalHit: request.criticalHit === true, effects: cloneValue(result.effects),
      ...reviewDamageSaves(request, envelope, damage, result.pendingSaves), warnings: cloneValue(result.warnings)
    };
  } catch (error) {
    block(envelope, "", "rules.preview_rejected", error instanceof Error ? error.message : "Typed damage preview failed.");
  }
  return finalize(envelope);
}

/**
 * Produces a deterministic proposal only. It never persists, timestamps, or
 * mutates the supplied actor/items. A blocked envelope is not safe to apply.
 */
export function previewDnd5eSrdRules(request: Dnd5eSrdRulesPreviewRequest, context: { spellItems?: readonly Item[] } = {}): Dnd5eSrdRulesPreviewEnvelope {
  const envelope = baseEnvelope(request);
  if (request.operation === "advancement") return previewAdvancement(request, envelope, context.spellItems ?? []);
  if (request.operation === "rest") return previewRest(request, envelope);
  return previewTypedDamage(request, envelope);
}
