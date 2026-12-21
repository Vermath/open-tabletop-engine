import type { CombatAction } from "@open-tabletop/core";
import { pendingMonsterDamage } from "./monster-damage.js";
import { formatNumber, recordValue, stringValue } from "./sheet-format.js";
import { savageAttackerReceipt, weaponStrikeReceipt } from "./weapon-strike.js";

export function resourceSpendSummary({ label, amount, remaining }: { label: string; amount: number; remaining: number }) {
  return `${label} · Spend ${formatNumber(amount)} (${formatNumber(remaining)} left)`;
}

function projectedCosts(resolution: Record<string, unknown>) {
  const metadata = recordValue(recordValue(resolution.action).metadata);
  if (resolution.rollId === "feature-sneak-attack-damage" && metadata.oncePerTurn === true && stringValue(metadata.continuationId)) {
    return ["Uses Sneak Attack for this turn"];
  }
  const rows = resolution.resourceConsumption;
  if (!Array.isArray(rows)) return [];
  const costs: string[] = [];
  for (const row of rows) {
    const { label, amount, remaining } = recordValue(row);
    if (typeof label !== "string" || !label.trim() || typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0
      || typeof remaining !== "number" || !Number.isFinite(remaining) || remaining < 0) return [];
    costs.push(resourceSpendSummary({ label, amount, remaining }));
  }
  return costs;
}

// The roll can exceed missing HP. Damage can be absorbed by temporary HP.
// Only the viewer's projected effect can tell us what changes on confirmation.
function projectedHealth(action: CombatAction, effects: unknown) {
  if (!action.applyEffect || !Array.isArray(effects)) return [];
  const lines: string[] = [];
  for (const raw of effects) {
    const effect = recordValue(raw);
    const { type, before, after, amount } = effect;
    const name = stringValue(effect.targetActorName);
    if (!name || typeof effect.targetActorId !== "string" || !action.targetActorIds.includes(effect.targetActorId)
      || (type !== "healing" && type !== "damage") || (effect.pool !== undefined && effect.pool !== "hp")) return [];
    if (effect.pool !== "hp" || typeof before !== "number" || !Number.isFinite(before)
      || typeof after !== "number" || !Number.isFinite(after)) {
      lines.push(name + " · " + type);
      continue;
    }
    const change = type === "healing" && after >= before ? formatNumber(after - before) + " HP restored"
      : type === "damage" && typeof amount === "number" && Number.isFinite(amount) && amount >= 0
        ? [formatNumber(amount), stringValue(effect.damageType), "damage"].filter(Boolean).join(" ") : type;
    lines.push(`${name} · ${change} · ${formatNumber(before)} → ${formatNumber(after)} HP`);
  }
  return lines;
}

export function pendingActionReceipt(action: CombatAction) {
  const resolution = recordValue(action.resolution);
  const strike = weaponStrikeReceipt(resolution);
  const split = pendingMonsterDamage(resolution);
  return {
    strike, split,
    savage: savageAttackerReceipt(resolution),
    health: strike || split ? [] : projectedHealth(action, resolution.effects),
    costs: projectedCosts(resolution)
  };
}
