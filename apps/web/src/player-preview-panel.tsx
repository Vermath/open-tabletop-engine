import { Eye, RefreshCw, X, ZoomIn, ZoomOut } from "lucide-react";
import { useState } from "react";
import { assetBlobUrl, type Snapshot } from "./api.js";
import { chatAudienceLabels, chatMemberNames } from "./chat-recipient.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { clampBattleMapZoom } from "./scene-canvas.js";
import { ReadOnlyBoard } from "./table-display-board.js";
import type { PlayerPreviewSnapshot, usePlayerPreview } from "./player-preview.js";
import "./player-preview.css";

function PreviewChat({ snapshot, members }: { snapshot: PlayerPreviewSnapshot; members: Snapshot["members"] }) {
  const names = chatMemberNames(members, snapshot.campaign.id);
  return <section className="player-preview-content" aria-label="Preview chat">
    <p>Private messages appear here only if you sent them or were a named recipient.</p>
    {snapshot.chat.length ? snapshot.chat.map((message) => (
      <article key={message.id}>
        <small>
          <bdi>{names.get(message.userId) ?? message.userId}</bdi>
          {message.speakerName && <> as <bdi>{message.speakerName}</bdi></>}
          {" · "}{chatAudienceLabels[message.visibility]}
        </small>
        <p dir="auto">{message.body}</p>
      </article>
    )) : <p>No messages available in this preview.</p>}
  </section>;
}

export function PlayerPreviewPanel({ preview, members }: { preview: ReturnType<typeof usePlayerPreview>; members: Snapshot["members"] }) {
  const dialogRef = useModalAccessibility<HTMLDivElement>(preview.close);
  const [zoom, setZoom] = useState(1);
  const [tab, setTab] = useState<"table" | "chat" | "handouts">("table");
  const data = preview.state?.data;
  const snapshot = data?.snapshot;
  const scene = snapshot?.scenes.find((candidate) => candidate.id === snapshot.selectedSceneId);
  const sceneTokens = snapshot?.tokens.filter((token) => token.sceneId === scene?.id) ?? [];
  const combat = snapshot?.combats.find((candidate) => candidate.active);
  const turnTokens = (id?: string) => combat?.combatants.filter((combatant) => combatant.id === id).flatMap((combatant) => combatant.tokenId ? [combatant.tokenId] : []) ?? [];
  const zoomBy = (delta: number) => setZoom((value) => clampBattleMapZoom(value + delta));
  return <div className="modal-backdrop player-preview-backdrop">
    <div className="player-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="player-preview-title" ref={dialogRef} tabIndex={-1}>
      <header className="player-preview-header">
        <div><h2 id="player-preview-title"><Eye size={19} aria-hidden="true" /> Player view</h2><p>Read-only view of {preview.playerName}'s table. Your GM workspace is preserved.</p></div>
        <button className="ghost-button" type="button" onClick={preview.close}><X size={16} aria-hidden="true" /> Exit player view</button>
      </header>
      <div className="player-preview-controls">
        <label>View as <select aria-label="Preview player" value={preview.userId} onChange={(event) => preview.select(event.target.value)}>{preview.players.map((member) => <option key={member.user.id} value={member.user.id}>{member.user.displayName}</option>)}</select></label>
        <nav aria-label="Player preview sections">{(["table", "chat", "handouts"] as const).map((value) => <button className={`ghost-button ${tab === value ? "active" : ""}`} aria-pressed={tab === value} key={value} type="button" onClick={() => setTab(value)}>{value === "table" ? "Table" : value === "chat" ? "Chat" : "Handouts"}</button>)}</nav>
        <button className="icon-button" type="button" aria-label="Refresh player preview" onClick={preview.refresh}><RefreshCw size={16} /></button>
      </div>
      {!snapshot && <div className="player-preview-notice" role={preview.state?.error ? "alert" : "status"}>{preview.state?.error ? <><p>Player view is unavailable. {preview.state.error}</p><button className="ghost-button" onClick={preview.refresh}>Try again</button></> : "Loading the player's current view…"}</div>}
      {snapshot && tab === "table" && scene && <div className="player-preview-table" data-player-id={data.player.id}>
        <div className="player-preview-scene-heading"><strong>{scene.name}</strong><span>{sceneTokens.length} visible {sceneTokens.length === 1 ? "token" : "tokens"}</span><button className="icon-button" aria-label="Zoom out player preview" onClick={() => zoomBy(-0.1)}><ZoomOut size={16} /></button><button className="ghost-button" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button><button className="icon-button" aria-label="Zoom in player preview" onClick={() => zoomBy(0.1)}><ZoomIn size={16} /></button></div>
        <div className="player-preview-map">
          <ReadOnlyBoard scene={scene} zoom={zoom} assets={snapshot.assets} tokens={snapshot.tokens}
            actors={snapshot.actors} vision={snapshot.vision} boardCurrentUserId={data.player.id}
            currentTurnTokenIds={turnTokens(combat?.turnPresentation?.currentCombatantId)}
            nextTurnTokenIds={turnTokens(combat?.turnPresentation?.nextCombatantId)} onZoomBy={zoomBy} />
        </div>
      </div>}
      {snapshot && tab === "chat" && <PreviewChat snapshot={snapshot} members={members} />}
      {snapshot && tab === "handouts" && <section className="player-preview-content" aria-label="Preview handouts">{snapshot.handouts.length ? snapshot.handouts.map((handout) => <article key={handout.id}><h3>{handout.title}</h3>{handout.assetIds.map((id) => snapshot.assets.find((asset) => asset.id === id)).filter((asset) => asset?.mimeType.startsWith("image/")).map((asset) => <img key={asset!.id} src={assetBlobUrl(asset!)} alt="" />)}<p>{handout.body}</p></article>) : <p>No handouts have been shared with this player.</p>}</section>}
      <footer className="player-preview-footer"><span>Player visibility, ownership, and vitals are applied by the server.</span><span>Updates automatically · No actions can be taken as this player.</span></footer>
    </div>
  </div>;
}
