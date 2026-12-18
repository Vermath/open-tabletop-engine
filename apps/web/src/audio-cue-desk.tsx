import { tableSoundFromUrl, tableSounds, tableSoundUrl, type AudioCueCommand, type AudioCueLayer } from "@open-tabletop/api-contracts/audio-cue";
import { mixMapAmbience, sceneWeatherKinds, type AudioTrack, type Scene, type SceneWeather } from "@open-tabletop/core";
import { MapSoundEditor, type SoundEditor } from "./map-sound-editor.js";
import { ArrowDown, ArrowLeft, ArrowUp, Castle, CloudLightning, Flame, Headphones, ListMusic, Pencil, Play, Plus, Snowflake, Sparkles, Trash2, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  allSounds, audioCommand, audioKinds, cueDetails, cueFromPlayback, isCue, isPlaylist, kindNames, maxLocalCues,
  maxPlaylists, maxSteps, playTrackCommand, readAudioDesk, rememberAudio, starterCues, type AudioDesk, type Playlist, type TableCue,
} from "./audio-cues.js";

interface Props {
  mapEditor?: SoundEditor;
  toggle(track: AudioTrack): Promise<void>;
  run(label: string, task: () => Promise<void>): void;
  endPreview(): void;
  tracks: AudioTrack[];
  scenes: Scene[];
  canActivate: boolean;
  storageKey: string;
  quiet: boolean;
  busy: boolean;
  play(command: AudioCueCommand, after?: () => void): void;
  preview(name: string, layers: AudioCueLayer[]): void;
  children: ReactNode;
}
const cueIcons = { inn: Flame, storm: CloudLightning, vault: Castle, ice: Snowflake };
const weatherLabel = (weather: TableCue["weather"]) => weather ? weather.kind + " " + weather.intensity + "%" : "clear weather";
const files = (tracks: AudioTrack[]) => tracks.filter((track) => !tableSoundFromUrl(track.url));

function RemoveLocal({ kind, remove }: { kind: string; remove(): void }) {
  const [confirm, setConfirm] = useState(false);
  return confirm ? <div className="audio-row">
    <button className="ghost-button small" type="button" onClick={() => setConfirm(false)}>Cancel</button>
    <button className="ghost-button small" type="button" onClick={remove}>Remove {kind} from this device</button>
  </div> : <button type="button" className="ghost-button small" onClick={() => setConfirm(true)}><Trash2 size={14} /> Delete {kind}</button>;
}

function CueActions({ controller, cue, edit }: { controller: Props; cue: TableCue; edit?(): void }) {
  const { tracks, scenes, canActivate, busy, quiet, play, preview } = controller;
  const { parts, layers, destination, scene, issue } = cueDetails(cue, tracks, scenes);
  const map = layers.some((layer) => "sound" in layer && layer.sound === "map");
  const audition = () => {
    if (!map) return preview(name, layers);
    const target = scenes.find((row) => row.id === scene?.sceneId);
    const first = target?.soundZones?.find((zone) => zone.volume > 0);
    if (target && first) preview(name + " · at first sound", layers.flatMap<AudioCueLayer>((layer) =>
      "sound" in layer && layer.sound === "map" ? mixMapAmbience(target, [first]).map((item) =>
        ({ sound: item.sound, volume: item.volume * layer.volume })) : [layer]));
  };
  const warning = destination && !canActivate ? "Scene activation is unavailable." : issue;
  const Icon = Object.hasOwn(cueIcons, cue.id) ? cueIcons[cue.id as keyof typeof cueIcons] : Sparkles;
  const name = cue.name.trim() || "Untitled cue";
  return <div className="audio-cue" data-mood={cue.id}>
    <div className="audio-row">
      <button className="audio-cue-go" type="button" disabled={busy || Boolean(warning)} aria-label={"Play cue " + name}
        title="Play for everyone at the table" onClick={() => play(audioCommand(tracks, { mode: "mix", layers, scene }))}>
        <span className="audio-cue-art"><Icon size={19} /><Play size={11} /></span>
        <span><strong>{edit ? name : "Play for table"}</strong><small>{parts.length ? parts.join(" · ") : "Stop all audio"}</small>
          {(destination || cue.weather !== undefined) && <em>
            {[destination && "Activate " + destination.name, cue.weather !== undefined && weatherLabel(cue.weather)].filter(Boolean).join(" · ")}
          </em>}
        </span>
      </button>
      <button type="button" className="icon-button" aria-label={"Preview " + name} disabled={busy || quiet || !layers.length || Boolean(issue)}
        title={quiet ? "Unmute this device to listen" : "Listen privately for 12 seconds" + (map ? " at the first sound" : "")} onClick={audition}>
        <Headphones size={16} />
      </button>
      {edit && <button type="button" className="icon-button" aria-label={"Edit " + name} title="Edit cue" onClick={edit}><Pencil size={15} /></button>}
    </div>
    {warning && <p className="audio-warning">{warning}</p>}
  </div>;
}

function CueEditor({ controller, initial, save, cancel, remove }: {
  controller: Props; initial: TableCue; save(value: TableCue): void; cancel(): void; remove(): void;
}) {
  const [cue, setCue] = useState(initial);
  const { scenes, tracks, canActivate } = controller;
  const active = scenes.find((scene) => scene.active);
  const next = { ...cue, id: cue.id || "draft", name: cue.name.trim() };
  const ready = isCue(next) && !cueDetails(cue, tracks, scenes).issue;
  return <div className="audio-editor">
    <div className="audio-row">
      <button type="button" className="icon-button" aria-label="Back to cues" onClick={cancel}><ArrowLeft size={16} /></button>
      <input aria-label="Cue name" placeholder="Private cue name" maxLength={60} value={cue.name} onChange={(event) => setCue({ ...cue, name: event.target.value })} />
    </div>
    {audioKinds.map((kind) => {
      const source = cue.mix[kind];
      const sounds = allSounds.filter((id) => tableSounds[id].kind === kind && (id !== "map" || controller.mapEditor));
      const choices = files(tracks).filter((item) => item.kind === kind);
      return <div className="audio-source" key={kind}>
        <label>{kindNames[kind]}
          <select aria-label={kindNames[kind] + " source"} value={source?.ref ?? ""} onChange={(event) => {
            const ref = event.target.value;
            const mix = { ...cue.mix };
            if (ref) mix[kind] = { ref, volume: choices.find((item) => item.id === ref)?.volume ?? source?.volume ?? 0.5 };
            else delete mix[kind];
            setCue({ ...cue, mix });
          }}>
            <option value="">Off</option>
            {source && !tableSoundFromUrl(source.ref) && !choices.some((item) => item.id === source.ref) && <option value={source.ref}>Missing track</option>}
            <optgroup label="Built in">{sounds.map((id) => <option key={id} value={tableSoundUrl(id)}>{tableSounds[id].name}</option>)}</optgroup>
            {Boolean(choices.length) && <optgroup label="Your tracks">{choices.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>}
          </select>
        </label>
        {source && <label className="audio-level">
          <input type="range" min={0} max={1} step={0.05} aria-label={kindNames[kind] + " volume"} value={source.volume} onInput={(event) => {
            setCue({ ...cue, mix: { ...cue.mix, [kind]: { ...source, volume: event.currentTarget.valueAsNumber } } });
          }} />
          <span>{Math.round(source.volume * 100)}%</span>
        </label>}
      </div>;
    })}
    {(canActivate || cue.destinationId) && <label className="audio-field">
      Scene
      <select aria-label="Scene destination" value={cue.destinationId ?? ""} onChange={(event) => setCue({ ...cue, destinationId: event.target.value || undefined })}>
        <option value="">Keep live scene{active ? " · " + active.name : ""}</option>
        {cue.destinationId && !scenes.some((scene) => scene.id === cue.destinationId) && <option value={cue.destinationId}>Missing scene</option>}
        {canActivate && scenes.map((scene) => <option key={scene.id} value={scene.id}>Activate · {scene.name}</option>)}
      </select>
    </label>}
    <label className="audio-field">
      Weather
      <select aria-label="Cue weather" value={cue.weather === null ? "clear" : cue.weather?.kind ?? "keep"} onChange={(event) => {
        const kind = event.target.value;
        setCue({ ...cue, weather: kind === "keep" ? undefined : kind === "clear" ? null : {
          kind: kind as SceneWeather["kind"], intensity: cue.weather?.intensity ?? 40
        } });
      }}>
        <option value="keep">Keep weather</option><option value="clear">Clear weather</option>
        {sceneWeatherKinds.map((kind) => <option key={kind} value={kind}>{kind[0]!.toUpperCase() + kind.slice(1)}</option>)}
      </select>
    </label>
    {cue.weather && <label className="audio-level">
      <input type="range" aria-label="Cue weather intensity" min={1} max={100} value={cue.weather.intensity}
        onInput={(event) => setCue({ ...cue, weather: { ...cue.weather!, intensity: event.currentTarget.valueAsNumber } })} />
      <span>{cue.weather.intensity}%</span>
    </label>}
    <div className="audio-row">
      <button type="button" className="primary-button small" disabled={!ready} onClick={() => save(next)}>Save cue</button>
      {initial.id && <RemoveLocal kind="cue" remove={remove} />}
    </div>
    <small>Saved on this device. Playing a cue replaces the table mix and applies any scene or weather changes.</small>
    <CueActions controller={controller} cue={cue} />
  </div>;
}

function PlaylistEditor({ initial, tracks, save, cancel, remove }: {
  initial: Playlist; tracks: AudioTrack[]; save(value: Playlist): void; cancel(): void; remove(): void;
}) {
  const [list, setList] = useState(initial);
  const choices = files(tracks);
  const [adding, setAdding] = useState("");
  const { trackIds } = list;
  function change(ids: string[]) { setList({ ...list, trackIds: ids, next: 0 }); }
  function move(index: number, step: number) {
    const ids = trackIds.slice();
    ids[index] = trackIds[index + step]!;
    ids[index + step] = trackIds[index]!;
    change(ids);
  }
  const available = trackIds.every((id) => choices.some((track) => track.id === id));
  const next = { ...list, id: list.id || "draft", name: list.name.trim() };
  return <div className="audio-editor">
    <div className="audio-row">
      <button type="button" className="icon-button" aria-label="Back to playlists" onClick={cancel}><ArrowLeft size={16} /></button>
      <input aria-label="Playlist name" placeholder="Private playlist name" maxLength={60} value={list.name} onChange={(event) => setList({ ...list, name: event.target.value })} />
    </div>
    <div className="audio-row">
      <select aria-label="Playlist track" value={adding} onChange={(event) => setAdding(event.target.value)}>
        <option value="">Choose a track</option>
        {choices.map((item) => <option key={item.id} value={item.id}>{kindNames[item.kind]} · {item.name}</option>)}
      </select>
      <button type="button" className="ghost-button small" disabled={!adding || trackIds.length >= maxSteps} onClick={() => change([...trackIds, adding])}><Plus size={14} /> Add track</button>
    </div>
    <ol className="audio-order" aria-label="Track order">
      {trackIds.map((id, index) => {
        const name = choices.find((item) => item.id === id)?.name ?? "Missing track";
        return <li className="audio-row" key={index}>
          <span>{index + 1}. {name}</span>
          <button type="button" className="icon-button" aria-label={"Move " + name + " up"} disabled={!index} onClick={() => move(index, -1)}><ArrowUp size={15} /></button>
          <button type="button" className="icon-button" aria-label={"Move " + name + " down"} disabled={index === trackIds.length - 1} onClick={() => move(index, 1)}><ArrowDown size={15} /></button>
          <button type="button" className="icon-button" aria-label={"Remove " + name} onClick={() => change(trackIds.filter((_, i) => index !== i))}><X size={15} /></button>
        </li>;
      })}
    </ol>
    <div className="audio-row">
      <button type="button" className="primary-button small" disabled={!available || !isPlaylist(next)} onClick={() => save(next)}>Save playlist</button>
      {initial.id && <RemoveLocal kind="playlist" remove={remove} />}
    </div>
    <small>Saved on this device. Changing the order puts the first track up next.</small>
  </div>;
}

function storeRecord<T extends { id: string }>(records: T[], entry: T): T[] {
  return entry.id === "draft" ? [{ ...entry, id: crypto.randomUUID() }, ...records]
    : records.map((value) => value.id === entry.id ? entry : value);
}

export default function AudioCueDesk(props: Props) {
  const [selection, setTab] = useState<"Cues" | "Tracks" | "Playlists" | "Map">("Cues");
  const tab = selection === "Map" && !props.mapEditor ? "Cues" : selection;
  const [desk, setDesk] = useState<AudioDesk>(() => readAudioDesk(props.storageKey));
  const [temporary, setTemporary] = useState(false);
  const [weather, setWeather] = useState(false);
  const [editing, setEditing] = useState<TableCue>();
  const [ordering, setOrdering] = useState<Playlist>();
  const saveDesk = (next: AudioDesk) => {
    setDesk(next);
    setTemporary(!rememberAudio(props.storageKey, next));
  };
  const addCue = () => setEditing(cueFromPlayback(props.tracks));
  const atLimit = desk.cues.length >= maxLocalCues;

  function card(cue: TableCue, starter = false) {
    return <CueActions key={cue.id} controller={props} cue={cue} edit={starter && atLimit ? undefined : () => {
      setEditing(starter ? { ...cue, id: "" } : cue);
    }} />;
  }

  return <>
    <div className="audio-tabs" role="group" aria-label="Soundboard tools">
      {(["Cues", "Tracks", "Playlists"] as const).map((label) => <button type="button" key={label} disabled={props.busy} aria-pressed={tab === label} onClick={() => setTab(label)}>{label}</button>)}
      {props.mapEditor && <button type="button" disabled={props.busy} aria-pressed={tab === "Map"} onClick={() => setTab("Map")}>Map</button>}
    </div>
    {temporary && <p role="alert">Browser storage is unavailable. Changes will be lost when you close this panel.</p>}
    <div className="audio-library" hidden={tab !== "Tracks"}>{props.children}</div>
    {props.mapEditor && <div className="audio-library" hidden={tab !== "Map"}>
      <MapSoundEditor key={props.mapEditor.scene.id} {...props} editor={props.mapEditor} active={tab === "Map"} />
    </div>}
    <div className="audio-library" hidden={tab !== "Cues"} key={editing ? "cue-editor" : "cues"}>
      {editing ? <CueEditor controller={props} initial={editing} cancel={() => setEditing(undefined)}
        save={(cue) => { saveDesk({ ...desk, cues: storeRecord(desk.cues, cue) }); setEditing(undefined); }}
        remove={() => { saveDesk({ ...desk, cues: desk.cues.filter((cue) => cue.id !== editing.id) }); setEditing(undefined); }} /> : <>
        <div className="audio-row audio-tools">
          <button type="button" className="ghost-button small" disabled={atLimit} onClick={addCue}><Plus size={14} /> New cue</button>
          <label title="Also update the live scene’s weather when playing a starter cue"><input type="checkbox" checked={weather} onChange={(event) => setWeather(event.target.checked)} /> Match weather</label>
        </div>
        {desk.cues.length > 0 && <><h3>On this device</h3>{desk.cues.map((cue) => card(cue))}</>}
        <h3>Quick cues</h3>
        {starterCues.map((cue) => card(weather ? cue : { ...cue, weather: undefined }, true))}
        <small className="audio-help"><Play size={12} /> Replace the table mix · <Headphones size={13} /> Preview privately for 12s</small>
      </>}
    </div>
    <div className="audio-library" hidden={tab !== "Playlists"} key={ordering ? "playlist-editor" : "playlists"}>
      {ordering ? <PlaylistEditor initial={ordering} tracks={props.tracks} cancel={() => setOrdering(undefined)}
        save={(list) => { saveDesk({ ...desk, playlists: storeRecord(desk.playlists, list) }); setOrdering(undefined); }}
        remove={() => { saveDesk({ ...desk, playlists: desk.playlists.filter((list) => list.id !== ordering.id) }); setOrdering(undefined); }} /> : <>
        <button type="button" className="ghost-button small" disabled={props.busy || !files(props.tracks).length || desk.playlists.length >= maxPlaylists}
          onClick={() => setOrdering({ id: "", name: "", trackIds: [], next: 0 })}><Plus size={15} /> New playlist</button>
        <small>{files(props.tracks).length ? "Play next when the moment is right. Each step replaces only its own layer and the order repeats." : "Add files in Tracks to build a playlist."}</small>
        {desk.playlists.map((list) => {
          const current = props.tracks.find((track) => track.id === list.trackIds[list.next]);
          return <div key={list.id} className="audio-playlist">
            <div className="audio-row">
              <ListMusic size={17} /><strong>{list.name}</strong>
              <button type="button" className="icon-button" disabled={props.busy} aria-label={"Edit " + list.name} onClick={() => setOrdering(list)}><Pencil size={15} /></button>
            </div>
            <span>Next · {list.next + 1} of {list.trackIds.length}</span>
            {current ? <button className="primary-button small" type="button" disabled={props.busy}
              onClick={() => props.play(playTrackCommand(props.tracks, current), () => saveDesk({
                ...desk, playlists: storeRecord(desk.playlists, { ...list, next: (list.next + 1) % list.trackIds.length })
              }))}><Play size={14} /> Play next · {current.name}</button>
              : <p role="alert">The next track is missing. Edit this playlist to remove it.</p>}
          </div>;
        })}
      </>}
    </div>
  </>;
}
