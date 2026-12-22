import type { Actor, Combat } from "@open-tabletop/core";
import { useEffect, useState } from "react";
import type { ActorSheetQuickRoll } from "./actor-sheet-data.js";
import { combatTurnCombatant } from "./combat-order.js";
import { recordValue, stringValue } from "./sheet-format.js";
import { t } from "./i18n.js";

/** A physical die replaces a start-of-turn result, never a spent attack.
 * The normal server preview still decides whether the die qualifies. */
export function tableRechargeOffer(actor?: Actor, combat?: Combat, action?: ActorSheetQuickRoll) {
  const active = combatTurnCombatant(combat, "current");
  if (!actor || !combat?.active || actor.campaignId !== combat.campaignId || active?.actorId !== actor.id ||
      active.defeated || actor.systemId !== "dnd-5e-srd" || !action?.id.startsWith("monster-")) return;
  const meta = action.metadata;
  const threshold = stringValue(meta?.rechargeOnAttack ?? meta?.recharge);
  if (!threshold || !/^[1-6](?:\s*-\s*[1-6])?$/.test(threshold) || meta?.activation === "on-hit") return;
  const key = meta?.rechargeOnAttack ? action.id.replace(/-attack$/, "-damage") : action.id;
  const ledger = recordValue(recordValue(actor.data.rulesEngine).recharge);
  const entry = recordValue(ledger[key]);
  if (entry.available !== false || entry.recharge !== threshold || (entry.spentCombatId === combat.id &&
      typeof entry.spentRound === "number" && entry.spentRound >= combat.round)) return;
  const prior = recordValue(entry.turnCheck);
  const total = prior.combatId === combat.id && prior.round === combat.round && typeof prior.total === "number" ? prior.total : undefined;
  return { threshold, total, label: action.label.replace(/ (?:Attack|Damage|Effect)$/, "") };
}

export function useTableRecharge(actor: Actor | undefined, combat: Combat | undefined, action: ActorSheetQuickRoll | undefined, seatAction: string) {
  const offer = tableRechargeOffer(actor, combat, action);
  const scope = offer && JSON.stringify([seatAction, actor?.id, actor?.updatedAt, combat?.id, combat?.round, combat?.updatedAt]);
  const [choice, setChoice] = useState<{ scope: string; die: number }>();
  useEffect(() => { setChoice(current => current?.scope === scope ? current : undefined); }, [scope]);
  if (!offer || !scope) return { input: {} };
  const die = choice?.scope === scope ? choice.die : undefined;
  return {
    input: die ? { rechargeCheck: die } : {},
    control: <details key={scope} open={die ? true : undefined}
      onToggle={event => { if (!event.currentTarget.open) setChoice(undefined); }}>
      <summary>{t("Use a table roll for {0}", offer.label)}</summary>
      <p>Recharge {offer.threshold}. {offer.total ? "The host rolled " + offer.total + ". " : ""}
        A successful table roll replaces this check and spends the power when you confirm the action. Closing this choice cancels the ruling.</p>
      <label>
        <span>{t("Recharge d6")}</span>
        <select value={die ?? ""} onChange={event => setChoice(event.target.value ? { scope, die: Number(event.target.value) } : undefined)}>
          <option value="">{t("Keep the original result")}</option>
          {[1, 2, 3, 4, 5, 6].map(value => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
    </details>,
  };
}
