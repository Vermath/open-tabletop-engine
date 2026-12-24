import type { AreaSpell, AreaSpellReview, AreaSpellRulings } from "@open-tabletop/api-contracts";
import { areaSpellMap, areaSpellProfile } from "@open-tabletop/core";
import { useState } from "react";
import { useDevicePreference } from "../device-preference.js";
import { devicePreferenceKeyForSeat, localDraftKeyForSeat } from "../table-seat.js";
import { useDeviceDraft } from "../use-device-draft.js";
import { slotLabel } from "../sheet-format.js";
import { SpellPreview } from "./preview.js";
import { blockedPoint, chosenCounters, isAutomation, lingeringRules, reviewProblem, type Automation, type Counter } from "./choices.js";
import { allocationTargets, AllocationOverlay } from "./allocation.js";
import { SpellMap } from "./map.js";
import { SpellOutcome } from "./outcome.js";
import { Counters, eligibleShields, Shields } from "./reactions.js";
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
        ? review.directed ? "Enter table rolls below. Any blank attack damage rolls automatically on a hit."
        : "Enter shared damage and save outcomes. Concentration rolls automatically unless overridden."
        : immediate ? review.directed ? "Spends resources and applies damage immediately, pausing if Shield is available."
        : "One confirmation spends resources and applies all results immediately."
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
      <SpellTargets review={review} name={name} snapshot={table.snapshot} mode={mode} rulings={fields} setRulings={setFields}
        damageType={review.damageType} formula={review.formula} note={note} setNote={setNote} notice={device.notice} />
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
  const targets = allocationTargets(snapshot.tokens, aim.assignments ?? []);
  const valid = targets.length === (aim.assignments?.length ?? 0) && location?.updatedAt === aim.expectedSceneUpdatedAt && caster?.updatedAt === aim.expectedTokenUpdatedAt &&
    spell?.updatedAt === aim.expectedItemUpdatedAt &&
    snapshot.actors.some(actor => actor.id === review.casterId && actor.updatedAt === aim.expectedActorUpdatedAt);
  const showMap = valid && scene?.id === aim.sceneId && caster && profile;
  const version = { id: entry.id, expectedUpdatedAt: entry.updatedAt };
  const locked = !valid || review.manualReason;
  const needsShield = !review.rulings?.note && eligibleShields(review).some(offer => offer.player && offer.choice !== "pass" &&
    !review.result?.shields?.some(choice => choice.actorId === offer.actorId));

  return <div className="spell-layout">
    {showMap ? <SpellMap scene={scene} caster={caster} snapshot={snapshot} visionStore={table.visionStore}
      userId={table.seat.userId} point={profile.pointLimit ? undefined : aim.point} pattern={!!profile.pointLimit} estimate={areaSpellMap(scene, caster, profile, aim.point, snapshot.tokens, aim.morePoints, aim)}
      overlay={aim.assignments ? <AllocationOverlay caster={caster} targets={targets} />
        : <SpellPreview scene={scene} caster={caster} profile={profile} tokens={snapshot.tokens} aim={aim} damageType={review.damageType} />} />
      : <p role="status">{!valid ? "This cast is out of date." : "Open " + location?.name + " to see the placement."}</p>}
    <div className="spell-sidebar">
      <header>
        <strong><bdi>{entry.spellName}</bdi> · <bdi>{name(review.casterId)}</bdi></strong>
        <span>{slotLabel(aim.slot)}{review.inCombat ? " + Action" : " · outside initiative"}</span>
        {review.formula === "0" ? review.ability !== "automatic" && <span>DC {review.dc} {review.ability}</span> : <span>{review.components?.map(part => part.formula + " " + part.damageType).join(" + ") ??
          review.formula + " " + review.damageType}{review.directed
          ? " per " + review.directed.unit : " · DC " + review.dc + " " + review.ability}</span>}
        <span>{review.range ? +review.distance.toFixed(1) + " / " + review.range + " ft" : "From caster"}
          {review.blocked && " · blocked aim"}{review.obscured && " · obscured sight"}
          {review.distance > review.range + 1e-7 && " · out of range"}</span>
      </header>
      {review.potent && <small>Potent Cantrip deals half damage on a miss or a successful save. Enter full damage for table dice.</small>}
      {review.empoweredBonus && <small>Empowered Evocation adds +{review.empoweredBonus} to{" "}
        {review.components ? "the first damage type above" : "the first damaging roll"}. Include it in any manual total.</small>}
      {profile?.reminder && <small>{profile.reminder}</small>}
      {profile?.id === "moonbeam" && <small>Starts concentration. The GM tracks new saves under Areas. The beam stays private until shared.</small>}
      {profile?.zone && <small>{lingeringRules(profile.id)}</small>}
      {locked ? <>
        <p role="alert">{review.manualReason ?? "The map, caster, spell or targets changed. Cancel this request and aim again."}</p>
        <button className="ghost-button" type="button" disabled={busy} onClick={() => send({ action: "cancel", ...version })}>Cancel spell</button>
      </> : review.result && !editing ? <>
        <Shields {...props} />
        <SpellOutcome result={review.result} review={review} applied={false} name={name} />
        {review.rulings?.note && <p>GM note · <bdi>{review.rulings.note}</bdi></p>}
        {needsShield && <small role="status">Check Shield choices before applying. To skip a player, record why under Adjust rulings.</small>}
        <button className="ghost-button" type="button" disabled={busy} onClick={() => setEditing(true)}>Adjust rulings</button>
        <div className="spell-buttons">
          <button className="ghost-button" type="button" disabled={busy} onClick={() => send({ action: "cancel", ...version })}>Cancel spell</button>
          <button className="primary-button" type="button" disabled={busy || needsShield} onClick={() => send({ action: "apply", ...version })}>Apply results</button>
        </div>
      </> : <Rulings {...props} back={review.result ? () => setEditing(false) : undefined} />}
    </div>
  </div>;
}
