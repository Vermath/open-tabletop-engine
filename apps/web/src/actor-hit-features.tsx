import { useEffect, useId, useState } from "react";
import { dndSavageAttackerWeapon } from "@open-tabletop/api-contracts/dnd-gear";
import type { Actor, Combat, Item } from "@open-tabletop/core";
import { actionPreviewContinuationTickets, type ActionPreviewContinuationTicket } from "./action-preview-state.js";
import type { ActorActionOption, ActorSheetQuickRoll } from "./actor-sheet-data.js";
import { combatTurnCombatant } from "./combat-order.js";
import { recordValue } from "./sheet-format.js";

// Bind both the table's ally ruling and the Light choice to this exact
// attack and turn. Neither is a saved preference.
export function weaponFeatureScopes(
  scope: string,
  combat: Combat | undefined,
  actor: Actor | undefined,
  target: Actor | undefined,
  roll: ActorSheetQuickRoll | undefined,
  items: Item[]
): { sneak?: string; light?: string } {
  if (roll?.metadata?.attackType !== "weapon" || !combat?.active || !actor || !target || actor.id === target.id ||
      combatTurnCombatant(combat, "current")?.actorId !== actor.id) return {};
  const weapon = items.find((item) => item.actorId === actor.id && roll.id === "item-" + item.id + "-attack");
  if (!weapon) return {};
  const key = JSON.stringify([scope, combat.updatedAt, combat.round, combat.turnIndex,
    actor.updatedAt, target.id, target.updatedAt, roll.id, weapon.updatedAt]);
  return {
    sneak: roll.metadata.sneakAttackWeapon ? key : undefined,
    light: lightAttackAvailable(actor, combat, weapon) ? key : undefined
  };
}

function lightAttackAvailable(actor: Actor, combat: Combat, weapon: Item): boolean {
  if (!Array.isArray(weapon.data.properties) || !weapon.data.properties.some((p) => String(p).toLowerCase() === "light")) return false;
  const economy = recordValue(recordValue(actor.data.rulesEngine).actionEconomy);
  const bonus = recordValue(recordValue(economy.bonusActions)[combat.id]);
  const turn = recordValue(recordValue(economy.standardActions)[combat.id]);
  if (bonus.round === combat.round && bonus.rollId || turn.lightExtraAttack || turn.round !== combat.round || turn.actorId !== actor.id) return false;
  return Array.isArray(turn.uses) && turn.uses.some((use) => {
    const attack = recordValue(recordValue(use).attack);
    return Number(attack.used) > 0 && Array.isArray(attack.lightWeaponIds) &&
      attack.lightWeaponIds.some((id) => typeof id === "string" && id && id !== weapon.id);
  });
}

function useAttackChoice(scope?: string) {
  const [confirmed, setConfirmed] = useState<string>();
  useEffect(() => { setConfirmed(undefined); }, [scope]);
  return {
    choice: {
      checked: Boolean(scope && scope === confirmed),
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => setConfirmed(event.target.checked ? scope : undefined)
    },
    clear: () => setConfirmed(undefined)
  };
}

export function useSneakAttack(scope?: string) {
  const { choice } = useAttackChoice(scope);
  return {
    input: choice.checked ? { sneakAttackEligible: true } : {},
    control: scope && <label className="inline-check">
      <input type="checkbox" aria-label="Confirm ally for Sneak Attack" {...choice} />
      <span>
        <strong>Sneak Attack</strong> · An ally within 5 feet of the target isn’t Incapacitated.
        <br /><small>Advantage qualifies automatically. Disadvantage prevents Sneak Attack.</small>
      </span>
    </label>
  };
}

export function useLightAttack(scope?: string) {
  const { choice } = useAttackChoice(scope);
  return {
    input: choice.checked ? { lightExtraAttack: true } : {},
    control: scope && <label className="inline-check">
      <input type="checkbox" aria-label="Use Light extra attack" {...choice} />
      <span>
        <strong>Light extra attack</strong> · Spend a Bonus Action.
        <br /><small>Once per turn. If you have Nick on this weapon, you can declare it below instead.</small>
      </span>
    </label>
  };
}

/** A combined strike can declare before the attack. Separate damage needs the
 * armed ticket for this weapon's confirmed hit, never a table ruling or miss. */
export function savageAttackerChoice(
  scope: string, combat: Combat | undefined, actor: Actor | undefined, target: Actor | undefined,
  damage: ActorSheetQuickRoll | undefined, items: Item[], source: "strike" | ActionPreviewContinuationTicket | undefined,
): { scope?: string; notice?: string } {
  if (!source || !damage || !combat?.active || !actor || !target || actor.id === target.id ||
      actor.systemId !== "dnd-5e-srd" || target.systemId !== actor.systemId ||
      actor.campaignId !== combat.campaignId || target.campaignId !== combat.campaignId) return {};
  const current = combatTurnCombatant(combat, "current");
  if (current?.actorId !== actor.id || current.defeated ||
      !combat.combatants.some(row => row.actorId === target.id && !row.defeated)) return {};
  const weapon = dndSavageAttackerWeapon(actor, damage, items);
  if (!weapon || weapon.campaignId !== actor.campaignId) return {};
  if (source !== "strike" && (source.sourceRollId !== "item-" + weapon.id + "-attack" ||
      source.targetActorIds.length !== 1 || source.targetActorIds[0] !== target.id ||
      !source.criticalOutcomes.some(row => row.targetActorId === target.id &&
        (row.outcome === "hit" || row.outcome === "critical-hit")))) return {};
  const economy = recordValue(recordValue(actor.data.rulesEngine).actionEconomy);
  const turn = recordValue(recordValue(economy.standardActions)[combat.id]);
  if (turn.round === combat.round && turn.actorId === actor.id && turn.savageAttacker === true) {
    return { notice: "Savage Attacker used this turn." };
  }
  if (combat.actions?.some(action => action.status === "pending_gm" && action.actorId === actor.id &&
      action.expectedCombatUpdatedAt === combat.updatedAt &&
      recordValue(recordValue(recordValue(action.resolution).action).metadata).savageAttackerUsed === true)) {
    return { notice: "Savage Attacker is awaiting GM confirmation." };
  }
  return { scope: JSON.stringify([scope, combat.id, combat.round, combat.turnIndex, combat.updatedAt, actor.id,
    actor.updatedAt, target.id, target.updatedAt, weapon.updatedAt, damage.id, damage.formula,
    source === "strike" ? source : source.continuationId]) };
}

export function useSavageAttacker({ scope, notice }: ReturnType<typeof savageAttackerChoice>) {
  const { choice, clear } = useAttackChoice(scope);
  const hintId = useId();
  return {
    clear,
    input: choice.checked ? { savageAttacker: true } : {},
    control: notice ? <small className="actor-effect-mode">{notice}</small> : scope && <label className="inline-check">
      <input type="checkbox" aria-label="Use Savage Attacker" aria-describedby={hintId} {...choice} />
      <span>
        <strong>Savage Attacker</strong>
        <br /><small id={hintId}>On a hit, roll weapon damage twice and keep the higher total. Once per turn.</small>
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
