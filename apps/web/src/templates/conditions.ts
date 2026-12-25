import type { Actor, Token } from "@open-tabletop/core";
import { actorConditionLabels } from "../actor-conditions.js";
import { actorRageStatus, damageTraitValues } from "../actor-sheet-data.js";
import { recordValue, slugId } from "../sheet-format.js";

export function actorDamageTraitValues(actor: Actor | undefined, keys: string[]): string[] {
  if (!actor) return [];
  const stored = keys.flatMap((key) => damageTraitValues(actor.data[key]));
  const includesResistance = keys.some((key) => ["resistances", "damageresistances", "damageresistance"].includes(key.toLocaleLowerCase()));
  const active = includesResistance ? actorRageStatus(actor)?.resistances ?? [] : [];
  return [...new Set([...stored, ...active])];
}

export function damageTraitMatches(values: string[], damageType: string): boolean {
  return values.some((value) => value === damageType || value === "all" || value === "all damage");
}

export function targetConditionLabels(actor: Actor | undefined, token: Token): string[] {
  return [...(token.conditions?.map((condition) => condition.name) ?? []), ...(actor ? actorConditionLabels(actor) : [])].map((condition) => condition.toLocaleLowerCase());
}

export function conditionMentionsDamageTrait(labels: string[], trait: "resistant" | "immune" | "vulnerable", damageType: string): boolean {
  return labels.some((label) => label.includes(`${trait} ${damageType}`) || label.includes(`${damageType} ${trait}`));
}

export function hasConcentrationCue(labels: string[]): boolean {
  return labels.some((label) => label === "concentration" || label === "concentrating" || label.includes(" concentration"));
}

export function adjustedTemplateDamage(actor: Actor | undefined, token: Token, amount: number, damageType: string | undefined): { amount: number; notes: string[] } {
  const type = damageType?.trim().toLocaleLowerCase();
  const labels = targetConditionLabels(actor, token);
  let adjusted = Math.max(0, amount);
  const notes: string[] = [];
  if (type) {
    const immune =
      damageTraitMatches(actorDamageTraitValues(actor, ["immunities", "damageImmunities", "damageImmunity"]), type) ||
      conditionMentionsDamageTrait(labels, "immune", type);
    const resistant =
      damageTraitMatches(actorDamageTraitValues(actor, ["resistances", "damageResistances", "damageResistance"]), type) ||
      conditionMentionsDamageTrait(labels, "resistant", type);
    const vulnerable =
      damageTraitMatches(actorDamageTraitValues(actor, ["vulnerabilities", "damageVulnerabilities", "damageVulnerability"]), type) ||
      conditionMentionsDamageTrait(labels, "vulnerable", type);
    if (immune) {
      adjusted = 0;
      notes.push("immune");
    } else {
      if (resistant) {
        adjusted = Math.floor(adjusted / 2);
        notes.push("resisted");
      }
      if (vulnerable) {
        adjusted *= 2;
        notes.push("vulnerable");
      }
    }
  }
  if (adjusted > 0 && hasConcentrationCue(labels)) notes.push(`concentration DC ${Math.max(10, Math.floor(adjusted / 2))}`);
  return { amount: adjusted, notes };
}

export function appendActorCondition(actor: Actor, condition: string): unknown[] {
  const existing = Array.isArray(actor.data.conditions) ? actor.data.conditions : [];
  const id = slugId(condition);
  if (existing.some((item) => (typeof item === "string" ? item === id || item === condition : recordValue(item).id === id))) return existing;
  return [...existing, { id, appliedAt: new Date().toISOString() }];
}

export function actorSaveFormula(actor: Actor | undefined, ability: string): string {
  const attributes = recordValue(actor?.data.attributes);
  const score = Number(attributes[ability]);
  const modifier = Number.isFinite(score) ? Math.floor((score - 10) / 2) : 0;
  if (modifier === 0) return "1d20";
  return `1d20${modifier > 0 ? "+" : ""}${modifier}`;
}
