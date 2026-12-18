import { HeartPulse, ShieldCheck, ShieldMinus } from "lucide-react";
import type { PreparedTypedDamageResponse } from "./actor-action-review.js";
import { formatNumber, recordValue, titleCaseLabel } from "./sheet-format.js";
import { concentrationCheck, type DamageCatalog, type DamagePlan, type DamageSaveOutcome } from "./typed-damage-plan.js";

type Target = PreparedTypedDamageResponse["batch"]["targets"][number];
type ReviewActions = {
  onSave?(target: Target, outcome: DamageSaveOutcome): void;
  canEnd?: boolean;
};
type Defense = "normal" | "resistance" | "immunity" | "vulnerability" | "resistance-and-vulnerability";
interface Component {
  amount: number;
  damageType: string;
  adjustedAmount: number;
  defense: Defense;
}

export function resolvedMixedDamageComponents(details: unknown): Component[] {
  const components = recordValue(details).components;
  if (!Array.isArray(components)) return [];
  return components.flatMap((raw) => {
    const value = recordValue(raw);
    if (!Number.isInteger(value.amount) || !Number.isInteger(value.adjustedAmount) || typeof value.damageType !== "string") return [];
    if (!["normal", "resistance", "immunity", "vulnerability", "resistance-and-vulnerability"].includes(String(value.defense))) return [];
    return [{ amount: value.amount as number, damageType: value.damageType, adjustedAmount: value.adjustedAmount as number, defense: value.defense as Defense }];
  });
}

/** The single-hit API reports its adjusted amount and defenses on the effect. */
export function damageBreakdown(target: Target): Component[] {
  const details = target.preview.details;
  const components = resolvedMixedDamageComponents(details);
  if (components.length || !details || typeof details.amount !== "number" || typeof details.damageType !== "string") return components;
  const effects = Array.isArray(details.effects) ? details.effects : [];
  const result = effects.map(recordValue).find((entry) => entry.type === "damage" && entry.targetActorId === target.actorId);
  if (!result || typeof result.amount !== "number") return [];
  const applies = (kind: string) => Array.isArray(result[kind]) && result[kind].includes(details.damageType);
  const defense: Defense = applies("immunity") ? "immunity" : applies("resistance") && applies("vulnerability")
    ? "resistance-and-vulnerability" : applies("resistance") ? "resistance" : applies("vulnerability") ? "vulnerability" : "normal";
  return [{ amount: details.amount, damageType: details.damageType, adjustedAmount: result.amount, defense }];
}

export function typedDamagePreviewValue(value: unknown): string {
  if (value === undefined) return "not set";
  if (value === null) return "none";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return "structured value";
  }
}

/** Summarize only the durable preview. Never infer numbers from mutable local actor data. */
function DamageResult({ target, label, half, onSave, canEnd }: { target: Target; label: string; half: boolean } & ReviewActions) {
  const { changes = [], proposedData, details, blockers } = target.preview;
  const hp = changes.find((entry) => entry.path === "/hp/current");
  const hpAfter = hp?.after ?? recordValue(proposedData?.hp).current;
  const temp = changes.find((entry) => /^\/(temporaryHitPoints|temporaryHp|tempHp)(\/current)?$/.test(entry.path));
  const lifecycle = changes.find((entry) => entry.path === "/lifeState");
  const lostConcentration = changes.some((entry) => entry.path === "/rulesEngine/concentration" && entry.operation === "remove");
  const saves = recordValue(proposedData?.deathSaves);
  const components = damageBreakdown(target);
  const check = concentrationCheck(target);
  const pending = Array.isArray(details?.pendingSaves) ? details.pendingSaves.map(recordValue) : [];
  const total = typeof details?.totalDamage === "number" ? details.totalDamage : components.reduce((sum, part) => sum + part.adjustedAmount, 0);
  return <article className="damage-result" aria-label={label}>
    <div className="damage-split">
      <strong>{label}</strong>
      {typeof hpAfter === "number" && <b className="damage-hp"><HeartPulse size={14} aria-hidden="true" /> HP {typeof hp?.before === "number" && hp.before !== hpAfter ? hp.before + " → " : ""}{hpAfter}</b>}
    </div>
    {half && <small>Half damage before defenses</small>}
    {components.map(({ amount, damageType, adjustedAmount, defense }, index) => (
      <div className="damage-split damage-step" key={index}>
        <span>{titleCaseLabel(damageType)}{defense !== "normal" && " · " + defense.replaceAll("-", " ")}</span>
        <span>{defense === "normal" ? "" : amount + " → "}<b>{adjustedAmount}</b></span>
      </div>
    ))}
    {components.length > 1 && <div className="damage-split"><span>After defenses</span><strong>{total}</strong></div>}
    {temp && <div className="damage-split"><span>Temporary HP</span><strong>{typedDamagePreviewValue(temp.before)} → {typedDamagePreviewValue(temp.after)}</strong></div>}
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
