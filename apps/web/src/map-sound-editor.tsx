import { soundZoneLimit, zoneSounds, type AudioCueCommand, type AudioCueLayer } from "@open-tabletop/api-contracts/audio-cue";
import {
  mixMapAmbience, sceneGridSize, validSoundZones, type AudioTrack, type MapAsset, type Scene, type SceneSoundZone, type VisionPoint,
} from "@open-tabletop/core";
import { Headphones, MapPin, Play, Plus, Square, Trash2 } from "lucide-react";
import { useState } from "react";
import { audioCommand, type TableCue } from "./audio-cues.js";
import type { SceneMixLayer } from "@open-tabletop/core";
import { SceneMix } from "./scene-mix.js";
import { describeMix, mapLayerUrl } from "./map-audio.js";
import type { CampaignMemberInfo } from "./api.js";
import { privateMapDraftKey } from "./private-map-draft-key.js";
import { useDraftDiscard } from "./editor-draft-discard.js";
import { DeviceDraftNotice, useDeviceDraft } from "./use-device-draft.js";
import { MapSoundStage } from "./map-sound-stage.js";
import "./map-sound-editor.css";

export interface SoundEditor {
  scene: Scene;
  deviceSeat?: CampaignMemberInfo;
  asset?: MapAsset;
  save(scene: Scene, zones: SceneSoundZone[]): Promise<void>;
  saveMix?(scene: Scene, layers: SceneMixLayer[]): Promise<void>;
}

interface Props {
  editor: SoundEditor;
  tracks: AudioTrack[];
  cues?: TableCue[];
  scenes?: Scene[];
  canActivate?: boolean;
  active: boolean;
  busy: boolean;
  quiet: boolean;
  run(label: string, task: () => Promise<void>): void;
  play(command: AudioCueCommand): void;
  toggle(track: AudioTrack): Promise<void>;
  preview(name: string, layers: AudioCueLayer[]): void;
  endPreview(): void;
}

interface SoundDraft { revision: string; zones: SceneSoundZone[]; selected: number }

export function isSoundDraft(value: unknown): value is SoundDraft {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { revision, zones, selected } = value as Partial<SoundDraft>;
  return typeof revision === "string" && validSoundZones(zones) && typeof selected === "number" &&
    Number.isInteger(selected) && selected >= 0 && selected < soundZoneLimit;
}

export function MapSoundEditor(props: Props) {
  const { editor, busy, tracks, run, endPreview } = props;
  const scene = editor.scene;
  const key = privateMapDraftKey("map-sounds", scene, editor.deviceSeat);
  const [draft, setDraft, device] = useDeviceDraft<SoundDraft | undefined>(key, undefined, isSoundDraft);
  const removal = useDraftDiscard(device, draft, undefined);
  const [index, setIndex] = useState(draft?.selected ?? 0);
  const [listener, listen] = useState<VisionPoint>();
  if (!props.active) return null;

  const stale = Boolean(draft && (draft.revision !== scene.updatedAt || !validSoundZones(draft.zones, scene)));
  const disabled = busy || stale;
  const zones = draft && !stale ? draft.zones : scene.soundZones ?? [];
  const selected = Math.min(index, Math.max(0, zones.length - 1));
  const zone = zones[selected];
  const current = listener ?? zone;
  const audition = current ? mixMapAmbience({ walls: scene.walls, soundZones: zones }, [current]) : [];
  const live = tracks.find((track) => track.playing && track.url === mapLayerUrl);
  const unit = scene.gridType === "gridless" ? 1 : sceneGridSize(scene);
  const radiusMax = Math.min(100000, Math.max(zone?.radius ?? 1, Math.ceil(Math.hypot(scene.width, scene.height))));
  const radiusStep = Math.max(1, Math.round(unit / 4));
  const gain = live?.volume ?? .8;

  function update(next: SceneSoundZone[], at = selected) {
    endPreview();
    setIndex(at);
    setDraft({ revision: scene.updatedAt, zones: next, selected: at });
  }
  function patch(change: Partial<SceneSoundZone>) {
    update(zones.map((item, id) => selected === id ? { ...item, ...change } : item));
  }
  function add() {
    listen(undefined);
    update([...zones, {
      x: Math.round(scene.width / 2), y: Math.round(scene.height / 2),
      sound: "fire", volume: .65, walls: "muffle",
      radius: Math.min(radiusMax, scene.gridType === "gridless" ? Math.ceil(radiusMax / 4) : unit * 5),
    }], zones.length);
  }
  function save() {
    if (!draft || disabled) return;
    endPreview();
    run("Save map sounds", async () => {
      await editor.save(scene, zones);
      device.reset(undefined);
    });
  }
  function play() {
    if (live) return run("Stop map ambience", () => props.toggle(live));
    props.play(audioCommand(tracks, {
      mode: "play", layers: [{ sound: "map", volume: gain }],
      scene: { sceneId: scene.id, expectedUpdatedAt: scene.updatedAt, expectedActiveSceneId: scene.id, activate: false },
    }));
  }

  return <section className="map-sound-editor" aria-label="Map sounds">
    <div className="audio-row audio-tools">
      <strong>{scene.name}</strong>
      <button type="button" className="ghost-button small" disabled={disabled || zones.length >= soundZoneLimit} onClick={add}>
        <Plus size={14} /> Add sound
      </button>
    </div>
    {editor.saveMix && props.scenes && <SceneMix {...props} scene={scene} scenes={props.scenes} cues={props.cues ?? []}
      canActivate={Boolean(props.canActivate)} saveMix={editor.saveMix} dirty={Boolean(draft)} />}
    {!zone && <p>Place a fire, a stream or another sound. Each player hears the nearest sounds through their own characters. You hear the party together.</p>}
    {zone && <div className="audio-row">
      <select aria-label="Selected map sound" value={selected} disabled={disabled}
        onChange={(event) => { endPreview(); setIndex(Number(event.target.value)); }}>
        {zones.map((entry, id) => <option key={id} value={id}>{id + 1} · {zoneSounds[entry.sound].name}</option>)}
      </select>
      <button type="button" className="icon-button" aria-label="Remove map sound" title="Remove map sound" disabled={disabled}
        onClick={() => { listen(undefined); update(zones.filter((_, id) => id !== selected)); }}><Trash2 size={15} /></button>
    </div>}
    <MapSoundStage scene={scene} asset={editor.asset} zones={zones} selected={selected} disabled={disabled}
      listener={zone ? listener : undefined} place={(point) => {
        if (listener) { endPreview(); listen(point); } else patch(point);
      }} />
    {zone && current && <>
      <div className="audio-row map-sound-mode">
        <button type="button" className="ghost-button small" disabled={disabled} aria-pressed={!listener}
          onClick={() => { endPreview(); listen(undefined); }}><MapPin size={14} /> Move sound</button>
        <button type="button" className="ghost-button small" disabled={disabled} aria-pressed={Boolean(listener)}
          onClick={() => { endPreview(); listen(listener ?? { x: zone.x, y: zone.y }); }}><Headphones size={14} /> Listen here</button>
      </div>
      <small>Tap, drag or use arrows to move the {listener ? "listener" : "sound"}. <output>{Math.round(current.x)}, {Math.round(current.y)} px</output></small>
      <div className="audio-row">
        <select aria-label="Sound type" value={zone.sound} disabled={disabled}
          onChange={(event) => patch({ sound: event.target.value as SceneSoundZone["sound"] })}>
          {Object.entries(zoneSounds).map(([id, { name }]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <select aria-label="Walls and closed doors" value={zone.walls} disabled={disabled}
          onChange={(event) => patch({ walls: event.target.value as SceneSoundZone["walls"] })}>
          <option value="muffle">Walls muffle</option><option value="block">Walls block</option><option value="ignore">Ignore walls</option>
        </select>
      </div>
      <label>Radius
        <input type="range" min={radiusStep} max={radiusMax} step={radiusStep} value={zone.radius} disabled={disabled}
          onChange={(event) => patch({ radius: event.target.valueAsNumber })} />
        <span>{scene.gridType === "gridless" ? Math.round(zone.radius) + " px" : Math.round(zone.radius / unit * 10) / 10 + " cells"}</span>
      </label>
      <label>Volume
        <input type="range" min={0} max={1} step={.05} value={zone.volume} disabled={disabled}
          onChange={(event) => patch({ volume: event.target.valueAsNumber })} />
        <span>{Math.round(zone.volume * 100)}%</span>
      </label>
      <div className="audio-row map-sound-check">
        <small role="status">{audition.length ? describeMix(audition) : "Silent here"}</small>
        <button type="button" className="ghost-button small" title={props.quiet ? "Unmute this device to listen" : "Listen privately for 12 seconds"}
          disabled={disabled || props.quiet || !audition.length}
          onClick={() => props.preview("Map sounds", audition.map((layer) => ({ ...layer, volume: layer.volume * gain })))}>
          <Headphones size={14} /> Listen privately
        </button>
      </div>
    </>}
    {removal.notice ?? (!stale && <DeviceDraftNotice status={device.status} />)}
    {stale && <p className="audio-warning" role="alert">This scene changed. Reload its sounds to discard your draft.</p>}
    {draft && live && !stale && <p>Map ambience is live. Saving will change what players hear.</p>}
    {draft ? <div className="audio-row audio-tools">
      <button type="button" className="ghost-button small" disabled={busy}
        onClick={() => { if (removal.discard()) { endPreview(); listen(undefined); } }}>{stale ? "Reload sounds" : "Discard"}</button>
      <button type="button" className="primary-button small" disabled={disabled} onClick={save}>Save map sounds</button>
    </div> : scene.active && (zone || live) ? <>
      <button type="button" className="primary-button small" disabled={disabled || (!live && !zones.some((row) => row.volume))}
        onClick={play}>{live ? <><Square size={14} /> Stop map ambience</> : <><Play size={14} /> Play map ambience</>}</button>
      <small>{live ? "Map ambience follows the live scene and each player’s floor." : "Replaces ambience at the table. Music and effects keep playing."}</small>
    </> : zone && <small>Play on the live map, or add Map ambience to a cue that activates this scene.</small>}
  </section>;
}
