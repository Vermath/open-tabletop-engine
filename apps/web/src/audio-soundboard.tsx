import type { AudioTrack, MapAsset, Scene } from "@open-tabletop/core";
import { tableSoundFromUrl, type AudioCueCommand } from "@open-tabletop/api-contracts/audio-cue";
import { AudioLines, ChevronDown, Grip, Hand, Music, Pause, Play, Plus, Square, Trash2, Upload, Volume2, VolumeX, X } from "lucide-react";
import { lazy, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { cueSound } from "./cue-sounds.js";
import type { SoundLayer } from "./interface-sounds.js";
import type { TableSignals } from "./table-signals.js";
import { audioCommand, kindNames, playTrackCommand } from "./audio-cues.js";
import { isLibrarySound, libraryTrack } from "./audio-library.js";
import { t } from "./i18n.js";
import { linkedSite } from "./audio-player.js";
import { describeMix, mapLayerUrl, useAudibleMap } from "./map-audio.js";
import { DeferredPanel } from "./deferred-panels.js";
import { clampFloatingPanel, useMovablePanel } from "./movable-panel.js";
import { RetryableActionNotice, useRetryableAction } from "./retryable-action.js";
import { devicePreferenceKeyForSeat, localDraftKeyForSeat } from "./table-seat.js";
import { createDeviceDraft, keepSavedDraft, useDraftEditor } from "./use-device-draft.js";
import { audioTrackNameFromFile, type Playback } from "./audio-workspace.js";
import { hasHeroVoices, heroVoice, heroVoices, voicePreview, type HeroVoice } from "./hero-voices.js";
import mira from "../../api/demo-art/mira.webp?url";
import valen from "../../api/demo-art/valen.webp?url";
import type { useSoundboard } from "./use-soundboard.js";
import "./audio-soundboard.css";

const CueDesk = lazy(() => import("./audio-cue-desk.js"));
type Soundboard = ReturnType<typeof useSoundboard>;
type Controls = Playback & Soundboard["controls"] & { assets?: MapAsset[] };
type Panel = Controls & {
  closing?: boolean;
  scenes: Scene[];
  canManage: boolean;
  canActivate: boolean;
  privateVoices?: boolean;
  effects: { enabled: boolean; volume: number };
  signals: TableSignals;
  onEnableEffects(): void;
  onTest(cue: "dice" | readonly SoundLayer[], test: true): AudioContext | undefined;
};

function initialSoundboardPanelSize() {
  return {
    width: Math.min(414, Math.max(280, window.innerWidth - 32)),
    height: Math.min(660, Math.max(320, window.innerHeight - 112))
  };
}

function initialSoundboardPanelPosition() {
  const { width } = initialSoundboardPanelSize();
  const inspectorAllowance = window.innerWidth >= 1180 ? 392 : 0;
  return {
    x: clampFloatingPanel(window.innerWidth - inspectorAllowance - width - 16, window.innerWidth - 48),
    y: clampFloatingPanel(96, window.innerHeight - 48)
  };
}

/** Local previews use the same player and settings as a real move or roll. */
function EffectCheck({ muted, masterVolume, effects, signals, onTest, onEnableEffects }: Panel) {
  const quiet = useSyncExternalStore(signals.observe, signals.state, signals.state).muted;
  const [message, setMessage] = useState("");
  const check = useRef<number | undefined>(undefined);
  const disabled = muted ? t("Unmute this device to hear effects.")
    : !masterVolume ? t("Raise the master volume to hear effects.")
    : !effects.enabled ? t("Interface sounds are off.")
    : !effects.volume ? t("Raise interface sound volume in your profile.") : "";

  useLayoutEffect(() => {
    setMessage("");
    return () => window.clearTimeout(check.current);
  }, [disabled, quiet]);

  function test(kind: "steps" | "dice") {
    window.clearTimeout(check.current);
    const audio = onTest(kind === "dice" ? kind : cueSound([{ kind, squares: 2 }]), true);
    const blocked = t("Audio didn’t start. Tap a test to retry.");
    if (!audio) { setMessage(blocked); return; }
    const time = audio.currentTime;
    setMessage(kind === "steps" ? t("Listen for two footsteps.") : t("Listen for a dice roll."));
    check.current = window.setTimeout(() => {
      setMessage(audio.state === "running" && audio.currentTime > time
        ? t("If you hear nothing, check media volume and Bluetooth output.") : blocked);
    }, 1600);
  }

  return <div className="audio-check">
    <div className="audio-row">
      {disabled
        ? !muted && masterVolume > 0 && !effects.enabled &&
          <button type="button" className="ghost-button small" onClick={onEnableEffects}>{t("Enable interface sounds")}</button>
        : <>
          <button type="button" className="ghost-button small" onClick={() => test("steps")} disabled={quiet}>{t("Test footsteps")}</button>
          <button type="button" className="ghost-button small" onClick={() => test("dice")}>{t("Test dice")}</button>
        </>}
    </div>
    <p role="status">{disabled || message || (quiet ? t("Movement is silent while table effects are hidden.") : t("Only you can hear these tests."))}</p>
  </div>;
}

function ListeningControls(props: Panel & { busy: boolean; stopAll(): void }) {
  const sites = [...new Set(props.tracks.map((track) => linkedSite(track.url)).filter(Boolean))];
  const playing = props.tracks.filter((track) => track.playing);
  const nearby = playing.some((track) => track.url === mapLayerUrl);
  const mix = useAudibleMap(props.seat, props.tracks, props.mapSounds !== false);
  const ongoing = playing.filter((track) => track.loop && track.kind !== "sfx").map((track) => track.name).join(" + ");
  const blocked = props.status === "blocked";
  const unavailable = props.status === "unavailable";
  const settingsNeeded = props.status === "files" || props.status === "linked";
  return <>
    <div className="audio-soundboard-master">
      <button className="icon-button" type="button" aria-label={props.muted ? t("Unmute") : t("Mute")} title={props.muted ? t("Unmute on this device") : t("Mute on this device")} onClick={props.onToggleMuted}>
        {props.muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
      </button>
      <input type="range" min={0} max={1} step={0.05} value={props.masterVolume} aria-label={t("Master volume")} onInput={(event) => props.onMasterVolumeChange(Number(event.currentTarget.value))} />
      <span>{props.muted ? t("Muted") : Math.round(props.masterVolume * 100) + "%"}</span>
      {props.canManage && !props.privateVoices && <button className="ghost-button small" type="button" disabled={props.busy || !playing.length}
        title={t("Stop all audio for everyone at the table")} onClick={props.stopAll}><Square size={13} /> {t("Stop all")}</button>}
    </div>
    <EffectCheck {...props} />
    <details className="audio-device" key={String(settingsNeeded)} open={settingsNeeded || undefined}>
      <summary><ChevronDown size={14} /> {t("Listening on this device")}{settingsNeeded ? t(" · files paused") : ""}</summary>
      <label><input type="checkbox" checked={props.files} onChange={(event) => props.onFiles(event.target.checked)} /> {t("Play audio files")}</label>
      <p>{t("Turn off files to save data. Interface effects switch to synthesized sounds.")}</p>
      {(nearby || props.mapSounds === false) && <label><input type="checkbox" checked={props.mapSounds !== false}
        onChange={(event) => props.onMapSounds(event.target.checked)} /> {t("Hear nearby map sounds")}</label>}
      {(sites.length > 0 || props.linked) && <>
        <label><input type="checkbox" checked={props.linked} onChange={(event) => props.onLinked(event.target.checked)} /> {t("Allow audio from linked sites")}</label>
        <p>{t("Linked sites receive your network address.")}{sites.length > 0 ? t(" Sources include {0}.", sites.join(", ")) : ""}</p>
      </>}
      <p>{t("Master volume and mute affect this device, including interface sounds.")}</p>
    </details>
    {props.sessionOnly && <p role="status">{t("Listening preferences are temporary because browser storage is unavailable.")}</p>}
    {(blocked || unavailable) && <div className="audio-warning" role="status">
      <span>{blocked ? t("Your browser paused playback.") : t("A sound could not load.")}</span>
      <button type="button" className="ghost-button small" onClick={() => props.resumeRef.current?.()}>{blocked ? t("Enable table audio") : t("Retry audio")}</button>
    </div>}
    {props.auditionName
      ? <div className="audio-preview" role="status">
        <span>{props.preview?.some(track => heroVoice(track.url)) ? t("Private preview") : t("Private preview · {0}", props.auditionName)}</span>
        <button type="button" className="ghost-button small" onClick={props.onEndAudition}>{t("End preview")}</button>
      </div>
      : <div className="audio-now" role="status" data-live={Boolean(playing.length)}>
        <AudioLines size={16} /><strong>{ongoing ? t("Live") : playing.length ? t("Last played") : t("Quiet")}</strong>
        <span>{ongoing || playing[0]?.name || t("No audio playing")}</span>
      </div>}
    {nearby && !props.auditionName && <p className="audio-nearby" role="status">{props.mapSounds === false ? t("Map sounds off on this device")
      : mix ? t("Nearby · {0}", describeMix(mix.layers)) : t("No sounds nearby")}</p>}
  </>;
}

type TrackDraft = Pick<AudioTrack, "name" | "kind">;
const emptyTrack: TrackDraft = { name: "", kind: "ambient" };

export function createTrackDraft(seat: Controls["deskSeat"]) {
  const key = seat?.permissions.includes("scene.update") ? localDraftKeyForSeat("audio-track", seat) : undefined;
  function valid(value: unknown): value is TrackDraft {
    const draft = value as Partial<TrackDraft> | null;
    return typeof draft?.name === "string" && draft.name.length <= 120 && !/\b(?:https?|file|blob|data):|^\s*\//i.test(draft.name) &&
      (draft.kind === "ambient" || draft.kind === "music" || draft.kind === "sfx") && Object.keys(draft).length === 2;
  }
  return createDeviceDraft(key, emptyTrack, valid, ({ name, kind }) => {
    if (!name && kind === "ambient") return undefined;
    return valid({ name, kind }) ? { name, kind } : keepSavedDraft;
  });
}

function TrackLibrary(props: Controls & { busy: boolean; run(label: string, task: () => Promise<void>): void; play(command: AudioCueCommand): void }) {
  // The enclosing cue desk remounts for each editable seat. Sources never enter a draft.
  const [editor] = useState(() => createTrackDraft(props.deskSeat));
  const [{ name, kind }, setDraft, device] = useDraftEditor(editor);
  const reviewed = editor.snapshot();
  const conflict = device.status === "conflict";
  const cleanup = reviewed.blockedRemoval?.action === "cleanup";
  const [refreshNeeded, setRefreshNeeded] = useState(false);
  const [url, setUrl] = useState("");
  const [deleting, setDeleting] = useState<string>();
  const tracks = props.tracks.filter((track) => !tableSoundFromUrl(track.url));
  const [libraryId, setLibraryId] = useState("");
  const existing = new Set(tracks.map((track) => track.url));
  const library = (props.assets ?? []).filter((asset) => isLibrarySound(asset) && !existing.has(asset.url))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const selected = library.find((asset) => asset.id === libraryId) ?? library[0];

  async function addFromLibrary() {
    if (!selected || props.busy || refreshNeeded) return;
    const saved = await props.onCreateTrack(libraryTrack(selected, kind));
    if (saved) setRefreshNeeded(saved === "refresh-needed");
  }

  function clearDraft() {
    if (cleanup) device.reset(emptyTrack);
    else if (device.discard(emptyTrack)) setUrl("");
  }

  const submit = async (file?: File) => {
    if (props.busy || (!file && (!name.trim() || !url.trim())) || !editor.review(reviewed)) return;
    const options = { kind, loop: kind !== "sfx" };
    function accepted() {
      if (editor.snapshot() !== reviewed) return;
      // Keep the kind handy for a batch of uploads, only until the panel closes.
      device.reset(file ? { name: "", kind } : emptyTrack);
      setUrl(current => current === url ? "" : current);
    }
    const saved = file
      ? await props.onUploadTrack(file, { ...options, name: name.trim() || audioTrackNameFromFile(file) }, accepted)
      : await props.onCreateTrack({ ...options, name: name.trim(), url: url.trim() }, accepted);
    if (saved) setRefreshNeeded(saved === "refresh-needed");
  };

  return <div className="audio-track-library">
    <ul className="audio-soundboard-list" aria-label="Your tracks">
      {!tracks.length && <li className="audio-soundboard-empty">Upload a soundtrack, ambience or effect to use it in cues and playlists.</li>}
      {tracks.map((track) => {
        const effect = track.kind === "sfx";
        const stop = !effect && track.playing;
        const toggle = () => effect
          ? props.play(playTrackCommand(props.tracks, track))
          : props.run(stop ? "Stop track" : "Play track", () => props.onToggleTrack(track));
        return <li key={track.id} className={!stop ? "audio-track" : "audio-track playing"}>
          <button className="icon-button" type="button" disabled={props.busy} aria-label={(stop ? "Stop " : "Play ") + track.name} onClick={toggle}>
            {stop ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <span className="audio-track-name" title={track.name}>{track.name}</span>
          {deleting === track.id ? <>
            <button type="button" className="ghost-button small" onClick={() => setDeleting(undefined)}>Cancel</button>
            <button type="button" className="ghost-button small" disabled={props.busy} onClick={() => props.run("Remove track", () => props.onDeleteTrack(track))}>Remove</button>
          </> : <>
            <span className="audio-track-kind">{kindNames[track.kind]}</span>
            <button className="icon-button" type="button" aria-label={"Delete " + track.name} title="Delete" onClick={() => setDeleting(track.id)}><Trash2 size={15} /></button>
          </>}
        </li>;
      })}
    </ul>
    {selected && <div className="audio-soundboard-add-row audio-from-library">
      <select aria-label={t("Library sound")} disabled={props.busy || refreshNeeded} value={selected.id} onChange={(event) => setLibraryId(event.target.value)}>
        {library.map((sound) => <option key={sound.id} value={sound.id}>{sound.name}</option>)}
      </select>
      <button type="button" className="ghost-button small" disabled={props.busy || refreshNeeded}
        onClick={() => props.run(t("Add from library"), addFromLibrary)}><Plus size={14} /> {t("Add from library")}</button>
    </div>}
    <form className="audio-soundboard-add" onSubmit={(event) => { event.preventDefault(); props.run("Add audio track", submit); }}>
      <div className="audio-soundboard-add-row">
        <input value={name} disabled={props.busy} maxLength={120} placeholder="Track name" aria-label="Track name" onChange={(event) => setDraft({ name: event.target.value, kind })} />
        <select value={kind} disabled={props.busy} aria-label="Track kind" onChange={(event) => setDraft({ name, kind: event.target.value as AudioTrack["kind"] })}>
          <option value="ambient">Ambience</option><option value="music">Music</option><option value="sfx">Effect</option>
        </select>
      </div>
      {refreshNeeded && <small role="alert">Track added. Reload the table to refresh the list before adding another.</small>}
      {conflict ? <small role="alert">{cleanup ? "Track added. Another draft is on this device." : "The draft changed elsewhere. Copy your edits."} Reopen Soundboard to review the device copy.</small>
        : device.status === "saved" || device.status === "restored"
          ? <small role="status">{device.restored ? "Name and kind restored. Choose a file or enter a link." : "Only the name and kind are saved on this device."}</small>
          : device.notice}
      {!conflict && (name || url || device.status !== "idle") && <button className="ghost-button small" type="button" disabled={props.busy} onClick={clearDraft}>
        {cleanup ? "Retry clearing draft" : "Clear track draft"}
      </button>}
      <label className="audio-upload-control">
        <span><Upload size={14} /> Upload audio</span>
        <input type="file" accept="audio/*" aria-label="Upload audio file" disabled={props.busy || conflict} onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) props.run("Upload " + file.name, () => submit(file));
        }} />
      </label>
      <small>Listeners can see the name and source of a playing track.</small>
      <details className="audio-links">
        <summary>Link an audio file</summary>
        <p>Each device must allow linked sites before playing external audio. Use links without private tokens.</p>
        <div><input value={url} autoComplete="off" disabled={props.busy} placeholder="https://… or /audio/…" aria-label="Track URL" onChange={(event) => setUrl(event.target.value)} />
          <button className="primary-button" type="submit" disabled={props.busy || conflict || !name.trim() || !url.trim()}><Plus size={15} /> Add</button>
        </div>
      </details>
    </form>
  </div>;
}

function HeroVoices(props: Panel & { busy: boolean; run(label: string, task: () => Promise<void>): void; play(command: AudioCueCommand): void }) {
  const [voice, setVoice] = useState<HeroVoice>(heroVoices[0]);
  const [refreshNeeded, setRefreshNeeded] = useState(false);
  const selected = props.tracks.find(track => track.url === voice.url && track.kind === "sfx");
  const quiet = props.muted || !props.masterVolume || !props.files;
  function preview() {
    const track = voicePreview(voice);
    props.onAudition(track.name, playTrackCommand([], track).layers, [track]);
  }
  async function add() {
    const { name, kind, loop, url } = voicePreview(voice);
    const saved = await props.onCreateTrack({ name, kind, loop, url });
    if (saved) setRefreshNeeded(saved === "refresh-needed");
  }
  const body = <div className="audio-hero-picker">
    <div className="audio-hero-speakers">
      {[heroVoices[0], heroVoices[4]].map(first =>
        <button type="button" key={first.id} aria-pressed={voice.speaker === first.speaker} onClick={() => setVoice(first)}>
          <img alt="" src={first === heroVoices[0] ? valen : mira} loading="lazy" /> {first.speaker}
        </button>)}
    </div>
    <div className="audio-hero-lines" lang="en">
      {heroVoices.filter(line => line.speaker === voice.speaker).map(line =>
        <button key={line.id} aria-pressed={line === voice} type="button" onClick={() => setVoice(line)}>{line.text}</button>)}
    </div>
    <small>{quiet ? !props.files ? t("Enable audio files to listen on this device.") : t("Audio muted on this device")
      : props.privateVoices ? t("AI voices in English · Only you can hear them.") : t("AI voices in English · Adding a line saves it without playing it.")}</small>
    <div className="audio-row">
      <button type="button" className="ghost-button small" disabled={quiet || props.busy} onClick={preview}>
        <Volume2 size={14} /> {props.privateVoices ? t("Play voice") : t("Preview privately")}
      </button>
      {!props.privateVoices && (selected
        ? <button type="button" className="primary-button small" disabled={props.busy} onClick={() => props.play(playTrackCommand(props.tracks, selected))}>
          <Play size={14} /> {t("Play for table")}
        </button>
        : <button type="button" className="ghost-button small" disabled={props.busy || refreshNeeded} onClick={() => props.run(t("Add to tracks"), add)}>
          <Plus size={14} /> {t("Add to tracks")}
        </button>)}
    </div>
    {refreshNeeded && <small role="alert">{t("Track added. Reload the table to refresh the list before adding another.")}</small>}
  </div>;
  if (props.privateVoices) return <div className="audio-heroes">{body}</div>;
  return <details className="audio-heroes">
    <summary><ChevronDown size={14} /> {t("Hero voices")} <small>{t("The Ember Vault")}</small></summary>
    {body}
  </details>;
}

export function AudioSoundboard(props: Panel) {
  const title = props.privateVoices ? t("Hero voices") : props.canManage ? t("Soundboard") : t("Table audio");
  const action = useRetryableAction(props.keyScope);
  const busy = action.operation?.kind === "pending";
  const panel = useMovablePanel(initialSoundboardPanelPosition, initialSoundboardPanelSize, { minWidth: 320, minHeight: 330 });
  const closeButton = useRef<HTMLButtonElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    // This panel loads on demand. Leave focus alone if the user moved on.
    const active = document.activeElement;
    if (props.closing || active === closeButton.current) return;
    launcher.current = active instanceof HTMLButtonElement && active.matches(".rail-utility") &&
      active.getAttribute("aria-label") === title ? active : null;
    if (launcher.current) closeButton.current?.focus({ preventScroll: true });
  }, [props.closing, title]);

  function close() {
    launcher.current?.focus({ preventScroll: true });
    props.onClose();
  }

  function play(command: AudioCueCommand, after?: () => void) {
    if (!props.canManage || busy) return;
    props.onEndAudition();
    void action.runAction(command.scene?.phaseId ? "Apply phase" : command.layers.length ? "Play cue" : "Stop audio", async () => {
      if (await props.onCue(command)) after?.();
    });
  }
  return (
    <aside className="audio-soundboard movable-panel audio-desk" data-interface-exit={props.closing || undefined}
      data-listener={!props.canManage || props.privateVoices || undefined} inert={props.closing} aria-label={title} style={panel.style} {...panel.panelProps}>
      <header className="audio-soundboard-header floating-panel-header" title={t("Drag panel")} {...panel.dragHandleProps}>
        <Hand className="floating-panel-drag-icon" size={14} aria-hidden="true" />
        <div className="section-title"><Music size={16} /> {title}</div>
        <button ref={closeButton} className="icon-button" type="button" aria-label={t("Close {0}", title.toLowerCase())} title={t("Close")} onClick={close}><X size={16} /></button>
      </header>
      {!panel.collapsed && <div ref={props.setCaptionTarget} className="audio-caption-slot" />}
      <div className="audio-desk-body">
        <div className="audio-listening">
          <ListeningControls {...props} busy={busy} stopAll={() => play(audioCommand(props.tracks, { mode: "mix", layers: [] }))} />
          <RetryableActionNotice operation={action.operation} onDismiss={action.clearAction} />
          {(props.privateVoices || props.canManage && hasHeroVoices(props.mapEditor?.scene)) &&
            <HeroVoices {...props} busy={busy} run={action.runAction} play={play} />}
        </div>
        {props.canManage && !props.privateVoices && <div className="audio-desk-tools"><DeferredPanel label="sound cues">
          <CueDesk key={devicePreferenceKeyForSeat("soundboard", props.deskSeat)} deviceSeat={props.deskSeat}
            tracks={props.tracks} scenes={props.scenes} canActivate={props.canActivate} storageKey={props.keyScope + ":desk"}
            mapEditor={props.mapEditor} run={action.runAction} endPreview={props.onEndAudition} toggle={props.onToggleTrack}
            quiet={props.muted || props.masterVolume === 0} busy={busy} play={play}
            preview={(name, layers) => props.onAudition(name, layers, props.tracks)}>
            <TrackLibrary {...props} busy={busy} run={action.runAction} play={play} />
          </CueDesk>
        </DeferredPanel></div>}
      </div>
      {props.canManage && !props.privateVoices && <button className="floating-panel-resize-handle" type="button" aria-label="Resize soundboard panel" title="Resize panel" {...panel.resizeHandleProps}>
        <Grip size={13} aria-hidden="true" />
      </button>}
    </aside>
  );
}
