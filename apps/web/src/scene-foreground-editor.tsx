import type { MapAsset, Scene, SceneForegroundCommand } from "@open-tabletop/core";
import { BringToFront } from "lucide-react";
import { lazy, useRef, useState, type RefObject } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { DeferredPanel } from "./deferred-panels.js";
import { privateMapDraftKey } from "./private-map-draft-key.js";

const ForegroundEditor = lazy(() => import("./scene-foreground-form.js"));

export interface SceneForegroundProps {
  onSaveForeground?(scene: Scene, command: SceneForegroundCommand): Promise<void>;
}

export interface EditorProps {
  scene: Scene;
  deviceSeat?: CampaignMemberInfo;
  images: Map<string, MapAsset>;
  boardRef: RefObject<HTMLDivElement | null>;
  onSave: NonNullable<SceneForegroundProps["onSaveForeground"]>;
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
    {open && <DeferredPanel compact label="foreground"><ForegroundEditor key={draftKey} {...props} draftKey={draftKey} onClose={() => { setOpen(false); opener.current?.focus(); }} /></DeferredPanel>}
  </>;
}
