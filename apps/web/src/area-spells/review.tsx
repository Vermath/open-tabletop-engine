import type { AreaSpell, AreaSpellReview, AreaSpellRulings } from "@open-tabletop/api-contracts";
import { areaSpellMap, areaSpellProfile } from "@open-tabletop/core";
import { useState } from "react";
import { useDevicePreference } from "../device-preference.js";
import { devicePreferenceKeyForSeat, localDraftKeyForSeat } from "../table-seat.js";
import { useDeviceDraft } from "../use-device-draft.js";
import { blockedPoint, chosenCounters, isAutomation, reviewProblem, slotLabel, type Automation, type Counter } from "./choices.js";
import { SpellMap } from "./map.js";
import { SpellOutcome } from "./outcome.js";
import { Counters } from "./reactions.js";
import { SpellTargets } from "./targets.js";
import type { CastTable, Name, SpellActions } from "./types.js";

interface Props extends SpellActions {
  name: Name;
  table: CastTable;
  entry: AreaSpell;
  review: AreaSpellReview;
}

function Rulings({ name, entry, table, review, busy, send, back }: Props & { back?: () => void }) {
  const { seat } = table;
  const [mode, setMode] = useDevicePreference<Automation>(devicePreferenceKeyForSeat("area-spell-mode", seat), "review", isAutomation);
  const [fields, setFields] = useState<AreaSpellRulings>(review.rulings ?? {});
  const [order, setOrder] = useState<Counter[]>(review.rulings?.counters ?? []);
  const [skip, setSkip] = useState(() => review.rulings ? review.counters.map(row => row.actorId) : []);
  const [note, setNote, device] = useDeviceDraft<string>(localDraftKeyForSeat("spell-note", seat, seat.updatedAt, entry.id,
    entry.stage === "rolled" ? entry.updatedAt : entry.createdAt), review.rulings?.note ?? "",
    (value): value is string => typeof value === "string" && value.length <= 240);
  const version = { id: entry.id, expectedUpdatedAt: entry.updatedAt };
  const counters = chosenCounters(review.counters, order, skip);
  const rulings = { ...fields, counters, note: note.trim() || undefined };
  const problem = reviewProblem(review, rulings, mode);
  const immediate = mode === "fast";

  return <form onSubmit={event => {
    event.preventDefault();
    if (busy || problem) return;
    send({ ...version, action: "roll", rulings, applyNow: immediate }, () => device.reset(""));
  }}>
    <fieldset className="spell-inputs" disabled={busy}>
      {back && <button className="ghost-button" type="button" onClick={back}>Keep previous review</button>}
      <label>Resolution on this device
        <select value={mode} onChange={e => setMode(e.target.value as Automation)}>
          <option value="review">Roll, then review</option>
          <option value="fast">Roll and apply together</option>
          <option value="manual">Use table dice</option>
        </select>
      </label>
      <small>{mode === "manual"
        ? "Enter shared damage and save outcomes. Concentration rolls automatically unless overridden."
        : immediate ? "One confirmation spends resources and applies all results immediately."
        : "Check reactions, saves, damage and concentration before spending anything."}</small>
      {blockedPoint(review) && <label className="inline-check">
        <input type="checkbox" checked={!!fields.allowPosition}
          onChange={e => setFields({ ...fields, allowPosition: e.target.checked })} />
        Allow this point anyway
      </label>}
      <Counters name={name} entry={entry} review={review} choices={counters}
        change={next => {
          setOrder(next);
          setSkip(review.counters.filter(row => row.choice !== undefined && row.choice !== "pass" &&
            !next.some(use => use.actorId === row.actorId)).map(row => row.actorId));
        }}
        invite={actorIds => send({ action: "invite", actorIds, ...version })} />
      <label>Shared {review.damageType} damage
        <input type="number" step={1} min={0} max={9999} placeholder={"Roll " + review.formula}
          value={fields.damage ?? ""} onChange={e => setFields({
            ...fields, damage: e.target.value === "" ? undefined : e.target.valueAsNumber,
          })} />
      </label>
      <SpellTargets review={review} name={name} snapshot={table.snapshot} mode={mode} rulings={fields} setRulings={setFields} />
      <label>GM note
        <textarea value={note} maxLength={240} rows={2} placeholder="Reason for a ruling or manual result"
          onChange={e => setNote(e.target.value)} />
      </label>
      {device.notice}
      {back && <small>Previously rolled dice are reused. New checks roll once.</small>}
      {problem && <p role="status">{problem}</p>}
      <div className="spell-buttons">
        <button type="button" className="ghost-button" onClick={() => send({ action: "cancel", ...version }, () => device.reset(""))}>
          Cancel spell
        </button>
        <button type="submit" className="primary-button" disabled={!!problem}>
          {immediate ? "Roll and apply now" : back ? "Update review" : mode === "manual" ? "Review results" : "Roll and review"}
        </button>
      </div>
    </fieldset>
  </form>;
}

export function SpellReview(props: Props) {
  const { name, table, entry, review, busy, send } = props;
  const [editing, setEditing] = useState(false);
  const { snapshot, scene } = table;
  const { aim } = review;
  const caster = snapshot.tokens.find(row => row.id === aim.casterTokenId && row.actorId === review.casterId);
  const spell = snapshot.items.find(row => row.id === aim.spellItemId && row.actorId === review.casterId);
  const profile = spell && areaSpellProfile(spell);
  const location = snapshot.scenes.find(row => row.id === aim.sceneId);
  const valid = location?.updatedAt === aim.expectedSceneUpdatedAt && caster?.updatedAt === aim.expectedTokenUpdatedAt &&
    spell?.updatedAt === aim.expectedItemUpdatedAt &&
    snapshot.actors.some(actor => actor.id === review.casterId && actor.updatedAt === aim.expectedActorUpdatedAt);
  const showMap = valid && scene?.id === aim.sceneId && caster && profile;
  const version = { id: entry.id, expectedUpdatedAt: entry.updatedAt };
  const locked = !valid || review.manualReason;

  return <div className="spell-layout">
    {showMap ? <SpellMap scene={scene} caster={caster} snapshot={snapshot} visionStore={table.visionStore}
      userId={table.seat.userId} point={aim.point} estimate={areaSpellMap(scene, caster, profile, aim.point, snapshot.tokens)} />
      : <p role="status">{!valid ? "This cast is out of date." : "Open " + location?.name + " to see the placement."}</p>}
    <div className="spell-sidebar">
      <header>
        <strong><bdi>{entry.spellName}</bdi> · <bdi>{name(review.casterId)}</bdi></strong>
        <span>{slotLabel(aim.slot)}{review.inCombat ? " + Action" : " · outside initiative"}</span>
        <span>{review.formula} {review.damageType} · DC {review.dc} {review.ability}</span>
        <span>{review.range ? +review.distance.toFixed(1) + " / " + review.range + " ft" : "From caster"}
          {review.blocked && " · blocked path"}{review.obscured && " · obscured sight"}
          {review.distance > review.range + 1e-7 && " · out of range"}</span>
      </header>
      {locked ? <>
        <p role="alert">{review.manualReason ?? "The map, caster or spell changed. Cancel this request and aim again."}</p>
        <button className="ghost-button" type="button" disabled={busy} onClick={() => send({ action: "cancel", ...version })}>Cancel spell</button>
      </> : review.result && !editing ? <>
        <SpellOutcome result={review.result} review={review} applied={false} name={name} />
        {review.rulings?.note && <p>GM note · <bdi>{review.rulings.note}</bdi></p>}
        <button className="ghost-button" type="button" disabled={busy} onClick={() => setEditing(true)}>Adjust rulings</button>
        <div className="spell-buttons">
          <button className="ghost-button" type="button" disabled={busy} onClick={() => send({ action: "cancel", ...version })}>Cancel spell</button>
          <button className="primary-button" type="button" disabled={busy} onClick={() => send({ action: "apply", ...version })}>Apply results</button>
        </div>
      </> : <Rulings {...props} back={review.result ? () => setEditing(false) : undefined} />}
    </div>
  </div>;
}
