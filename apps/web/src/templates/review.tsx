import { templateTargets, type Scene, type SceneAnnotation, type Token } from "@open-tabletop/core";
import { useState } from "react";
import { formatNumber, titleCaseLabel } from "../sheet-format.js";
import { hasUnmodeledMixedDamageType } from "./aim.js";
import { FireControl, type Reviewer } from "../line-of-fire/control.js";
import { WatchTemplate } from "../combat-zones/launcher.js";

export interface TemplateActions {
  setTokenTargets(tokenIds: string[], targeted: boolean): void;
  rollTemplateDamage(annotation: SceneAnnotation): Promise<void>;
  applyTemplateDamage(annotation: SceneAnnotation): Promise<void>;
  resolveTemplateSaves(annotation: SceneAnnotation): Promise<void>;
}

export function currentTargets(scene: Scene, area: SceneAnnotation, tokens: Token[]) {
  const current = templateTargets(scene, area, tokens);
  const saved = new Set(area.affectedTokenIds ?? []);
  return { current, stale: current.length !== saved.size || current.some((token) => !saved.has(token.id)) };
}

/** Review a placement before acting. Exclusions stay local to this revision,
 * and never edit the area or change another GM's list. */
export function TemplateReview({ scene, area, tokens, reviewer, actions, local, canApply, canRoll, refresh, reuse, report }: {
  scene: Scene;
  reviewer?: Reviewer;
  area: SceneAnnotation;
  tokens: Token[];
  actions: TemplateActions;
  local: boolean;
  canApply: boolean;
  canRoll: boolean;
  refresh(): Promise<void>;
  reuse?(): void;
  report(error: unknown): void;
}) {
  const [omit, setOmit] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const { current, stale } = currentTargets(scene, area, tokens);
  const chosen = current.map(({ id }) => id).filter((id) => !omit.includes(id));
  const reviewed = { ...area, affectedTokenIds: chosen };
  const mixed = hasUnmodeledMixedDamageType(area.templateDamageType);
  const unavailable = busy || stale || !chosen.length;
  const cannotDamage = unavailable || mixed || !area.templateDamageFormula;
  const run = async (action: () => void | Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try { await action(); } catch (error) { report(error); } finally { setBusy(false); }
  };
  return <div className="template-review">
    <div className="template-options">
      <span>{area.snapToGrid ? "Snapped" : "Free"} {titleCaseLabel(area.templateShape ?? "circle")} template</span>
      {reuse && <button type="button" className="ghost-button small" onClick={reuse}>Reuse</button>}
    </div>
    <strong>{formatNumber(area.affectedTokenIds?.length ?? 0)} affected - {area.rulesSystemId ?? "generic"}</strong>
    {area.effectHint && <p>{area.effectHint}</p>}
    {reviewer && current.length > 0 && !stale && <FireControl key={reviewer.userId} reviewer={reviewer} scene={scene}
      tokens={current} disabled={busy} request={{ kind: "template", area, omitted: omit, spare: (ids) => setOmit([...omit, ...ids]) }} />}
    {stale && <div role="alert" className="template-stale">
      <p>Figures moved or visibility changed. Refresh this template to use the current list.</p>
      <button type="button" className="ghost-button" disabled={busy} onClick={() => void run(refresh)}>Refresh targets</button>
    </div>}
    {!!current.length && <fieldset disabled={stale || busy}>
      <legend>{chosen.length} of {current.length} selected</legend>
      {current.map((token) => <label key={token.id} className="inline-check">
        <input type="checkbox" checked={!omit.includes(token.id)}
          onChange={(e) => setOmit(e.target.checked ? omit.filter((id) => id !== token.id) : [...omit, token.id])} />
        <span>{token.name}</span>
        {token.hidden && <small>Hidden</small>}
      </label>)}
    </fieldset>}
    {mixed && <p role="alert">Mixed damage needs a manual ruling.</p>}
    {canApply && canRoll && !local && !!area.templateDamageFormula &&
      <p>Each action rolls fresh dice. Named saves stay GM-only. Check cover and exclude anyone spared.</p>}
    <div className="template-fields">
      <button className="ghost-button" type="button" disabled={unavailable} onClick={() => void run(() => actions.setTokenTargets(chosen, true))}>
        Target affected
      </button>
      {canRoll && !local && <>
        <button className="ghost-button" type="button" disabled={busy || !area.templateDamageFormula}
          onClick={() => void run(() => actions.rollTemplateDamage(area))}>Roll damage</button>
        {canApply && <>
          {!mixed && <WatchTemplate area={area} />}
          <button className="ghost-button" type="button" disabled={cannotDamage}
            onClick={() => void run(() => actions.applyTemplateDamage(reviewed))}>Apply damage</button>
          <button className="ghost-button" type="button" disabled={cannotDamage || !area.templateSaveAbility || !area.templateSaveDc}
            onClick={() => void run(() => actions.resolveTemplateSaves(reviewed))}>Resolve saves</button>
        </>}
      </>}
    </div>
  </div>;
}
