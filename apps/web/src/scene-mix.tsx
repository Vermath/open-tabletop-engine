import {
  tableSoundFromUrl, tableSoundUrl, validSceneMix, type AudioCueCommand, type AudioCueLayer, type SceneMixLayer,
} from "@open-tabletop/api-contracts/audio-cue";
import type { AudioTrack, Scene } from "@open-tabletop/core";
import { Headphones, Play } from "lucide-react";
import { useState } from "react";
import { audioCommand, audioKinds, cueDetails, cueFromPlayback, previewCue, starterCues, type TableCue } from "./audio-cues.js";

/** Copy only resolved layer identifiers and levels. Cue titles, the next
 * destination, weather and private library IDs stay on the originating device. */
export function mixFromCue(cue: TableCue): SceneMixLayer[] {
  const layers: SceneMixLayer[] = [];
  for (const kind of audioKinds) {
    const source = cue.mix[kind];
    if (!source) continue;
    const sound = tableSoundFromUrl(source.ref);
    layers.push({ kind, volume: source.volume, ...(sound ? { sound } : { trackId: source.ref }) });
  }
  return layers;
}

export function reviewSceneMix(scene: Scene, preset: SceneMixLayer[], tracks: AudioTrack[], scenes: Scene[]) {
  const mix: TableCue["mix"] = {};
  if (!validSceneMix(preset) || !preset.length) return { issue: "Choose a mix with at least one sound." };
  for (const layer of preset) {
    mix[layer.kind] = { ref: "sound" in layer ? tableSoundUrl(layer.sound) : layer.trackId, volume: layer.volume };
  }
  const details = cueDetails({ id: "", name: "", destinationId: scene.id, mix }, tracks, scenes);
  if (details.layers.length !== preset.length) return { issue: "A track is missing. Choose a different mix." };
  if (!details.scene || details.scene.expectedUpdatedAt !== scene.updatedAt) return { issue: "Refresh the map to review its mix." };
  const summary = details.parts.map((part, index) => part + " " + Math.round(details.layers[index]!.volume * 100) + "%").join(" · ");
  if (details.issue) return { issue: details.issue, summary };
  return {
    summary,
    command: audioCommand(tracks, { mode: "mix", layers: details.layers, scene: { ...details.scene, activate: !scene.active } }),
  };
}

interface Props {
  scene: Scene;
  scenes: Scene[];
  tracks: AudioTrack[];
  cues: TableCue[];
  canActivate: boolean;
  busy: boolean;
  dirty: boolean;
  quiet: boolean;
  run(label: string, task: () => Promise<void>): void;
  saveMix(scene: Scene, layers: SceneMixLayer[]): Promise<void>;
  play(command: AudioCueCommand): void;
  preview(name: string, layers: AudioCueLayer[]): void;
  endPreview(): void;
}

type Choice = { revision: string; layers: SceneMixLayer[]; id: string };

export function SceneMix(props: Props) {
  const { scene, tracks, scenes, busy, dirty, endPreview } = props;
  const [choice, setChoice] = useState<Choice>();
  const saved = scene.sceneMix?.length ? reviewSceneMix(scene, scene.sceneMix, tracks, scenes) : undefined;
  const removing = choice?.id === "remove";
  const review = choice && !removing ? reviewSceneMix(scene, choice.layers, tracks, scenes) : saved;
  const stale = choice && choice.revision !== scene.updatedAt;
  const blocked = busy || dirty || stale;
  const options = [
    { id: "playing", name: "Current playback", cue: cueFromPlayback(tracks) },
    ...props.cues.map((cue) => ({ id: "local:" + cue.id, name: "My cue · " + cue.name, cue })),
    ...starterCues.map((cue) => ({ id: "quick:" + cue.id, name: "Quick cue · " + cue.name, cue })),
  ].filter(({ cue }) => Object.keys(cue.mix).length);
  const play = review?.command;
  const needsActivation = !scene.active && !props.canActivate;
  const saveLabel = removing ? "Remove scene mix" : saved ? "Replace scene mix" : "Save scene mix";

  function choose(id: string) {
    endPreview();
    const option = options.find((entry) => entry.id === id);
    setChoice(option || id === "remove" ? { id, revision: scene.updatedAt, layers: option ? mixFromCue(option.cue) : [] } : undefined);
  }
  function save() {
    if (!choice || blocked || (!removing && !play)) return;
    endPreview();
    props.run(saveLabel, async () => {
      await props.saveMix(scene, choice.layers);
      setChoice(undefined);
    });
  }

  return <details className="scene-mix">
    <summary>Scene mix · {saved ? "Saved for GMs" : "Prepare for GMs"}</summary>
    <p>Share the sounds and levels with this table’s GMs. Saving leaves playback and weather alone.</p>
    {saved?.summary && <small>Saved · {saved.summary}</small>}
    <select aria-label="Prepare scene mix" disabled={busy || dirty} value={choice?.id ?? ""} onChange={(event) => choose(event.target.value)}>
      <option value="">{saved ? "Change saved mix…" : "Choose a starting mix…"}</option>
      {options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
      {choice && !removing && !options.some((option) => option.id === choice.id) && <option value={choice.id}>Selected mix</option>}
      {saved && <option value="remove">Remove saved mix…</option>}
    </select>
    <div role="status">
      {dirty ? <small>Save or discard your map sounds first.</small>
        : stale ? <small>This map changed. Choose again to review the new version.</small>
        : removing ? <small>Remove the preset for all GMs? Live tracks will keep playing.</small>
        : <>
          {choice && review?.summary && <small>Selection · {review.summary}</small>}
          {review?.issue && <small className="audio-warning">{review.issue}</small>}
          {!choice && play && <small>{needsActivation ? "Scene activation unavailable." :
            scene.active ? "Playing replaces all table audio." : "Playing brings everyone to this map and replaces all table audio."}</small>}
        </>}
    </div>
    {(choice || play) && <div className="audio-row">
      {play && !removing && <button type="button" className="icon-button" aria-label="Preview scene mix" disabled={blocked || props.quiet}
        title={props.quiet ? "Unmute this device to listen" : "Listen privately for 12 seconds"}
        onClick={() => previewCue(props.preview, "Scene mix", play.layers, scene)}><Headphones size={15} /></button>}
      {choice ? <>
        <button type="button" className="ghost-button small" disabled={busy} onClick={() => choose("")}>Cancel</button>
        <button type="button" className="primary-button small" disabled={blocked || (!removing && !play)} onClick={save}>{saveLabel}</button>
      </> : play && <button type="button" className="primary-button small" disabled={blocked || needsActivation} onClick={() => props.play(play)}>
        <Play size={14} /> {scene.active ? "Play scene mix" : "Activate and play"}
      </button>}
    </div>}
  </details>;
}
