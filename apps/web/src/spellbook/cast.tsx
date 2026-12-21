import { dnd5eSpellUsesAttack } from "@open-tabletop/api-contracts/dnd-spells";
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { actionPreviewContinuationSelection, actionPreviewContinuationTickets } from "../action-preview-state.js";
import { ActorActionCost } from "../actor-action-cost.js";
import { actorActionResourcePlan } from "../actor-action-resources.js";
import { AreaSpellLauncher } from "../area-spells/launcher.js";
import { recordValue, stringValue } from "../sheet-format.js";
import type { BookSpell } from "./actions.js";
import type { SpellbookProps } from "./launcher.js";
import { spellLevel } from "./spells.js";

function scaling(row: BookSpell, action: string) {
  const { data } = row.item;
  const base = spellLevel(row.item);
  if (base <= 0) return;
  const extra = stringValue(action === "Secondary damage" ? data.secondaryUpcastFormula : data.upcastFormula);
  if (extra && !extra.includes("@")) return "+" + extra + " per slot level above " + base;
  const count = recordValue(data.upcastTargets).perSlotAbove;
  if (typeof count === "number" && count > 0) return "+" + count + " target" + (count === 1 ? "" : "s") + " per slot level above " + base;
}

export function SpellCast({ actor, row, consume, combat, targetActorId, onAction, onClose }: SpellbookProps & {
  row: BookSpell;
  onClose(): void;
}) {
  const [rollId, setRollId] = useState("");
  const [choice, setChoice] = useState<string>();
  const { item, actions } = row;
  const action = actions.find(({ roll }) => roll.id === rollId) ?? actions[0];
  if (row.future) return <p>This grant becomes available at character level {row.future}.</p>;
  if (item.data.prepared === false && !row.ritual) {
    return <p>Prepare this spell before you cast it. Check the allowed timing for its class.</p>;
  }
  if (!action) return <p>No automatic action for this spell. Agree on its effects and resource use with the GM.</p>;
  const { roll } = action;
  const tickets = actionPreviewContinuationTickets(actor.data, actor.id, combat, roll.id, [targetActorId]);
  const followUp = actionPreviewContinuationSelection(tickets, undefined);
  const plan = actorActionResourcePlan(actor, [item], roll.id, consume, choice, followUp, roll);
  const control = plan.control?.kind === "cast" ? plan.control : undefined;
  const empty = consume && control?.selected.pool?.current === 0;
  const canSwitch = control?.choices.some((cost) => cost.pool ? cost.pool.current > 0 : cost.input.ritualCast);
  const upcast = !tickets.length && scaling(row, action.label);
  const mapRoll = actions.find(({ roll: option }) => option.id === "spell-" + item.id + (dnd5eSpellUsesAttack(item.data) ? "-attack" : "-damage"))?.roll;
  return <div className="book-cast">
    <div className="book-actions" role="group" aria-label="Spell action">
      {actions.map((option) => <button key={option.roll.id} type="button"
        className={option === action ? "ghost-button active" : "ghost-button"}
        aria-pressed={option === action} disabled={actions.length === 1}
        onClick={() => setRollId(option.roll.id)}>
          {option.label}
          {option.roll.formula && option.roll.formula !== "0" && <strong>{upcast && "Base "}{option.roll.formula}</strong>}
      </button>)}
    </div>
    {upcast && <p className="book-upcast">{upcast}</p>}
    {tickets.length > 1 ? <p>Choose the original attack in Actions to resolve this follow-up.</p> : <>
      <ActorActionCost plan={plan} consume={consume} disabled={!onAction} onChange={setChoice} />
      {plan.input.ritualCast && <p>This ritual adds 10 minutes to the casting time.</p>}
      {empty && <p role="status">{canSwitch ? "Choose another casting resource to continue." : "No uses remain. Check your resources after a rest."}</p>}
    </>}
    {onAction && <>
      <div className="book-shortcuts">
        <button type="button" className="primary-button" disabled={tickets.length <= 1 && (Boolean(plan.problem) || empty)}
          onClick={() => { onClose(); onAction(roll.id, control?.selected.value); }}>
          Preview in Actions <ArrowRight size={15} aria-hidden="true" />
        </button>
        {mapRoll && !tickets.length && !plan.input.ritualCast && !plan.problem && !empty &&
          <AreaSpellLauncher item={item} slot={control?.selected.value} quickRoll={mapRoll} onLaunch={onClose} />}
      </div>
      <p>Check the target and final roll before spending anything.</p>
    </>}
  </div>;
}
