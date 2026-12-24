import type { Scene } from "@open-tabletop/core";
import { ImagePlus, Layers, Library, Map as MapIcon, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { boardArtLayout } from "./board-art.js";
import { accept, type Pending, type Purpose } from "./board-image-import.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { errorMessage, formatStorageBytes } from "./sheet-format.js";
import "./board-image-import.css";

const purposes = [
  { id: "map", name: "Map prop", action: "Place on map", Icon: Layers },
  { id: "player", name: "Token", action: "Place token", Icon: UserRound },
  { id: "background", name: "Background", action: "Use as background", Icon: MapIcon },
  { id: "library", name: "Library only", action: "Save to Assets", Icon: Library }
] as const;

interface DialogProps {
  scene: Scene;
  local: boolean;
  request: Pending;
  canPlace: boolean;
  canUpdateScene: boolean;
  choose(files: ArrayLike<File>): void;
  close(): void;
  confirm(file: File, purpose: Purpose, count: number, cells: number): void;
}

export function BoardImageDialog({ scene, request, local, canPlace, canUpdateScene, choose, close, confirm }: DialogProps) {
  const { file, center, issue } = request;
  const dialog = useModalAccessibility<HTMLDivElement>(close);
  const picker = useRef<HTMLInputElement>(null);
  const [purpose, setPurpose] = useState<Purpose>(canPlace ? "map" : "library");
  const [cells, setCells] = useState(1);
  const [count, setCount] = useState(1);
  const [preview, setPreview] = useState<{ source: File; url: string }>();
  const [dimensions, setDimensions] = useState("");
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    setDimensions("");
    setInvalid(false);
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview({ source: file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const choices = purposes.filter(({ id }) => id === "library" || (id === "background" ? canUpdateScene : canPlace));
  const action = choices.find(({ id }) => id === purpose);
  const placing = purpose === "map" || purpose === "player";
  let fitError = "";
  if (placing) {
    try { boardArtLayout(scene, "preview", count, { cells, center }); }
    catch (error) { fitError = errorMessage(error); }
  }
  const ready = !!action && file && preview?.source === file && !!dimensions && !invalid && !fitError;
  return <div className="modal-backdrop" role="presentation">
    <div ref={dialog} className="modal-dialog board-image-dialog" role="dialog" aria-modal="true"
      aria-labelledby="board-image-title" aria-describedby="board-image-information" tabIndex={-1}
      onPaste={(event) => {
        if (!event.clipboardData.files.length) return;
        event.preventDefault();
        choose(event.clipboardData.files);
      }}
      onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
      onDrop={(event) => {
        event.preventDefault();
        if (event.dataTransfer.files.length) choose(event.dataTransfer.files);
      }}>
      <header><ImagePlus aria-hidden="true" size={20} /><h2 id="board-image-title">Add an image</h2></header>
      <p id="board-image-information">{local ? "Images stay in this tab until you leave or refresh." : "Preview privately. Confirm to upload this image to campaign Assets."}</p>
      <input type="file" hidden ref={picker} accept={accept} aria-label="Choose an image for the board" onChange={(event) => {
        if (event.currentTarget.files?.length) choose(event.currentTarget.files);
        event.currentTarget.value = "";
      }} />
      <button className="board-image-preview ghost-button" type="button" onClick={() => picker.current?.click()}>
        {file && preview?.source === file && !invalid
          ? <img key={preview.url} src={preview.url} alt="" onLoad={(event) => {
              const { naturalWidth, naturalHeight } = event.currentTarget;
              if (!naturalWidth || !naturalHeight) setInvalid(true);
              else setDimensions(`${naturalWidth} × ${naturalHeight} px`);
            }} onError={() => setInvalid(true)} />
          : <ImagePlus size={30} aria-hidden="true" />}
        <span>{file ? <><strong>{file.name}</strong><small>{dimensions} · {formatStorageBytes(file.size)}</small>Choose another image</> : <><strong>Choose a file, drop or paste</strong><small>PNG, JPEG, GIF, WebP or SVG</small></>}</span>
      </button>
      {issue && <p role="alert">{issue}</p>}
      {invalid && <p role="alert">This image could not be opened. Try another file.</p>}
      {file && !invalid && <>
        <fieldset className="board-image-choices">
          <legend>Add to {scene.name}</legend>
          {choices.map(({ id, name, Icon }) => <button key={id} type="button" aria-pressed={purpose === id}
            className="ghost-button" onClick={() => setPurpose(id)}><Icon size={16} aria-hidden="true" />{name}</button>)}
        </fieldset>
        {placing && <div className="board-image-options">
          <label>Size in cells<select value={cells} onChange={(event) => setCells(Number(event.target.value))}>
            {[1, 2, 3, 4, 5, 6].map((n) => <option value={n} key={n}>{n} × {n}</option>)}
          </select></label>
          <label>Copies<select value={count} onChange={(event) => setCount(Number(event.target.value))}>
            {[1, 2, 3, 4, 5, 6].map((n) => <option key={n}>{n}</option>)}
          </select></label>
        </div>}
        <p role="status">{fitError || (placing
          ? `${purpose === "map" ? "Map layer" : "Player layer"} · ${center ? "At the drop point" : "At the map center"} · Undo together`
          : purpose === "background" ? "Review any existing map or prepared content before replacing it." : "The board will stay as it is.")}</p>
      </>}
      <footer>
        <button className="ghost-button" type="button" onClick={close}>Cancel</button>
        {file && action && <button className="primary-button" type="button" disabled={!ready}
          onClick={() => { if (ready) confirm(file, purpose, count, cells); }}>{action.action}</button>}
      </footer>
    </div>
  </div>;
}
