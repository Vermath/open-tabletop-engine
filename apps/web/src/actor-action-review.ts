import type { Actor, CombatAction, DndControlledCreatureActionHandoff, DndRulesMutationUndoDescriptor, Item, RulesSupportBoundary } from "@open-tabletop/core";
import type { ConsequenceReviewItem, ConsequenceReviewRequest, ConsequenceReviewSection } from "./consequence-review.js";
import { actionRuleSource, rulesBoundaryFromAction } from "./rules-support-boundary.js";
import { formatNumber, numericValue, recordValue, titleCaseLabel } from "./sheet-format.js";
import { resourceSpendSummary } from "./action-receipt.js";
import { monsterDamageReview } from "./monster-damage.js";
import { damageChangeValue, damageImpact } from "./typed-damage-receipt.js";
import { concentrationCheck } from "./typed-damage-concentration.js";
import type { TemplateHit } from "./templates/damage.js";
import { savageAttackerReceipt, weaponStrikeReceipt } from "./weapon-strike.js";
import type { ActorActionResourceInput } from "./actor-action-resources.js";

/** Read the recorded allowance. Never grant attacks from the sheet's total level. */
export function turnAllowance(input: unknown) {
  const ledger = recordValue(input);
  const uses = Array.isArray(ledger.uses) ? ledger.uses : [];
  const maximum = ledger.actionSurgeGrants === 1 ? 2 : 1;
  const actions = Math.max(0, maximum - numericValue(ledger.actionsUsed, 0));
  let attacks = 0;
  let remaining = 0;
  for (const use of uses) {
    const routine = recordValue(recordValue(use).multiattack);
    const left = numericValue(routine.remaining, 0);
    if (Array.isArray(routine.next) && routine.next.length > 0 && Number.isInteger(left) && left > 0 && left <= 5) remaining += left;
    const attack = recordValue(recordValue(use).attack);
    const limit = numericValue(attack.limit, 0);
    const used = numericValue(attack.used, -1);
    if (limit >= 1 && limit <= 4 && used >= 0 && used <= limit) attacks += limit - used;
  }
  const multiattackLabel = remaining === 1 ? "1 Multiattack choice left" : "Up to " + remaining + " Multiattack choices left";
  const attackLabel = attacks === 1 ? "1 attack left" : `${attacks} attacks left`;
  return {
    actions, maximum, attacks, attackLabel, multiattackLabel,
    magicLimited: ledger.magicActionUsed === true && actions > 0,
    slotSpent: ledger.spellSlotCast === true,
    after: `${actions} Action${actions === 1 ? "" : "s"} left${attacks ? " · " + attackLabel : ""}${remaining ? " · " + multiattackLabel : ""}`
  };
}

export interface ActorActionResolutionPreview {
  commitMode: "commit" | "preview";
  rollId?: string;
  action?: {
    label: string;
    kind: "action" | "bonusAction" | "reaction" | "free";
    metadata?: Record<string, unknown>;
    ledger?: {
      actionsUsed: number;
      actionSurgeGrants: number;
      uses?: Array<{ rollId: string; attack?: { limit: number; used: number }; multiattack?: { remaining: number; next: string[] } }>;
      spellSlotCast?: boolean;
      magicActionUsed?: boolean;
    };
  };
  blocked?: { reason: string; code: string; supportStatus?: "automated" | "manual" | "unsupported" };
  rolls?: Array<{ rollId: string; label: string; formula: string; d20Mode?: string; targetActorId?: string; advantageSources?: string[]; disadvantageSources?: string[] }>;
  resourceConsumption?: Array<{ type?: string; key?: string; label: string; amount: number; remaining: number }>;
  itemUpdates?: Item[];
  effects?: Array<{ type: "damage" | "healing" | "condition" | "utility"; targetActorId: string; targetActorName?: string; pool?: string; amount?: number; before?: number | string[]; after?: number | string[]; max?: number; damageType?: string; damageTypes?: string[]; effectChoice?: string; duration?: string; conditionId?: string; conditionName?: string;
    resistance?: string[]; immunity?: string[]; vulnerability?: string[] }>;
  actorUpdates?: Array<{ actorId: string; reason: string }>;
  conditions?: Array<{ actorId: string; operation: string; conditionName?: string; reason: string }>;
  pendingSaves?: Array<{ actorId: string; ability: string; dc?: number; reason: string; requiredForCommit?: boolean }>;
  pendingReactions?: Array<{ actorId: string; reason: string }>;
  warnings?: string[];
  pendingChoice?: { kind?: "effect" | "damageType" | "resistance" | "manual"; reason: string; options: string[] };
  manualResolutionRequired?: { reason: string; supportStatus?: "manual" | "unsupported" };
  attunement?: { limit: number; attunedItemIds: string[]; overLimitBy: number };
  deathSave?: { outcome: "success" | "failure" | "critical-success" | "critical-failure"; successes: number; failures: number; result?: "revived" | "stable" | "dead"; hitPointsRestored?: number };
  weaponMastery?: {
    property: string;
    capability: "automatic" | "choice" | "manual";
    status: "awaiting-roll" | "applied" | "not-triggered" | "choice-required" | "manual-step";
    message: string;
    source: string;
    sourcePage: number;
    sourceUrl: string;
    targetActorId?: string;
    secondaryTargetActorId?: string;
    geometry?: { inferred: false; confirmedByUser: boolean; instruction: string; distanceFeet?: number };
  };
}

export interface PreparedActorActionResponse {
  status: "ready";
  actor: Actor;
  controlledCreatureHandoff?: DndControlledCreatureActionHandoff;
  /** Present when an earlier review already showed these dice. */
  heldDice?: { reviews: number };
  rolls?: Array<{ label?: string; formula: string; total: number; targetActorId?: string }>;
  resolution: ActorActionResolutionPreview & Record<string, unknown>;
  preparation: {
    preparedPreviewKey: string;
    sourceActorId: string;
    request: Record<string, unknown>;
    revisions: {
      actorUpdatedAt: Record<string, string>;
      itemUpdatedAt: Record<string, string>;
      combatUpdatedAt?: string;
    };
    resolutionHash: string;
  };
}

export interface CommittedActorActionResponse {
  actor?: Actor;
  updatedActors?: Actor[];
  usage?: { consumed?: Array<{ label: string; remaining: number }> };
  effect?: { type: string; targetActorId: string; amount?: number };
  resolution?: ActorActionResolutionPreview;
  combatAction?: CombatAction;
  rulesMutationId?: string;
  undo?: DndRulesMutationUndoDescriptor;
}

export function actorActionPreviewRequiresInput(
  resolution: ActorActionResolutionPreview | undefined,
  options: { applyEffect: boolean; missingRequiredSaveOutcomes: boolean; effectChoice?: string }
): boolean {
  return Boolean(
    options.missingRequiredSaveOutcomes
    || (resolution?.pendingChoice && !options.effectChoice)
    || resolution?.weaponMastery?.status === "choice-required"
    || (options.applyEffect && resolution?.manualResolutionRequired?.supportStatus === "unsupported")
  );
}

/** The request body shared by an action's preview, preparation and direct commit. */
export function actorActionRequest(
  rollId: string,
  expectedUpdatedAt: string,
  options: ActorActionResourceInput & { consumeResources: boolean; applyEffect?: boolean; targetActorId?: string; saveOutcomes?: Record<string, string>; effectChoice?: string; weaponMastery?: unknown; continuationId?: string },
  visibility: string
) {
  return {
    rollId,
    expectedUpdatedAt,
    consumeResources: options.consumeResources,
    ...(options.spellSlotLevel !== undefined ? { spellSlotLevel: options.spellSlotLevel } : {}),
    ...(options.useFreeResource !== undefined ? { useFreeResource: options.useFreeResource } : {}),
    ...(options.resourceAmount !== undefined ? { resourceAmount: options.resourceAmount } : {}),
    ...(options.ritualCast !== undefined ? { ritualCast: options.ritualCast } : {}),
    ...(options.usePactSlot !== undefined ? { usePactSlot: options.usePactSlot } : {}),
    ...(options.lightExtraAttack ? { lightExtraAttack: true } : {}),
    ...(options.savageAttacker ? { savageAttacker: true } : {}),
    ...(options.rechargeCheck !== undefined ? { rechargeCheck: options.rechargeCheck } : {}),
    ...(options.sneakAttackEligible !== undefined ? { sneakAttackEligible: options.sneakAttackEligible } : {}),
    ...(options.weaponTargeting ? { weaponTargeting: options.weaponTargeting } : {}),
    ...(options.strike ? { strike: true } : {}),
    applyEffect: options.applyEffect,
    targetActorId: options.targetActorId,
    visibility,
    saveOutcomes: options.saveOutcomes,
    effectChoice: options.effectChoice,
    weaponMastery: options.weaponMastery,
    continuationId: options.continuationId
  };
}

/** Even with resource tracking off, an active combat can spend an action
 * or consume a committed attack. Outside combat the API rejects attempts to
 * prepare a simple roll that changes nothing. */
export function unspentRollRequiresPreparation(preview: {
  resolution?: ActorActionResolutionPreview;
  controlledCreatureHandoff?: unknown;
}, activeCombat: boolean): boolean {
  const action = preview.resolution?.action;
  if (!action || preview.controlledCreatureHandoff || action.metadata?.continuationId) return true;
  return activeCombat && action.kind !== "free";
}

/**
 * True when the server resolved a prepared action completely: nothing is blocked, nothing waits on a person,
 * and there is no warning to read first. A routine action may be committed without the review dialog, because
 * the commit can be undone. Everything else keeps the review. Death saves are never routine.
 */
export function preparedActionIsRoutine(prepared: Pick<PreparedActorActionResponse, "resolution">, review: Pick<ConsequenceReviewRequest, "boundary" | "blockingIssues">): boolean {
  const resolution = prepared.resolution;
  return review.boundary?.status === "automated"
    && !(review.blockingIssues && review.blockingIssues.length > 0)
    && !resolution.blocked
    && !resolution.manualResolutionRequired
    && !resolution.pendingChoice
    && !(resolution.pendingSaves && resolution.pendingSaves.length > 0)
    && !(resolution.pendingReactions && resolution.pendingReactions.length > 0)
    && !resolution.warnings?.some((warning) => warning !== measuredShot(resolution))
    && !(resolution.attunement && resolution.attunement.overLimitBy > 0)
    && !resolution.deathSave;
}

/** The distance and cover the server measured from the map. That is a fact about the shot, not a warning. A GM's ruling still gets read. */
function measuredShot(resolution: ActorActionResolutionPreview): string | undefined {
  const { weaponMapSummary, weaponPath } = resolution.action?.metadata ?? {};
  return typeof weaponMapSummary === "string" && !recordValue(weaponPath).ruling ? weaponMapSummary : undefined;
}

/** The status line for a committed action. */
export function committedActionStatus(actorName: string, used: CommittedActorActionResponse, describeDeathSave: (deathSave: NonNullable<ActorActionResolutionPreview["deathSave"]>) => string): string {
  const strike = weaponStrikeReceipt(used.resolution);
  if (strike) return actorName + " · " + strike.summary;
  const deathSave = used.resolution?.deathSave;
  if (deathSave) return `${actorName} Death Saving Throw: ${describeDeathSave(deathSave)}`;
  const dose = used.resolution?.resourceConsumption?.find(row => row.type === "itemQuantity");
  const healing = used.resolution?.effects?.find(row => row.type === "healing" && row.pool === "hp");
  if (dose && typeof healing?.before === "number" && typeof healing.after === "number") {
    return `${healing.targetActorName ?? actorName} · HP ${healing.before} → ${healing.after} · ${dose.label} · ${dose.remaining} left`;
  }
  const spent = used.usage?.consumed?.map((item) => `${item.label} ${item.remaining}`).join(", ");
  const applied = used.effect ? `; ${used.effect.type} applied` : "";
  return spent ? `${actorName} used action: ${spent}${applied}` : `${actorName} action posted${applied}`;
}

export interface PreparedTypedDamageResponse {
  status: "ready" | "blocked";
  blockers: Array<{ message: string }>;
  batch: { targets: Array<{
    actorId: string;
    actorName: string;
    preview: {
      blockers?: Array<{ code?: string; message: string }>;
      changes?: Array<{ path: string; operation: "add" | "remove" | "replace"; before?: unknown; after?: unknown }>;
      details?: Record<string, unknown>;
      proposedData?: Record<string, unknown>;
    };
  }> };
  preparation?: {
    preparedPreviewKey: string;
    actorUpdatedAt: Record<string, string>;
    itemUpdatedAt: Record<string, string>;
    combatId?: string;
    combatUpdatedAt?: string;
    damageRoll?: { formula: string; total: number };
  };
}

/** Some resolvers also copy their structured guidance into the warnings array.
 * Keep that array intact for the commit policy, but only read each message once. */
export function additionalActionWarnings(resolution: ActorActionResolutionPreview) {
  const explained = new Set([
    resolution.blocked?.reason,
    resolution.manualResolutionRequired?.reason,
    resolution.weaponMastery?.message,
    resolution.pendingChoice?.reason
  ]);
  return unique(resolution.warnings ?? []).filter((warning) => !explained.has(warning));
}

export function actorActionConsequenceReview(
  actorName: string,
  prepared: Pick<PreparedActorActionResponse, "rolls" | "resolution" | "heldDice">,
  options: { actorNames?: ReadonlyMap<string, string>; boundary?: RulesSupportBoundary; applyEffect?: boolean; supportsEffect?: boolean } = {}
): ConsequenceReviewRequest {
  const resolution = prepared.resolution;
  const strike = weaponStrikeReceipt(resolution);
  const boundary = options.boundary ?? rulesBoundaryFromAction(resolution, options.supportsEffect ?? true, options.applyEffect ?? false);
  const actorNameFor = (actorId: string) => options.actorNames?.get(actorId) ?? resolution.effects?.find((effect) => effect.targetActorId === actorId)?.targetActorName ?? actorId;
  const ledger = resolution.action?.ledger;
  const allowance = ledger && turnAllowance(ledger);
  const actionItems: ConsequenceReviewItem[] = resolution.action ? [
    { label: "Action", value: resolution.action.label },
    ...(strike ? [{ label: "Attack result", value: strike.outcome }] : []),
    { label: "Economy", value: titleCaseLabel(resolution.action.kind) },
    ...(resolution.action.metadata?.ritualCast === true ? [
      resolution.action.metadata.ritualSource === "prepared"
        ? { label: "Ritual", value: "Prepared ritual · no slot" }
        : { label: "Ritual Adept", value: "Spellbook ritual · no slot" }
    ] : []),
    ...(resolution.action.metadata?.usePactSlot === true ? [{ label: "Casting resource", value: "Pact Magic" }] : []),
    ...(ledger && allowance ? [
      { label: "Actions used", value: `${ledger.actionsUsed} of ${allowance.maximum}${ledger.actionSurgeGrants ? " · Action Surge" : ""}` },
      { label: "After this action", value: allowance.after }
    ] : [])
  ] : [];
  const rollItems: ConsequenceReviewItem[] = (prepared.rolls ?? []).map((roll, index) => ({
    label: roll.label ?? resolution.rolls?.[index]?.label ?? `Roll ${index + 1}`,
    value: roll.formula === String(roll.total)
      ? roll.total === 0 ? "No dice required" : formatNumber(roll.total) + " (fixed)"
      : `${roll.formula} = ${formatNumber(roll.total)}`,
    detail: roll.targetActorId ? `Target: ${actorNameFor(roll.targetActorId)}` : undefined
  }));
  if (prepared.heldDice && rollItems.length) rollItems.push({
    label: "Same dice", value: "Kept from your earlier review", detail: "New dice are rolled after an action uses these."
  });
  const savage = savageAttackerReceipt(resolution);
  if (savage) rollItems.push({ label: "Savage Attacker", value: savage, detail: "Adjusted damage before defenses" });
  const split = monsterDamageReview(resolution);
  if (split) rollItems.push({ label: "Before defenses", value: split.before, detail: split.formula });
  const targetIds = unique([
    ...(resolution.rolls ?? []).flatMap((roll) => roll.targetActorId ? [roll.targetActorId] : []),
    ...(resolution.effects ?? []).map((effect) => effect.targetActorId),
    ...(resolution.conditions ?? []).map((condition) => condition.actorId),
    ...(resolution.pendingSaves ?? []).map((save) => save.actorId),
    ...(resolution.pendingReactions ?? []).map((reaction) => reaction.actorId),
    ...(resolution.weaponMastery?.targetActorId ? [resolution.weaponMastery.targetActorId] : []),
    ...(resolution.weaponMastery?.secondaryTargetActorId ? [resolution.weaponMastery.secondaryTargetActorId] : [])
  ]);
  const targetItems = targetIds.map((actorId) => ({ label: "Target", value: actorNameFor(actorId) }));
  const targetSummary = targetIds.length === 1 && targetIds[0]
    ? options.actorNames?.get(targetIds[0]) ?? "1 target"
    : targetIds.length ? formatNumber(targetIds.length) + " targets" : "";
  // Only the server can provide readable HP. Never infer the result from a roll.
  const hp = !strike && targetIds.length === 1 && resolution.effects?.length === 1
    ? resolution.effects[0] : undefined;
  const hpSummary = hp?.pool === "hp" && typeof hp.before === "number" && typeof hp.after === "number"
    ? `HP ${formatNumber(hp.before)} → ${formatNumber(hp.after)}` : "";
  const effectItems = (resolution.effects ?? []).map((effect) => {
    const detail = effect.before !== undefined || effect.after !== undefined ? `${displayValue(effect.before)} to ${displayValue(effect.after)}${effect.duration ? `; ${effect.duration}` : ""}` : effect.duration;
    const defenses = split && effect.type === "damage" ? split.defenses(effect) : [];
    return {
      label: `${effect.type} - ${actorNameFor(effect.targetActorId)}`,
      value: effect.amount !== undefined ? `${formatNumber(effect.amount)}${effect.damageType ? ` ${effect.damageType}` : ""}` : effect.conditionName ?? effect.effectChoice ?? "Structured effect",
      detail: defenses.length ? [detail, ...defenses].filter(Boolean).join(" · ") : detail
    };
  });
  const conditionItems = (resolution.conditions ?? []).map((condition) => ({
    label: actorNameFor(condition.actorId),
    value: `${condition.operation}: ${condition.conditionName ?? "condition"}`,
    detail: condition.reason
  }));
  const saveChoiceItems: ConsequenceReviewItem[] = [
    ...(strike?.concentration ? [{ label: "Concentration check", value: strike.concentration }] : []),
    ...(resolution.pendingSaves ?? []).map((save) => ({ label: `${actorNameFor(save.actorId)} save`, value: `${save.ability}${save.dc !== undefined ? ` DC ${formatNumber(save.dc)}` : ""}`, detail: save.reason })),
    ...(resolution.pendingChoice ? [{ label: "Choice", value: resolution.pendingChoice.reason, detail: resolution.pendingChoice.options.join(", ") }] : []),
    ...(resolution.pendingReactions ?? []).map((reaction) => ({ label: `${actorNameFor(reaction.actorId)} reaction`, value: reaction.reason }))
  ];
  const resourceItems = (resolution.resourceConsumption ?? []).map((resource) => ({ label: resource.label, value: `Spend ${formatNumber(resource.amount)}; ${formatNumber(resource.remaining)} remaining` }));
  const weaponMasteryItems: ConsequenceReviewItem[] = resolution.weaponMastery ? [{
    label: `${titleCase(resolution.weaponMastery.property)} - ${titleCase(resolution.weaponMastery.status)}`,
    value: resolution.weaponMastery.message,
    detail: `${titleCase(resolution.weaponMastery.capability)} capability; ${resolution.weaponMastery.source}, page ${formatNumber(resolution.weaponMastery.sourcePage)}${resolution.weaponMastery.geometry ? `; geometry inferred: no; reviewed: ${resolution.weaponMastery.geometry.confirmedByUser ? "yes" : "no"}` : ""}`
  }] : [];
  const reviewItems: ConsequenceReviewItem[] = [
    ...(resolution.manualResolutionRequired && !boundary.explanation.includes(resolution.manualResolutionRequired.reason)
      ? [{ label: resolution.manualResolutionRequired.supportStatus === "unsupported" ? "Unsupported" : "DM decision", value: resolution.manualResolutionRequired.reason }] : []),
    ...additionalActionWarnings(resolution).map((warning) => ({ label: "Warning", value: warning })),
    ...(resolution.attunement && resolution.attunement.overLimitBy > 0 ? [{ label: "Attunement", value: `${formatNumber(resolution.attunement.overLimitBy)} over the limit` }] : [])
  ];
  const stateItems: ConsequenceReviewItem[] = [
    ...(resolution.actorUpdates ?? []).map((update) => ({
      label: actorNameFor(update.actorId),
      value: describeSheetChange(update.reason, Boolean(savage))
    })),
    ...(resolution.deathSave ? [{ label: "Death save", value: `${resolution.deathSave.outcome}; ${resolution.deathSave.successes} successes, ${resolution.deathSave.failures} failures${resolution.deathSave.result ? `; ${resolution.deathSave.result}` : ""}` }] : [])
  ];
  const sections = [
    section("action", "Action and economy", actionItems),
    section("rolls", "Rolls", rollItems),
    section("targets", "Targets", targetItems),
    section("weapon-mastery", "Weapon Mastery", weaponMasteryItems),
    section("effects", "Damage, healing and effects", effectItems),
    section("saves", "Saves, choices and reactions", saveChoiceItems),
    section("conditions", "Conditions and durations", conditionItems),
    section("resources", "Resources", resourceItems),
    section("state", "Other state changes", stateItems),
    section("review", "Manual boundaries and warnings", reviewItems)
  ].filter((value): value is ConsequenceReviewSection => Boolean(value));
  const blockingIssues = unique([
    ...(resolution.blocked ? [resolution.blocked.reason] : []),
    ...(resolution.manualResolutionRequired?.supportStatus === "unsupported" ? [resolution.manualResolutionRequired.reason] : []),
    ...(resolution.pendingChoice ? [resolution.pendingChoice.reason] : []),
    ...(resolution.pendingSaves ?? []).filter((save) => save.requiredForCommit).map((save) => save.reason),
    ...(resolution.weaponMastery?.status === "choice-required" ? [resolution.weaponMastery.message] : [])
  ]);
  return {
    title: `Review ${actorName}'s action`,
    summary: [
      resolution.action?.label ?? resolution.rolls?.[0]?.label ?? "Prepared action",
      targetSummary,
      hpSummary,
      strike?.summary,
      ...(resolution.resourceConsumption ?? []).map(resourceSpendSummary)
    ].filter(Boolean).join(" · "),
    source: actionRuleSource,
    sections,
    boundary,
    ...(blockingIssues.length > 0 ? { blockingIssues } : {}),
    confirmLabel: "Commit exact action"
  };
}

export function typedDamageConsequenceReview(input: {
  label: string;
  damageType: string;
  amount: number;
  prepared: PreparedTypedDamageResponse;
  roll?: TemplateHit["roll"];
  saves?: TemplateHit["saves"];
  separate?: TemplateHit["separate"];
  ended?: string[];
}): ConsequenceReviewRequest {
  const roll = input.roll ?? input.prepared.preparation?.damageRoll;
  const formula = roll && roll.formula.trim() !== String(roll.total) ? roll.formula + " = " : "";
  const baseDamage = formula + formatNumber(input.amount) + " " + input.damageType;
  const targetItems = input.prepared.batch.targets.map((target) => {
    const save = input.saves?.get(target.actorId);
    const check = concentrationCheck(target);
    const { hpLabel, hpAfter, temp, lifecycle, lostConcentration, saves, components } = damageImpact(target);
    const amount = formatNumber(save?.damage ?? input.amount) + " " + input.damageType;
    const adjusted = components.map((part) => part.defense === "normal" ? part.amount + " " + part.damageType
      : part.amount + " " + part.damageType + " → " + part.adjustedAmount + " (" + part.defense.replaceAll("-", " ") + ")");
    return {
      label: target.actorName, value: hpLabel ?? amount,
      detail: [
        save?.outcomeLabel,
        adjusted.join(" + ") || (hpLabel && amount),
        temp && "Temporary HP " + damageChangeValue(temp.before) + " → " + damageChangeValue(temp.after),
        typeof lifecycle?.after === "string" && lifecycle.after !== "conscious" && titleCase(lifecycle.after),
        hpAfter === 0 && typeof saves.failures === "number" && "Death saves · " + damageChangeValue(saves),
        lostConcentration && "Concentration ends",
        check?.passed && "Concentration kept · DC " + check.dc + " save recorded",
        input.ended?.includes(target.actorId) && "Concentration already ended"
      ].filter(Boolean).join(" · ")
    };
  });
  const exact = input.prepared.batch.targets.flatMap((target) => (target.preview.changes ?? []).map((change) => ({
    label: target.actorName + " " + change.path,
    value: change.operation === "add" ? "Added " + damageChangeValue(change.after)
      : change.operation === "remove" ? "Removed " + damageChangeValue(change.before)
      : damageChangeValue(change.before) + " → " + damageChangeValue(change.after)
  })));
  const blockingIssues = input.prepared.batch.targets.flatMap((target) => (target.preview.blockers ?? []).map((blocker) => `${target.actorName}: ${blocker.message}`));
  const separate = input.separate?.map(({ name, outcomeLabel, amount }) => ({
    label: name, value: formatNumber(amount) + " " + input.damageType + " before defenses", detail: outcomeLabel
  })) ?? [];
  return {
    title: input.label,
    summary: separate.length
      ? "D&D sheets update together. The other figures update individually afterward. A later conflict leaves earlier changes in place."
      : "Check each character’s damage and saves. Confirm to apply the changes together.",
    notice: input.ended?.length
      ? "Damage is still pending. Cancelling leaves any concentration changes you already confirmed in place."
      : "Damage is still pending. Cancel or press Escape to leave HP unchanged.",
    source: "D&D 5e SRD typed-damage resolver",
    boundary: { status: "automated", label: "Automated", explanation: "The server checked each character’s defenses before calculating HP.", sources: ["D&D 5e SRD typed-damage resolver"] },
    sections: [
      section("targets", "Base damage · " + baseDamage, targetItems),
      section("separate", "Applied separately afterward", separate),
      exact.length ? { id: "exact", label: "Exact changes · " + exact.length, items: exact, collapsed: true } : undefined
    ].filter((value): value is ConsequenceReviewSection => Boolean(value)),
    ...(blockingIssues.length > 0 ? { blockingIssues } : {}),
    confirmLabel: separate.length ? "Apply D&D, then other figures"
      : "Apply damage to " + targetItems.length + (targetItems.length === 1 ? " character" : " characters")
  };
}

function section(id: string, label: string, items: ConsequenceReviewItem[]): ConsequenceReviewSection | undefined {
  return items.length > 0 ? { id, label, items } : undefined;
}

function displayValue(value: unknown): string {
  if (value === undefined || value === null) return "not set";
  if (Array.isArray(value)) return value.map((entry) => String(entry)).join(", ") || "none";
  if (typeof value === "object") return "structured server state";
  return String(value);
}

// A strike can update the same sheet during both attack and damage.
function describeSheetChange(reasons: string, savage: boolean) {
  return unique(reasons.split(". ")).map(reason => {
    switch (reason) {
      case "action-resolution": return savage ? "Use Savage Attacker for this turn" : "Update this character’s sheet";
      case "target-effect": return "Apply the target effect";
      case "concentration-damage": return "Check concentration after damage";
      default: return reason;
    }
  }).join(". ");
}

function unique(values: string[]): string[] {
  return values.filter((value, index, all) => Boolean(value) && all.indexOf(value) === index);
}

function titleCase(value: string): string {
  return value.split(/[-_\s]+/).filter(Boolean).map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`).join(" ");
}
