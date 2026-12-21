import type { Actor, Combat } from "@open-tabletop/core";
import { combatTurnCombatant } from "./combat-order.js";
import { turnAllowance } from "./actor-action-review.js";
import { recordValue, stringValue } from "./sheet-format.js";
import "./actor-turn-actions.css";

export function actorTurnBudget(actor: Actor, combat?: Combat) {
  if (actor.systemId !== "dnd-5e-srd" || !combat?.active || actor.campaignId !== combat.campaignId ||
      !combat.combatants.some((combatant) => combatant.actorId === actor.id)) return null;
  const acting = combatTurnCombatant(combat, "current")?.actorId === actor.id;
  const rules = recordValue(actor.data.rulesEngine);
  const economy = recordValue(rules.actionEconomy);
  const standard = recordValue(recordValue(economy.standardActions)[combat.id]);
  const turn = turnAllowance(standard.actorId === actor.id && standard.round === combat.round ? standard : undefined);
  const bonus = recordValue(recordValue(economy.bonusActions)[combat.id]);
  const bonusUsed = bonus.round === combat.round && Boolean(stringValue(bonus.rollId));
  // Reactions reset when this actor starts a turn, not at the round boundary.
  const reacted = Boolean(stringValue(recordValue(recordValue(rules.reactions)[combat.id]).rollId));
  return { acting, turn, bonusUsed, reacted, round: combat.round };
}

export function ActorTurnActions({ actor, combat }: { actor: Actor; combat?: Combat }) {
  const budget = actorTurnBudget(actor, combat);
  if (!budget) return null;
  const { round, acting, turn, bonusUsed, reacted } = budget;
  return (
    <div className="actor-turn-actions" role="group" aria-label="Turn resources">
      <div>
        <strong>Round {round}</strong>
        <span>{acting ? "Acting now" : "Off turn"}</span>
      </div>
      <dl>
        {acting && <>
          <div><dt>Actions left</dt><dd>{turn.actions}/{turn.maximum}</dd></div>
          <div><dt>Bonus action</dt><dd>{bonusUsed ? "Used" : "Unused"}</dd></div>
        </>}
        <div title="Resets at the start of this actor’s turn"><dt>Reaction</dt><dd>{reacted ? "Used" : "Unused"}</dd></div>
      </dl>
      {acting && turn.attacks > 0 && (
        <p><strong>{turn.attackLabel}</strong> in the Attack action. Strike again or change targets.</p>
      )}
      {acting && turn.magicLimited && <p>Action Surge cannot grant another Magic action.</p>}
      {acting && turn.slotSpent && <p>Slotted spell cast this turn. Cantrips and free casts don’t spend slots.</p>}
    </div>
  );
}
