import type { MapAsset, Token, TokenFaceCommand } from "@open-tabletop/core";
import { Dice5, FlipHorizontal2, Images } from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import { assetThumbnailUrl } from "./api.js";
import { errorMessage } from "./sheet-format.js";
import { tokenFaceState, type ChangeTokenFace, type PrivateTokenFaces, type TokenFaceState } from "./token-face-state.js";
import "./token-faces.css";

const TokenFacesDialog = lazy(() => import("./token-faces-dialog.js"));

export interface TokenFacesProps {
  tokenFaceSets?: PrivateTokenFaces[];
  onFaceChange?: ChangeTokenFace;
}

export function TokenFaces({ campaignId, token, assets, sets, change }: {
  campaignId: string; token: Token; assets: MapAsset[]; sets: PrivateTokenFaces[]; change: ChangeTokenFace;
}) {
  const [edit, setEdit] = useState<TokenFaceState>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const current = tokenFaceState(token, sets);
  const { faces, imageAssetId } = current;
  const art = imageAssetId && assets.find((asset) => asset.id === imageAssetId);
  const index = faces?.findIndex((face) => face.imageAssetId === imageAssetId) ?? -1;

  async function submit(command: TokenFaceCommand) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await change(token, edit ?? current, command);
      setEdit(undefined);
    } catch (cause) { setError(errorMessage(cause)); }
    finally { pending.current = false; setBusy(false); }
  }

  return <div className="token-faces" role="group" aria-label="Token faces">
    <button className="ghost-button" type="button" disabled={busy || !token.updatedAt} aria-haspopup="dialog"
      onClick={() => { setEdit(current); setError(""); }}>
      <Images size={15} aria-hidden="true" /> {faces ? "Edit token faces" : "Set up token faces"}
    </button>
    {faces && <>
      <div className="token-face-current">
        {art && index >= 0 && <img src={assetThumbnailUrl(art)} alt="" />}
        <select aria-label="Show token face" value={index < 0 ? "" : imageAssetId!} disabled={busy}
          onChange={(event) => submit({ action: "show", imageAssetId: event.currentTarget.value })}>
          {index < 0 && <option disabled value="">Other artwork</option>}
          {faces.map((face, i) => <option key={face.imageAssetId} value={face.imageAssetId}>{i + 1} · {face.label}</option>)}
        </select>
      </div>
      <div className="token-face-controls">
        <button type="button" className="ghost-button" disabled={busy} onClick={() => submit({ action: "next" })}>
          <FlipHorizontal2 aria-hidden="true" size={15} /> Next face
        </button>
        <button type="button" className="ghost-button" disabled={busy} onClick={() => submit({ action: "roll" })}
          title="All faces have the same chance, including the one showing.">
          <Dice5 aria-hidden="true" size={15} /> Roll face
        </button>
      </div>
    </>}
    {error && !edit && <span role="alert">{error}</span>}
    {edit && <Suspense fallback={<span role="status">Opening faces…</span>}>
      <TokenFacesDialog campaignId={campaignId} token={token} assets={assets} source={edit} current={current}
        busy={busy} error={error} submit={submit} close={() => { setEdit(undefined); setError(""); }} />
    </Suspense>}
  </div>;
}
