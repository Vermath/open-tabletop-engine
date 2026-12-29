import { createHash } from "node:crypto";
import type {
  Actor,
  Campaign,
  DndCharacterReviewEntry,
  DndCharacterReviewState,
  DndCharacterReviewValidationSnapshot,
  Item,
} from "@open-tabletop/core";
import {
  DND_5E_SRD_LEVEL_ONE_CREATION_MODE,
  DND_5E_SRD_ACTOR_SCHEMA_VERSION,
  DND_5E_SRD_ITEM_SCHEMA_VERSION,
  DND_5E_SRD_VERSION,
  dnd5eSrdCharacterTemplate,
  dnd5eSrdValidateLevelOneCharacterCreation,
  validateDnd5eSrdActor,
  validateDnd5eSrdItem,
  type Dnd5eSrdCharacterOriginOptions,
} from "@open-tabletop/system-sdk";

export const DND_CHARACTER_REVIEW_DATA_KEY = "dnd5eCharacterReview";

const volatileDataKeys = new Set([
  DND_CHARACTER_REVIEW_DATA_KEY,
  "dnd5eControlledCreature",
  "conditions",
  "rulesEngine",
  "deathSaves",
  "current",
  "used",
  "spent",
  "quantity",
  "equipped",
  "prepared",
  "attuned",
]);

export function dndCharacterReviewPolicy(campaign: Campaign) {
  const policy = campaign.characterReviewPolicy;
  return policy
    ? { mode: policy.mode, configured: true, ...(policy.mode === "optional" && policy.playerCreation && { playerCreation: policy.playerCreation }) }
    : { mode: "optional" as const, configured: false };
}

export function readDndCharacterReview(actor: Actor): DndCharacterReviewState | undefined {
  const review = actor.data[DND_CHARACTER_REVIEW_DATA_KEY];
  if (!isRecord(review) || review.version !== 1 || typeof review.id !== "string" || typeof review.fingerprint !== "string") return undefined;
  if (!review.validation || !["submitted", "approved", "changes_requested"].includes(String(review.status))) return undefined;
  return review as unknown as DndCharacterReviewState;
}

export function dndCharacterReviewValidation(actor: Actor, items: Item[]): DndCharacterReviewValidationSnapshot {
  const reports = [validateDnd5eSrdActor(actor), ...items.filter((item) => item.actorId === actor.id).map(validateDnd5eSrdItem)];
  const issues = [...reports.flatMap((report) => report.issues.map((issue) => ({
    entityKind: report.entityKind,
    entityId: report.entityId,
    path: issue.path,
    severity: issue.severity,
    code: issue.code,
    message: issue.message,
  }))), ...guidedLevelOneValidationIssues(actor)].sort((left, right) => left.severity.localeCompare(right.severity) || left.entityKind.localeCompare(right.entityKind) || left.entityId.localeCompare(right.entityId) || left.path.localeCompare(right.path) || left.code.localeCompare(right.code));
  return {
    systemId: "dnd-5e-srd",
    rulesVersion: DND_5E_SRD_VERSION,
    actorSchemaVersion: DND_5E_SRD_ACTOR_SCHEMA_VERSION,
    itemSchemaVersion: DND_5E_SRD_ITEM_SCHEMA_VERSION,
    errors: issues.filter((issue) => issue.severity === "error").length,
    warnings: issues.filter((issue) => issue.severity === "warning").length,
    issues,
  };
}

/**
 * Hashes build-defining actor and item content while excluding volatile play
 * state such as current pools, conditions, quantities, attunement, and review
 * metadata. Damage, rests, resource use, and commands therefore do not revoke
 * approval; build, level, maximum, or item-definition changes do.
 */
export function dndCharacterReviewFingerprint(actor: Actor, items: Item[]): string {
  const owned = items.filter((item) => item.actorId === actor.id).sort((a, b) => a.id.localeCompare(b.id));
  const fingerprint = buildFingerprint(actor, owned, "current");
  const previous = readDndCharacterReview(actor)?.fingerprint;
  if (!previous || previous === fingerprint) return fingerprint;
  // Honor only a full matching digest. Older approvals can predate the first
  // hit on a sheet, or already include the lifecycle written by that hit.
  const formats: ReviewFormat[] = ["current"];
  if (isRecord(actor.data.spellcasting)) formats.push("with-preparation");
  if (actor.data.attunedItemIds || owned.some((item) => item.data.dnd5eInventory)) formats.push("legacy-inventory");
  const hasVitals = actor.data.lifeState !== undefined || actor.data.defeated !== undefined || actor.data.temporaryHp !== undefined;
  for (const format of formats) {
    if (format !== "current" && buildFingerprint(actor, owned, format) === previous) return previous;
    if (hasVitals && buildFingerprint(actor, owned, format, true) === previous) return previous;
  }
  return fingerprint;
}

type ReviewFormat = "current" | "with-preparation" | "legacy-inventory";

function buildFingerprint(actor: Actor, items: Item[], format: ReviewFormat, keepOldVitals = false): string {
  const legacy = format === "legacy-inventory";
  const data = { ...actor.data };
  // Only the actor's live pools are transient. A form or an item may define
  // temporary hit points, and a pool's maximum is still part of the build.
  if (!keepOldVitals) {
    if (typeof data.lifeState === "string" && ["conscious", "unconscious", "stable", "dead", "defeated"].includes(data.lifeState)) delete data.lifeState;
    if (typeof data.defeated === "boolean") delete data.defeated;
  }
  for (const key of ["temporaryHitPoints", "temporaryHp", "tempHp"]) {
    if (keepOldVitals && key === "temporaryHp") continue;
    const value = data[key];
    if (typeof value === "number" || (isRecord(value) && typeof value.current === "number" && Object.keys(value).length === 1)) delete data[key];
  }
  if (!legacy) delete data.attunedItemIds;
  if (format === "current" && isRecord(data.spellcasting)) {
    // The same owned spell can be prepared or put away. Retain book
    // membership, capacities, creation choices, and every item definition.
    const casting = { ...data.spellcasting };
    const ids = (value: unknown) => Array.isArray(value) && value.every((id) => typeof id === "string");
    if (ids(casting.preparedSpells)) delete casting.preparedSpells;
    if (isRecord(casting.preparedSpellsByClass) && Object.values(casting.preparedSpellsByClass).every(ids)) delete casting.preparedSpellsByClass;
    const last = casting.lastPreparation;
    if (isRecord(last) && (last.timing === "long-rest" || last.timing === "class-level") &&
        typeof last.appliedAt === "string" && typeof last.appliedByUserId === "string" && Object.keys(last).length === 3) delete casting.lastPreparation;
    if (Object.keys(casting).length) data.spellcasting = casting;
    else delete data.spellcasting;
  }
  const payload = {
    actor: {
      id: actor.id,
      systemId: actor.systemId,
      ownerUserId: actor.ownerUserId,
      type: actor.type,
      name: actor.name,
      imageAssetId: actor.imageAssetId,
      data: stableBuildValue(data),
    },
    items: items.map((item) => ({
      id: item.id, systemId: item.systemId, type: item.type, name: item.name,
      data: stableBuildValue(itemDefinition(item.data, legacy)),
    })),
  };
  return `sha256:${createHash("sha256").update(stableJson(payload)).digest("hex")}`;
}

function itemDefinition(data: Item["data"], legacy: boolean) {
  if (!isRecord(data.dnd5eInventory)) return data;
  const definition = { ...data };
  const inventory = { ...data.dnd5eInventory };
  delete inventory.ammunitionSpent;
  // The original numbered uses become the maximum when the first use is spent.
  if (typeof data.uses === "number" && typeof inventory.useLimit === "number") {
    definition.uses = inventory.useLimit;
    delete inventory.useLimit;
  }
  if (!legacy) {
    delete inventory.parentItemId;
    delete inventory.ammunitionSourceItemId;
    delete inventory.quantity;
    if (inventory.version === 1) delete inventory.version;
    if (inventory.weightLb === (data.weightLb ?? 0)) delete inventory.weightLb;
    if (isRecord(inventory.container) && inventory.container.capacityLb === data.capacityLb &&
        Boolean(inventory.container.extradimensional) === Boolean(data.extradimensionalStorage) &&
        Object.keys(inventory.container).every((key) => key === "capacityLb" || key === "extradimensional")) delete inventory.container;
  }
  if (Object.keys(inventory).length) definition.dnd5eInventory = inventory;
  else delete definition.dnd5eInventory;
  return definition;
}

export function dndCharacterReviewEntry(actor: Actor, items: Item[]): DndCharacterReviewEntry {
  const ownedItems = items.filter((item) => item.actorId === actor.id);
  const review = readDndCharacterReview(actor);
  const currentFingerprint = dndCharacterReviewFingerprint(actor, ownedItems);
  const stale = Boolean(review && review.fingerprint !== currentFingerprint);
  return {
    actor,
    ...(review ? { review } : {}),
    effectiveStatus: stale ? "stale" : review?.status ?? "not_submitted",
    stale,
    currentFingerprint,
    currentValidation: dndCharacterReviewValidation(actor, ownedItems),
    expectedActorUpdatedAt: actor.updatedAt,
    expectedItemUpdatedAt: Object.fromEntries(ownedItems.sort((left, right) => left.id.localeCompare(right.id)).map((item) => [item.id, item.updatedAt])),
  };
}

export function dndCharacterIsApproved(campaign: Campaign, actor: Actor, items: Item[]): boolean {
  if (dndCharacterReviewPolicy(campaign).mode !== "required") return true;
  if (actor.systemId !== "dnd-5e-srd" || actor.type.toLowerCase() !== "character") return true;
  const review = readDndCharacterReview(actor);
  return Boolean(review?.status === "approved" && review.fingerprint === dndCharacterReviewFingerprint(actor, items));
}

function stableBuildValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableBuildValue);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.keys(value).filter((key) => !volatileDataKeys.has(key)).sort().map((key) => [key, stableBuildValue(value[key])]));
}

function stableJson(value: unknown): string {
  return JSON.stringify(value);
}

/**
 * Replays strict creator validation only when the actor explicitly claims the
 * bundled guided workflow. Legacy, imported, and homebrew records have no such
 * marker and are never charged with choices that cannot be reconstructed.
 */
function guidedLevelOneValidationIssues(actor: Actor): DndCharacterReviewValidationSnapshot["issues"] {
  const provenance = actor.data.dnd5eCharacterCreation;
  if (!isRecord(provenance) || provenance.mode !== DND_5E_SRD_LEVEL_ONE_CREATION_MODE) return [];
  if (provenance.version !== 1 || typeof provenance.templateId !== "string" || !isRecord(provenance.options)) {
    return [{
      entityKind: "actor",
      entityId: actor.id,
      path: "/data/dnd5eCharacterCreation",
      severity: "error",
      code: "creation.invalid_provenance",
      message: "Guided level-one creation provenance is incomplete or malformed",
    }];
  }
  const template = dnd5eSrdCharacterTemplate(provenance.templateId);
  if (!template) {
    return [{
      entityKind: "actor",
      entityId: actor.id,
      path: "/data/dnd5eCharacterCreation/templateId",
      severity: "error",
      code: "creation.unsupported_template",
      message: "Guided level-one creation references an unsupported class template",
    }];
  }
  return dnd5eSrdValidateLevelOneCharacterCreation(template, provenance.options as Dnd5eSrdCharacterOriginOptions).issues.map((issue) => ({
    entityKind: "actor" as const,
    entityId: actor.id,
    path: `/data/dnd5eCharacterCreation/options/${String(issue.field)}`,
    severity: "error" as const,
    code: `creation.${issue.code}`,
    message: issue.message,
  }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
