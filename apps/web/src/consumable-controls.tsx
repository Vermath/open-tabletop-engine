import { dnd5eGearUses, dnd5eInventoryItem, dnd5eInventoryMetadata, dnd5eTimedPotionId } from "@open-tabletop/api-contracts/dnd-gear";
import type { Actor, Combat, Item } from "@open-tabletop/core";
import { FlaskRound } from "lucide-react";
import { useState } from "react";
import type { ActorSheetQuickRoll } from "./actor-sheet-data.js";
import { actorTurnBudget } from "./actor-turn-actions.js";
import type { ConsumableCheck } from "./consumable-review.js";
import { recordValue, stringArrayValue, titleCaseLabel } from "./sheet-format.js";
import type { ActorActionCommitOptions } from "./workspace-types.js";
import "./consumable-controls.css";

export interface DoseControls {
  rolls: ReadonlyMap<string, ActorSheetQuickRoll>;
  recipients: { id: string; name: string }[];
  use(rollId: string, options: ActorActionCommitOptions): void | Promise<void>;
}

function doseForItem(actor: Actor, item: Item, rolls: DoseControls["rolls"]) {
  if (item.actorId !== actor.id || item.campaignId !== actor.campaignId || actor.systemId !== "dnd-5e-srd" ||
    item.data.consumable !== true || !dnd5eInventoryItem(item) || dnd5eGearUses(item) || dnd5eInventoryMetadata(item).container) return;
  const healing = !!item.data.healingFormula && !item.data.temporaryHitPoints && !item.data.temporaryHitPointsFormula;
  if (item.data.area || (!healing && !dnd5eTimedPotionId(item))) return;
  const roll = rolls.get("item-" + item.id + (healing ? "-healing" : "-effect"));
  if (!roll?.metadata || roll.metadata.sourceItemId !== item.id) return;
  const action = String(roll.metadata.action).toLowerCase();
  const bonus = action === "bonus" || action === "bonus action";
  if (!bonus && !["action", "utilize", "magic", "magic action"].includes(action)) return;
  const kind: ConsumableCheck["kind"] = bonus ? "bonusAction" : "action";
  const choices = stringArrayValue(roll.metadata.resistanceChoice) ?? stringArrayValue(roll.metadata.resistanceChoices) ?? [];
  const invisible = roll.metadata.condition === "Invisible";
  const allTypes = stringArrayValue(roll.metadata.resistance)?.includes("all");
  if (!healing && !invisible && !choices.length && !allTypes) return;
  const effect: ConsumableCheck["effect"] = healing ? "healing" : invisible ? "condition" : "utility";
  return { roll, kind, choices, effect };
}

function doseBlock(actor: Actor, combat: Combat | undefined, item: Item, kind: ConsumableCheck["kind"], active: boolean) {
  if (!active) return "Active attunement required.";
  if (dnd5eInventoryMetadata(item).parentItemId) return "Unpack this item before quick use.";
  const hp = recordValue(actor.data.hp);
  if (typeof hp.current !== "number" || hp.current <= 0 || ["dead", "defeated"].includes(String(actor.data.lifeState))) {
    return "Another creature must administer the dose.";
  }
  const conditions = Array.isArray(actor.data.conditions) ? actor.data.conditions : [];
  if (conditions.some(row => ["dead", "incapacitated", "unconscious", "paralyzed", "stunned", "petrified"].includes(row?.id ?? row))) {
    return "This character cannot use an item right now.";
  }
  if (!combat?.active) return;
  const budget = actorTurnBudget(actor, combat);
  if (!budget?.acting) return "Wait for your turn.";
  if (kind === "bonusAction" && budget.bonusUsed) return "Bonus Action already used.";
  if (kind === "action" && !budget.turn.actions) return "Action already used.";
}

export function ConsumableControls({ actor, item, combat, controls, active, disabled }: {
  actor: Actor; item: Item; combat?: Combat; controls: DoseControls; active: boolean; disabled: boolean;
}) {
  const [recipient, choose] = useState("");
  const [resistance, setResistance] = useState("");
  const dose = doseForItem(actor, item, controls.rolls);
  const { quantity } = dnd5eInventoryMetadata(item);
  if (!dose || !quantity) return null;
  const { kind, choices, roll, effect } = dose;
  const other = controls.recipients.find(candidate => candidate.id === recipient);
  const hp = recordValue(actor.data.hp);
  const full = effect === "healing" && hp.current === hp.max;
  const drinkLabel = full ? "Drink now · Full HP" : "Drink now";
  const problem = doseBlock(actor, combat, item, kind, active);
  const blocked = disabled || !!problem || (choices.length > 0 && !choices.includes(resistance));
  const benefit = effect === "healing" ? roll.formula + " HP" : effect === "condition" ? "Invisible" :
    choices.length ? "Resistance" : "Resistance to all damage types";
  const duration = typeof roll.metadata?.duration === "string" ? " · " + roll.metadata.duration : "";
  function use(targetActorId: string) {
    const self = targetActorId === actor.id;
    if (blocked || (self && full)) return;
    void controls.use(roll.id, {
      consumeResources: true, applyEffect: true, targetActorId, oneStep: self,
      ...(resistance && { effectChoice: resistance }),
      ...(!self && other && { reviewActorNames: { [targetActorId]: other.name } }),
      consumable: { actorId: actor.id, actorUpdatedAt: actor.updatedAt, targetActorId, itemId: item.id, itemUpdatedAt: item.updatedAt,
        combatUpdatedAt: combat?.active ? combat.updatedAt : undefined, quantity, kind, effect, formula: roll.formula,
        ...(resistance && { effectChoice: resistance }) },
    });
  }
  return <div className="dose-controls" role="group" aria-label={item.name + " use"}>
    <strong>{benefit}{duration} · 1 dose · {kind === "bonusAction" ? "Bonus Action" : "Action"}</strong>
    {choices.length > 0 && <label>Resistance type
      <select disabled={disabled} value={resistance} onChange={event => setResistance(event.currentTarget.value)}>
        <option value="">Choose damage type</option>
        {choices.map(type => <option key={type} value={type}>{titleCaseLabel(type)}</option>)}
      </select>
    </label>}
    <button type="button" className="primary-button small" disabled={blocked || full} onClick={() => use(actor.id)}
      aria-label={drinkLabel + " · " + item.name}><FlaskRound size={15} aria-hidden="true" />{drinkLabel}</button>
    {problem && <small>{problem}</small>}
    {!problem && controls.recipients.length > 0 && <details>
      <summary>Administer to another</summary>
      <label>Recipient
        <select disabled={disabled} value={other?.id ?? ""} onChange={event => choose(event.currentTarget.value)}>
          <option value="">Choose character</option>
          {controls.recipients.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      </label>
      <small>Confirm they are willing or unconscious and within 5 feet. The GM approves changes to other players’ sheets in combat.</small>
      <button type="button" className="ghost-button small" disabled={blocked || !other} onClick={() => other && use(other.id)}>
        Review dose
      </button>
    </details>}
  </div>;
}
