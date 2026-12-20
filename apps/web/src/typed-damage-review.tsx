import { HeartPulse, ShieldCheck, ShieldMinus } from "lucide-react";
import type { PreparedTypedDamageResponse } from "./actor-action-review.js";
import { formatNumber, recordValue, titleCaseLabel } from "./sheet-format.js";
import { damageChangeValue, damageImpact, typedDamagePreviewValue } from "./typed-damage-receipt.js";
import { concentrationCheck, type DamageCatalog, type DamagePlan, type DamageSaveOutcome } from "./typed-damage-plan.js";

type Target = PreparedTypedDamageResponse["batch"]["targets"][number];
type ReviewActions = {
  onSave?(target: Target, outcome: DamageSaveOutcome): void;
  canEnd?: boolean;
};

export { damageBreakdown, resolvedMixedDamageComponents, typedDamagePreviewValue } from "./typed-damage-receipt.js";

/** Summarize only the durable preview. Never infer numbers from mutable local actor data. */
function DamageResult({ target, label, half, onSave, canEnd }: { target: Target; label: string; half: boolean } & ReviewActions) {
  const { changes = [], details, blockers } = target.preview;
  const { hpLabel, hpAfter, temp, lifecycle, lostConcentration, saves, components } = damageImpact(target);
  const check = concentrationCheck(target);
  const pending = Array.isArray(details?.pendingSaves) ? details.pendingSaves.map(recordValue) : [];
  const total = typeof details?.totalDamage === "number" ? details.totalDamage : components.reduce((sum, part) => sum + part.adjustedAmount, 0);
  return <article className="damage-result" aria-label={label}>
    <div className="damage-split">
      <strong>{label}</strong>
      {hpLabel && <b className="damage-hp"><HeartPulse size={14} aria-hidden="true" /> {hpLabel}</b>}
    </div>
    {half && <small>Half damage before defenses</small>}
    {components.map(({ amount, damageType, adjustedAmount, defense }, index) => (
      <div className="damage-split damage-step" key={index}>
        <span>{titleCaseLabel(damageType)}{defense !== "normal" && " · " + defense.replaceAll("-", " ")}</span>
        <span>{defense === "normal" ? "" : amount + " → "}<b>{adjustedAmount}</b></span>
      </div>
    ))}
    {components.length > 1 && <div className="damage-split"><span>After defenses</span><strong>{total}</strong></div>}
    {temp && <div className="damage-split"><span>Temporary HP</span><strong>{damageChangeValue(temp.before)} → {damageChangeValue(temp.after)}</strong></div>}
    {lifecycle && typeof lifecycle.after === "string" && lifecycle.after !== "conscious" && <strong className="damage-warning">{titleCaseLabel(lifecycle.after)}</strong>}
    {hpAfter === 0 && typeof saves.failures === "number" && <strong className="damage-warning">Death saves · {Number(saves.successes ?? 0)} passed · {saves.failures} failed</strong>}
    {lostConcentration && <strong className="damage-warning">Concentration ends</strong>}
    {check?.passed ? <strong className="damage-source">Concentration kept · DC {check.dc} save recorded</strong>
      : check ? <div className="damage-save" role="group" aria-label={"Concentration for " + label}>
        <strong>DC {check.dc} Constitution save</strong>
        <small>This hit deals {check.damage} damage before temporary HP. Roll the save at the table.</small>
        {onSave && <div className="damage-submit">
          <button className="ghost-button" type="button" onClick={() => onSave(target, "pass")}>Record success</button>
          {canEnd && <button className="ghost-button" type="button" onClick={() => onSave(target, "fail")}>Review failed save</button>}
        </div>}
        {canEnd && <small>On a failure, review ending concentration before applying damage.</small>}
      </div> : pending.map((save, i) => typeof save.dc === "number" &&
        <strong className="damage-warning" key={i}>DC {save.dc} {typeof save.ability === "string" ? titleCaseLabel(save.ability) : ""} save required</strong>)}
    {blockers?.filter((blocker) => !check || blocker.code !== "rules.save_required").map((blocker, index) => <p key={index} className="damage-warning">{blocker.message}</p>)}
    {canEnd && onSave && details?.concentrationCleanup === "linked-effects" &&
      <button className="ghost-button" type="button" onClick={() => onSave(target, "end")}>Review linked effects</button>}
    {changes.length ? <details className="damage-changes">
      <summary>Exact changes · {changes.length}</summary>
      {changes.map((change) => <div key={change.path}><code>{change.path}</code><div>{typedDamagePreviewValue(change.before)} → {typedDamagePreviewValue(change.after)}</div></div>)}
    </details> : !blockers?.length && <small>No changes</small>}
  </article>;
}

export function DamageReview({ preview, catalog, plan, onSave, canEnd }: { preview: PreparedTypedDamageResponse; catalog: DamageCatalog; plan: DamagePlan } & ReviewActions) {
  const { request, skipped } = plan;
  const { targets } = preview.batch;
  const roll = preview.preparation?.damageRoll ?? plan.rolled;
  const ready = preview.status === "ready";
  const saving = !ready && targets.some((target) => concentrationCheck(target)?.passed === false);
  const Icon = ready ? ShieldCheck : ShieldMinus;
  return <div className="damage-results" role="group" aria-label="Exact typed damage review">
    <div className="damage-heading" role="status"><Icon size={16} aria-hidden="true" /><strong>
      {ready ? "Review" : saving ? "Check concentration" : "Blocked"} · {formatNumber(targets.length)} {targets.length === 1 ? "recipient" : "recipients"}
    </strong></div>
    <div className="damage-source">
      {request.components
        ? request.components.map((component) => component.amount + " " + component.damageType).join(" + ")
        : (roll ? roll.formula + " = " + formatNumber(roll.total) : request.amount ?? request.formula) + " " + request.damageType}
      {request.criticalHit && " · Critical hit"}
    </div>
    {plan.ended?.length ? <small>Concentration already ended for {plan.ended.map((id) => catalog.entries.get(id)?.label).join(", ")}.</small> : null}
    {targets.map((target) => <DamageResult key={target.actorId} target={target} onSave={onSave} canEnd={canEnd} label={catalog.entries.get(target.actorId)?.label ?? target.actorName}
      half={Boolean(request.targetDamages?.some((ruling) => ruling.actorId === target.actorId))} />)}
    {skipped.length > 0 && <small>Skipped at zero · {skipped.map((id) => catalog.entries.get(id)?.label).join(", ")}</small>}
    {!ready && (saving ? <small>HP stays unchanged until you review and apply damage.</small>
      : <p role="alert">Resolve all blockers before applying damage. Everyone’s HP is unchanged.</p>)}
  </div>;
}
