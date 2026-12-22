import type { Actor, Combat } from "@open-tabletop/core";
import { combatTurnCombatant } from "./combat-order.js";
import { turnAllowance } from "./actor-action-review.js";
import { recordValue, stringValue } from "./sheet-format.js";
import "./actor-turn-actions.css";
import { t } from "./i18n.js";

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
    <div className="actor-turn-actions" role="group" aria-label={t("Turn resources")}>
      <div>
        <strong>{t("Round {0}", round)}</strong>
        <span>{acting ? t("Acting now") : t("Off turn")}</span>
      </div>
      <dl>
        {acting && <>
          <div><dt>{t("Actions left")}</dt><dd>{turn.actions}/{turn.maximum}</dd></div>
          <div><dt>{t("Bonus action")}</dt><dd>{bonusUsed ? t("Used") : t("Unused")}</dd></div>
        </>}
        <div title={t("Resets at the start of this actor’s turn")}><dt>{t("Reaction")}</dt><dd>{reacted ? t("Used") : t("Unused")}</dd></div>
      </dl>
      {acting && turn.attacks > 0 && (
        <p><strong>{turn.attackLabel}</strong> {t("in the Attack action. Strike again or change targets.")}</p>
      )}
      {acting && turn.magicLimited && <p>{t("Action Surge cannot grant another Magic action.")}</p>}
      {acting && turn.slotSpent && <p>{t("Slotted spell cast this turn. Cantrips and free casts don’t spend slots.")}</p>}
    </div>
  );
}
