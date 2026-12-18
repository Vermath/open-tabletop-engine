import type { Actor, MapAsset, Scene, SceneLevelLink, SceneLevelOffer, Token } from "@open-tabletop/core";
import { DoorStairwell, Orbit } from "lucide-react";
import { lazy, useState } from "react";
import type { CampaignMemberInfo, Snapshot } from "./api.js";
import { DeferredPanel, deferredPanelImporters } from "./deferred-panels.js";
import { privateMapDraftKey } from "./private-map-draft-key.js";
import type { SceneLevelProps } from "./scene-level-client.js";
import { foregroundPosition } from "./scene-foreground-layer.js";
import { errorMessage } from "./sheet-format.js";
import "./scene-levels.css";

const SceneLevelEditor = lazy(deferredPanelImporters.levels);
type LevelCommand = NonNullable<SceneLevelProps["onLevelCommand"]>;
export interface LevelToolsProps extends SceneLevelProps {
  scene: Scene;
  deviceSeat?: CampaignMemberInfo;
  tokens: Token[];
  actors: Actor[];
  assets: MapAsset[];
  selectedTokenIds: string[];
  presentationMembers?: Snapshot["members"];
  offers?: SceneLevelOffer[];
  onLevelCommand: LevelCommand;
}

function LinkIcon({ kind }: Pick<SceneLevelLink, "kind">) {
  return kind === "portal" ? <Orbit size={18} aria-hidden="true" /> :
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} aria-hidden="true">
      <path d="M2 21h5v-5h5v-5h5V6h5M3 12l8-8m-6 0h6v6" />
    </svg>;
}

export function SceneLevelMarkers({ scene }: { scene: Scene }) {
  return <>{scene.levels?.links.map((link) => <div key={link.id} aria-hidden="true" className="level-marker"
    data-audience={link.audience} style={foregroundPosition(link, scene)}><span><LinkIcon kind={link.kind} /></span></div>)}</>;
}

/** These prompts come only from the server's current, per-seat vision. */
function TravelOffers({ scene, offers, tokens, onLevelCommand }: LevelToolsProps) {
  const [selected, select] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const choices = (offers ?? []).flatMap((offer) => {
    const token = tokens.find((candidate) => candidate.sceneId === scene.id && candidate.id === offer.tokenId && !candidate.locked && !candidate.hidden);
    return token ? [{ id: JSON.stringify([offer.linkId, token.id]), token, offer }] : [];
  });
  const current = choices.find((choice) => choice.id === selected) ?? choices[0];
  if (!current) return null;
  const { offer, token } = current;
  async function travel() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onLevelCommand(scene, {
        action: "travel", linkId: offer.linkId, expectedUpdatedAt: scene.updatedAt,
        tokens: [{ id: token.id, expectedUpdatedAt: token.updatedAt }],
      });
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }
  return <div className="level-offers" aria-live="polite">
    {error && <p role="alert">{error}</p>}
    {choices.length > 1 && <select aria-label="Traveller and passage" value={current.id} disabled={busy}
      onChange={(event) => { select(event.target.value); setError(""); }}>
      {choices.map(({ id, token, offer }) => <option key={id} value={id}>{token.name} · {offer.label}</option>)}
    </select>}
    <button type="button" className="primary-button" disabled={busy} title={token.name} onClick={() => void travel()}>
      <LinkIcon kind={offer.kind} /> <span>{busy ? "Crossing…" : `Take ${offer.label}`}</span>
    </button>
  </div>;
}

export function SceneLevelTools(props: LevelToolsProps) {
  const [open, setOpen] = useState(false);
  if (!props.levelScenes || !props.onSelectLevel) return <TravelOffers {...props} />;
  const draftKey = open ? privateMapDraftKey("passage", props.scene, props.deviceSeat) : undefined;
  return <>
    <button className="ghost-button" type="button" aria-label="Levels" aria-haspopup="dialog" title="Levels · passages and party travel" onClick={() => setOpen(true)}>
      <DoorStairwell size={16} aria-hidden="true" /><span>Levels</span>
    </button>
    {open && <DeferredPanel label="levels editor">
      <SceneLevelEditor key={draftKey} {...props} draftKey={draftKey} levelScenes={props.levelScenes} onClose={() => setOpen(false)} />
    </DeferredPanel>}
  </>;
}
