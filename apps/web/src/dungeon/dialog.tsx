import { browserUuid } from "../browser-uuid.js";
import type { UniversalVttImportInput } from "@open-tabletop/core";
import { Castle, ChevronLeft, ChevronRight, Dices, Download, Flame, Moon, Waves, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ApiError, apiImportUniversalVtt, getSessionTransportEpoch } from "../api.js";
import { errorMessage } from "../sheet-format.js";
import { universalVttRecovery } from "../universal-vtt-import.js";
import { encodeDungeon, useDungeonArtwork } from "./artwork.js";
import type { DungeonTarget } from "./control.js";
import { dungeonRoomKey, rollSeed, usableSeed } from "./format.js";
import { localDungeon } from "./local.js";
import { planDungeon } from "./plan.js";
import { DungeonPreview } from "./preview.js";
import { themes, type Theme } from "./themes.js";
import "./dungeon.css";

const icons = { cistern: Waves, foundry: Flame, cloister: Moon };
interface Attempt { input: UniversalVttImportInput; key: string }
interface Props extends DungeonTarget { launcher: HTMLButtonElement | null; onClose(): void }

export default function DungeonDialog({ campaign, local, canWriteKey, disabled, launcher, onCreated, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const roomKey = useRef<HTMLElement>(null);
  const transfer = useRef<AbortController | undefined>(undefined);
  const submitted = useRef<Attempt | undefined>(undefined);
  const epoch = useRef(getSessionTransportEpoch());
  const [theme, setTheme] = useState<Theme>("cistern");
  const [seed, setSeed] = useState(rollSeed);
  const [typedSeed, setTypedSeed] = useState(seed);
  const [name, setName] = useState<string>();
  const [room, setRoom] = useState(1);
  const [includeKey, setIncludeKey] = useState(canWriteKey);
  const [reviewedAt, setReviewedAt] = useState(campaign.updatedAt);
  const [serverRevision, setServerRevision] = useState("");
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState<Attempt>();
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState("");
  const plan = useMemo(() => planDungeon(seed, theme), [seed, theme]);
  const { art, error: drawError } = useDungeonArtwork(plan);
  const selected = plan.rooms[room - 1] ?? plan.rooms[0]!;
  const latest = serverRevision > campaign.updatedAt ? serverRevision : campaign.updatedAt;
  const stale = !local && !pending && !retry && !applied && reviewedAt !== latest;
  const title = (name ?? plan.name).trim();
  const ready = !!art && typedSeed.trim() === seed;
  const canCreate = !disabled && !pending && !stale && !applied && ready && !!title;

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      transfer.current?.abort();
      element?.close();
      if (launcher?.isConnected) launcher.focus({ preventScroll: true });
    };
  }, [launcher]);

  useEffect(() => {
    if (seed === typedSeed.trim() || !usableSeed(typedSeed)) return;
    const timer = window.setTimeout(() => { setSeed(typedSeed.trim()); setRoom(1); setError(""); }, 300);
    return () => window.clearTimeout(timer);
  }, [typedSeed, seed]);

  function reroll() {
    const next = rollSeed();
    setSeed(next);
    setTypedSeed(next);
    setRoom(1);
    setError("");
  }

  function inspect(number: number) {
    setRoom(number);
    if (window.matchMedia("(max-width: 790px)").matches) {
      requestAnimationFrame(() => roomKey.current?.scrollIntoView({ block: "nearest" }));
    }
  }

  async function download() {
    if (!ready || !art) return;
    try {
      const file = new Blob([await encodeDungeon(art)], { type: "application/json" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = (title || plan.name).replace(/[^a-z0-9_-]+/gi, "-") + ".uvtt";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
    } catch (cause) { setError(errorMessage(cause)); }
  }

  async function create() {
    if (!canCreate || !art || transfer.current) return;
    setPending(true);
    setError("");
    const operation = new AbortController();
    transfer.current = operation;
    submitted.current = undefined;
    const current = () => !operation.signal.aborted && getSessionTransportEpoch() === epoch.current;
    let attempt = retry;
    try {
      attempt ??= {
        key: "dungeon:" + browserUuid(),
        input: {
          name: title, sourceFileName: "dungeon.uvtt", document: await encodeDungeon(art),
          expectedCampaignUpdatedAt: reviewedAt, options: { showGrid: false, visibilityMode: "dynamic" },
          ...(includeKey && canWriteKey ? { gmRoomKey: dungeonRoomKey(plan, art.cell) } : {}),
        },
      };
      if (!current()) return;
      if (local) {
        const { result, journal } = localDungeon(attempt.input, art.blob);
        onCreated(result, journal);
      } else {
        submitted.current = attempt;
        const result = await apiImportUniversalVtt(campaign.id, attempt.input, { idempotencyKey: attempt.key, signal: operation.signal });
        if (!current()) return;
        if (result.scene.campaignId !== campaign.id || result.asset.campaignId !== campaign.id) throw new Error("Refresh this campaign to confirm the new scene.");
        onCreated(result);
      }
      onClose();
    } catch (cause) {
      if (!current()) return;
      const failure = cause instanceof ApiError ? cause : undefined;
      const recovery = universalVttRecovery(campaign.id, failure?.status, failure?.body);
      setRetry(!local && recovery.action === "retry" ? attempt : undefined);
      if (recovery.action === "review") setServerRevision(recovery.updatedAt);
      else setError(errorMessage(cause));
      if (recovery.action === "applied") setApplied(true);
    } finally {
      if (transfer.current === operation) { transfer.current = undefined; submitted.current = undefined; setPending(false); }
    }
  }

  function stop() {
    transfer.current?.abort();
    transfer.current = undefined;
    setPending(false);
    // Aborting a request can race with a committed transaction. Retain the
    // exact input and key until a retry confirms its outcome.
    if (submitted.current) {
      setRetry(submitted.current);
      setError("Stopped before confirmation. Retry to check whether the scene was created.");
    }
  }

  return <dialog ref={dialog} className="dungeon-dialog" aria-label="Dungeon builder" aria-modal="true"
    onKeyDown={(event) => event.stopPropagation()} onCancel={(event) => { event.preventDefault(); if (!pending) onClose(); }}>
    <header>
      <Castle size={25} aria-hidden="true" />
      <div><h2>Dungeon builder</h2><p>Private preview · {campaign.name}</p></div>
      <button type="button" className="icon-button" aria-label="Close dungeon builder" disabled={pending} onClick={onClose}><X size={18} /></button>
    </header>
    <div className="dungeon-body">
      <DungeonPreview plan={plan} art={art} selected={selected} onSelect={inspect} error={drawError} />
      <aside className="dungeon-settings" aria-label="Dungeon settings">
        <fieldset disabled={pending || !!retry || applied}>
          <legend>Theme</legend>
          <div className="dungeon-themes">
            {(Object.keys(themes) as Theme[]).map((key) => {
              const Icon = icons[key];
              return <button key={key} className="ghost-button" type="button" data-theme-name={key}
                aria-pressed={theme === key} title={themes[key].motif} onClick={() => { setTheme(key); setError(""); }}>
                <Icon size={22} aria-hidden="true" /> {themes[key].title}
              </button>;
            })}
          </div>
          <div>
            <label htmlFor="dungeon-seed">Seed</label>
            <div className="dungeon-seed">
              <input id="dungeon-seed" aria-label="Dungeon seed" value={typedSeed} maxLength={48} spellCheck={false}
                placeholder="Enter a seed or reroll"
                aria-invalid={!usableSeed(typedSeed)} onChange={(e) => setTypedSeed(e.target.value)} />
              <button type="button" className="ghost-button" onClick={reroll}><Dices size={17} aria-hidden="true" /> Reroll</button>
            </div>
          </div>
          <label>Scene name
            <input aria-label="Dungeon scene name" value={name ?? plan.name} maxLength={160} onChange={(e) => setName(e.target.value)} />
          </label>
          {canWriteKey ? <label className="dungeon-check">
            <input type="checkbox" checked={includeKey} onChange={(e) => setIncludeKey(e.target.checked)} />
            Save a private room key with GM pins
          </label> : <p>Saving private notes requires journal and GM map pin permissions.</p>}
        </fieldset>
        <section ref={roomKey} className="dungeon-key" aria-label="Room key">
          <h3>Adventure hook</h3>
          <p>{plan.introduction.split("\n")[0]}</p>
          <div className="dungeon-navigator">
            <button type="button" className="icon-button" aria-label="Previous room" onClick={() => setRoom(room > 1 ? room - 1 : plan.rooms.length)}><ChevronLeft size={15} /></button>
            <select aria-label="Current room" value={selected.number} onChange={(event) => setRoom(Number(event.target.value))}>
              {plan.rooms.map(({ number, label }) => <option key={number} value={number}>{label}</option>)}
            </select>
            <button type="button" className="icon-button" aria-label="Next room" onClick={() => setRoom(room % plan.rooms.length + 1)}><ChevronRight size={15} /></button>
          </div>
          <p aria-live="polite">{selected.note}</p>
        </section>
      </aside>
    </div>
    <footer>
      <div aria-live="polite">
        {stale ? <p className="dungeon-warning">This campaign changed. Review the destination before creating a scene.</p>
          : error ? <p className="dungeon-warning">{error}</p>
          : <p>{local ? "Local to this tab. " : "Creates an inactive scene. "}The UVTT file excludes GM notes.</p>}
      </div>
      <div className="dungeon-actions">
        {pending ? <button type="button" className="ghost-button" onClick={stop}>Stop request</button>
          : stale ? <button type="button" className="ghost-button" onClick={() => { setReviewedAt(latest); setError(""); }}>Use latest revision</button>
          : <button type="button" className="ghost-button" disabled={!ready || pending} onClick={() => void download()}><Download size={15} aria-hidden="true" /> Download UVTT</button>}
        <button type="button" className="primary-button" disabled={!canCreate} onClick={() => void create()}>
          {pending ? "Creating…" : retry ? "Retry creation" : "Create dungeon"}
        </button>
      </div>
    </footer>
  </dialog>;
}
