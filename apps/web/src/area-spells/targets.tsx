import type { ReactNode } from "react";
import type { AreaSpellReview, AreaSpellRulings, CombatZoneHit, AreaSpellTarget, AreaSpellTargetRuling } from "@open-tabletop/api-contracts";
import { actorConcentrationLabel } from "../actor-sheet-data.js";
import type { Snapshot } from "../api.js";
import { coverLabel, replaceTarget, skippedTarget, type Automation } from "./choices.js";
import { StrikeInputs } from "./strike-inputs.js";
import type { Name } from "./types.js";

type Target = CombatZoneHit & Partial<AreaSpellTarget>;

interface TargetProps {
  snapshot: Snapshot;
  review: Pick<AreaSpellReview, "ability" | "directed" | "components" | "result" | "formula"> & { targets: Target[]; aim?: AreaSpellReview["aim"]; ignored?: number };
  name: Name;
  mode: Automation | "zone";
  rulings: AreaSpellRulings;
  setRulings(next: AreaSpellRulings): void;
}

function TypedInputs({ parts, value, change, target }: {
  parts: NonNullable<AreaSpellReview["components"]>;
  value: AreaSpellRulings["components"];
  change(components: AreaSpellRulings["components"]): void;
  target?: string;
}) {
  return <>{parts.map(({ damageType, formula }) => {
    const amount = value?.find(row => row.damageType === damageType)?.amount;
    return <label key={damageType}>
      {target ? "After save · " + damageType + " damage" : "Shared " + damageType + " damage"}
      <input type="number" step={1} min={0} max={9999} placeholder={target ? "Automatic" : "Roll " + formula}
        aria-label={target ? damageType + " damage for " + target : undefined} value={amount ?? ""}
        onChange={e => {
          const next = value?.filter(row => row.damageType !== damageType) ?? [];
          if (e.target.value !== "") next.push({ damageType, amount: e.target.valueAsNumber });
          change(next.length ? next : undefined);
        }} />
    </label>;
  })}</>;
}

function Creature({ snapshot, review, name, mode, rulings, setRulings, target }: TargetProps & { target: Target }) {
  const { actorId } = target;
  const actor = snapshot.actors.find(row => row.id === actorId);
  const token = snapshot.tokens.find(row => row.id === target.tokenId);
  const concentrating = actorConcentrationLabel(actor);
  const decision = rulings.targets?.find(row => row.actorId === actorId) ?? { actorId };
  const change = (patch: Partial<AreaSpellTargetRuling>) => setRulings(replaceTarget(rulings, target, patch));
  const cover = decision.cover ?? target.cover;
  const { strike } = target;
  const unit = review.directed?.unit;
  const bonus = !target.ignoresPartialCover && (review.ability === "dexterity" || strike?.ac !== undefined) && (cover === "half" ? 2 : cover === "three-quarters" ? 5 : 0);
  const applies = !skippedTarget(target, decision);
  const notation = target.automaticFailure ? "Automatic failure" : (target.saveFormula ?? "Current sheet") + (bonus ? " +" + bonus : "");
  const label = name(actorId);
  const harmless = review.formula === "0", automatic = review.ability === "automatic";

  return <article className="spell-report">
    <label className="inline-check">
      <input type="checkbox" checked={!decision.exclude} onChange={e => change({ exclude: !e.target.checked })} />
      <strong><bdi>{label}</bdi>{token && (token.hidden || token.layer === "gm") && " (hidden)"}</strong>
    </label>
    <small>{decision.exclude ? "Spared" : coverLabel[cover]}
      {target.clear !== undefined && <> · {target.clear}/5 rays{target.visible ? " · in sight" : " · out of sight"}</>}
      {applies && !strike && !automatic && " · " + notation}
      {strike && <> · {+strike.distance.toFixed(1)} ft · {strike.count} {unit}{strike.count > 1 ? "s" : ""}
        {applies && strike.ac !== undefined && <> · {strike.formula} vs AC {strike.ac + (bonus || 0)}</>}
        {strike.threatened && " · Nearby enemy"}
        {strike.shielded && " · Shield active"}
        {strike.immune && " · Immune to Magic Missile"}</>}
      {target.ignoresPartialCover && cover !== "total" && " · Ignores partial cover"}
      {target.evasion && " · Evasion"}</small>
    {applies && !strike && !automatic && <select aria-label={"Save for " + label} value={decision.save ?? ""}
      onChange={e => change({ save: (e.target.value || undefined) as AreaSpellTargetRuling["save"] })}>
      <option value="">{target.automaticFailure ? "Automatic failure" : mode === "manual" ? "Choose save outcome" : "Roll save"}</option>
      <option value="success">Success</option>
      <option value="failure">Failure</option>
      {target.sculpt && <option value="sculpt">Sculpt Spells · no damage</option>}
    </select>}
    {!decision.exclude && <details open={strike && mode === "manual" ? true : undefined}>
      <summary>{harmless ? "Cover" : "Cover and damage"}{concentrating && " · Concentrating"}</summary>
      <label>Cover from {review.aim?.assignments ? "caster" : "area"}
        <select aria-label={"Cover for " + label} value={decision.cover ?? ""}
          onChange={e => change({ cover: (e.target.value || undefined) as AreaSpellTargetRuling["cover"] })}>
          <option value="">Estimated · {coverLabel[target.cover]}</option>
          {Object.entries(coverLabel).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
        </select>
      </label>
      {applies && unit && strike && !strike.immune && !(unit === "dart" && strike.shielded) &&
        <StrikeInputs label={label} count={unit === "dart" && !rulings.separateDarts ? 1 : strike.count} unit={unit}
          concentrating={!!concentrating} current={decision.strikes ?? []} change={change} />}
      {applies && !strike && !harmless && decision.save !== "sculpt" && <>
        {review.components ? <TypedInputs parts={review.components} value={decision.components} target={label}
          change={components => change({ components })} /> : <label>Damage after save, before defenses
          <input aria-label={"Damage for " + label} min={0} max={9999} type="number" step={1} value={decision.damage ?? ""}
            placeholder="Automatic" onChange={e => change({ damage: e.target.value === "" ? undefined : e.target.valueAsNumber })} />
        </label>}
        {concentrating && <label>Concentration · <bdi>{concentrating}</bdi>
          <select aria-label={"Concentration for " + label} value={decision.concentration ?? ""}
            onChange={e => change({ concentration: (e.target.value || undefined) as AreaSpellTargetRuling["concentration"] })}>
            <option value="">Check if needed</option>
            <option value="success">Held</option>
            <option value="failure">Broken</option>
          </select>
        </label>}
      </>}
    </details>}
  </article>;
}

export function SpellTargets(props: TargetProps & {
  formula: string;
  damageType: string;
  note: string;
  setNote(value: string): void;
  notice: ReactNode;
}) {
  const { review, rulings, setRulings } = props;
  return <>
    {review.directed ? <>
      <h3>{review.targets.length} target{review.targets.length !== 1 && "s"}</h3>
      {review.directed.unit === "dart" ? <>
        <small>Group simultaneous darts for one hit per target, or check defenses and concentration per dart. Choose before rolling.</small>
        <label className="inline-check"><input type="checkbox" checked={!!rulings.separateDarts}
          disabled={!!review.result || rulings.targets?.some(row => !!row.strikes?.length)}
          onChange={e => setRulings({ ...rulings, separateDarts: e.target.checked })} />Separate hits per dart</label>
      </> : <small>Cover raises AC by 2 or 5. Each attack has its own damage and concentration check. Review nearby enemies and cover.</small>}
    </> : <>
    {review.components ? <>
      <small>Roll each type once. On a save, halve each part before defenses. Check concentration once on the combined damage.</small>
      <TypedInputs parts={review.components} value={rulings.components} change={components => setRulings({ ...rulings, components })} />
    </> : review.formula !== "0" && <label>Shared {props.damageType} damage
      <input type="number" step={1} min={0} max={9999} placeholder={"Roll " + props.formula}
        value={rulings.damage ?? ""} onChange={e => setRulings({
          ...rulings, damage: e.target.value === "" ? undefined : e.target.valueAsNumber,
        })} />
    </label>}
    <h3>{review.targets.length} {props.mode === "zone" ? "at contact" : review.aim?.assignments ? "target" : "in the area"}</h3>
    {review.targets.length === 0 ? <p>No characters here. Continuing still uses spell resources.</p>
      : props.mode === "zone" ? <small>Verify cover and eligibility at the time of contact. {review.ability === "automatic" ? "There is no save against this." : "Saves use the current sheets."}</small>
      : review.aim?.assignments ? <small>Check the path from the caster. Total cover prevents a direct hit.</small>
      : <small>Cover from the area’s origin. Total cover prevents a hit. Partial cover adds +2 or +5 to Dexterity saves.
        Walls are sampled. Check creatures, furniture and light at the table.</small>}
    </>}
    {!!review.ignored && <small>{review.ignored} extra pieces skipped · shared sheets, other systems or fallen characters</small>}
    {review.targets.map(target => <Creature key={target.actorId} {...props} target={target} />)}
    <label>GM note
      <textarea value={props.note} maxLength={240} rows={2} placeholder="Reason for a ruling or manual result"
        onChange={e => props.setNote(e.target.value)} />
    </label>
    {props.notice}
  </>;
}
