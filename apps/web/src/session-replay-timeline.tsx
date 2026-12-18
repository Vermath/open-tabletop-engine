import { ChevronLeft, ChevronRight, Dice5, Feather, MessageSquare, Pause, Play, RotateCcw, Sparkles, Swords } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { watchTableVisibility } from "./page-visibility.js";
import { CAPTION_LIMIT, REPLAY_LIMIT, type ReplaySource } from "./session-replay.js";

interface ReplayEditing {
  picked: Set<string>;
  captions: Map<string, string>;
  toggle(key: string): void;
  changeText(key: string, text?: string): void;
}

interface Props {
  moments: ReplaySource[];
  cursor: string;
  jump(key: string): void;
  editing?: ReplayEditing;
}

const PAGE_SIZE = 40;
const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });
const date = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short" });

function MomentIcon({ kind, size = 16 }: Pick<ReplaySource, "kind"> & { size?: number }) {
  const Icon = kind === "Chat" ? MessageSquare : kind === "Natural 20" ? Sparkles :
    kind === "Combat" ? Swords : kind === "Note" ? Feather : Dice5;
  return <Icon size={size} aria-hidden="true" />;
}

export function ReplayTimeline({ moments, cursor, jump, editing }: Props) {
  const [playing, setPlaying] = useState(false);
  const selectedRow = useRef<HTMLLIElement>(null);
  const index = Math.max(0, moments.findIndex((moment) => moment.key === cursor));
  const active = moments[index];
  const next = moments[index + 1];
  const start = Math.floor(index / PAGE_SIZE) * PAGE_SIZE;
  const caption = (row: ReplaySource) => editing?.captions.get(row.key) ?? row.text;
  const text = active ? caption(active) : "";

  useEffect(() => {
    const list = selectedRow.current?.parentElement;
    const row = selectedRow.current;
    if (!row || !list) return;
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
    if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
    }
  }, [active?.key, start]);

  useEffect(() => {
    if (!playing) return;
    const pause = () => setPlaying(false);
    const timer = window.setTimeout(() => next ? jump(next.key) : pause(), Math.min(14_000, Math.max(3_500, text.length * 55)));
    const unwatch = watchTableVisibility((visible) => { if (!visible) pause(); });
    return () => {
      window.clearTimeout(timer);
      unwatch();
    };
  }, [playing, active?.key, next?.key, text, jump]);

  function go(position: number) {
    setPlaying(false);
    if (moments[position]) jump(moments[position]!.key);
  }

  if (!active) return <div className="replay-empty">
    <Sparkles size={28} aria-hidden="true" />
    <strong>No highlights in this view</strong>
    <p>Load more history, switch to a different window or add a moment in your own words.</p>
  </div>;

  const stamp = date.format(new Date(active.at));
  return <div className="replay-workspace">
    <section className="replay-stage" aria-label="Current moment">
      <div className="replay-card" data-kind={active.kind}>
        <div className="replay-kind">
          <MomentIcon kind={active.kind} size={21} />
          <strong>{active.kind}</strong>
          {active.private && <small>GM only</small>}
        </div>
        <time dateTime={active.at}>{stamp}</time>
        {editing ? <>
          <label>
            <span>Moment text</span>
            <textarea aria-label="Moment text" rows={4} value={text} maxLength={CAPTION_LIMIT}
              placeholder="What changed for the party?"
              onChange={(event) => editing.changeText(active.key, event.target.value.replace(/[\r\n]+/g, " "))} />
          </label>
          <div className="replay-flex">
            <small>{text.length} / {CAPTION_LIMIT}</small>
            {active.kind !== "Note" && editing.captions.has(active.key) && <button type="button" className="ghost-button"
              onClick={() => editing.changeText(active.key)}><RotateCcw size={14} aria-hidden="true" /> Reset text</button>}
          </div>
          {active.kind !== "Note" && <details key={active.key} className="replay-source">
            <summary>View original {active.kind === "Chat" ? "message" : active.kind === "Combat" ? "combat record" : "roll"}</summary>
            <p>{active.original}</p>
          </details>}
        </> : <p className="replay-quote" aria-live={playing ? "off" : "polite"}>{text}</p>}
      </div>
      <div className="replay-transport">
        <input type="range" aria-label="Replay position" min={1} max={moments.length} step={1} disabled={moments.length === 1}
          value={index + 1} aria-valuetext={index + 1 + " of " + moments.length + ", " + active.kind + ", " + stamp}
          onChange={(event) => go(Number(event.target.value) - 1)} />
        <div className="replay-flex">
          <button type="button" className="icon-button" aria-label="Previous moment" disabled={index === 0} onClick={() => go(index - 1)}>
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          {!editing && <button type="button" className="ghost-button" disabled={moments.length < 2}
            aria-label={playing ? "Pause replay" : "Play replay"} onClick={() => {
              if (!playing && !next) jump(moments[0]!.key);
              setPlaying(!playing);
            }}>
            {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
            {playing ? "Pause" : "Play"}
          </button>}
          <span>{index + 1} / {moments.length}</span>
          <button type="button" className="icon-button" aria-label="Next moment" disabled={!next} onClick={() => go(index + 1)}>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
    <section className="replay-timeline" aria-label="Timeline">
      <div className="replay-flex">
        <strong>{editing ? "Choose moments" : "Timeline"}</strong>
        {moments.length > PAGE_SIZE ? <div className="replay-flex">
          <button type="button" aria-label="Previous highlights page" className="icon-button" disabled={!start} onClick={() => go(start - PAGE_SIZE)}>
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <small>{start + 1}–{Math.min(start + PAGE_SIZE, moments.length)}</small>
          <button type="button" aria-label="Next highlights page" className="icon-button" disabled={start + PAGE_SIZE >= moments.length} onClick={() => go(start + PAGE_SIZE)}>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div> : <small>{moments.length} {moments.length === 1 ? "moment" : "moments"}</small>}
      </div>
      <ol start={start + 1}>
        {moments.slice(start, start + PAGE_SIZE).map((row, offset) => {
          const current = row.key === active.key;
          const included = editing?.picked.has(row.key);
          return <li key={row.key} data-current={current || undefined} data-included={included || undefined}
            ref={current ? selectedRow : undefined}>
            {editing && <label title={included ? "Remove from replay" : "Include in replay"}>
              <input type="checkbox" aria-label={"Include moment " + (start + offset + 1) + ", " + row.kind} checked={included}
                disabled={!included && editing.picked.size >= REPLAY_LIMIT} onChange={() => editing.toggle(row.key)} />
            </label>}
            <button type="button" onClick={() => go(start + offset)} aria-current={current ? "step" : undefined}>
              <small><MomentIcon kind={row.kind} size={14} /> {row.kind} <time dateTime={row.at}>{time.format(new Date(row.at))}</time></small>
              <span>{caption(row) || "Write a caption"}</span>
            </button>
          </li>;
        })}
      </ol>
    </section>
  </div>;
}
