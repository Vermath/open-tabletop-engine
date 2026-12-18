import type { TableTools } from "@open-tabletop/api-contracts";
import { ArrowUpRight, BookOpen, Bookmark, CalendarDays, Check, CircleCheck, Dices, MapPin, MessageSquare, Swords, Vote, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { pendingChecks, pendingHandouts, type CatchUpItem } from "./table-catch-up.js";
import type { TableCatchUp } from "./use-table-catch-up.js";
import "./table-catch-up.css";

const activityIcons = { journal: BookOpen, chat: MessageSquare, roll: Dices };
const date = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function Jump({ icon: Icon, label, text, at, onClick }: {
  icon: LucideIcon;
  label: string;
  text: string;
  at?: number;
  onClick(): void;
}) {
  return <li><button type="button" onClick={onClick}>
    <Icon size={17} aria-hidden="true" />
    <span>
      <small>{label}{at !== undefined && <time dateTime={new Date(at).toISOString()}> · {date.format(at)}</time>}</small>
      <span>{text}</span>
    </span>
    <ArrowUpRight size={15} aria-hidden="true" />
  </button></li>;
}

export function TableCatchUpPanel({ review, tools, playerId, now, onTool, onItem, close }: {
  review: TableCatchUp;
  tools: TableTools;
  playerId?: string;
  now: number;
  onTool(tab: "ready" | "poll" | "dates", scheduleId?: string): void;
  onItem(item: CatchUpItem): void;
  close(): void;
}) {
  const [limit, setLimit] = useState(10);
  const [libraryLimit, setLibraryLimit] = useState(5);
  const { context, view, pending, missed, bookmarked, since, mark, saved } = review;
  if (!context.connected) return <p role="status">Waiting for the live table to reconnect…</p>;
  const { scene, combat } = view;
  const items = pending && missed ? missed.items : view.timeline.slice(0, 5);
  const { readyCheck, poll } = tools;
  const ready = playerId && readyCheck && !readyCheck.closedAt && !readyCheck.responses.some((row) => row.userId === playerId);
  const vote = playerId && poll && !poll.closedAt && !poll.myVote;
  const dates = tools.schedules.filter((row) => !row.myReply && row.times.some((time) => Date.parse(time) > now));
  const rolls = pendingChecks(context);
  const handouts = pendingHandouts(context);
  const held = pending || bookmarked;

  return <div className="table-tools-stack table-catch-up">
    <div className="table-catch-up-summary">
      <div role="status">
        <h3>{pending && missed ? missed.count + (missed.count === 1 ? " new update" : " new updates")
          : bookmarked ? "Bookmark set" : "All caught up"}</h3>
        <p>{held ? "Since " + date.format(since) : "Step away to bookmark this point without closing the table."}</p>
      </div>
      <button type="button" className={held ? "primary-button" : "ghost-button"} onClick={() => mark(held ? "live" : "bookmark")}>
        {held ? <Check size={16} aria-hidden="true" /> : <Bookmark size={16} aria-hidden="true" />}
        {pending ? "Mark as seen" : bookmarked ? "Resume live" : "Step away"}
      </button>
    </div>
    {!saved && <p role="status">Browser storage is unavailable. This bookmark lasts only while the live table stays open.</p>}

    {(ready || vote || dates.length > 0 || rolls.length > 0 || handouts.length > 0) && <div>
      <h4>Waiting for you</h4>
      <ul>
        {ready && <Jump icon={CircleCheck} label="Ready check" text="Ready to continue?" onClick={() => onTool("ready")} />}
        {vote && <Jump icon={Vote} label="Vote" text={poll.question} onClick={() => onTool("poll")} />}
        {rolls.map((row) => <Jump key={row.id} icon={Dices} label="Roll requested" text={row.label + " · " + row.actors.join(", ")}
          onClick={() => { close(); context.openRequest(row.id); }} />)}
        {dates.map((row) => <Jump key={row.id} icon={CalendarDays} label={row.times.length === 1 ? "RSVP" : "Share availability"}
          text={row.label} onClick={() => onTool("dates", row.id)} />)}
        {handouts.slice(0, libraryLimit).map((row) => <Jump key={"open:" + row.id} icon={BookOpen} label="Unread handout"
          text={row.title} onClick={() => { close(); context.selectHandout(row.id); context.selectInspectorTab("handouts"); }} />)}
      </ul>
      {handouts.length > libraryLimit && <button type="button" className="ghost-button" onClick={() => setLibraryLimit((n) => n + 5)}>
        Show more handouts · {handouts.length - libraryLimit} more
      </button>}
    </div>}

    {(scene || combat || missed?.combat) && <div>
      <h4>At the table</h4>
      <ul>
        {scene && <Jump icon={MapPin} label={missed?.scene ? "New scene" : "Live scene"} text={scene.name}
          onClick={() => { if (context.selectScene(scene.id, scene.worldId)) { close(); context.showMap?.(); } }} />}
        {(combat || missed?.combat) && <Jump icon={Swords} label={missed?.combat ? "Combat changed" : "Combat"}
          text={combat ? "Round " + combat.round + (combat.turn ? " · " + combat.turn.name + " to act" : "") : "No active combat"}
          onClick={() => { close(); context.selectInspectorTab("combat"); }} />}
      </ul>
    </div>}

    {items.length > 0 && <div>
      <h4>{pending ? "While you were away" : "Recent activity"}</h4>
      <ul>{items.slice(0, limit).map((row) => <Jump key={row.kind + row.id} icon={activityIcons[row.kind]}
        label={row.label} text={row.text} at={row.at} onClick={() => onItem(row)} />)}</ul>
      {items.length > limit && <button type="button" className="ghost-button" onClick={() => setLimit((value) => value + 10)}>
        Show earlier updates · {items.length - limit} more
      </button>}
    </div>}

    <p>Activity includes public conversation, rolls and journal titles.{saved && " Your place is saved on this device."}
      {view.partial && <strong> Only part of the history is loaded. Earlier updates may be missing.</strong>}</p>
  </div>;
}
