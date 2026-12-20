import type { Dnd5eSrdConcentrationCheck, Dnd5eSrdTypedDamageInput } from "@open-tabletop/api-contracts";
import type { Actor, Token } from "@open-tabletop/core";
import type { PreparedTypedDamageResponse } from "./actor-action-review.js";
import type { DamagePrefill } from "./damage-prefill.js";

export const maxDamageRecipients = 50;
export const maxDamageComponents = 8;
export const damageTypes = [
  "acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic",
  "piercing", "poison", "psychic", "radiant", "slashing", "thunder"
] as const;

export interface DamageScope {
  viewerId: string;
  sceneId?: string;
  tokens: readonly Token[];
  manageAll: boolean;
}

export interface DamageRecipient {
  actor: Actor;
  label: string;
  onMap: boolean;
}

export interface DamageCatalog {
  entries: Map<string, DamageRecipient>;
  marked: string[];
  ignored: number;
  duplicateMarks: number;
}

/** Work only with the seat's existing projection. A different campaign, seat,
 * scene, hidden piece or GM layer never contributes to the map shortcut. */
export function damageCatalog(primary: Actor, actors: readonly Actor[], scope?: DamageScope): DamageCatalog {
  const entries = new Map<string, DamageRecipient>();
  const names = new Map<string, number>();
  const suffixes = new Map<string, number>();
  const key = (actor: Actor) => actor.name.toLowerCase().trim();
  for (const actor of [primary, ...actors]) {
    if (entries.has(actor.id) || actor.campaignId !== primary.campaignId || actor.systemId !== "dnd-5e-srd") continue;
    if ("redacted" in actor && actor.redacted === true) continue;
    if (scope && !scope.manageAll && actor.id !== primary.id && (!scope.viewerId || actor.ownerUserId !== scope.viewerId)) continue;
    entries.set(actor.id, { actor, label: actor.name, onMap: false });
    names.set(key(actor), (names.get(key(actor)) ?? 0) + 1);
    suffixes.set(actor.id.slice(-6), (suffixes.get(actor.id.slice(-6)) ?? 0) + 1);
  }
  const marked = new Set<string>();
  let ignored = 0;
  let duplicateMarks = 0;
  if (scope?.viewerId && scope.sceneId) {
    for (const token of scope.tokens) {
      if (token.sceneId !== scope.sceneId || token.hidden || (token.layer ?? "player") !== "player") continue;
      const entry = token.actorId ? entries.get(token.actorId) : undefined;
      if (entry) entry.onMap = true;
      if (!token.targetedByUserIds?.includes(scope.viewerId)) continue;
      if (!entry) {
        ignored++;
        continue;
      }
      if (marked.has(entry.actor.id)) duplicateMarks++;
      marked.add(entry.actor.id);
      if (token.name && token.name !== entry.actor.name) entry.label = entry.actor.name + " · " + token.name;
    }
  }
  for (const entry of entries.values()) {
    const suffix = entry.actor.id.slice(-6);
    if ((names.get(key(entry.actor)) ?? 0) > 1) entry.label += " · " + ((suffixes.get(suffix) ?? 0) > 1 ? entry.actor.id : suffix);
  }
  return { entries, marked: [...marked], ignored, duplicateMarks };
}

export type DamageRuling = "full" | "half" | "none";
export interface DamageDraftComponent {
  id: string;
  amount: string;
  damageType: string;
}

export interface DamageDraft {
  mode: "amount" | "formula" | "components";
  amount: string;
  formula: string;
  damageType: string;
  criticalHit: boolean;
  components: DamageDraftComponent[];
  recipients: string[];
  rulings: Record<string, DamageRuling>;
  /** An explicit copy. Never follow target changes silently during review. */
  copiedMarks?: string[];
}

export function newDamageDraft(primaryId: string, prefill?: DamagePrefill): DamageDraft {
  const strike = prefill?.kind === "legendary" ? prefill : undefined;
  const mixed = strike && strike.components.length > 1;
  const hazard = prefill?.kind === "environment" ? prefill : undefined;
  const formula = hazard && !/^\d+$/.test(hazard.formula) ? hazard.formula : undefined;
  return {
    mode: mixed ? "components" : formula ? "formula" : "amount",
    amount: prefill?.kind === "environment" ? (formula ? "1" : prefill.formula) : String(prefill?.amount ?? 1),
    formula: formula ?? "1d6",
    damageType: hazard?.damageType ?? strike?.components[0]?.damageType ?? (prefill ? "" : "fire"),
    criticalHit: !!strike?.criticalHit,
    components: mixed ? strike.components.map((part, index) =>
      ({ id: "strike-" + index, amount: String(part.amount), damageType: part.damageType })) : [
      { id: "first", amount: "1", damageType: "slashing" },
      { id: "second", amount: "1", damageType: "fire" },
    ],
    recipients: prefill?.kind === "roll" || hazard ? [] : [primaryId], rulings: {}
  };
}

export function marksChanged(draft: DamageDraft, catalog: DamageCatalog) {
  if (!draft.copiedMarks) return false;
  const current = new Set(catalog.marked);
  return current.size !== draft.copiedMarks.length || draft.copiedMarks.some((id) => !current.has(id));
}

export function validDamageAmount(value: string) {
  return value.trim() !== "" && Number.isSafeInteger(Number(value)) && Number(value) >= 0;
}

export function normalizedMixedDamageComponents(components: DamageDraftComponent[]) {
  if (components.length === 0 || components.length > maxDamageComponents) return undefined;
  if (components.some((component) => !validDamageAmount(component.amount) || !component.damageType.trim())) return undefined;
  return components.map((component) => ({ amount: Number(component.amount), damageType: component.damageType.trim().toLowerCase() }));
}

export function ruledDamage(total: number, ruling: DamageRuling = "full") {
  return ruling === "none" ? 0 : ruling === "half" ? Math.floor(total / 2) : total;
}

export interface DamagePlan {
  actorId: string;
  skipped: string[];
  request: Dnd5eSrdTypedDamageInput & { prepare: true };
  rolled?: { formula: string; total: number };
  ended?: string[];
}

export type DamageSaveOutcome = "pass" | "fail" | "end";
type Target = PreparedTypedDamageResponse["batch"]["targets"][number];

export function concentrationCheck(target: Target): (Dnd5eSrdConcentrationCheck & { passed: boolean }) | undefined {
  const value = target.preview.details?.concentrationCheck;
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const check = value as Record<string, unknown>;
  if (check.actorId !== target.actorId || typeof check.expectedActorUpdatedAt !== "string" || !check.expectedActorUpdatedAt ||
      typeof check.damage !== "number" || !Number.isSafeInteger(check.damage) || check.damage <= 0 ||
      typeof check.dc !== "number" || !Number.isInteger(check.dc) || check.dc < 10 || check.dc > 30 ||
      typeof check.passed !== "boolean") return;
  return { actorId: target.actorId, expectedActorUpdatedAt: check.expectedActorUpdatedAt, damage: check.damage, dc: check.dc, passed: check.passed };
}

/** A blocked formula preview has no preparation key, but includes the shared roll in its details.
 * Subsequent reviews use this fixed total, including after an independent concentration change. */
export function freezeDamageRoll(plan: DamagePlan, preview: PreparedTypedDamageResponse): DamagePlan {
  if (!plan.request.formula || preview.status !== "blocked") return plan;
  const total = preview.batch.targets[0]?.preview.details?.amount;
  if (typeof total !== "number" || !Number.isSafeInteger(total) || total < 0) return plan;
  const { formula, ...rest } = plan.request;
  return { ...plan, request: { ...rest, amount: total }, rolled: { formula, total } };
}

export function reviewConcentration(plan: DamagePlan, target: Target, outcome: DamageSaveOutcome) {
  if (plan.request.formula) throw new Error("The server did not return the rolled total. Check the damage input again.");
  const check = concentrationCheck(target);
  if (outcome === "end") {
    if (target.preview.details?.concentrationCleanup !== "linked-effects") throw new Error("Check which effects need to end.");
  } else if (!check || check.passed) throw new Error("Check the pending Constitution save.");
  const saves = (plan.request.successfulConcentrationSaves ?? []).filter((entry) => entry.actorId !== target.actorId);
  if (check && outcome === "pass") {
    const { passed: _passed, ...success } = check;
    saves.push(success);
  }
  const next: DamagePlan = {
    ...plan, request: { ...plan.request, successfulConcentrationSaves: saves },
    ...(outcome !== "pass" ? { ended: [...(plan.ended ?? []), target.actorId] } : {})
  };
  const reason = outcome === "end" ? "Incapacitation ends concentration"
    : outcome === "fail" && check ? "Failed DC " + check.dc + " Constitution save after " + check.damage + " damage" : undefined;
  return { next, reason };
}

/** Route actor = first included recipient, never implicitly the sheet owner.
 * A zero ruling must not advance a revision or invalidate another player's draft. */
export function planDamage(draft: DamageDraft, catalog: DamageCatalog): DamagePlan | string {
  if (marksChanged(draft, catalog)) return "Your map targets changed. Copy the new list or keep your chosen names.";
  const ids = [...new Set(draft.recipients)];
  if (ids.length === 0) return "Choose at least one character.";
  if (ids.length > maxDamageRecipients) return "Choose up to 50 characters for one review.";
  if (ids.some((id) => !catalog.entries.has(id))) return "A character is no longer available. Choose the recipients again.";
  const base = { operation: "typed-damage", prepare: true, ...(draft.criticalHit ? { criticalHit: true } : {}) } as const;
  const included = ids.filter((id) => draft.rulings[id] !== "none");
  const skipped = ids.filter((id) => draft.rulings[id] === "none");
  if (!included.length) return "Everyone is skipped. Include at least one recipient.";
  if (draft.mode !== "amount" && included.some((id) => draft.rulings[id] === "half")) {
    return "Half damage needs a fixed amount. Choose Full or Skip to continue with this input.";
  }
  const actorId = included[0]!;
  const targetActorIds = included.slice(1);
  if (draft.mode === "components") {
    const components = normalizedMixedDamageComponents(draft.components);
    if (!components) return "Give each component a damage type and a whole amount of zero or more.";
    if (!components.some((part) => part.amount > 0)) return "Enter a positive amount for at least one component.";
    return { actorId, skipped, request: { ...base, components, targetActorIds } };
  }
  const damageType = draft.damageType.trim().toLowerCase();
  if (!damageType) return "Choose a damage type.";
  if (draft.mode === "formula") {
    if (!draft.formula.trim()) return "Enter a damage formula.";
    return { actorId, skipped, request: { ...base, formula: draft.formula.trim(), damageType, targetActorIds } };
  }
  if (!validDamageAmount(draft.amount)) return "Enter a whole number of damage points.";
  const amount = Number(draft.amount);
  const applied: string[] = [];
  const targetDamages: Array<{ actorId: string; amount: number }> = [];
  for (const id of included) {
    const adjusted = ruledDamage(amount, draft.rulings[id]);
    if (adjusted <= 0) {
      skipped.push(id);
    } else {
      applied.push(id);
      if (adjusted !== amount) targetDamages.push({ actorId: id, amount: adjusted });
    }
  }
  if (!applied.length) return "Every recipient takes zero damage. Increase the amount or change a ruling.";
  return {
    actorId: applied[0]!, skipped,
    request: { ...base, damageType, amount, targetActorIds: applied.slice(1), ...(targetDamages.length ? { targetDamages } : {}) }
  };
}
