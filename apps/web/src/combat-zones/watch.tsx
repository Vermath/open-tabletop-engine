import type { CombatZoneReview, CombatZoneSpell, CombatZoneTiming } from "@open-tabletop/api-contracts";
import { spellZoneRule, sweepMoonbeam, tokenCenter, type Combat, type Scene, type SceneAnnotation, type VisionPoint } from "@open-tabletop/core";
import { useMemo, useState } from "react";
import { coverLabel, lingeringRules } from "../area-spells/choices.js";
import { SpellMap } from "../area-spells/map.js";
import { AreaContact, type ZoneActions } from "./contact.js";
import { BeamMark, ZoneMark } from "./markers.js";

const timingLabel = { both: "Entry or turn end", enter: "Entry only", end: "Turn end only" };
const duration = "Watches and pending saves stay on this server. Restart watches after importing a campaign.";

export function WatchTemplateForm({ area, scene, combat, busy, send }: Pick<ZoneActions, "busy" | "send"> & {
  area: SceneAnnotation; scene: Scene; combat: Combat;
}) {
  const [timing, setTiming] = useState<CombatZoneTiming>("both");
  const [half, setHalf] = useState(true);
  const [viewed] = useState(area.updatedAt);
  if (viewed !== area.updatedAt) return <p role="alert">The template changed. Reopen it to check the new area.</p>;
  return <fieldset className="spell-inputs" disabled={busy}>
    <h3><bdi>{area.label || "Hazard"}</bdi></h3>
    <p>{area.templateDamageFormula} {area.templateDamageType} · DC {area.templateSaveDc} {area.templateSaveAbility}</p>
    <label>Prompt the GM on
      <select value={timing} onChange={e => setTiming(e.target.value as CombatZoneTiming)}>
        {Object.entries(timingLabel).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
      </select>
    </label>
    <label className="inline-check">
      <input type="checkbox" checked={half} onChange={e => setHalf(e.target.checked)} />
      Half damage on a successful save
    </label>
    <small>Once per character per turn, starting now. Planned paths catch crossings. Direct drags count entry only on landing.
      Review saves before applying damage.</small>
    <small>Editing this template ends its watch. The template keeps its current audience. {duration}</small>
    <button type="button" className="primary-button" onClick={() => send({
      action: "arm", sceneId: scene.id, combatId: combat.id, annotationId: area.id,
      expectedSceneUpdatedAt: scene.updatedAt, expectedCombatUpdatedAt: combat.updatedAt, half, timing,
    })}>Start watching</button>
  </fieldset>;
}

export function Watch(props: ZoneActions & {
  review: CombatZoneReview; point?: VisionPoint; spell?: CombatZoneSpell; scene: Scene; combat: Combat;
}) {
  const { review, scene, combat, table, name, version, busy, send, point, spell } = props;
  const { source, pending, half, damageType, formula, ability, dc, label } = review;
  const event = pending[0];
  const { snapshot, seat, visionStore } = table;
  const beam = source.kind === "moonbeam" ? source : undefined;
  const cast = source.kind === "hazard" ? undefined : source;
  const rule = spell && spellZoneRule(spell.id);
  const caster = beam && snapshot.actors.find(row => row.id === beam.casterId);
  const turn = combat.combatants[combat.turnIndex];
  const move = !event && beam && caster && point && !turn?.defeated && turn?.actorId === caster.id &&
    combat.round > beam.castRound;
  const [aim, setAim] = useState<VisionPoint>();
  const target = move ? aim : undefined;
  const sweep = useMemo(() => point && target && sweepMoonbeam(scene, point, target, snapshot.tokens),
    [scene, point, target, snapshot.tokens]);
  const [confirm, setConfirm] = useState(false);

  return <div className="spell-layout">
    <SpellMap scene={scene} snapshot={snapshot} visionStore={visionStore} userId={seat.userId}
      origin={point} point={target} choose={move && !busy ? setAim : undefined} overlay={<>
        {point && cast && <ZoneMark scene={scene} tokens={snapshot.tokens} zone={{ id: version.id, sceneId: scene.id, point, spell, review }} />}
        {target && point && <>
          <line x1={point.x} y1={point.y} x2={target.x} y2={target.y} stroke="var(--brass)" strokeDasharray="6 4" />
          <BeamMark point={target} scene={scene} shared />
        </>}
        {snapshot.tokens.map(token => {
          if (token.sceneId !== scene.id || (!sweep?.targets.some(hit => hit.token.id === token.id) &&
              !event?.targets.some(hit => hit.tokenId === token.id && hit.actorId === token.actorId))) return null;
          const center = tokenCenter(token);
          return <circle key={token.id} cx={center.x} cy={center.y} r={Math.max(token.width, token.height) * .58}
            stroke="var(--brass)" strokeWidth={3} fill="none" />;
        })}
      </>} />
    <div className="spell-sidebar">
      <header>
        <strong><bdi>{label}</bdi></strong>
        {ability === "automatic" ? formula !== "0" && <span>{formula} {damageType} · No save</span>
          : <span>{formula !== "0" && formula + " " + damageType + " · "}DC {dc} {ability}{review.condition ? " or " + review.condition : " · Save for " + (half ? "half" : "none")}</span>}
        {cast && <span><bdi>{name(cast.casterId)}</bdi>{(beam || rule?.concentration) && " · Concentration"} · Through round {cast.expiresAtRound - 1}</span>}
        {source.kind === "hazard" && <span>{timingLabel[source.timing]}</span>}
      </header>
      {review.overflow && <p role="alert">Too many contacts. Check missed saves manually before continuing.</p>}
      {event ? <AreaContact key={event.id} {...props} event={event} />
        : <small>{spell ? lingeringRules(spell.id) : "Watching for new contacts. Review each save before applying damage."}</small>}
      {cast && <>
        {move && caster && <fieldset className="spell-inputs" disabled={busy}>
          <label>Move beam toward
            <select value="" onChange={e => {
              const token = snapshot.tokens.find(row => row.id === e.target.value);
              if (token) setAim(tokenCenter(token));
            }}>
              <option value="">Choose a token or tap the map</option>
              {snapshot.tokens.filter(row => row.sceneId === scene.id && row.layer !== "map" && row.actorId)
                .map(token => <option key={token.id} value={token.id}>{token.name}</option>)}
            </select>
          </label>
          {sweep && <div className="spell-report" role="status">
            <strong>{+sweep.feet.toFixed(1)} / 60 ft{(sweep.blocked || sweep.outOfRange) && " · choose a clear, closer point"}</strong>
            {sweep.targets.map(hit => <span key={hit.token.id}><bdi>{hit.token.name}</bdi> · {coverLabel[hit.cover]}</span>)}
          </div>}
          <button type="button" className="primary-button" disabled={!sweep?.feet || sweep.blocked || sweep.outOfRange}
            onClick={() => target && send({ ...version, action: "move", point: target, expectedActorUpdatedAt: caster.updatedAt },
              () => setAim(undefined))}>Move beam · Magic action</button>
        </fieldset>}
        <button type="button" className="ghost-button" disabled={busy}
          onClick={() => send({ ...version, action: "share", shared: !cast.shared })}>
          {cast.shared ? "Hide " + (beam ? "beam" : "area") + " from players" : "Show " + (beam ? "beam" : "area") + " on map"}
        </button>
        <small>{beam ? "Sharing sends this position and later moves to everyone with map access, even in fog. Saves stay with the GM."
          : "Players see the area once they can see that part of the map. Saves stay with the GM."}</small>
        {beam ? <small>Move on the caster’s later turns. End concentration on their sheet to stop. Rule dim light and shape-shifting at the table.</small>
          : rule?.concentration && <small>End concentration on the caster’s sheet to stop.</small>}
      </>}
      {(source.kind === "hazard" || (spell && !rule?.concentration)) && (confirm ? <>
        <p>{spell ? "Take this area off the map and discard " + pending.length + " pending contacts?"
          : "Stop prompts and discard " + pending.length + " pending contacts? The template stays on the map."}</p>
        <div className="spell-buttons">
          <button className="ghost-button" type="button" disabled={busy} onClick={() => setConfirm(false)}>Keep watching</button>
          <button className="primary-button" type="button" disabled={busy}
            onClick={() => send({ ...version, action: "disarm" })}>Confirm stop</button>
        </div>
      </> : <button type="button" className="ghost-button" disabled={busy} onClick={() => setConfirm(true)}>{spell ? "Remove area" : "Stop watching"}</button>)}
      <small>{duration}</small>
    </div>
  </div>;
}
