import type { MapAsset, Scene, VisionPoint } from "@open-tabletop/core";
import { ImagePlus, Layers, Library, Map as MapIcon, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { boardArtLayout, type ArtPlacement } from "./board-art.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { errorMessage, formatStorageBytes } from "./sheet-format.js";
import "./board-image-import.css";

const imageTypes = {
  png: "image/png", gif: "image/gif", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml"
};
const accept = [...new Set(Object.values(imageTypes))].join(",");
export type BoardImages = (files?: ArrayLike<File>, center?: VisionPoint) => void;

export function boardImageFile(files: ArrayLike<File>): File {
  if (files.length !== 1) throw new Error("Choose one image at a time.");
  const file = files[0]!;
  if (!file.size) throw new Error("This file is empty. Choose another image.");
  const extension = file.name.split(".").at(-1)?.toLowerCase() ?? "";
  const type = file.type && file.type !== "application/octet-stream"
    ? file.type : imageTypes[extension as keyof typeof imageTypes];
  if (!type || !Object.values(imageTypes).includes(type)) throw new Error("Choose a PNG, JPEG, GIF, WebP or SVG image.");
  return file.type === type ? file : new File([file], file.name, { type, lastModified: file.lastModified });
}

type Purpose = "map" | "player" | "background" | "library";
interface ImportOptions {
  scene?: Scene;
  session: string;
  local: boolean;
  enabled: boolean;
  canPlace: boolean;
  canUpdateScene: boolean;
  save(file: File, background: boolean, defaults: { folder: string; tags: string }): Promise<MapAsset | undefined>;
  place(asset: MapAsset, count: number, placement: ArtPlacement): Promise<void>;
  runAction(label: string, commit: () => Promise<void>): Promise<void>;
  status(message: string): void;
}
interface Pending {
  scope: string;
  center?: VisionPoint;
  file?: File;
  issue?: string;
}

const purposes = [
  { id: "map", name: "Map prop", action: "Place on map", Icon: Layers },
  { id: "player", name: "Token", action: "Place token", Icon: UserRound },
  { id: "background", name: "Background", action: "Use as background", Icon: MapIcon },
  { id: "library", name: "Library only", action: "Save to Assets", Icon: Library }
] as const;

export function useBoardImages(options: ImportOptions) {
  const { scene, enabled, session, canPlace, canUpdateScene, local, runAction, save, place, status } = options;
  const [pending, setPending] = useState<Pending>();
  const scope = enabled && scene ? JSON.stringify([session, scene.campaignId, scene.id, local, canPlace, canUpdateScene]) : "";
  useEffect(() => { setPending((current) => current?.scope === scope ? current : undefined); }, [scope]);
  const open: BoardImages = (files, center) => {
    if (!scope) return;
    try {
      setPending({ scope, center, file: files ? boardImageFile(files) : undefined });
    } catch (error) {
      setPending({ scope, center, issue: errorMessage(error) });
    }
  };
  const dialog = scope && scene && pending?.scope === scope ? (
    <BoardImageDialog scene={scene} request={pending} local={local} canPlace={canPlace} canUpdateScene={canUpdateScene}
      choose={(files) => open(files, pending.center)}
      close={() => setPending(undefined)}
      confirm={(file, purpose, count, cells) => {
        setPending(undefined);
        const metadata = purpose === "player" ? { folder: "tokens", tags: "token" }
          : purpose === "map" ? { folder: "props", tags: "prop" }
          : purpose === "background" ? { folder: "maps", tags: "map" } : { folder: "images", tags: "" };
        // On a failed placement the image is already stored. Retry only the board command.
        void (async () => {
          const asset = await save(file, purpose === "background", metadata);
          if (asset && (purpose === "map" || purpose === "player")) {
            await runAction(`Place ${asset.name}`, () => place(asset, count, { layer: purpose, cells, center: pending.center }));
          }
        })().catch((error) => status(errorMessage(error)));
      }} />
  ) : null;
  return { open: scope ? open : undefined, dialog };
}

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
