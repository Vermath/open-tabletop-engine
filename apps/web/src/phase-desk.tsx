import { useState } from "react";
import { Headphones, Plus, Radio, Trash2, Waves } from "lucide-react";
import type { AudioCueCommand, AudioCueLayer } from "@open-tabletop/api-contracts/audio-cue";
import type { AudioTrack, Scene, ScenePhase } from "@open-tabletop/core";
import { audioCommand, cueFromPlayback, previewCue } from "./audio-cues.js";
import { mixFromCue, reviewSceneMix } from "./scene-mix.js";
import { browserUuid } from "./browser-uuid.js";
import "./phase-desk.css";

interface Props {
  scene: Scene;
  scenes: Scene[];
  tracks: AudioTrack[];
  busy: boolean;
  quiet: boolean;
  preview(name: string, layers: AudioCueLayer[]): void;
  endPreview(): void;
  play(command: AudioCueCommand, after: () => void): void;
  run(label: string, task: () => Promise<void>): void;
  save(scene: Scene, phases: ScenePhase[]): Promise<void>;
}

// Play by ID against the reviewed revision. No private script, coordinates,
// asset URLs, or alternate scene activation travels in the cue request.
export function phaseCommand(scene: Scene, scenes: Scene[], tracks: AudioTrack[], phase: ScenePhase) {
  const review = phase.mix.length ? reviewSceneMix(scene, phase.mix, tracks, scenes) : undefined;
  const issue = review?.issue;
  const layers = review?.command?.layers ?? [];
  const ready = scene.active && scenes.some(s => s.id === scene.id && s.active && s.updatedAt === scene.updatedAt);
  const command = !issue && (!phase.mix.length || review?.command) && ready
    ? audioCommand(tracks, {
      mode: "mix", layers, scene: { sceneId: scene.id, expectedActiveSceneId: scene.id,
        expectedUpdatedAt: scene.updatedAt, activate: false, phaseId: phase.id },
    }) : undefined;
  return { command, issue, layers, summary: review?.summary ?? (phase.mix.length ? "" : "Silence") };
}

function conditions(phase: ScenePhase) {
  const weather = phase.weather ? phase.weather.kind + " " + phase.weather.intensity + "%" : "clear";
  return [phase.daylight, weather, phase.lights.length + " lights", phase.fog.length + " fog areas"].join(" · ");
}

export function PhaseDesk(props: Props) {
  const { scene, scenes, tracks, busy } = props;
  const phases = scene.scenePhases ?? [];
  const [capture, setCapture] = useState<ScenePhase>();
  const [revision, setRevision] = useState("");
  const [removing, setRemoving] = useState("");
  const [last, setLast] = useState("");
  const stale = scene.updatedAt !== revision;
  const locked = busy || Boolean(capture || removing);

  function prepare() {
    props.endPreview();
    setRevision(scene.updatedAt);
    setCapture({
      id: browserUuid(), name: "", trigger: "", lights: scene.lights, fog: scene.fog,
      daylight: scene.daylight ?? "night", weather: scene.weather ?? null,
      mix: mixFromCue(cueFromPlayback(tracks)),
    });
  }

  function save(next: ScenePhase[]) {
    if (stale || busy) return;
    props.endPreview();
    props.run("Save encounter phases", async () => {
      await props.save(scene, next);
      setCapture(undefined);
      setRemoving("");
    });
  }

  return <details className="phase-desk" open={phases.length > 0 || undefined}>
    <summary><Waves size={16} /> Encounter phases <small>{phases.length} / 16</small></summary>
    <div className="phase-body">
      <strong>{scene.name}</strong>
      <p>{scene.active ? "Go live changes lighting, fog, weather and table audio together." : "Make this scene live to run its phases. Audio previews are private."}</p>
      {phases.map((phase, i) => {
        const { issue, command, layers, summary } = phaseCommand(scene, scenes, tracks, phase);
        return <article className="phase-step" key={phase.id} data-last={last === phase.id}>
          <div className="phase-title"><span>{String(i + 1).padStart(2, "0")}</span><strong>{phase.name}</strong>
            {last === phase.id && <small role="status">Last sent</small>}
          </div>
          <p>{phase.trigger}</p>
          <small>{conditions(phase)}</small>
          <details><summary>Sounds</summary><small>{summary}</small></details>
          {issue && <small role="alert">{issue}</small>}
          {removing === phase.id ? <div>
            <p>{stale ? "Scene changed. Cancel and check the new version." : "Remove this phase for all GMs? The table will stay as it is."}</p>
            <div className="audio-row">
              <button type="button" className="ghost-button small" disabled={busy} onClick={() => setRemoving("")}>Cancel</button>
              <button type="button" className="ghost-button small" disabled={busy || stale}
                onClick={() => save(phases.filter(p => p.id !== phase.id))}>Remove phase</button>
            </div>
          </div> : <div className="audio-row">
            <button type="button" className="primary-button small" aria-label={"Go live · " + phase.name}
              disabled={locked || !command} onClick={() => command && props.play(command, () => setLast(phase.id))}>
              <Radio size={14} /> Go live
            </button>
            <button type="button" className="ghost-button small" aria-label={"Preview audio privately · " + phase.name}
              title="Private audio preview" disabled={locked || props.quiet || !layers.length}
              onClick={() => previewCue(props.preview, phase.name, layers, scene)}><Headphones size={14} /> Preview</button>
            <button type="button" className="icon-button" aria-label={"Remove phase · " + phase.name}
              disabled={locked} onClick={() => { setRevision(scene.updatedAt); setRemoving(phase.id); }}><Trash2 size={14} /></button>
          </div>}
        </article>;
      })}
      {capture ? <div className="phase-step">
        <strong>Capture this scene and table mix</strong>
        <small>{conditions(capture)}</small>
        <small>{phaseCommand(scene, scenes, tracks, capture).summary}</small>
        <p>All current lights and fog regions will follow phase changes. Saving leaves the live table alone.</p>
        <input aria-label="Phase name" placeholder="Phase name" maxLength={72} value={capture.name}
          disabled={busy} onChange={e => setCapture({ ...capture, name: e.target.value })} />
        <textarea aria-label="When to run" placeholder="When should the GM run it?" maxLength={360} value={capture.trigger}
          disabled={busy} onChange={e => setCapture({ ...capture, trigger: e.target.value })} />
        {stale && <small role="alert">Scene changed. Cancel and capture again.</small>}
        <div className="audio-row">
          <button type="button" className="ghost-button small" disabled={busy} onClick={() => setCapture(undefined)}>Cancel</button>
          <button type="button" className="primary-button small" disabled={busy || stale || !capture.name.trim() || !capture.trigger.trim()}
            onClick={() => save([...phases, { ...capture, name: capture.name.trim(), trigger: capture.trigger.trim() }])}>Save for GMs</button>
        </div>
      </div> : <button type="button" className="ghost-button small" onClick={prepare} disabled={locked || phases.length >= 16}>
        <Plus size={14} /> Capture current phase
      </button>}
    </div>
  </details>;
}
