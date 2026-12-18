import type { Scene } from "@open-tabletop/core";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { apiGet, getSessionTransportEpoch } from "../api.js";
import { activeTableSeat } from "../table-seat.js";
import type { SceneToolOptions } from "../use-scene-tools.js";
import type { TemplateBrush } from "./aim.js";
import { currentTemplate, mapCopyScope, templateCatalog, type Audience, type TemplateChoice, type TemplateSource } from "./catalog.js";

type Scope = NonNullable<ReturnType<typeof mapCopyScope>>;
type Context = Pick<SceneToolOptions, "snapshotRef" | "realtimeSelectionRef" | "campaignId" | "currentUserId" | "selectedScene">;
type Copy = { source: TemplateSource; audience: Audience; brush: TemplateBrush; group: string };
const unavailable = "That template changed or is no longer available. Refresh the maps and choose again.";

/** Resolve the seat, scene, annotation and display units again at each user
 * action. Reading the projected source also catches a missed socket update. */
export async function recheckTemplate(options: Context, source: TemplateSource, audience: Audience, signal?: AbortSignal) {
  const { snapshotRef, realtimeSelectionRef, campaignId, currentUserId, selectedScene } = options;
  function resolve(projection?: Scene) {
    const snapshot = snapshotRef.current;
    const selection = realtimeSelectionRef.current;
    if (!selectedScene || selection.campaignId !== campaignId || selection.userId !== currentUserId || selection.sceneId !== selectedScene.id) return;
    const seat = activeTableSeat(snapshot, campaignId, currentUserId, getSessionTransportEpoch());
    const target = snapshot.scenes.find((scene) => scene.id === selectedScene.id);
    return currentTemplate(mapCopyScope(seat, target), projection ? [projection] : snapshot.scenes, source, audience);
  }
  if (!resolve()) throw new Error(unavailable);
  const projected = await apiGet<Scene>("/api/v1/scenes/" + encodeURIComponent(source.sceneId), { signal }).catch(() => undefined);
  const checked = projected && resolve(projected);
  if (signal?.aborted || !resolve() || !checked) throw new Error(unavailable);
  return checked;
}

function describe(choice: TemplateChoice, target: Scene) {
  const { brush } = choice;
  const range = choice.unitsChanged ? "drag to size" : brush.distance + (target.gridType === "gridless" ? " px" : " ft");
  const save = brush.ability === "none" ? "" : [brush.ability, brush.dc && "DC " + brush.dc].filter(Boolean).join(" ");
  return [brush.shape, range, save, [brush.formula, brush.damage].filter(Boolean).join(" "), choice.private && "GM only"].filter(Boolean).join(" · ");
}

function Picker({ scope, scenes, options, arm }: {
  scope: Scope; scenes: Scene[]; options: Context; arm(copy: Copy): void;
}) {
  const [selected, select] = useState<TemplateSource>();
  const [audience, choose] = useState<Audience | "">("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => request.current?.abort(), []);
  const maps = useMemo(() => templateCatalog(scope, scenes), [scope.stamp, scope.canHide, scenes]);
  if (!maps.length) return null;
  const chosen = selected && currentTemplate(scope, scenes, selected, "public");
  const value = (source: TemplateSource) => JSON.stringify([source.sceneId, source.areaId]);
  async function copy() {
    if (!chosen || !audience || checking) return;
    setChecking(true);
    setError("");
    const controller = request.current = new AbortController();
    try {
      const { source, brush } = await recheckTemplate(options, chosen.source, audience, controller.signal);
      if (!controller.signal.aborted) arm({ source, brush, audience, group: "" });
    } catch {
      if (!controller.signal.aborted) { setError(unavailable); setChecking(false); }
    }
  }
  return <details className="annotation-panel-section">
    <summary>Copy from another map</summary>
    <div className="template-copy">
      <label>Saved area<select aria-label="Saved area" value={chosen ? value(chosen.source) : ""} disabled={checking} onChange={(event) => {
        const id = event.target.value;
        select(maps.flatMap((map) => map.choices).find((choice) => value(choice.source) === id)?.source);
        choose("");
        setError("");
      }}>
        <option value="">Choose a template</option>
        {maps.map((map) => <optgroup key={map.sceneId} label={map.name}>
          {map.choices.map((choice, i) => <option key={choice.source.areaId} value={value(choice.source)}>
            {i + 1}. {describe(choice, scope.target)}
          </option>)}
        </optgroup>)}
      </select></label>
      {chosen && <>
        <p>{describe(chosen, scope.target)}</p>
        {chosen.unitsChanged && <p>The maps use different units. Set a new distance or drag to size.</p>}
        <label>Audience for this copy<select aria-label="Audience for this copy" value={audience} disabled={checking}
          onChange={(event) => choose(event.target.value as Audience)}>
          <option value="">Choose who can see it</option>
          {scope.canHide && <option value="gm">GM only</option>}
          <option value="public">Everyone at the table</option>
        </select></label>
        {audience === "public" && <p role="note">{chosen.private ? "This is a GM-only source. " : ""}Placing it shares the save and damage details.</p>}
        <button type="button" className="ghost-button" disabled={!audience || checking} onClick={() => void copy()}>
          {checking ? "Checking…" : "Aim this copy"}
        </button>
      </>}
      {(error || (selected && !chosen)) && <p role="alert">{error || unavailable}</p>}
    </div>
  </details>;
}

/** One placement. Keep its fields out of personal preferences and clear the
 * armed brush before painting a changed seat, map or source. */
export function useTemplateCopy(options: SceneToolOptions, enabled: boolean, cancelTool: () => void) {
  const [copy, set] = useState<Copy>();
  const scope = enabled ? mapCopyScope(options.mapSeat, options.selectedScene) : undefined;
  const { scenes } = options.snapshot;
  const current = copy && currentTemplate(scope, scenes, copy.source, copy.audience) ? copy : undefined;
  const latest = useRef<Copy | undefined>(undefined);
  const placing = useRef(false);
  useLayoutEffect(() => {
    latest.current = current;
    if (copy && !current) {
      set(undefined);
      if (enabled) { cancelTool(); options.setStatus(unavailable); }
    }
    return () => { latest.current = undefined; };
  }, [current, copy, enabled]);

  async function place(publish: () => Promise<Scene>) {
    if (!current || placing.current) return;
    placing.current = true;
    try {
      try {
        await recheckTemplate(options, current.source, current.audience);
      } catch (error) {
        if (latest.current !== current) return;
        set(undefined);
        cancelTool();
        throw error;
      }
      if (latest.current !== current) return;
      const result = await publish();
      if (latest.current !== current) return;
      set(undefined);
      cancelTool();
      return result;
    } finally { placing.current = false; }
  }

  const clear = () => set(undefined);
  return {
    current, clear, place,
    update(fields: Partial<Pick<Copy, "brush" | "group">>) { if (current) set({ ...current, ...fields }); },
    picker: current ? <div className="template-copy">
      <p role="status">One placement · {current.audience === "gm" ? "GM only" : "Everyone at the table"}</p>
      <button type="button" className="ghost-button small" onClick={clear}>Cancel copy</button>
    </div> : scope && <Picker key={scope.stamp} options={options} scenes={scenes} scope={scope} arm={set} />,
  };
}
