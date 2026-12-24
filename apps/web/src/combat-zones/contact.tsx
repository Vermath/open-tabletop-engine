import type { AreaSpellRulings, CombatZoneCommand, CombatZoneReview, CombatZoneTrigger } from "@open-tabletop/api-contracts";
import { useState } from "react";
import { rulingProblem } from "../area-spells/choices.js";
import { SpellOutcome } from "../area-spells/outcome.js";
import { SpellTargets } from "../area-spells/targets.js";
import type { CastTable, Name } from "../area-spells/types.js";
import { localDraftKeyForSeat } from "../table-seat.js";
import { useDeviceDraft } from "../use-device-draft.js";
import type { ReviewInput } from "../use-rules-review-command.js";

type Version = Pick<CombatZoneCommand, "expectedSceneUpdatedAt" | "expectedCombatUpdatedAt">;
export interface ZoneActions {
  busy: boolean;
  send(command: ReviewInput<CombatZoneCommand>, accepted?: () => void): void;
  table: CastTable;
  name: Name;
  version: Version & { id: string; expectedUpdatedAt: string };
}

const cause = { entry: "Entered area", start: "Turn started in area", end: "Turn ended in area", beam: "Beam moved over creature" };

export function AreaContact({ table, version, review, event, name, send, busy }: ZoneActions & {
  event: CombatZoneTrigger;
  review: CombatZoneReview;
}) {
  const { seat } = table;
  const [editing, edit] = useState(false);
  const [fields, setFields] = useState<AreaSpellRulings>(event.rulings ?? {});
  const [note, setNote, device] = useDeviceDraft<string>(
    localDraftKeyForSeat("spell-note", seat, seat.updatedAt, version.id, event.id), event.rulings?.note ?? "",
    (value): value is string => typeof value === "string" && value.length <= 240);
  const rulings = { ...fields, note: note.trim() || undefined };
  const problem = rulingProblem(rulings);
  const command = { ...version, triggerId: event.id };
  const targets = { ...review, targets: event.targets };
  const contact = review.ability === "automatic" ? "damage" : "saves";
  const accept = () => { edit(false); device.reset(""); };
  const skip = <button type="button" className="ghost-button" disabled={busy}
    onClick={() => send({ ...command, action: "skip" }, accept)}>Skip this contact</button>;

  return <>
    <h3>{event.cause === "beam" && review.source.kind === "spell" ? "The area reached them" : cause[event.cause]} · Round {event.round}</h3>
    {review.pending.length > 1 && <small>{review.pending.length - 1} more waiting after this contact.</small>}
    {event.result && !editing ? <>
      <SpellOutcome review={targets} applied={false} name={name} result={event.result} />
      {event.rulings?.note && <p>GM note · <bdi>{event.rulings.note}</bdi></p>}
      <button type="button" className="ghost-button" disabled={busy} onClick={() => edit(true)}>Adjust or refresh {contact}</button>
      <div className="spell-buttons">
        {skip}
        <button type="button" className="primary-button" disabled={busy}
          onClick={() => send({ ...command, action: "apply" }, accept)}>Apply {contact}</button>
      </div>
    </> : <form onSubmit={submit => {
      submit.preventDefault();
      if (busy || problem) return;
      send({ ...command, action: "review", rulings }, () => { edit(false); device.reset(rulings.note ?? ""); });
    }}>
      <fieldset className="spell-inputs" disabled={busy}>
        <SpellTargets name={name} snapshot={table.snapshot} mode="zone" review={targets}
          rulings={fields} setRulings={setFields} formula={review.formula} damageType={review.damageType}
          note={note} setNote={setNote} notice={device.notice} />
        {editing && <small>Checks with the same formula keep their rolls. Changed checks roll again.</small>}
        {problem && <p role="status">{problem}</p>}
        <div className="spell-buttons">
          {skip}
          <button type="submit" className="primary-button" disabled={!!problem}>{(editing ? "Update " : "Review ") + contact}</button>
        </div>
      </fieldset>
    </form>}
  </>;
}
