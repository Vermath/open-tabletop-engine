import { fogPresetFitsScene, MAX_SCENE_FOG_REGIONS, type FogPreset, type FogPresetRegion, type Scene } from "@open-tabletop/core";
import { Layers, Save, Trash2, X } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { apiDelete, apiPost } from "./api.js";
import { errorMessage } from "./sheet-format.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import type { SceneToolOptions } from "./use-scene-tools.js";
import "./fog-presets.css";

type Props = Pick<SceneToolOptions, "requests" | "refresh" | "realtimeSelectionRef" | "setStatus"> & {
  scene: Scene;
  presets: FogPreset[];
  applySceneToSnapshot(scene: Scene): boolean;
  isCurrent(): boolean;
  close(): void;
};

const countLabel = (n: number) => n + (n === 1 ? " region" : " regions");

function FogPreview({ scene, regions }: { scene: Scene; regions: FogPresetRegion[] }) {
  // Visibility sampling gives every hide region priority over reveal regions.
  const masks = useMemo(() => {
    const visible = regions.filter((region) => !region.hidden);
    const reveal = visible.filter(({ mode }) => mode !== "hide");
    const hide = visible.filter(({ mode }) => mode === "hide");
    const paths = (group: FogPresetRegion[]) => group.map((region, index) => region.shape === "polygon"
      ? <polygon key={index} points={region.points!.map(({ x, y }) => x + "," + y).join(" ")} />
      : <circle key={index} cx={region.x} cy={region.y} r={region.radius} />);
    return { reveal: paths(reveal), hide: paths(hide) };
  }, [regions]);
  return <figure>
    <svg role="img" aria-label="Fog layout preview" viewBox={`0 0 ${scene.width} ${scene.height}`}>
      <rect width={scene.width} height={scene.height} fill="var(--ink)" />
      <g fill="var(--accent-strong)">{masks.reveal}</g>
      <g fill="var(--brass)">{masks.hide}</g>
    </svg>
    <figcaption>
      <span>{masks.reveal.length} reveal</span>
      <span>{masks.hide.length} hide</span>
      <span>{scene.width} × {scene.height} px</span>
    </figcaption>
  </figure>;
}

export default function FogPresets({ scene, presets, requests, refresh, realtimeSelectionRef, applySceneToSnapshot, setStatus, isCurrent, close }: Props) {
  const { currentWorkspaceRequestIdentity, workspaceIdentityIsCurrent, beginAppendMutation, completeAppendMutation, runSharedMutation } = requests;
  const dialog = useRef<HTMLDialogElement>(null);
  const [reviewed, setReviewed] = useState(scene.updatedAt);
  const [fogPresetName, setFogPresetName] = useState("");
  const [choice, setChoice] = useState<FogPreset>();
  const [mode, setMode] = useState<"replace" | "append">("append");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const preset = presets.find(({ id }) => id === choice?.id);
  const changed = reviewed !== scene.updatedAt || preset?.updatedAt !== choice?.updatedAt;
  const fits = !!preset && fogPresetFitsScene(scene, preset.regions);
  const source = useMemo(() => scene.fog.filter((region) => !region.hidden), [scene.fog]);
  const saveable = fogPresetFitsScene(scene, source);
  const tooMany = fits && mode === "append" && scene.fog.length + preset.regions.length > MAX_SCENE_FOG_REGIONS;
  const preview = useMemo(() => !fits ? source : mode === "replace" ? preset.regions :
    [...source, ...preset.regions], [source, preset, fits, mode]);

  function select(next?: FogPreset) {
    setChoice(next);
    setConfirmDelete(false);
    setError("");
    setNotice("");
  }

  async function saveFogPreset() {
    if (!saveable) return;
    const request = currentWorkspaceRequestIdentity();
    const submittedName = fogPresetName;
    const name = submittedName.trim() || scene.name + " fog preset";
    const payload = { name, sceneId: scene.id, expectedSceneUpdatedAt: reviewed };
    const scope = "fog-preset:" + scene.id;
    const attempt = beginAppendMutation(scope, payload);
    const saved = await runSharedMutation(() => apiPost<FogPreset>(`/api/v1/campaigns/${scene.campaignId}/fog-presets`, payload, {
      idempotencyKey: attempt.idempotencyKey
    }));
    completeAppendMutation(scope, attempt);
    if (!workspaceIdentityIsCurrent(request) || !isCurrent()) return;
    setFogPresetName((current) => current === submittedName ? "" : current);
    await refresh(scene.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
    if (!isCurrent()) return;
    select(saved);
    setNotice(`Saved “${name}” to this campaign.`);
  }

  async function applyFogPreset() {
    if (!fits || tooMany) return;
    const request = currentWorkspaceRequestIdentity();
    const payload = { presetId: preset.id, expectedPresetUpdatedAt: preset.updatedAt, expectedUpdatedAt: reviewed, mode };
    const result = await runSharedMutation(() => apiPost<Scene>(`/api/v1/scenes/${scene.id}/fog/apply-preset`, payload, {
      idempotencyKey: sharedMutationIdempotencyKey("scene:fog:preset:" + scene.id, reviewed, payload)
    }));
    if (!workspaceIdentityIsCurrent(request) || !isCurrent()) return;
    if (!applySceneToSnapshot(result)) return;
    setStatus(`Applied “${preset.name}” to ${scene.name}. Use Undo scene edit to restore the previous fog.`);
    close();
    void refresh(scene.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
  }

  async function deleteFogPreset() {
    if (!preset || !confirmDelete) return;
    const request = currentWorkspaceRequestIdentity();
    await runSharedMutation(() => apiDelete(`/api/v1/campaigns/${scene.campaignId}/fog-presets/${preset.id}?expectedUpdatedAt=${encodeURIComponent(preset.updatedAt)}`, {
      idempotencyKey: sharedMutationIdempotencyKey("fog-preset:delete:" + preset.id, preset.updatedAt, {})
    }));
    if (!workspaceIdentityIsCurrent(request) || !isCurrent()) return;
    select();
    setNotice(`Deleted “${preset.name}”. Maps already using it are unchanged.`);
    await refresh(scene.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
  }

  async function run(action: () => Promise<void>) {
    if (busy || changed || !isCurrent()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try { await action(); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  return createPortal(<dialog ref={dialog} className="fog-presets" aria-label="Fog presets" aria-modal="true"
    onCancel={(event) => { event.preventDefault(); if (!busy) close(); }} onKeyDown={(event) => event.stopPropagation()}
    onPointerDown={(event) => event.stopPropagation()}>
    <header>
      <Layers size={18} aria-hidden="true" />
      <h2>Fog presets</h2>
      <button type="button" className="icon-button" aria-label="Close fog presets" disabled={busy} onClick={close}><X size={16} /></button>
    </header>
    <div className="fog-preset-body">
      <strong>{scene.name} · {countLabel(source.length)} active</strong>
      <form onSubmit={(event) => { event.preventDefault(); void run(saveFogPreset); }}>
        <input value={fogPresetName} aria-label="Fog preset name" maxLength={120} placeholder="Name this map’s fog" disabled={busy || confirmDelete}
          onChange={(event) => setFogPresetName(event.target.value)} />
        <button type="submit" className="ghost-button" disabled={!saveable || busy || changed || confirmDelete}><Save size={15} />Save preset</button>
      </form>
      {!source.length && <p>Draw fog on this map to save a new preset.</p>}
      {!!source.length && !saveable && <p role="alert">Check the map bounds and fog regions before saving.</p>}
      <label>Saved in this campaign
        <select aria-label="Saved fog preset" disabled={busy || !presets.length} value={preset?.id ?? ""}
          onChange={(event) => select(presets.find(({ id }) => id === event.target.value))}>
          <option value="">{presets.length ? "Choose a preset" : "No presets yet"}</option>
          {presets.map((item, index) => <option key={item.id} value={item.id}>{index + 1}. {item.name} · {countLabel(item.regions.length)}</option>)}
        </select>
      </label>
      {preset && <label>Apply to this map
        <select aria-label="Fog preset mode" value={mode} disabled={!fits || changed || busy || confirmDelete}
          onChange={(event) => { setMode(event.target.value === "replace" ? "replace" : "append"); setError(""); setNotice(""); }}>
          <option value="append">Append to existing fog</option>
          <option value="replace">Replace all fog</option>
        </select>
      </label>}
      {changed && !busy && <div role="alert">
        <p>{choice && !preset ? "This preset is no longer available." : "The map or preset changed while you were reviewing it."}</p>
        <button className="ghost-button" type="button" onClick={() => { select(preset); setReviewed(scene.updatedAt); }}>Review latest fog</button>
      </div>}
      {!changed && preset && !fits && <p role="alert">This preset does not fit the map. Check its size and region coordinates.</p>}
      {tooMany && <p role="alert">Appending would exceed the map’s limit of {MAX_SCENE_FOG_REGIONS} fog regions.</p>}
      {mode === "replace" && fits && scene.fog.length > 0 && <p role="note">This will replace {countLabel(scene.fog.length)}. Undo scene edit restores the entire layout.</p>}
      {(!preset || fits) && !tooMany && preview.length > 0 && fogPresetFitsScene(scene, preview) && <>
        <strong>{preset ? "After applying" : "Current fog"}</strong>
        <FogPreview scene={scene} regions={preview} />
        <p>Hide regions take priority. {scene.visibilityMode === "dynamic" ? "Dynamic vision still requires sight and light." : "Player vision also depends on their tokens."}</p>
      </>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {preset && !changed && (confirmDelete ? <>
        <strong>Delete “{preset.name}” from this campaign?</strong>
        <footer>
          <button className="ghost-button" type="button" disabled={busy} onClick={() => setConfirmDelete(false)}>Cancel</button>
          <button className="ghost-button" type="button" disabled={busy} onClick={() => void run(deleteFogPreset)}>Confirm delete</button>
        </footer>
      </> : <footer>
        <button className="ghost-button" type="button" disabled={busy} onClick={() => { setConfirmDelete(true); setNotice(""); }}>
          <Trash2 size={15} />Delete preset
        </button>
        <button className="primary-button" type="button" disabled={!fits || busy || tooMany} onClick={() => void run(applyFogPreset)}>Apply preset</button>
      </footer>)}
    </div>
  </dialog>, document.body);
}
