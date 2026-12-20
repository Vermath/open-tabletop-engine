import {
  areaSpellMap, areaSpellProfile, directedSpellCount, spellMapProblem, tokenCenter, type Actor, type AreaSpellProfile, type Item, type Scene, type Token,
  type VisionPoint,
} from "@open-tabletop/core";
import { useMemo, useState } from "react";
import { dnd5eSrdCharacterLevel, dnd5eSrdClassLevel } from "../dnd-class-levels.js";
import { aimToken, allocate, allocationTargets, AllocationOverlay, AssignTargets, type Assignments } from "./allocation.js";
import { coverLabel, spellCosts } from "./choices.js";
import type { SpellLaunch } from "./launcher.js";
import { SpellMap } from "./map.js";
import type { CastTable, SpellActions } from "./types.js";

interface AimProps extends SpellActions {
  launch: SpellLaunch;
  table: CastTable;
}

export function SpellAim(props: AimProps) {
  const { table: { scene, seat, snapshot }, launch } = props;
  const spell = snapshot.items.find(row => row.campaignId === seat.campaignId && row.id === launch.itemId);
  const actor = snapshot.actors.find(row => row.campaignId === seat.campaignId && row.id === spell?.actorId);
  const profile = spell && areaSpellProfile(spell);
  if (!profile || !spell || !actor || spell.data.prepared === false ||
      (seat.role === "player" && actor.ownerUserId !== seat.userId)) {
    return <p role="alert">Choose a prepared map spell from a character you control.</p>;
  }
  if (!scene) return <p role="status">Open a live map with the caster in view.</p>;
  if (profile.id === "moonbeam" && !snapshot.combats.some(row => row.active && row.campaignId === seat.campaignId)) {
    return <p role="status">Start initiative to track Moonbeam once per turn.</p>;
  }
  const problem = spellMapProblem(scene, profile);
  if (problem) return <p role="alert">{problem}</p>;
  const tokens = snapshot.tokens.filter(token => token.sceneId === scene.id && token.layer !== "map" && token.actorId);
  const casters = tokens.filter(token => token.actorId === actor.id);
  if (!casters.length) return <p role="alert">Place <bdi>{actor.name}</bdi> on this map before aiming a spell.</p>;
  return <AimForm {...props} scene={scene} actor={actor} spell={spell} profile={profile} casters={casters} tokens={tokens} />;
}

function AimForm({ launch, table, busy, send, actor, spell, profile, scene, tokens, casters }: AimProps & {
  scene: Scene; actor: Actor; spell: Item; profile: AreaSpellProfile; tokens: Token[]; casters: Token[];
}) {
  const [source, setSource] = useState(() => casters.find(row => row.id === table.selectedTokenId)?.id ?? casters[0]!.id);
  const caster = casters.find(token => token.id === source);
  const costs = spellCosts(actor, spell, launch);
  const [slot, setSlot] = useState(() => String(launch.slot ?? costs[0]?.slot ?? ""));
  const cost = costs.find(option => String(option.slot) === slot);
  const [point, setPoint] = useState<VisionPoint>();
  const estimate = useMemo(() => caster && point && areaSpellMap(scene, caster, profile, point, tokens),
    [scene, caster, profile, point, tokens]);
  const [assignments, setAssignments] = useState<Assignments>([]);
  const targets = allocationTargets(tokens, assignments);
  const { unit } = profile;
  const slotLevel = cost?.slot === "pact" ? Math.min(5, Math.ceil(dnd5eSrdClassLevel(actor, "Warlock") / 2)) : cost?.slot;
  const limit = directedSpellCount(profile, slotLevel ?? profile.level, dnd5eSrdCharacterLevel(actor));
  const stale = assignments.length !== targets.length;
  const ready = unit ? !stale && targets.reduce((sum, row) => sum + row.count, 0) === limit : !!estimate;
  const change = (token: Token, delta: number) => {
    const next = allocate(targets, token, delta, limit);
    setAssignments(next.map(row => ({ tokenId: row.token.id, expectedUpdatedAt: row.token.updatedAt, count: row.count })));
    setPoint(tokenCenter(token));
  };
  const assign = (point: VisionPoint) => {
    const token = aimToken(tokens, point);
    if (token) change(token, 1);
    else setPoint(point);
  };
  const self = !unit && profile.shape !== "circle";
  const player = table.seat.role === "player";
  const blocked = estimate?.blocked || estimate?.outOfRange;
  const submit = () => {
    const aim = unit && targets[0] ? tokenCenter(targets[0].token) : point;
    if (!caster || !aim || !ready || !cost || cost.empty) return;
    send({ action: "aim", aim: {
      sceneId: scene.id, casterTokenId: caster.id, spellItemId: spell.id, point: aim, slot: cost.slot,
      ...(unit && { assignments }),
      expectedSceneUpdatedAt: scene.updatedAt, expectedTokenUpdatedAt: caster.updatedAt,
      expectedActorUpdatedAt: actor.updatedAt, expectedItemUpdatedAt: spell.updatedAt,
    } });
  };

  return <div className="spell-layout">
    {caster ? <SpellMap scene={scene} snapshot={table.snapshot} visionStore={table.visionStore} userId={table.seat.userId}
      caster={caster} point={point} choose={busy ? undefined : setPoint} estimate={estimate}
      assign={!busy && unit ? assign : undefined} overlay={unit && <AllocationOverlay caster={caster} targets={targets} cursor={point} />} />
      : <p role="alert">Choose a current token for this character.</p>}
    <div className="spell-sidebar">
      <header>
        <strong><bdi>{spell.name}</bdi> · {unit ? profile.range + " ft range" : profile.length + " ft " + (self ? profile.shape : "radius")}</strong>
        <span><bdi>{actor.name}</bdi> · {profile.damageType} · {unit
          ? unit === "dart" ? "Automatic hits" : profile.melee ? "Melee spell attack" : "Ranged spell attack"
          : profile.ability + " save" + (profile.half ? " for half" : "")}</span>
      </header>
      {profile.id === "moonbeam" && <small>Concentration · 40 ft high. The GM watches for entry and turn ends, and can move the beam on your later turns.</small>}
      <fieldset className="spell-inputs" disabled={busy}>
        {(casters.length > 1 || !caster) && <label>Caster token
          <select value={source} onChange={e => { setSource(e.target.value); setPoint(undefined); }}>
            {!caster && <option value={source}>Choose a token</option>}
            {casters.map(row => <option key={row.id} value={row.id}>{row.name} · {row.x}, {row.y}</option>)}
          </select>
        </label>}
        {profile.level === 0 ? <span>Cantrip · no slot</span> : <label>Cast with
          <select value={slot} onChange={e => setSlot(e.target.value)}>
            {!cost && <option value={slot} disabled>Choose a spell slot</option>}
            {costs.map(row => <option key={row.slot} value={row.slot} disabled={row.empty}>{row.label}</option>)}
          </select>
        </label>}
        {cost?.empty && <p role="alert">No slots left at this level.</p>}
        <label>{unit ? "Assign target" : self ? "Aim towards" : "Center on"}
          <select value="" onChange={e => {
            const token = tokens.find(row => row.id === e.target.value);
            if (token && unit) change(token, 1);
            else if (token) setPoint(tokenCenter(token));
          }}>
            <option value="">Choose a token or tap the map</option>
            {tokens.filter(row => !self || row.id !== source).map(row =>
              <option key={row.id} value={row.id}>{row.name}</option>)}
          </select>
        </label>
        {unit && caster && <AssignTargets scene={scene} source={caster} targets={targets} limit={limit} unit={unit} range={profile.range}
          change={change} stale={stale} reset={() => { setAssignments([]); setPoint(undefined); }} />}
      </fieldset>
      {!unit && <div className="spell-report" aria-live="polite">
        {estimate && point ? <>
          <strong>{self ? "From caster" : +estimate.distance.toFixed(1) + " / " + profile.range + " ft"}
            {" · "}{estimate.targets.length} in view inside area</strong>
          {estimate.targets.map(({ token, cover }) => <span key={token.id}>
            <bdi>{token.name}</bdi> · {coverLabel[cover]}
          </span>)}
          {estimate.outOfRange && <span>Out of range · GM ruling needed</span>}
          {estimate.blocked && <span>Blocked path · GM ruling needed</span>}
          {estimate.obscured && <span>Obscured sight to the center</span>}
        </> : <strong>{self ? "Choose a direction away from the caster." : "Place the center within " + profile.range + " ft."}</strong>}
      </div>}
      {profile.reminder && <small>{profile.reminder}</small>}
      <small>Projected from visible pieces and barriers. The GM checks cover and reactions before resolving.
        A completed cast uses {profile.level ? "the selected slot and " : ""}an Action in combat.</small>
      <button type="button" className={blocked ? "ghost-button" : "primary-button"} onClick={submit}
        disabled={busy || !caster || !ready || !cost || cost.empty}>{player ? "Ask GM to resolve" : "Review cast"}</button>
      <small>No roll or resource spent yet.</small>
    </div>
  </div>;
}
