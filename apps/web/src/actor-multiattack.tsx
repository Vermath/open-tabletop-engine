import type { Actor, Combat } from "@open-tabletop/core";
import { actionPreviewContinuationTickets } from "./action-preview-state.js";
import { turnAllowance } from "./actor-action-review.js";
import type { ActorActionOption } from "./actor-sheet-data.js";
import { combatTurnCombatant } from "./combat-order.js";
import { recordValue, stringValue } from "./sheet-format.js";
import "./actor-multiattack.css";

type Props = {
  actor: Actor;
  combat?: Combat;
  profile: unknown;
  actions: ActorActionOption[];
  current?: string;
  targetId: string;
  select: (rollId: string) => void;
};

const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((id) => typeof id === "string") : [];

/** The private sheet supplies opening choices and the committed turn supplies
 * the remaining ones. Buttons only change the existing action preview. */
export function ActorMultiattack({ actor, combat, profile, actions, current, targetId, select }: Props) {
  const opening = recordValue(profile);
  const source = stringValue(opening.source);
  const summary = stringValue(opening.summary);
  if (!source || !summary || !combat?.active || combat.campaignId !== actor.campaignId ||
      actor.systemId !== "dnd-5e-srd" || combatTurnCombatant(combat, "current")?.actorId !== actor.id) return null;

  const economy = recordValue(recordValue(actor.data.rulesEngine).actionEconomy);
  const entry = recordValue(recordValue(economy.standardActions)[combat.id]);
  const ledger = entry.actorId === actor.id && entry.round === combat.round ? entry : {};
  const uses = Array.isArray(ledger.uses) ? ledger.uses : [];
  const recorded = uses.map((use) => recordValue(recordValue(use).multiattack)).filter((row) => row.source === source);
  const inProgress = recorded.find((row) => strings(row.next).length > 0);
  const turn = turnAllowance(ledger);
  if (!turn.actions && !recorded.length) return null;
  const allowed = new Set(strings(inProgress ? inProgress.next : turn.actions ? opening.next : []));
  const moves = actions.filter(({ rollId }) => allowed.has(rollId));
  const hits = recorded.length ? actions.filter(({ rollId }) => rollId.startsWith("monster-") &&
    actionPreviewContinuationTickets(actor.data, actor.id, combat, rollId, [targetId]).length > 0) : [];
  const choice = ({ rollId, label }: ActorActionOption) => {
    const spell = rollId === "monster-multiattack-spellcasting-effect" && stringValue(opening.spell);
    const text = spell ? "Declare " + spell : label;
    return <button type="button" className="ghost-button small" key={rollId} aria-pressed={current === rollId}
      onClick={() => select(rollId)}>{text}</button>;
  };
  return <div className="actor-multiattack" role="group" aria-label="Multiattack">
    <p><strong>Multiattack</strong> {summary}</p>
    {hits.length > 0 && <div>
      <span>Follow up on this target</span>
      <div className="actor-multiattack-options">{hits.map(choice)}</div>
    </div>}
    <span role="status">{moves.length
      ? (inProgress ? turn.multiattackLabel + ". Change targets as needed." : "Choose and review one use at a time.")
      : "Multiattack complete."}</span>
    {moves.length > 0 && <div className="actor-multiattack-options">{moves.map(choice)}</div>}
    {current === "monster-multiattack-spellcasting-effect" && <span>Check casting limits and resolve the spell separately.</span>}
  </div>;
}
