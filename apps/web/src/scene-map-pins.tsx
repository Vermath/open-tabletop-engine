import type { JournalEntry, Scene, SceneMapPin, VisionPoint } from "@open-tabletop/core";
import { MapPin } from "lucide-react";
import { lazy } from "react";
import type { HandoutLibraryItem } from "./handout-library-panel.js";
import type { Snapshot } from "./api.js";
import { dungeonRoomNumber } from "./dungeon/format.js";
import type { PinTarget } from "./scene-pin-drag.js";
import "./scene-map-pins.css";

export interface ScenePinProps {
  pinJournals?: JournalEntry[];
  presentationMembers?: Snapshot["members"];
  canPresentJournalPin?: boolean;
  canPresentHandoutPin?: boolean;
  pinHandouts?: HandoutLibraryItem[];
  onSavePin?(scene: Scene, command: SceneMapPin | { remove: string }): Promise<void>;
}

export type PinSelection = { kind: "open"; id: string } | { kind: "add"; target?: PinTarget; point?: VisionPoint };

export const ScenePinDialog = lazy(() => import("./scene-pin-dialog.js"));

export function ScenePinMarkers({ scene, onOpen }: { scene: Scene; onOpen?: (id: string) => void }) {
  return <>{scene.mapPins?.map((pin) => {
    const style = { left: `${100 * pin.x / scene.width}%`, top: `${100 * pin.y / scene.height}%` };
    const room = dungeonRoomNumber(scene, pin);
    return onOpen ? <button type="button" className="scene-lore-pin" key={pin.id} style={style} aria-label={`Open map pin ${pin.label}`}
      data-room-number={room} title={room ? pin.label : undefined}
      onPointerDown={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}
      onClick={(event) => { event.stopPropagation(); onOpen(pin.id); }}>{room ?? <><MapPin size={14} />{pin.label}</>}</button>
      : <span className="scene-lore-pin" key={pin.id} style={style} data-room-number={room} title={room ? pin.label : undefined}>{room ?? pin.label}</span>;
  })}</>;
}
