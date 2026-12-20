import { useEffect, useState } from "react";
import type { Actor, Combat, Item } from "@open-tabletop/core";
import { actionPreviewContinuationTickets } from "./action-preview-state.js";
import type { ActorActionOption, ActorSheetQuickRoll } from "./actor-sheet-data.js";
import { combatTurnCombatant } from "./combat-order.js";

// The SDK identifies eligible weapons. Only the table can confirm a nearby
// ally. Bind that ruling to this attack, never to a saved character preference.
export function sneakAttackScope(
  scope: string,
  combat: Combat | undefined,
  actor: Actor | undefined,
  target: Actor | undefined,
  roll: ActorSheetQuickRoll | undefined,
  items: Item[]
): string | undefined {
  if (!roll?.metadata?.sneakAttackWeapon || !combat?.active || !actor || !target || actor.id === target.id ||
      combatTurnCombatant(combat, "current")?.actorId !== actor.id) return;
  const weapon = items.find((item) => item.actorId === actor.id && roll.id === "item-" + item.id + "-attack");
  if (weapon) return JSON.stringify([scope, combat.updatedAt, combat.round, combat.turnIndex,
    actor.updatedAt, target.id, target.updatedAt, roll.id, weapon.updatedAt]);
}

export function useSneakAttack(scope?: string) {
  const [confirmed, setConfirmed] = useState<string>();
  useEffect(() => { setConfirmed(undefined); }, [scope]);
  const checked = Boolean(scope && scope === confirmed);
  return {
    input: checked ? { sneakAttackEligible: true } : {},
    control: scope && <label className="inline-check">
      <input type="checkbox" aria-label="Confirm ally for Sneak Attack" checked={checked}
        onChange={(event) => setConfirmed(event.target.checked ? scope : undefined)} />
      <span>
        <strong>Sneak Attack</strong> · An ally within 5 feet of the target isn’t Incapacitated.
        <br /><small>Advantage qualifies automatically. Disadvantage prevents Sneak Attack.</small>
      </span>
    </label>
  };
}

/** A shortcut to preview an earned follow-up, never a second attack or an automatic spend. */
export function HitFeatures({ actor, combat, targetId, actions, selected, select }: {
  actor: Actor;
  combat?: Combat;
  targetId: string;
  actions: ActorActionOption[];
  selected: string;
  select: (id: string) => void;
}) {
  if (!combat?.active || combatTurnCombatant(combat, "current")?.actorId !== actor.id) return null;
  const available = actions.filter(({ rollId }) => rollId !== selected &&
    (rollId === "feature-sneak-attack-damage" || rollId === "feature-divine-smite-damage") &&
    actionPreviewContinuationTickets(actor.data, actor.id, combat, rollId, [targetId]).length);
  if (!available.length) return null;
  return (
    <div className="button-row" role="group" aria-label="Follow up this hit">
      {available.map(({ rollId, label }) => (
        <button className="ghost-button small" type="button" key={rollId} onClick={() => select(rollId)}>
          Preview {label}
        </button>
      ))}
    </div>
  );
}
