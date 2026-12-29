import { PhaseDesk } from "./phase-desk.js";
import { t } from "./i18n.js";
import { browserUuid } from "./browser-uuid.js";
import { tableSoundFromUrl, tableSounds, tableSoundUrl, type AudioCueCommand, type AudioCueLayer } from "@open-tabletop/api-contracts/audio-cue";
import { sceneWeatherKinds, type AudioTrack, type Scene, type SceneWeather } from "@open-tabletop/core";
import { MapSoundEditor, type SoundEditor } from "./map-sound-editor.js";
import { ArrowDown, ArrowLeft, ArrowUp, Castle, CloudLightning, Flame, Headphones, ListMusic, Pencil, Play, Plus, Snowflake, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { cueInput, playlistInput, saveAudioDesk, useAudioEdit, type AudioEdit, type LibraryChange } from "./audio-edit-draft.js";
import { useDevicePreference } from "./device-preference.js";
import { devicePreferenceKeyForSeat, localDraftKeyForSeat } from "./table-seat.js";
import {
  allSounds, audioCommand, audioKinds, cueDetails, cueFromPlayback, isCue, isPlaylist, kindNames, maxLocalCues,
  maxPlaylists, maxSteps, playTrackCommand, previewCue, readAudioDesk, starterCues, type AudioDesk, type Playlist, type TableCue,
} from "./audio-cues.js";

interface Props {
  deviceSeat?: CampaignMemberInfo;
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

function CueActions({ controller, cue, inEditor, edit }: { controller: Props; cue: TableCue; inEditor?: boolean; edit?(): void }) {
  const { tracks, scenes, canActivate, busy, quiet, play, preview } = controller;
  const { parts, layers, destination, scene, issue } = cueDetails(cue, tracks, scenes);
  const map = layers.some((layer) => "sound" in layer && layer.sound === "map");
  const audition = () => previewCue(preview, name, layers, scenes.find((row) => row.id === scene?.sceneId));
  const warning = destination && !canActivate ? "Scene activation is unavailable." : issue;
  const Icon = Object.hasOwn(cueIcons, cue.id) ? cueIcons[cue.id as keyof typeof cueIcons] : Sparkles;
  const name = cue.name.trim() || "Untitled cue";
  return <div className="audio-cue" data-mood={cue.id}>
    <div className="audio-row">
      <button className="audio-cue-go" type="button" disabled={busy || Boolean(warning)} aria-label={"Play cue " + name}
        title="Play for everyone at the table" onClick={() => play(audioCommand(tracks, { mode: "mix", layers, scene }))}>
        <span className="audio-cue-art"><Icon size={19} /><Play size={11} /></span>
        <span><strong>{inEditor ? "Play for table" : name}</strong><small>{parts.length ? parts.join(" · ") : "Stop all audio"}</small>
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

function CueEditor({ controller, editor, cue, tracksForCue, save, remove }: {
  controller: Props; editor: AudioEdit<TableCue>; cue: TableCue; tracksForCue: AudioTrack[]; save(value: TableCue): void; remove(): void;
}) {
  const { update: setCue } = editor;
  const { scenes, tracks, canActivate } = controller;
  const active = scenes.find((scene) => scene.active);
  const next = { ...cue, id: editor.changed ? "draft" : cue.id || "draft", name: cue.name.trim() };
  const ready = isCue(next) && !cueDetails(cue, tracks, scenes).issue;
  return <div className="audio-editor">
    <div className="audio-row">
      <button type="button" className="icon-button" aria-label="Back to cues" title="Browse cues and keep this draft" onClick={editor.back}><ArrowLeft size={16} /></button>
      <input aria-label="Cue name" placeholder="Private cue name" maxLength={60} value={cue.name} onChange={(event) => setCue({ ...cue, name: event.target.value })} />
    </div>
    {audioKinds.map((kind) => {
      const source = cue.mix[kind];
      const sounds = allSounds.filter((id) => tableSounds[id].kind === kind && (id !== "map" || controller.mapEditor));
      const choices = tracksForCue.filter((item) => item.kind === kind);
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
    <EditNotice editor={editor} />
    <div className="audio-row">
      <button type="button" className="primary-button small" disabled={!ready || editor.full} onClick={() => save(next)}>
        {editor.changed ? "Save cue as copy" : "Save cue"}
      </button>
      {editor.discard && <button type="button" className="ghost-button small" onClick={editor.discard}>Discard draft</button>}
      {cue.id && !editor.changed && <RemoveLocal kind="cue" remove={remove} />}
    </div>
    <small>Playing a cue replaces the table mix and applies any scene or weather changes.</small>
    <CueActions controller={controller} cue={cue} inEditor />
  </div>;
}

function EditNotice({ editor }: { editor: Pick<AudioEdit<TableCue>, "changed" | "notice" | "full"> }) {
  return <>
    {editor.full ? <small role="alert">This library is full. Remove a saved entry before adding another.</small> :
      editor.changed && <small role="alert">The original changed on this device. Save a copy to keep your edits.</small>}
    {editor.notice}
  </>;
}

function ResumeDraft({ kind, editor }: { kind: "cue" | "playlist"; editor: Pick<AudioEdit<TableCue>, "notice" | "resume"> }) {
  return <div className="audio-row">
    <button type="button" className="primary-button small" onClick={editor.resume}>Resume {kind} draft</button>
    {editor.notice}
  </div>;
}

function CleanupNotice({ kind, cleanup }: { kind: "Cue" | "Playlist"; cleanup: AudioEdit<TableCue>["cleanup"] }) {
  if (!cleanup) return null;
  return <div className="audio-row">
    <small role="alert">{kind} {cleanup.change}. {cleanup.retry
      ? "Could not clear the draft on this device."
      : "The draft changed elsewhere. Reopen the soundboard to review it."}</small>
    {cleanup.retry && <button type="button" className="ghost-button small" onClick={cleanup.retry}>Retry clearing draft</button>}
  </div>;
}

function PlaylistEditor({ editor, list, choices, save, remove }: {
  editor: AudioEdit<Playlist>; list: Playlist; choices: AudioTrack[]; save(value: Playlist): void; remove(): void;
}) {
  const { update: setList } = editor;
  const [adding, setAdding] = useState("");
  const { trackIds } = list;
  const multiple = trackIds.length > 1;
  const lookup = useMemo(() => {
    if (!multiple) return (id: string) => choices.find((track) => track.id === id);
    const first = new Map<string, AudioTrack>();
    for (const track of choices) {
      const id = track.id;
      if (!first.has(id)) first.set(id, track);
    }
    return (id: string) => first.get(id);
  }, [choices, multiple]);
  const steps = useMemo(() => trackIds.map(lookup), [trackIds, lookup]);
  function change(ids: string[]) { setList({ ...list, trackIds: ids, next: 0 }); }
  function move(index: number, step: number) {
    const ids = trackIds.slice();
    ids[index] = trackIds[index + step]!;
    ids[index + step] = trackIds[index]!;
    change(ids);
  }
  const available = steps.every(Boolean);
  const next = { ...list, id: editor.changed ? "draft" : list.id || "draft", name: list.name.trim() };
  return <div className="audio-editor">
    <div className="audio-row">
      <button type="button" className="icon-button" aria-label="Back to playlists" title="Browse playlists and keep this draft" onClick={editor.back}><ArrowLeft size={16} /></button>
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
      {steps.map((track, index) => {
        const name = track?.name ?? "Missing track";
        return <li className="audio-row" key={index}>
          <span>{index + 1}. {name}</span>
          <button type="button" className="icon-button" aria-label={"Move " + name + " up"} disabled={!index} onClick={() => move(index, -1)}><ArrowUp size={15} /></button>
          <button type="button" className="icon-button" aria-label={"Move " + name + " down"} disabled={index === trackIds.length - 1} onClick={() => move(index, 1)}><ArrowDown size={15} /></button>
          <button type="button" className="icon-button" aria-label={"Remove " + name} onClick={() => change(trackIds.filter((_, i) => index !== i))}><X size={15} /></button>
        </li>;
      })}
    </ol>
    <EditNotice editor={editor} />
    <div className="audio-row">
      <button type="button" className="primary-button small" disabled={!available || !isPlaylist(next) || editor.full} onClick={() => save(next)}>
        {editor.changed ? "Save playlist as copy" : "Save playlist"}
      </button>
      {editor.discard && <button type="button" className="ghost-button small" onClick={editor.discard}>Discard draft</button>}
      {list.id && !editor.changed && <RemoveLocal kind="playlist" remove={remove} />}
    </div>
    <small>Changing the order puts the first track up next.</small>
  </div>;
}

function storeRecord<T extends { id: string }>(records: T[], entry: T): T[] {
  return entry.id === "draft" ? [{ ...entry, id: browserUuid() }, ...records]
    : records.map((value) => value.id === entry.id ? entry : value);
}

const tabs = ["Cues", "Tracks", "Playlists", "Map"] as const;
const isTab = (value: unknown): value is typeof tabs[number] => tabs.some((tab) => tab === value);

export default function AudioCueDesk(props: Props) {
  const fileTracks = useMemo(() => files(props.tracks), [props.tracks]);
  const [selection, setTab] = useDevicePreference(devicePreferenceKeyForSeat("soundboard", props.deviceSeat), "Cues", isTab);
  const tab = selection === "Map" && !props.mapEditor ? "Cues" : selection;
  const [savedDesk, setSavedDesk] = useState<AudioDesk>(() => readAudioDesk(props.storageKey));
  const [temporary, setTemporary] = useState<AudioDesk>();
  const desk = temporary ?? savedDesk;
  const [weather, setWeather] = useState(false);
  const cueEditor = useAudioEdit(localDraftKeyForSeat("audio-cue", props.deviceSeat), cueInput, desk.cues, maxLocalCues);
  const playlistEditor = useAudioEdit(localDraftKeyForSeat("audio-playlist", props.deviceSeat), playlistInput, desk.playlists, maxPlaylists);
  const { value: editing, begin: setEditing } = cueEditor;
  const { value: ordering, begin: setOrdering } = playlistEditor;
  const [warning, setWarning] = useState("");
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key !== props.storageKey && event.key !== null) return;
      if (temporary && event.newValue !== null) return;
      setTemporary(undefined);
      setSavedDesk(readAudioDesk(props.storageKey));
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [props.storageKey, temporary]);

  const saveDesk = (next: AudioDesk, editor?: Pick<AudioEdit<TableCue>, "draftKey" | "finish">, change: LibraryChange = "saved") => {
    const result = saveAudioDesk(props.storageKey, savedDesk, next, editor?.draftKey);
    if (result.status === "temporary") setTemporary(next);
    else if (result.status === "saved" || !temporary) {
      setTemporary(undefined);
      setSavedDesk(result.desk);
    }
    setWarning(result.status === "conflict" ? "The library changed in another tab. Check your changes before saving again." :
      result.status === "failed" ? "Could not save the library. Your draft is still here. Free some space and save again." : "");
    if (result.status === "saved" || result.status === "temporary") editor?.finish(change);
  };
  const addCue = () => setEditing(cueFromPlayback(props.tracks));
  const atLimit = desk.cues.length >= maxLocalCues;

  function card(cue: TableCue, starter = false) {
    return <CueActions key={cue.id} controller={props} cue={cue} edit={cueEditor.resume || (starter && atLimit) ? undefined : () => {
      setEditing(starter ? { ...cue, id: "" } : cue);
    }} />;
  }

  return <>
    <div className="audio-tabs" role="group" aria-label={t("Soundboard tools")}>
      {(["Cues", "Tracks", "Playlists"] as const).map((label) => <button type="button" key={label} disabled={props.busy} aria-pressed={tab === label} onClick={() => setTab(label)}>{t(label)}</button>)}
      {props.mapEditor && <button type="button" disabled={props.busy} aria-pressed={tab === "Map"} onClick={() => setTab("Map")}>{t("Map")}</button>}
    </div>
    {warning && <p role="alert">{warning}</p>}
    {temporary && <p role="alert">Browser storage is unavailable. Changes will be lost when you close this panel.</p>}
    <div className="audio-library" hidden={tab !== "Tracks"}>{props.children}</div>
    {props.mapEditor && <div className="audio-library" hidden={tab !== "Map"}>
      <MapSoundEditor key={props.mapEditor.scene.id} {...props} cues={desk.cues} editor={props.mapEditor} active={tab === "Map"} />
    </div>}
    <div className="audio-library" hidden={tab !== "Cues"} key={editing ? "cue-editor" : "cues"}>
      {!editing && props.mapEditor?.savePhases && <PhaseDesk key={props.mapEditor.scene.id} {...props}
        scene={props.mapEditor.scene} save={props.mapEditor.savePhases} />}
      <CleanupNotice kind="Cue" cleanup={cueEditor.cleanup} />
      {editing ? <CueEditor controller={props} editor={cueEditor} cue={editing} tracksForCue={fileTracks}
        save={(cue) => saveDesk({ ...desk, cues: storeRecord(desk.cues, cue) }, cueEditor)}
        remove={() => saveDesk({ ...desk, cues: desk.cues.filter((cue) => cue.id !== editing.id) }, cueEditor, "removed")} /> : <>
        <div className="audio-row audio-tools">
          {cueEditor.resume ? <ResumeDraft kind="cue" editor={cueEditor} /> :
            <button type="button" className="ghost-button small" disabled={atLimit} onClick={addCue}><Plus size={14} /> {t("New cue")}</button>}
          <label title={t("Also update the live scene’s weather when playing a starter cue")}><input type="checkbox" checked={weather} onChange={(event) => setWeather(event.target.checked)} /> {t("Match weather")}</label>
        </div>
        {desk.cues.length > 0 && <><h3>{t("On this device")}</h3>{desk.cues.map((cue) => card(cue))}</>}
        <h3>{t("Quick cues")}</h3>
        {starterCues.map((cue) => card(weather ? cue : { ...cue, weather: undefined }, true))}
        <small className="audio-help"><Play size={12} /> {t("Replace the table mix")} · <Headphones size={13} /> {t("Preview privately for 12s")}</small>
      </>}
    </div>
    <div className="audio-library" hidden={tab !== "Playlists"} key={ordering ? "playlist-editor" : "playlists"}>
      <CleanupNotice kind="Playlist" cleanup={playlistEditor.cleanup} />
      {ordering ? <PlaylistEditor editor={playlistEditor} list={ordering} choices={fileTracks}
        save={(list) => saveDesk({ ...desk, playlists: storeRecord(desk.playlists, list) }, playlistEditor)}
        remove={() => saveDesk({ ...desk, playlists: desk.playlists.filter((list) => list.id !== ordering.id) }, playlistEditor, "removed")} /> : <>
        {playlistEditor.resume ? <ResumeDraft kind="playlist" editor={playlistEditor} /> :
          <button type="button" className="ghost-button small" disabled={props.busy || !fileTracks.length || desk.playlists.length >= maxPlaylists}
            onClick={() => setOrdering({ id: "", name: "", trackIds: [], next: 0 })}><Plus size={15} /> New playlist</button>}
        <small>{fileTracks.length ? "Play next when the moment is right. Each step replaces only its own layer and the order repeats." : "Add files in Tracks to build a playlist."}</small>
        {desk.playlists.map((list) => {
          const current = props.tracks.find((track) => track.id === list.trackIds[list.next]);
          return <div key={list.id} className="audio-playlist">
            <div className="audio-row">
              <ListMusic size={17} /><strong>{list.name}</strong>
              {!playlistEditor.resume && <button type="button" className="icon-button" disabled={props.busy}
                aria-label={"Edit " + list.name} onClick={() => setOrdering(list)}><Pencil size={15} /></button>}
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
