import { isMapVideoMimeType, type Actor, type MapAsset, type Scene, type Token } from "@open-tabletop/core";
import { Eye } from "lucide-react";
import { useState } from "react";
import { assetBlobUrl, type Snapshot } from "./api.js";
import { errorMessage } from "./sheet-format.js";
import { compassLabel, lampUnits as distanceScale } from "./token-lamp-presets.js";
import { applySightPatch, sheetSightRanges, sightDraft, sightPatch, specialSenses, type SightDraft, type TokenVisionPatch } from "./token-sight.js";
import { TokenSightPreview } from "./token-sight-preview.js";
import "./token-sight.css";

interface Props {
  token: Token;
  scene?: Scene;
  actor?: Actor;
  tokens: Token[];
  assets: MapAsset[];
  viewer?: Snapshot["members"][number];
  canEdit: boolean;
  save(patch: TokenVisionPatch): Promise<boolean>;
}

const sightAngles = [360, 180, 120, 90, 60, 45, 30, 15];
type Edit = { revision: string; value: SightDraft; scale: number };

export function TokenSightEditor({ token, scene, actor, tokens, assets, viewer, canEdit, save }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [edit, set] = useState<Edit>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { label, pixels } = scene ? distanceScale(scene) : { label: "px", pixels: 1 };
  const current = sightDraft(token, pixels);
  const draft = edit?.value ?? current;
  const review = sightPatch(token, draft, pixels);
  const dirty = !!edit && ("error" in review || !!Object.keys(review.patch).length);
  const stale = dirty && (edit.revision !== token.updatedAt || edit.scale !== pixels);
  const canPreview = canEdit && viewer && ["owner", "gm", "assistant_gm"].includes(viewer.role) &&
    viewer.permissions.includes("token.reveal") && scene?.id === token.sceneId;
  const art = canPreview && scene?.backgroundAssetId ? assets.find((asset) =>
    asset.id === scene.backgroundAssetId && asset.campaignId === scene.campaignId && !isMapVideoMimeType(asset.mimeType)) : undefined;
  const sheet = actor && actor.id === token.actorId && label === "ft" ? sheetSightRanges(actor) : {};
  const suggestion = specialSenses.filter(({ type }) => sheet[type] && sheet[type] !== draft.senses[type]);
  const update = (change: Partial<SightDraft>) => {
    setError("");
    const value = { ...draft, ...change };
    const result = sightPatch(token, value, pixels);
    set("patch" in result && !Object.keys(result.patch).length ? undefined :
      { revision: edit?.revision ?? token.updatedAt, scale: edit?.scale ?? pixels, value });
  };
  async function commit() {
    if (busy || !canEdit || stale || !dirty || !edit || "error" in review) return;
    setBusy(true);
    setError("");
    try {
      const saved = await save({ ...review.patch, expectedUpdatedAt: edit.revision });
      if (saved) set(undefined);
      else setError("Sight could not be saved. Check the token and map limits.");
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }
  const effective = "patch" in review ? applySightPatch(token, review.patch) : undefined;
  const aim = canEdit && !busy && draft.angle !== 360 ? (facing: number) => update({ facing }) : undefined;
  const summary = current.enabled ? [current.normal + " " + label,
    ...specialSenses.filter(({ type }) => current.senses[type]).map(({ label }) => label),
    ...(current.angle === 360 ? [] : [current.angle + "° " + compassLabel(current.facing)])].join(" · ") : "Off";

  return <details className="token-sight" onToggle={(event) => setExpanded(event.currentTarget.open)}>
    <summary><Eye size={16} aria-hidden="true" /><strong>Sight &amp; senses</strong><span>{dirty ? "Unsaved changes" : summary}</span></summary>
    <div className="sight-body">
      <fieldset disabled={!canEdit || busy || stale}>
        <label className="sight-toggle"><input id="token-vision-enabled" type="checkbox"
          checked={draft.enabled} onChange={(event) => update({ enabled: event.currentTarget.checked })} />Token vision</label>
        {expanded && canPreview && scene && effective?.visionEnabled && !stale &&
          <TokenSightPreview scene={scene} token={effective} tokens={tokens} art={art ? assetBlobUrl(art) : undefined} aim={aim} />}
        <fieldset disabled={!draft.enabled}>
          <div className="sight-pair">
            <label>Normal sight ({label})
              <input id="token-dim-vision" type="number" min={0} step="any" value={draft.normal}
                onChange={(event) => update({ normal: event.currentTarget.value })} />
            </label>
            <label>Bright zone ({label})
              <input id="token-bright-vision" type="number" min={0} step="any" value={draft.bright}
                onChange={(event) => update({ bright: event.currentTarget.value })} />
            </label>
          </div>
          <small>{scene?.visibilityMode === "dynamic" ? "Normal sight needs light. " : ""}Set the bright zone to 0 to skip it.</small>
          <label>Field of view
            <select value={draft.angle} onChange={(event) => update({ angle: Number(event.currentTarget.value) })}>
              {[...new Set([...sightAngles, draft.angle])].map((angle) =>
                <option key={angle} value={angle}>{angle === 360 ? "All around" : angle + "° cone"}</option>)}
            </select>
          </label>
          {draft.angle !== 360 && <label>Facing · {compassLabel(draft.facing)} {draft.facing}°
            <input type="range" aria-label="Sight facing" min={0} max={359} step={1} value={draft.facing}
              aria-valuetext={compassLabel(draft.facing) + " " + draft.facing + "°"}
              onChange={(event) => update({ facing: Number(event.currentTarget.value) })} />
          </label>}
          <fieldset id="token-senses">
            <legend>Special senses ({label})</legend>
            {canEdit && suggestion.length > 0 && <button type="button" className="ghost-button sight-sheet"
              onClick={() => update({ senses: { ...draft.senses, ...sheet } })}>
              Use sheet · {suggestion.map(({ type, label }) => label + " " + sheet[type] + " ft").join(", ")}
            </button>}
            {specialSenses.map(({ type, label: name, feet, help }) => {
              const range = draft.senses[type];
              return <div className="sight-sense" key={type}>
                <label className="sight-toggle"><input type="checkbox" checked={range !== undefined}
                  onChange={(event) => update({ senses: { ...draft.senses,
                    [type]: event.currentTarget.checked ? sheet[type] ?? String(label === "ft" ? feet : token.width * 2) : undefined } })} />
                  {name}</label>
                {range !== undefined && <>
                  <input type="number" min={0} step="any" value={range} aria-label={name + " range (" + label + ")"}
                    onChange={(event) => update({ senses: { ...draft.senses, [type]: event.currentTarget.value } })} />
                  <small>{help}</small>
                </>}
              </div>;
            })}
          </fieldset>
        </fieldset>
      </fieldset>
      {stale ? <p role="alert">The token or grid changed. Reload sight before saving.</p> :
        "error" in review ? <p role="alert">{review.error}</p> : error && <p role="alert">{error}</p>}
      {dirty && canEdit && <div className="sight-actions">
        {!stale && <button type="button" className="primary-button" disabled={busy || "error" in review} onClick={() => void commit()}>
          {busy ? "Saving…" : "Save sight"}
        </button>}
        <button type="button" className="ghost-button" disabled={busy} onClick={() => { set(undefined); setError(""); }}>
          {stale ? "Reload sight" : "Discard"}
        </button>
      </div>}
    </div>
  </details>;
}
