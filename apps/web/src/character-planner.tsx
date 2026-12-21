import type { CharacterProgression } from "@open-tabletop/api-contracts/character-progression";
import type { Actor } from "@open-tabletop/core";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { apiGet } from "./api.js";
import {
  currentBuild, forecast, isAdvancementPlan, remainingPlan, sameBuild,
  type AdvancementPlan, type PlannedStep, type ProjectedLevel,
} from "./advancement-plan.js";
import { errorMessage, formatNumber, titleCaseLabel } from "./sheet-format.js";
import { AdvancementSkills, FightingStyleChoice, NewSkillChoice, trainingSummary } from "./advancement-training.js";
import { useDeviceDraft } from "./use-device-draft.js";
import "./character-planner.css";

interface PlannerProps {
  actor: Actor;
  storageKey: string;
  canUseNext: boolean;
  pending: boolean;
  onUse(step: PlannedStep, className: string): void;
  onRefreshActor?(): Promise<void>;
}

interface PlannerResponse {
  actorId: string;
  progression?: CharacterProgression;
  pendingAdvancement?: unknown;
}

export function CharacterPlanner(props: PlannerProps) {
  const { campaignId, systemId, id, updatedAt } = props.actor;
  const [revision, retry] = useState(0);
  const [response, setResponse] = useState<PlannerResponse>();
  const model = response?.progression;
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    apiGet<PlannerResponse>(`/api/v1/campaigns/${campaignId}/systems/${systemId}/actors/${id}/advancement?include=progression`, { signal: controller.signal })
      .then((response) => {
        if (controller.signal.aborted) return;
        if (!response.progression || response.actorId !== id || response.progression.actorUpdatedAt !== updatedAt) {
          setError("The sheet changed or progression is unavailable. Reload the sheet to plan from the current version.");
          return;
        }
        setResponse(response);
      })
      .catch((reason) => { if (!controller.signal.aborted) setError(errorMessage(reason)); });
    return () => controller.abort();
  }, [campaignId, systemId, id, updatedAt, revision]);

  if (error) return <div className="operator-section" role="alert">
    {error}
    <button type="button" className="ghost-button" onClick={async () => {
      try { await props.onRefreshActor?.(); retry((count) => count + 1); }
      catch (reason) { setError(errorMessage(reason)); }
    }}>Reload sheet and plan</button>
  </div>;
  if (!model || model.actorUpdatedAt !== updatedAt) return <p role="status">Loading level choices…</p>;
  const current = currentBuild(model);
  if (!current) return <p role="status">Ask the GM to check the class levels and attach any missing class definitions.</p>;
  return <PlanEditor {...props} model={model} current={current} pending={props.pending || !!response?.pendingAdvancement} />;
}

function PlanEditor(props: PlannerProps & { model: CharacterProgression; current: AdvancementPlan }) {
  const { model, current } = props;
  const [saved, save, device] = useDeviceDraft<AdvancementPlan | undefined>(props.storageKey, undefined, isAdvancementPlan);
  const [selected, setSelected] = useState<number>();
  const [conflict, setConflict] = useState(false);
  const plan = saved ?? current;
  const discard = () => {
    if (device.discard(undefined)) {
      setSelected(undefined);
      setConflict(false);
    }
  };
  if (!sameBuild(plan, current)) {
    const remaining = remainingPlan(current, plan);
    return <section className="operator-section character-planner" aria-label="Review saved plan">
      <strong>Class levels or subclasses changed</strong>
      <p>The character has changed since you planned these levels. Keep choices for future levels and check them against the current sheet, or discard this plan.</p>
      {Object.entries(plan.steps).map(([level, choice]) => <span key={level}>Level {level} · {model.classes.find((entry) => entry.id === choice.classId)?.name ?? "Unavailable class"}</span>)}
      <div className="admin-actions">
        {Object.keys(remaining.steps).length > 0 && <button type="button" className="primary-button" onClick={() => save(remaining)}>Keep future choices</button>}
        <button type="button" className="ghost-button" onClick={discard}>Discard plan</button>
      </div>
      {device.notice}
    </section>;
  }
  const timeline = forecast(model, plan);
  const next = timeline[0];
  if (!next) return <p role="status">This character has reached level 20.</p>;
  const view = timeline.find((row) => row.level === selected) ?? next;
  const { profile, milestone, level, classLevel, feat } = view;
  const choice: PlannedStep = plan.steps[level] ?? { classId: profile.id };
  const replace = (step?: PlannedStep) => {
    const steps = { ...plan.steps };
    if (step) steps[level] = step;
    else delete steps[level];
    if (Object.keys(steps).length) save({ ...plan, steps });
    else device.discard(undefined);
  };
  const changeScore = (ability: string, value: number) => {
    const abilityChoices = { ...choice.abilityChoices };
    if (value > 0) abilityChoices[ability] = value;
    else delete abilityChoices[ability];
    replace({ ...choice, abilityChoices });
  };
  const useNext = () => {
    if ((device.status === "restored" || device.status === "saved") && !device.hasStoredCopy()) {
      setConflict(true);
      return;
    }
    props.onUse(plan.steps[next.level] ?? { classId: next.profile.id }, next.profile.name);
  };
  return <section className="operator-section character-planner" aria-label="Plan character levels">
    <div className="planner-intro">
      <strong>Plan levels</strong>
      {saved && <button type="button" className="ghost-button small" onClick={discard}>Discard plan</button>}
    </div>
    <small>Your choices stay on this device. Each class continues until the next choice. Estimates use fixed Hit Points.</small>
    {device.notice}
    {conflict && <small role="alert">Another tab changed this plan. Reopen it before using these choices.</small>}
    <div className="planner-level">
      <button type="button" className="icon-button" aria-label="Previous level" disabled={level === next.level} onClick={() => setSelected(level - 1)}><ChevronLeft size={18} /></button>
      <select aria-label="Preview level" value={level} onChange={(event) => setSelected(Number(event.target.value))}>
        {timeline.map((row) => <option key={row.level} value={row.level}>Level {row.level} · {row.profile.name} {row.classLevel}{row.problems.length ? " · Review" : ""}</option>)}
      </select>
      <button type="button" className="icon-button" aria-label="Next level" disabled={level === 20} onClick={() => setSelected(level + 1)}><ChevronRight size={18} /></button>
    </div>
    <div className="planner-summary">
      <span>XP<strong>{formatNumber(view.xp)}</strong></span>
      <span>Max HP<strong>{view.hp} (+{view.hpGain})</strong></span>
      <span>Proficiency<strong>+{view.proficiencyBonus}</strong></span>
      <span>Attacks<strong>{view.attacks}</strong></span>
    </div>
    <small>Hit Dice · {view.classes.map((entry) => `${entry.name} ${entry.level}${entry.hitDie}`).join(" + ")}</small>
    {view.firstIncomplete && view.firstIncomplete !== level && <button type="button" className="ghost-button small" onClick={() => setSelected(view.firstIncomplete)}>
      Estimate only · Review level {view.firstIncomplete} first
    </button>}
    <label>
      <span>Class at level {level}</span>
      <select aria-label={`Class at level ${level}`} value={profile.id} onChange={(event) => replace({ classId: event.target.value })}>
        {model.classes.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}{entry.custom ? " · Campaign" : ""}</option>)}
      </select>
    </label>
    {plan.steps[level] && <button type="button" className="ghost-button small" onClick={() => replace()}>Clear level {level} choices</button>}
    {view.needsSubclass && view.subclasses.length > 0 && <label>
      <span>Planned {profile.name} subclass</span>
      <select aria-label={`Planned ${profile.name} subclass`} value={choice.subclassId ?? ""} onChange={(event) => replace({ ...choice, subclassId: event.target.value || undefined })}>
        <option value="">Choose a subclass</option>
        {view.subclasses.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </select>
    </label>}
    {view.entryTraining && <NewSkillChoice planned options={view.entryTraining.skillChoices} selected={choice.multiclassSkillId}
      onChange={(multiclassSkillId) => replace({ ...choice, multiclassSkillId })} />}
    <AdvancementSkills planned grant={view.skillGrant} selection={choice}
      onChange={(selections) => replace({ ...choice, ...selections })} />
    {view.styleChoices && <FightingStyleChoice planned className={profile.name} styles={view.styleChoices}
      value={choice.fightingStyle} onChange={(fightingStyle) => replace({ ...choice, fightingStyle })} />}
    {milestone.feat && <label>
      <span>Planned feat for {profile.name} {classLevel}</span>
      <select aria-label={`Planned feat for ${profile.name} ${classLevel}`} value={choice.featId ?? ""} onChange={(event) => replace({ ...choice, featId: event.target.value || undefined, abilityChoices: undefined })}>
        <option value="">Choose a feat or ASI</option>
        {view.feats.map(({ feat, problem }) => <option key={feat.id} value={feat.id} disabled={!!problem}>
          {feat.name}{feat.source === "SRD 5.2.1" ? "" : ` · ${feat.source}`}{problem ? ` · ${problem}` : ""}
        </option>)}
      </select>
    </label>}
    {feat && <small>{feat.summary}</small>}
    {feat && feat.abilityPoints > 0 && <fieldset className="advancement-ability-allocation">
      <legend>Allocate {feat.abilityPoints} {feat.abilityPoints === 1 ? "point" : "points"}</legend>
      <div className="advancement-ability-grid">{feat.abilityChoices.map((ability) => <label key={ability}>
        <span>{titleCaseLabel(ability)} <small>{view.before[ability]} → {view.scores[ability]}</small></span>
        <input type="number" min={0} max={feat.abilityPoints} aria-label={`Planned ${titleCaseLabel(ability)} increase`}
          value={choice.abilityChoices?.[ability] ?? 0} onChange={(event) => changeScore(ability, Math.min(feat.abilityPoints, Math.floor(Number(event.target.value))))} />
      </label>)}</div>
    </fieldset>}
    {view.problems.length > 0 && <div className="creator-error" role="status">
      {view.problems.join(" ")} {view.problems.some((problem) => problem.includes(" needs ")) && "Continue a class you hold or raise the required score at an earlier feat level."}
    </div>}
    <LevelDetails view={view} />
    <div className="planner-next">
      <button type="button" className="primary-button" disabled={!props.canUseNext || props.pending || next.problems.length > 0 || device.status === "conflict" || conflict}
        onClick={useNext}>Use level {next.level} choices</button>
      <small>{props.pending ? "Resolve the saved advancement in Level Up first."
        : !props.canUseNext ? `Available at ${formatNumber(next.xp)} XP.`
          : next.problems.length ? `Review level ${next.level} first.`
            : "Finish spells, training and other choices in Level Up. Your sheet changes only after review and confirmation."}</small>
    </div>
  </section>;
}

function LevelDetails({ view }: { view: ProjectedLevel }) {
  const { profile, classLevel, milestone, entryTraining } = view;
  const grants = [...view.gained];
  if (milestone.feat) grants.push(view.feat?.name ?? (milestone.feat === "epic-boon" ? "Epic Boon or another feat" : "Feat or ASI"));
  if (milestone.weaponMasteries) grants.push(`${milestone.weaponMasteries} Weapon Mastery choices in this class`);
  if (entryTraining) {
    grants.push(...trainingSummary(entryTraining));
    if (entryTraining.skillChoices.length) grants.push(view.entrySkill ? "Proficiency: " + titleCaseLabel(view.entrySkill) : "One skill");
    if (entryTraining.toolChoices.length) grants.push("One instrument");
  }
  return <div className="planner-details">
    <strong>{profile.name} {classLevel}{view.subclass ? ` · ${view.subclass.name}` : ""}</strong>
    <span>{grants.join(" · ") || "No new named features"}</span>
    <small>{Object.entries(view.scores).map(([ability, value]) => `${ability.slice(0, 3).toUpperCase()} ${value}`).join(" · ")}</small>
    {view.pools.length > 0 && <details>
      <summary>Resource limits</summary>
      {view.pools.map((pool) => <span key={pool.source + ":" + pool.key}>{pool.source} · {titleCaseLabel(pool.key)} × {pool.max}</span>)}
    </details>}
    {view.slots.length > 0 && <span><strong>Spell slots</strong> · {view.slots.map((count, index) => `L${index + 1} × ${count}`).join(" · ")}</span>}
    {view.casters.map((caster) => <div key={caster.name}>
      <strong>{caster.name} {caster.level} · {titleCaseLabel(caster.ability)}</strong>
      <small>{caster.cantrips ? `${caster.cantrips} cantrips · ` : ""}{caster.capacity} prepared through spell level {caster.maximumLevel} · DC {caster.dc} · Attack {caster.attack >= 0 ? "+" : ""}{caster.attack}</small>
      {caster.pact && <small>Pact Magic · L{caster.pact.level} × {caster.pact.slots}, separate from shared slots</small>}
      {profile.name === caster.name && caster.bookAdditions > 0 && <small>Add {caster.bookAdditions} spells to the spellbook</small>}
    </div>)}
    {(profile.custom || view.subclass?.id.startsWith("campaign-item:")) && <small>Campaign content uses attached progression. Review custom spells, Pact Magic and special benefits with the GM.</small>}
    <small>Base estimates exclude equipment, active effects and manual adjustments.</small>
  </div>;
}
