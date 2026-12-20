import { isTokenFaceAsset, isTokenFaceList, maxTokenFaceLabel, maxTokenFaces,
  type MapAsset, type Token, type TokenFace, type TokenFaceCommand } from "@open-tabletop/core";
import { ArrowDown, ArrowUp, Check, Eye, Images, Plus, X } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { assetThumbnailUrl } from "./api.js";
import { sameTokenFaces, setTokenFaceList, tokenFaceSelection, type TokenFaceState } from "./token-face-state.js";

function faceFor(asset: MapAsset, index: number): TokenFace {
  const title = asset.name.replace(/\.[^./]+$/, "").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, " ");
  return { imageAssetId: asset.id, label: title.slice(0, maxTokenFaceLabel).trim() || `Face ${index + 1}` };
}

export default function TokenFacesDialog({ campaignId, token, assets, source, current, busy, error, submit, close }: {
  campaignId: string; token: Token; assets: MapAsset[]; source: TokenFaceState; current: TokenFaceState; busy: boolean; error: string;
  submit(command: TokenFaceCommand): Promise<void>; close(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const library = useMemo(() => new Map(assets.filter((asset) => isTokenFaceAsset(asset, campaignId)).map((asset) => [asset.id, asset])), [assets, campaignId]);
  const [faces, setFaces] = useState(() => {
    const art = source.imageAssetId && library.get(source.imageAssetId);
    return source.faces ?? (art ? [faceFor(art, 0)] : []);
  });
  const [selected, select] = useState(source.imageAssetId);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(36);
  const [removing, setRemoving] = useState(false);
  const chosen = new Set(faces.map((face) => face.imageAssetId));
  const filtered = [...library.values()].filter((asset) => asset.name.toLowerCase().includes(query.trim().toLowerCase()));
  const stale = !sameTokenFaces(source, current);
  const imageAssetId = tokenFaceSelection(source, faces, selected);
  const next = { faces: faces.map((face) => ({ ...face, label: face.label.trim() })), imageAssetId };
  const warning = stale ? "The artwork changed elsewhere. Close and reopen to see the latest faces."
    : !removing && faces.length < 2 ? "Choose at least two images."
    : !removing && !isTokenFaceList(next.faces) ? "Give each face a short private label."
    : !removing && faces.some((face) => !library.has(face.imageAssetId)) ? "Remove unavailable images to save." : "";

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  function move(index: number, delta: number) {
    const reordered = [...faces];
    reordered.splice(index + delta, 0, ...reordered.splice(index, 1));
    setFaces(reordered);
  }

  return createPortal(<dialog className="token-faces-dialog" ref={dialog} aria-label="Token faces" aria-modal="true"
    onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
    <header>
      <Images size={22} aria-hidden="true" />
      <div><h2>Token faces</h2><p>{token.name}</p></div>
      <button className="icon-button" type="button" aria-label="Close token faces" disabled={busy} onClick={close}><X size={20} /></button>
    </header>
    <div className="face-picker-body">
      <p>Labels and order stay private to GMs. Anyone who can see the token sees its current image. Previously shown art may stay cached.</p>
      {removing ? <p>Remove the list from this token? Its current artwork and the campaign images stay in place.</p> :
        <div className="face-picker-columns">
          <section>
            <h3>Campaign art</h3>
            <input type="search" aria-label="Find token artwork" placeholder="Find an image" value={query}
              onChange={(event) => { setQuery(event.target.value); setLimit(36); }} />
            {library.size < 2 && <p>Add at least two permanent images in Assets to use multiple faces.</p>}
            {!filtered.length && library.size >= 2 && <p>No matching images.</p>}
            <div className="face-picker-gallery">
              {filtered.slice(0, limit).map((asset) => <button type="button" key={asset.id}
                aria-label={`${chosen.has(asset.id) ? "Added" : "Add"} ${asset.name}`} title={asset.name}
                disabled={busy || faces.length >= maxTokenFaces || chosen.has(asset.id)} data-added={chosen.has(asset.id) || undefined}
                onClick={() => setFaces([...faces, faceFor(asset, faces.length)])}>
                <img src={assetThumbnailUrl(asset)} alt="" loading="lazy" />
                <span>{asset.name}</span>
                {chosen.has(asset.id) ? <Check size={16} /> : <Plus size={16} />}
              </button>)}
            </div>
            {filtered.length > limit && <button className="ghost-button" type="button" onClick={() => setLimit(limit + 36)}>More images</button>}
          </section>
          <section>
            <h3>Flip order <span>{faces.length} / {maxTokenFaces}</span></h3>
            <p>{faces.length > 0 && (!imageAssetId || !chosen.has(imageAssetId))
              ? "The current marker or artwork stays on the board unless you select a face."
              : "Pick the image to show."} Each face has an equal chance on a roll.</p>
            {!faces.length && <p>Your faces will appear here.</p>}
            {faces.map((face, index) => {
              const art = library.get(face.imageAssetId);
              return <div key={face.imageAssetId} className="face-picker-row">
                <button type="button" aria-label={`Show face ${index + 1}`} disabled={busy} aria-pressed={imageAssetId === face.imageAssetId}
                  onClick={() => select(face.imageAssetId)}>
                  {art && <img src={assetThumbnailUrl(art)} alt="" />}
                  {imageAssetId === face.imageAssetId && <Eye size={16} />}
                </button>
                <div>
                  <input type="text" value={face.label} aria-label={`Private label ${index + 1}`} maxLength={maxTokenFaceLabel}
                    disabled={busy} onChange={(event) => setFaces(faces.map((item) => item === face ? { ...face, label: event.target.value } : item))} />
                  <div className="token-face-controls">
                    <span>{index + 1}{imageAssetId === face.imageAssetId ? " · Show" : ""}</span>
                    <button className="icon-button" type="button" aria-label={`Move face ${index + 1} up`} disabled={busy || index === 0} onClick={() => move(index, -1)}><ArrowUp size={15} /></button>
                    <button className="icon-button" type="button" aria-label={`Move face ${index + 1} down`} disabled={busy || index === faces.length - 1} onClick={() => move(index, 1)}><ArrowDown size={15} /></button>
                    <button className="icon-button" type="button" aria-label={`Remove face ${index + 1}`} disabled={busy} onClick={() => setFaces(faces.filter((item) => item !== face))}><X size={15} /></button>
                  </div>
                </div>
              </div>;
            })}
          </section>
        </div>}
    </div>
    <footer>
      {error && <p role="alert">{error}</p>}
      {warning && <p role="status">{warning}</p>}
      {source.faces && <button className="ghost-button" type="button" disabled={busy} onClick={() => setRemoving(!removing)}>
        {removing ? "Back" : "Remove list"}
      </button>}
      <button className="primary-button" type="button" disabled={busy || !!warning || (!removing && sameTokenFaces(source, next))}
        onClick={() => submit(removing ? { action: "set", faces: null } : setTokenFaceList(source, next))}>
        {busy ? "Saving…" : removing ? "Confirm removal" : "Save faces"}
      </button>
    </footer>
  </dialog>, document.body);
}
