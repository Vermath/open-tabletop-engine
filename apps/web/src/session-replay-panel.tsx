import { browserUuid } from "./browser-uuid.js";
import type { JournalEntry } from "@open-tabletop/core";
import { BookOpen, Download, Eye, Film, Lock, PenLine, Plus, Sparkles, Undo2, Users, X } from "lucide-react";
import { useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { JournalCreateOptions } from "./journal-panel.js";
import type { CampaignMemberInfo } from "./api.js";
import { discardReplayDrafts, saveReviewedReplay, useReplayDraft, type BlockedReplayDiscard } from "./session-replay-draft.js";
import { sessionRecapScope, type SessionRecapSnapshot } from "./session-recap.js";
import { partialRecapHistory } from "./session-recap-sources.js";
import {
  buildReplay, INTRO_LIMIT, parseReplay, REPLAY_LIMIT, replayReady,
  replaySources, selectedHighlights, type Replay, type ReplayAudience, type ReplayDraft, type ReplaySource,
} from "./session-replay.js";
import { downloadReplay } from "./session-replay-download.js";
import { ChatCorrections, type ChatCorrection } from "./chat-corrections.js";
import { correctReplayHistory, initialReplayHistory, loadReplayHistory, withReplayHistory, type ReplayHistory } from "./session-replay-history.js";
import { ReplayTimeline } from "./session-replay-timeline.js";
import { errorMessage, formatDateTime } from "./sheet-format.js";
import { serverTime } from "./table-tools-state.js";
import "./session-replay.css";

interface EditorProps {
  campaignId: string;
  seat?: CampaignMemberInfo;
  sessionId?: string;
  source: SessionRecapSnapshot;
  canReadPrivate: boolean;
  onCreate(options: JournalCreateOptions): Promise<void>;
  onClose(): void;
}

interface DialogProps {
  label: string;
  children: ReactNode;
  busy?: boolean;
  onClose(): void;
}

function ReplayDialog({ label, children, busy, onClose }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(<dialog ref={dialog} className="session-replay" aria-label={label} aria-modal="true"
    onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }} onKeyDown={(event) => event.stopPropagation()}>
    <header>
      <Film size={20} aria-hidden="true" /><h2>{label}</h2>
      <button type="button" className="icon-button" aria-label={"Close " + label.toLowerCase()} disabled={busy} onClick={onClose}><X size={18} /></button>
    </header>
    {children}
  </dialog>, document.body);
}

function ReplayReader({ replay, restricted }: { replay: Replay; restricted: boolean }) {
  const [cursor, setCursor] = useState("");
  const moments = replay.moments.map((item, index) => ({ ...item, key: String(index), original: item.text }));
  return <div className="replay-scroll">
    <div className="replay-opening">
      <small>{restricted ? "Private recap" : "Public recap"}</small>
      <h3>{replay.title}</h3>
      {replay.intro && <p>{replay.intro}</p>}
    </div>
    <ReplayTimeline moments={moments} cursor={cursor} jump={setCursor} />
  </div>;
}

function ReplayDownload({ replay, restricted }: { replay: Replay; restricted: boolean }) {
  return <button type="button" className="ghost-button" title="Save a standalone HTML file to read offline"
    onClick={() => downloadReplay(replay, restricted)}><Download size={15} aria-hidden="true" /> Download HTML</button>;
}

export function SessionReplayViewer({ journal, onClose }: { journal: JournalEntry; onClose(): void }) {
  const replay = parseReplay(journal.title, journal.body);
  const restricted = journal.visibility !== "public";
  return <ReplayDialog label="Session replay" onClose={onClose}>
    {replay ? <ReplayReader replay={replay} restricted={restricted} /> :
      <div className="replay-scroll">
        <p role="status">The timeline format has changed. You can still read the transcript here.</p>
        <p className="replay-verbatim">{journal.body}</p>
      </div>}
    <footer>
      {replay && <ReplayDownload replay={replay} restricted={restricted} />}
      <button type="button" className="ghost-button" onClick={onClose}>Back to journal</button>
    </footer>
  </ReplayDialog>;
}

function replayKey() {
  return "highlights:" + browserUuid();
}

export function SessionReplayEditor({ source, campaignId, sessionId, seat, canReadPrivate, onClose, onCreate }: EditorProps) {
  // Freeze the end of a live session while allowing edits/deletions to existing sources to reach the editor.
  const [scopes] = useState(() => {
    const now = source.tableTools ? new Date(serverTime(source.tableTools)) : new Date();
    return {
      public: sessionRecapScope(source, now, sessionId),
      gm_only: sessionRecapScope(source, now, sessionId, "gm_only"),
    };
  });
  const [mode, setMode] = useState<ReplayAudience>("public");
  const audience = canReadPrivate ? mode : "public";
  const restricted = audience === "gm_only";
  const editor = seat?.campaignId === campaignId && seat.permissions.includes("journal.create") ? seat : undefined;
  const shared = useReplayDraft(editor, scopes.public, "public");
  const privateCopy = useReplayDraft(canReadPrivate ? editor : undefined, scopes.gm_only, "gm_only");
  const copies = useRef({ public: shared, gm_only: privateCopy });
  useLayoutEffect(() => { copies.current = { public: shared, gm_only: privateCopy }; });
  const active = restricted ? privateCopy : shared;
  const { draft, scope } = active;
  const dirty = shared.edited || privateCopy.edited;
  const [earlier, setEarlier] = useState<ReplayHistory>();
  const history = useMemo(() => withReplayHistory(source, earlier ?? initialReplayHistory(source)), [source, earlier]);
  const more = !!(history.history?.collections.chat?.truncated || history.history?.collections.rolls?.truncated);
  const partial = partialRecapHistory(history, audience);
  const sources = useMemo(() => replaySources(history, scope, audience, draft.notes), [history, scope, audience, draft.notes]);
  const picked = selectedHighlights(draft, sources);
  const replay = buildReplay(draft, sources.filter((source) => picked.has(source.key)), partial);
  const ready = replayReady(replay);
  const [cursor, setCursor] = useState("");
  const [confirmClose, setConfirmClose] = useState<false | "ready" | "changed" | BlockedReplayDiscard>(false);
  const refusal = typeof confirmClose === "object" ? confirmClose : undefined;
  const [preview, setPreview] = useState<string>();
  const [recovery, setRecovery] = useState<{ saved: ReplayAudience; remaining: ReplayAudience }>();
  const showDeviceStatus = !refusal && confirmClose !== "changed" && (!recovery || (recovery.remaining !== audience && active.edited));
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const subscribe = useContext(ChatCorrections);
  const pending = useRef<{ controller: AbortController; changes: ChatCorrection[] } | null>(null);
  const requests = useRef(new Map<string, string>());
  const fingerprint = JSON.stringify({ audience, replay });
  const stale = preview && preview !== fingerprint;
  useLayoutEffect(() => {
    function cancelRead() {
      pending.current?.controller.abort();
      pending.current = null;
    }
    function resetHistory() {
      cancelRead();
      setEarlier(undefined);
      setLoading(false);
    }
    resetHistory();
    const stop = subscribe?.(change => {
      if (change.kind === "invalidate") return resetHistory();
      // A page already on its way can still contain the pre-edit version.
      pending.current?.changes.push(change);
      setEarlier(previous => previous && correctReplayHistory(previous, change));
    });
    return () => {
      stop?.();
      cancelRead();
    };
  }, [subscribe]);

  function requestClose(keep = false) {
    if (!dirty) return onClose();
    // Either copy may have been cleared in another tab during confirmation.
    if (!shared.canKeep() || !privateCopy.canKeep()) return setConfirmClose("changed");
    if (keep) return onClose();
    setConfirmClose("ready");
  }

  function discard() {
    if (busy) return;
    const result = discardReplayDrafts({ public: shared, gm_only: privateCopy });
    if (!result) return onClose();
    setPreview(undefined);
    setConfirmClose({ ...result, discarded: result.discarded ?? refusal?.discarded });
  }

  function update(patch: Partial<ReplayDraft>) {
    active.update({ ...draft, ...patch });
    if (recovery?.remaining === audience) setRecovery(undefined);
    setConfirmClose(false);
    setError("");
  }

  function switchAudience(next: ReplayAudience) {
    setMode(next);
    setCursor("");
    setConfirmClose(false);
  }

  function toggle(key: string) {
    const next = new Set(picked);
    if (picked.has(key)) next.delete(key);
    else if (picked.size < REPLAY_LIMIT) next.add(key);
    update({ picked: next, previousPicks: undefined });
  }

  function changeText(key: string, text?: string) {
    const captions = new Map(draft.captions);
    if (text === undefined) captions.delete(key);
    else captions.set(key, text);
    update({ captions });
  }

  function addNote() {
    const at = (sources.find((source) => source.key === cursor) ?? sources[0])?.at ?? scope.endsAt.toISOString();
    const note: ReplaySource = { key: replayKey(), at, kind: "Note", text: "", original: "" };
    update({ notes: [...draft.notes, note], picked: new Set([...picked, note.key]), previousPicks: undefined });
    setCursor(note.key);
  }

  async function loadEarlier() {
    if (pending.current) return;
    const controller = new AbortController();
    const changes: ChatCorrection[] = [];
    pending.current = { controller, changes };
    setError("");
    setLoading(true);
    try {
      const next = await loadReplayHistory(campaignId, earlier ?? initialReplayHistory(source), source, controller.signal);
      if (!controller.signal.aborted) setEarlier(changes.reduce(correctReplayHistory, next));
    } catch (failure) {
      if (!controller.signal.aborted) setError(errorMessage(failure));
    } finally {
      if (pending.current?.controller === controller) pending.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  async function save() {
    if (busy || !ready || preview !== fingerprint) return;
    const key = requests.current.get(fingerprint) ?? replayKey();
    requests.current.set(fingerprint, key);
    setBusy(true);
    setError("");
    try {
      const remaining = await saveReviewedReplay(replay, audience, key, onCreate, copies);
      if (!remaining) return onClose();
      // Leave private writing hidden until the GM chooses to open it.
      setPreview(undefined);
      setCursor("");
      setRecovery({ saved: audience, remaining });
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return <ReplayDialog label="Session highlights" busy={busy} onClose={() => requestClose()}>
    {preview ? <ReplayReader replay={replay} restricted={restricted} /> :
      <div className="replay-scroll">
        <div className="replay-intro">
          <div className="replay-scope">
            <strong>{scope.session ? "Session " + scope.session.number : "Campaign activity"}</strong>
            <small>{formatDateTime(scope.startsAt.toISOString())} – {formatDateTime(scope.endsAt.toISOString())}</small>
          </div>
          {canReadPrivate && <div className="replay-audience" role="group" aria-label="Recap audience">
            {(["public", "gm_only"] as const).map((option) => <button type="button" className="ghost-button" key={option}
              aria-pressed={audience === option} onClick={() => switchAudience(option)}>
              {option === "public" ? <><Users size={15} aria-hidden="true" /> For the table</> : <><Lock size={15} aria-hidden="true" /> GM only</>}
            </button>)}
          </div>}
        </div>
        <p>{restricted ? "Separate GM draft with private rolls and combat records. Whispers stay out."
          : "Public chat and rolls only. Whispers and GM edits stay out."}</p>
        {recovery && !confirmClose && <div className="replay-history">
          <span role="alert">{recovery.saved === "public" ? "Public recap saved." : "GM recap saved."}{" "}
            {recovery.remaining === recovery.saved ? "You have newer edits." :
              recovery.remaining === "gm_only" ? "Your GM draft may exist only in this tab." : "Your public draft may exist only in this tab."}
            {" "}Save or copy your work before closing.</span>
          {recovery.remaining !== audience && (recovery.remaining === "public" || canReadPrivate) &&
            <button type="button" className="ghost-button" onClick={() => switchAudience(recovery.remaining)}>
              {recovery.remaining === "gm_only" ? "Review GM draft" : "Review public draft"}
            </button>}
        </div>}
        {showDeviceStatus && active.status === "restored" && <small>Draft restored from this device.</small>}
        {showDeviceStatus && active.status === "saved" && <small>Draft saved on this device.</small>}
        {showDeviceStatus && (active.status === "failed" || active.status === "conflict") &&
          <p role="alert">This device couldn’t save your draft. Keep this editor open.</p>}
        {draft.picked && picked.size < draft.picked.size &&
          <p>Some selected moments changed or are outside the loaded history. Review your picks before saving.</p>}
        <div className="replay-fields">
          <label><span>Recap title</span><input maxLength={120} value={draft.title} onChange={(event) => update({ title: event.target.value })} /></label>
          <label><span>Opening note</span><textarea rows={2} value={draft.intro} maxLength={INTRO_LIMIT}
            placeholder="What should everyone remember?" onChange={(event) => update({ intro: event.target.value })} /></label>
        </div>
        {partial && <div className="replay-history">
          <span>Earlier {more ? "chat or rolls" : "combat events"} may be missing.</span>
          {more && <button type="button" className="ghost-button" disabled={loading} onClick={() => void loadEarlier()}>
            {loading ? "Loading history…" : "Load earlier history"}
          </button>}
        </div>}
        <div className="replay-tools">
          <button type="button" className="ghost-button" disabled={!sources.length}
            onClick={() => update({ picked: undefined, previousPicks: picked })}><Sparkles size={14} aria-hidden="true" /> Suggested</button>
          {sources.length <= REPLAY_LIMIT && <button type="button" className="ghost-button" disabled={!sources.length}
            onClick={() => update({ picked: new Set(sources.map((item) => item.key)), previousPicks: picked })}>Select all</button>}
          <button type="button" className="ghost-button" disabled={!picked.size}
            onClick={() => update({ picked: new Set(), previousPicks: picked })}>Clear</button>
          {draft.previousPicks && <button type="button" className="ghost-button" aria-label="Undo selection"
            onClick={() => update({ picked: draft.previousPicks, previousPicks: undefined })}><Undo2 size={14} aria-hidden="true" /> Undo</button>}
          <button type="button" className="ghost-button" disabled={picked.size >= REPLAY_LIMIT}
            title="Add your own moment at the current position" onClick={addNote}><Plus size={14} aria-hidden="true" /> Add moment</button>
        </div>
        <ReplayTimeline moments={sources} cursor={cursor} jump={setCursor} editing={{ picked, captions: draft.captions, toggle, changeText }} />
      </div>}
    {(error || stale) && <p className="replay-error" role="alert">
      {stale ? "Sources changed while you were reading. Return to the editor and review your picks." : error}
    </p>}
    {refusal ? <footer>
      <span role="alert">
        {refusal.discarded && (refusal.discarded === "public" ? "Public draft discarded. " : "GM draft discarded. ")}
        Couldn’t discard the {refusal.blocked === "public" ? "public" : "GM"} draft. Copy unsaved edits before closing.
      </span>
      <button type="button" className="ghost-button" onClick={() => setConfirmClose(false)}>Keep editing</button>
      <button type="button" className="ghost-button" onClick={onClose}>Close and lose unsaved edits</button>
      <button type="button" className="primary-button" onClick={discard}>Retry discard</button>
    </footer> : confirmClose ? <footer>
      {confirmClose === "ready" ? <span>Keep your drafts on this device?</span>
        : <span role="alert">A saved draft changed or could not be verified. Keep editing and copy your work before closing.</span>}
      <button type="button" className="ghost-button" onClick={() => setConfirmClose(false)}>Keep editing</button>
      {confirmClose === "ready" && <button type="button" className="primary-button" onClick={() => requestClose(true)}>Keep drafts and close</button>}
      <button type="button" className="ghost-button" onClick={discard}>Discard</button>
    </footer> : preview ? <footer>
      <button type="button" className="ghost-button" disabled={busy} onClick={() => { setPreview(undefined); setError(""); }}>
        <PenLine size={14} aria-hidden="true" /> Edit
      </button>
      {!stale && <ReplayDownload replay={replay} restricted={restricted} />}
      <button type="button" className="primary-button" disabled={busy || !!stale || !ready} onClick={() => void save()}>
        <BookOpen size={15} aria-hidden="true" /> {busy ? "Saving…" : restricted ? "Save GM recap" : "Save public recap"}
      </button>
    </footer> : <footer>
      <span role="status">{!draft.title.trim() ? "Add a title" : !ready && picked.size ? "Fill in each selected moment" :
        picked.size + " selected" + (picked.size >= REPLAY_LIMIT ? " · limit reached" : "")}</span>
      <button type="button" className="primary-button" disabled={!ready || loading} onClick={() => setPreview(fingerprint)}>
        <Eye size={16} aria-hidden="true" /> Preview recap
      </button>
    </footer>}
  </ReplayDialog>;
}
