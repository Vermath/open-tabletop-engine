import { browserUuid } from "./browser-uuid.js";
import type { MapAsset, Scene, SceneForegroundCommand, SceneForegroundTile } from "@open-tabletop/core";
import { BringToFront, Check, House, Image, MessageSquareText, Move, PencilRuler, Trash2, Trees, X } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { CampaignMemberInfo } from "./api.js";
import { scenePointFromClient } from "./board-geometry.js";
import { privateMapDraftKey } from "./private-map-draft-key.js";
import {
  AreaRecovery, canResumeForeground, editableArea, isForegroundDraft, storedArea, type ForegroundDraft,
} from "./scene-area-draft.js";
import {
  foregroundFrameFromPoint, foregroundFrameValid, initialForegroundFrame,
  type ForegroundAction, type ForegroundDrag, type ForegroundFrame,
} from "./scene-foreground-geometry.js";
import { ForegroundArt, foregroundPosition, foregroundTint } from "./scene-foreground-layer.js";
import { errorMessage } from "./sheet-format.js";
import { useDraftDiscard } from "./editor-draft-discard.js";
import { DeviceDraftNotice, useDeviceDraft } from "./use-device-draft.js";

export interface SceneForegroundProps {
  onSaveForeground?(scene: Scene, command: SceneForegroundCommand): Promise<void>;
}

interface EditorProps {
  scene: Scene;
  deviceSeat?: CampaignMemberInfo;
  images: Map<string, MapAsset>;
  boardRef: RefObject<HTMLDivElement | null>;
  onSave: NonNullable<SceneForegroundProps["onSaveForeground"]>;
}

const kinds = [
  { id: "roof", name: "Roof", Icon: House },
  { id: "canopy", name: "Canopy", Icon: Trees },
  { id: "image", name: "Image", Icon: Image },
  { id: "cue", name: "Entry cue", Icon: MessageSquareText },
] as const;

function newTile(scene: Scene): SceneForegroundTile {
  return {
    ...initialForegroundFrame(scene), id: browserUuid(), kind: "roof", audience: "players", label: "Roof",
  };
}

export function ForegroundTools(props: EditorProps) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const count = props.scene.foregroundTiles?.length ?? 0;
  const draftKey = open ? privateMapDraftKey("foreground", props.scene, props.deviceSeat) : undefined;
  return <>
    <button type="button" className="ghost-button" aria-label="Foreground" aria-haspopup="dialog" ref={opener}
      title="Foreground · roofs, canopies and entry cues" onClick={() => setOpen(true)}>
      <BringToFront size={16} aria-hidden="true" /><span>Foreground{count ? ` · ${count}` : ""}</span>
    </button>
    {open && <ForegroundEditor key={draftKey} {...props} draftKey={draftKey} onClose={() => { setOpen(false); opener.current?.focus(); }} />}
  </>;
}

function ForegroundEditor({ scene, images, boardRef, onSave, onClose, draftKey }: EditorProps & { draftKey?: string; onClose(): void }) {
  const [draft, write, device] = useDeviceDraft<ForegroundDraft | undefined>(draftKey, undefined, isForegroundDraft);
  const removal = useDraftDiscard(device, draft, undefined);
  const [recovering, setRecovering] = useState(Boolean(draft));
  const [switchTo, setSwitchTo] = useState<string>();
  const [base, setBase] = useState(scene);
  const [initial, setInitial] = useState(() => newTile(scene));
  const tile = draft ? editableArea(draft.tile) : initial;
  const [placing, setPlacing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const existing = Boolean(base.foregroundTiles?.some(({ id }) => tile.id === id));
  const placed = draft?.placed ?? existing;
  const changed = base.updatedAt !== scene.updatedAt || !!draft && !canResumeForeground(scene, draft);
  const valid = foregroundFrameValid(tile, scene);
  const imageAssets = [...images.values()].filter((asset) => asset.campaignId === scene.campaignId && asset.storage && /^image\/(png|jpeg|webp|avif|gif)$/i.test(asset.mimeType));
  const image = imageAssets.find((asset) => asset.id === tile.imageAssetId);
  const canSave = !changed && valid && tile.label.trim() && (tile.kind !== "image" || image) &&
    (tile.kind !== "cue" || tile.entryText?.trim());
  useEffect(() => {
    if (placing) return;
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, [placing]);

  function select(id: string) {
    if (draft && !removal.discard()) return;
    const selected = scene.foregroundTiles?.find((candidate) => candidate.id === id);
    setRecovering(false);
    setSwitchTo(undefined);
    setBase(scene);
    setInitial(selected ?? newTile(scene));
    setError("");
  }

  function setTile(next: SceneForegroundTile, positioned = placed) {
    write({ revision: base.updatedAt, existing, tile: storedArea(next), placed: positioned });
  }

  function changeKind(kind: typeof kinds[number]) {
    if (kind.id === tile.kind) return;
    // Do not carry image IDs or an "always lifted" setting into a cue.
    const { id, label, audience, x, y, width, height, entryText } = tile;
    setTile({
      id, x, y, width, height, entryText, kind: kind.id,
      label: kinds.some((candidate) => candidate.name === label) ? kind.name : label,
      shape: kind.id === "canopy" ? "ellipse" : "rectangle",
      audience: kind.id === "cue" ? "gm" : audience,
      ...(kind.id === "image" && imageAssets[0] ? { imageAssetId: imageAssets[0].id } : {}),
    });
  }

  async function save(command: SceneForegroundCommand) {
    if (busy || changed) return;
    setBusy(true);
    try {
      await onSave(base, command);
      if (draft) device.reset(undefined);
      onClose();
    } catch (reason) {
      setBusy(false);
      setError(errorMessage(reason));
    }
  }

  if (placing && boardRef.current) {
    return <PositionForeground board={boardRef.current} scene={scene} tile={tile} image={image} placed={placed && valid}
      onDone={(bounds) => {
        if (bounds) {
          setTile({ ...tile, ...bounds }, true);
        }
        setPlacing(false);
      }} />;
  }

  return <dialog className="foreground-editor" aria-label="Foreground" ref={dialog} onCancel={onClose} onKeyDown={(event) => event.stopPropagation()}>
    <header><BringToFront size={18} aria-hidden="true" /><h2>Foreground</h2>
      <button className="icon-button" type="button" aria-label="Close foreground editor" onClick={onClose}><X size={17} /></button>
    </header>
    {(recovering || switchTo !== undefined) && removal.notice}
    {recovering && draft ? <fieldset>
      <AreaRecovery kind="area" resume={changed ? undefined : () => setRecovering(false)} discard={() => select("")} />
    </fieldset> : switchTo !== undefined ? <fieldset>
      <p>Discard your current edits to open another area?</p>
      <div className="foreground-actions">
        <button type="button" className="ghost-button" onClick={() => select(switchTo)}>Discard and switch</button>
        <button type="button" className="primary-button" onClick={() => setSwitchTo(undefined)}>Keep editing</button>
      </div>
    </fieldset> : <form onSubmit={(event) => {
      event.preventDefault();
      if (canSave) void save({ ...tile, label: tile.label.trim(), entryText: tile.entryText?.trim() || undefined });
    }}>
      <fieldset disabled={busy}>
        {Boolean(scene.foregroundTiles?.length) && <label>Area<select value={existing ? tile.id : ""} onChange={(event) => {
          if (draft) setSwitchTo(event.target.value); else select(event.target.value);
        }}>
          <option value="">+ New area</option>
          {scene.foregroundTiles?.map((item) => <option key={item.id} value={item.id}>{item.label} · {item.audience === "gm" ? "GM only" : item.lifted ? "Raised" : "Players"}</option>)}
        </select></label>}
        <div className="foreground-kinds" role="group" aria-label="Area type">
          {kinds.map((kind) => <button key={kind.id} className="ghost-button" type="button"
            aria-pressed={tile.kind === kind.id} onClick={() => changeKind(kind)}>
            <kind.Icon size={17} />{kind.name}
          </button>)}
        </div>
        <div className="foreground-pair">
          <label>Area name<input required maxLength={60} value={tile.label} onChange={(event) => setTile({ ...tile, label: event.target.value })} /></label>
          <label>Audience<select value={tile.audience} onChange={(event) => setTile({ ...tile, audience: event.target.value as SceneForegroundTile["audience"] })}>
            <option value="players">Players</option><option value="gm">GM only</option>
          </select></label>
        </div>
        {tile.kind === "image" && <label>Campaign image<select required value={tile.imageAssetId ?? ""} onChange={(event) => setTile({ ...tile, imageAssetId: event.target.value })}>
          {!image && <option value="">Upload an image to Assets first</option>}
          {imageAssets.map((asset) => <option value={asset.id} key={asset.id}>{asset.name}</option>)}
        </select></label>}
        <div className="foreground-placement-row">
          <span className="foreground-swatch" data-shape={tile.shape} data-kind={tile.kind}><ForegroundArt tile={tile} image={image} /></span>
          <label>Shape<select value={tile.shape ?? "rectangle"} onChange={(event) => setTile({ ...tile, shape: event.target.value as SceneForegroundTile["shape"] })}>
            <option value="rectangle">Rectangle</option><option value="ellipse">Ellipse</option>
          </select></label>
          {(tile.kind === "roof" || tile.kind === "canopy") && <label>Tint<input type="color" value={tile.tint ?? foregroundTint[tile.kind]} onChange={(event) => setTile({ ...tile, tint: event.target.value })} /></label>}
          <button type="button" className="ghost-button" onClick={() => setPlacing(true)}><PencilRuler size={16} />Draw on map</button>
        </div>
        <details className="foreground-coordinates">
          <summary>Position and size {valid && <span>{tile.x}, {tile.y} · {tile.width} × {tile.height} px</span>}</summary>
          <div>
            {(["x", "y", "width", "height"] as const).map((field) => <label key={field}>{field.length === 1 ? field.toUpperCase() : field === "width" ? "Width" : "Height"}
              <input type="number" step="any" min={field.length === 1 ? 0 : 1} required
                value={Number.isFinite(tile[field]) ? tile[field] : ""} onChange={(event) => setTile({ ...tile, [field]: event.target.valueAsNumber }, true)} />
            </label>)}
          </div>
        </details>
        {!valid && <p role="alert">Fit this area inside the {scene.width} × {scene.height} px map.</p>}
        {tile.kind !== "cue" && <div className="foreground-switches">
          <label><input type="checkbox" checked={Boolean(tile.showLabel)} onChange={(event) => setTile({ ...tile, showLabel: event.target.checked })} />Show name on map</label>
          <label><input type="checkbox" checked={Boolean(tile.lifted)} onChange={(event) => setTile({ ...tile, lifted: event.target.checked })} />Keep raised{tile.audience === "players" ? " for everyone" : ""}</label>
        </div>}
        {tile.kind !== "cue" && !tile.lifted && <p>{tile.audience === "gm"
          ? "Only GMs see this layer. It fades when a player token moves underneath."
          : "The cover lifts for each player whose token is inside. Fog and lighting still apply."}</p>}
        <label>{tile.audience === "gm" ? "GM reminder" : "Message on entry"}{tile.kind !== "cue" && " (optional)"}
          <textarea rows={2} required={tile.kind === "cue"} maxLength={600} value={tile.entryText ?? ""}
            onChange={(event) => setTile({ ...tile, entryText: event.target.value })}
            placeholder={tile.audience === "gm" ? "Roll a secret perception check." : "The scent of woodsmoke fills the room."} />
        </label>
        <p>{tile.audience === "gm"
          ? "Only GMs get this reminder when a player token enters."
          : "Only players with a token inside that can see the area receive its name and message."}
          {tile.kind === "cue" && " Players never see the boundary."}</p>
        {changed && <p role="alert">The scene changed during editing. <button type="button" className="ghost-button small" onClick={() => select(tile.id)}>Reload area</button></p>}
        {removal.notice ?? <DeviceDraftNotice status={device.status} />}
        {error && <p role="alert">{error}</p>}
        <div className="foreground-actions">
          {existing && <button type="button" className="ghost-button" disabled={changed} onClick={() => void save({ remove: tile.id })}><Trash2 size={15} />Remove area</button>}
          {draft && !changed && <button type="button" className="ghost-button" onClick={() => select(tile.id)}>Discard draft</button>}
          <button className="primary-button" type="submit" disabled={!canSave}>
            <Check size={16} />{busy ? "Saving…" : "Save area"}
          </button>
        </div>
      </fieldset>
    </form>}
  </dialog>;
}

function PositionForeground({ board, scene, tile, image, placed, onDone }: {
  board: HTMLDivElement; scene: Scene; tile: SceneForegroundTile; image?: MapAsset; placed: boolean;
  onDone(frame?: ForegroundFrame): void;
}) {
  const initial = foregroundFrameValid(tile, scene)
    ? { x: tile.x, y: tile.y, width: tile.width, height: tile.height } : initialForegroundFrame(scene);
  const [frame, setFrame] = useState(initial);
  const [visible, setVisible] = useState(placed);
  const drag = useRef<ForegroundDrag | null>(null);
  const overlay = useRef<HTMLDivElement>(null);
  useEffect(() => { overlay.current?.focus({ preventScroll: true }); }, []);

  function point(event: PointerEvent<HTMLDivElement>) {
    return scenePointFromClient(event.currentTarget.getBoundingClientRect(), scene, event.clientX, event.clientY);
  }

  function cancel(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    setFrame(drag.current.origin);
    drag.current = null;
  }

  return <>
    {createPortal(<div className="foreground-placement" ref={overlay} tabIndex={0} role="group" aria-label="Position foreground"
      aria-describedby="foreground-placement-help"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape" || event.key === "Enter") {
          event.preventDefault();
          if (event.key === "Escape" || visible) onDone(event.key === "Enter" ? frame : undefined);
          return;
        }
        const dx = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
        const dy = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
        if (!dx && !dy) return;
        event.preventDefault();
        setVisible(true);
        const next = event.shiftKey ? { ...frame, width: frame.width + dx, height: frame.height + dy } : { ...frame, x: frame.x + dx, y: frame.y + dy };
        if (foregroundFrameValid(next, scene)) setFrame(next);
      }}
      onPointerDown={(event) => {
        if (event.button !== 0 || drag.current) return;
        event.preventDefault();
        const action = (event.target as Element).closest<HTMLElement>("[data-edit-foreground]")?.dataset.editForeground as ForegroundAction | undefined;
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { pointerId: event.pointerId, action: action ?? "draw", start: point(event), origin: frame };
      }}
      onPointerMove={(event) => {
        if (event.pointerId !== drag.current?.pointerId) return;
        setFrame(foregroundFrameFromPoint(scene, drag.current, point(event)));
        setVisible(true);
      }}
      onPointerUp={(event) => {
        if (event.pointerId !== drag.current?.pointerId) return;
        setFrame(foregroundFrameFromPoint(scene, drag.current, point(event)));
        setVisible(true);
        drag.current = null;
      }}
      onPointerCancel={cancel} onLostPointerCapture={cancel}>
      {visible && <div className="foreground-outline" style={foregroundPosition(frame, scene)} data-edit-foreground="move">
        <div className="foreground-swatch" data-shape={tile.shape} data-kind={tile.kind}><ForegroundArt tile={tile} image={image} /></div>
        <Move size={20} aria-hidden="true" />
        {(["nw", "ne", "sw", "se"] as const).map((corner) => <i key={corner} data-edit-foreground={corner} />)}
      </div>}
    </div>, board)}
    <div className="foreground-placement-bar">
      <span id="foreground-placement-help">{visible ? "Drag to move or resize. Arrows move, Shift + arrows resize." : "Drag on the map to draw an area."}</span>
      {visible && <output>{frame.width} × {frame.height}</output>}
      <button type="button" className="ghost-button" onClick={() => onDone()}>Cancel</button>
      <button type="button" className="primary-button" disabled={!visible} onClick={() => onDone(frame)}>Use area</button>
    </div>
  </>;
}
