import type { PartyRest, PartyRestChoice, PartyRestParticipant } from "@open-tabletop/api-contracts";
import type { Actor } from "@open-tabletop/core";
import { Plus } from "lucide-react";
import { useState } from "react";
import { numericValue, recordValue } from "./sheet-format.js";
import type { RestSubmit } from "./party-rest-actions.js";
import { RestCharacter } from "./party-rest-start.js";
import { choiceLabel, restParticipants, restTarget, type RestTable } from "./party-rest-state.js";

type Props = { table: RestTable; plan: PartyRest; send: RestSubmit; disabled: boolean };

function PersonalChoices({ row, actor, plan, table, send, disabled, draft, change, dirty }: Props & {
  row: PartyRestParticipant; actor: Actor; draft: PartyRestChoice; change: (choice: PartyRestChoice) => void; dirty: boolean;
}) {
  const dice = draft.hitDice;
  const hp = recordValue(actor.data.hp);
  const wounded = numericValue(hp.current, 0) < numericValue(hp.max, 0);
  const resources = recordValue(actor.data.resources);
  const points = recordValue(resources.sorceryPoints);
  const restoration = numericValue(recordValue(resources.sorcerousRestoration).current, 0) > 0 &&
    numericValue(points.current, 0) < numericValue(points.max, 0);
  const pools = row.pools ?? [];
  const count = (className: string) => dice.filter(die => die.className === className).length;
  const same = !!row.choice && !dirty;
  return <fieldset className="party-rest-choices" disabled={disabled}>
    <legend>Personal choices</legend>
    {wounded && table.seat.permissions.includes("dice.roll") && pools.length > 0
      ? <div className="table-tools-buttons">
        {pools.map(pool => {
          const available = Math.max(0, pool.current - count(pool.className));
          return <button key={pool.className} type="button" className="ghost-button"
            aria-label={"Add " + pool.className + " Hit Die " + pool.size} disabled={!available || dice.length >= 20}
            onClick={() => change({ ...draft, hitDice: [...dice, { className: pool.className }] })}>
            <Plus size={15} aria-hidden="true" /> {pool.className} {pool.size} · {available} left
          </button>;
        })}
      </div> : <small>{wounded ? "No Hit Dice available." : "Already at full HP."}</small>}
    {dice.length > 0 && <>
      <small>Spend in order · {dice.map(die => die.className).join(" → ")}</small>
      <button type="button" className="ghost-button" onClick={() => change({ ...draft, hitDice: dice.slice(0, -1) })}>Remove last die</button>
    </>}
    {restoration && <label className="party-rest-pick">
      <input type="checkbox" checked={!!draft.sorcerousRestoration}
        onChange={event => change({ hitDice: dice, ...(event.target.checked && { sorcerousRestoration: true }) })} />
      Use Sorcerous Restoration
    </label>}
    <button type="button" className="primary-button" disabled={same}
      onClick={() => send({ action: "choose", id: plan.id, actorId: actor.id, expectedUpdatedAt: row.updatedAt, choice: draft })}>
      {same ? "Choices sent" : draft.sorcerousRestoration || dice.length ? "Send choices" : "Spend nothing"}
    </button>
    {dirty && table.manager && <button type="button" className="ghost-button" onClick={() => change(row.choice ?? { hitDice: [] })}>
      Undo unsent choices
    </button>}
  </fieldset>;
}

export function RestChoices(props: Props) {
  const { table, plan, send, disabled } = props;
  const [selection, setSelection] = useState(new Map<string, boolean>());
  const [edits, setEdits] = useState(new Map<string, PartyRestChoice>());
  const rows = restParticipants(table).map(entry => {
    const { actor, row, stale, blocked } = entry;
    const key = JSON.stringify([row.actorId, actor?.updatedAt, stale]);
    const include = !blocked && (selection.get(key) ?? !stale);
    const editKey = JSON.stringify([row.actorId, row.updatedAt]);
    const sent = row.choice ?? { hitDice: [] };
    const draft = edits.get(editKey) ?? sent;
    const dirty = !!row.canChoose && !stale && include && JSON.stringify(draft) !== JSON.stringify(sent);
    return { ...entry, key, include, editKey, draft, dirty };
  });
  const targets = rows.flatMap(({ actor, include, stale }) => actor && include
    ? [{ ...restTarget(actor), ...(stale && { skipStaleChoice: true }) }] : []);
  const waiting = rows.filter(({ row, include }) => include && row.awaitingOwner).length;
  const unsent = rows.some(row => row.dirty);
  return <>
    <p>{table.manager
      ? "Include the characters taking a short rest. Only owners choose whether to spend their Hit Dice. You can choose for unowned characters."
      : "Choose in the order you want to roll and send your choices to the GM. Stop at full HP automatically. You can change your reply until review."}</p>
    <ul className="party-rest-list" aria-label="Short rest invitations">
      {rows.map(({ actor, row, stale, blocked, key, include, editKey, draft, dirty }) => <li key={key}>
        {actor ? <>
          {table.manager ? <label className="party-rest-pick">
            <input type="checkbox" checked={include} disabled={disabled || !!blocked}
              onChange={event => setSelection(new Map(selection).set(key, event.target.checked))} />
            <RestCharacter actor={actor} />
          </label> : <RestCharacter actor={actor} />}
          {blocked ? <p className="table-danger">{blocked}</p> : stale ? <p className="table-danger">Invitation expired. Selecting this character uses the latest sheet without optional spending.</p>
            : (table.manager || row.choice) && <p>{choiceLabel(row)}</p>}
          {row.canChoose && !stale && include && <PersonalChoices {...props} actor={actor} row={row} draft={draft} dirty={dirty}
            change={value => setEdits(new Map(edits).set(editKey, value))} />}
        </> : <p>No longer on the roster</p>}
      </li>)}
    </ul>
    {table.manager && <>
      <p>{waiting > 0 ? "Still waiting for " + waiting + ". " : ""}Review closes invitations. No reply means no Hit Dice or optional restoration.</p>
      {unsent && <p role="status">Send or undo your unsent choices before reviewing.</p>}
      <button type="button" className="primary-button" disabled={disabled || unsent || !targets.length}
        onClick={() => send({ action: "prepare", restType: "short", targets, expectedUpdatedAt: plan.updatedAt })}>
        Review short rest ({targets.length})
      </button>
    </>}
  </>;
}
