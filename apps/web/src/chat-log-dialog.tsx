import { searchKey } from "./player-text.js";
import type { ChatMessage } from "@open-tabletop/core";
import { Download, History, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { ChatLogProps } from "./chat-log-launcher.js";
import { errorMessage, formatDateTime, formatNumber } from "./sheet-format.js";
import type { ChatExportFormat } from "./workspace-types.js";
import "./chat-log.css";

const pageSize = 50;
const audiences = { public: "Public", whisper: "Whisper", gm_only: "GM only" };
const kinds = {
  plain: "Message", emote: "Emote", roll: "Roll", whisper: "Whisper", gm: "GM", ooc: "Out of character",
  system: "System", ai: "AI", plugin: "Plugin"
} satisfies Record<ChatMessage["type"], string>;

interface LogFilters {
  query: string;
  type: string;
  visibility: string;
}

const allMessages: LogFilters = { query: "", type: "", visibility: "" };

export function chatLogMatches(
  { messages, campaignId, currentUserId, canModerate, concealedRollIds, memberNames }: Omit<ChatLogProps, "onJump" | "onExport">,
  filters: LogFilters
) {
  const query = searchKey(filters.query.trim());
  const matchesMember = (id: string) => searchKey(memberNames.get(id) ?? id).includes(query);
  return messages.filter((message) => {
    if (message.campaignId !== campaignId || (message.rollId && concealedRollIds.has(message.rollId))) return false;
    // Only inspect server-projected messages. A moderation grant can also be
    // revoked while this dialog is open, before the old rows are discarded.
    const whisper = message.visibility === "whisper";
    if (whisper && !canModerate && message.userId !== currentUserId && !message.recipientUserIds.includes(currentUserId)) return false;
    if (filters.type && filters.type !== message.type) return false;
    if (filters.visibility && filters.visibility !== message.visibility) return false;
    if (!query) return true;
    return matchesMember(message.userId) || searchKey(message.speakerName ?? "").includes(query) || searchKey(message.body).includes(query)
      || (whisper && message.recipientUserIds.some(matchesMember));
  }).reverse();
}

function WhisperRecipients({ ids, names, query }: { ids: string[]; names: ChatLogProps["memberNames"]; query: string }) {
  const recipients = ids.map((id) => names.get(id) ?? id);
  const term = searchKey(query.trim());
  const hits = term ? recipients.filter((name) => searchKey(name).includes(term)) : [];
  const shown = (hits.length ? hits : recipients).slice(0, 2);
  const rest = recipients.length - shown.length;
  return <span className="chat-log-recipients" title={recipients.join(", ")}>
    To {hits.length ? <mark><bdi>{shown.join(", ")}</bdi></mark> : <bdi>{shown.join(", ")}</bdi>}
    {rest > 0 && ` + ${rest} ${rest === 1 ? "other" : "others"}`}
  </span>;
}

export default function ChatLogDialog(props: ChatLogProps & { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLOListElement>(null);
  const [filters, setFilters] = useState(allMessages);
  const [limit, setLimit] = useState(pageSize);
  const [pending, setPending] = useState<ChatExportFormat>();
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const matches = chatLogMatches(props, filters);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    search.current?.focus();
    return () => element?.close();
  }, []);

  function updateFilters(patch: Partial<LogFilters>) {
    setFilters({ ...filters, ...patch });
    setLimit(pageSize);
    results.current?.scrollTo({ top: 0 });
  }

  async function exportHistory(format: ChatExportFormat) {
    if (pending) return;
    setPending(format);
    setError("");
    setStatus("Preparing download…");
    try {
      await props.onExport(format);
      setStatus(format.toUpperCase() + " download started.");
    } catch (cause) {
      setError("Chat export failed. " + errorMessage(cause));
      setStatus("");
    } finally {
      setPending(undefined);
    }
  }

  return <dialog className="chat-log-dialog" ref={dialog} aria-label="Chat log" aria-modal="true"
    onCancel={(event) => { event.preventDefault(); props.onClose(); }}>
    <header>
      <h2><History size={20} aria-hidden="true" />Chat log</h2>
      <button className="icon-button" aria-label="Close chat log" type="button" onClick={props.onClose}><X size={18} /></button>
    </header>
    <div className="chat-log-filters">
      <input dir="auto" ref={search} type="search" aria-label="Search loaded messages by sender or text, or by character or recipient" placeholder="Sender, recipient or text"
        value={filters.query} onChange={(event) => updateFilters({ query: event.target.value })} />
      <select value={filters.type} aria-label="Message type" onChange={(event) => updateFilters({ type: event.target.value })}>
        <option value="">All types</option>
        {Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <select value={filters.visibility} aria-label="Message visibility" onChange={(event) => updateFilters({ visibility: event.target.value })}>
        <option value="">All audiences</option>
        {Object.entries(audiences).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>
    <div className="chat-log-count">
      <span role="status">{formatNumber(matches.length)} {matches.length === 1 ? "match" : "matches"} in loaded chat</span>
      <button className="ghost-button small" disabled={!filters.query && !filters.visibility && !filters.type} type="button"
        onClick={() => updateFilters(allMessages)}>Reset filters</button>
    </div>
    <ol className="chat-log-results" aria-label="Matching messages, newest first" ref={results}>
      {matches.slice(0, limit).map((message) => (
        <li key={message.id}>
          <button type="button" onClick={() => {
            dialog.current?.close();
            props.onClose();
            props.onJump(message.id);
          }}>
            <span className="chat-log-byline">
              <strong dir="auto">{props.memberNames.get(message.userId) ?? message.userId}</strong>
              {message.speakerName && <span>as <bdi>{message.speakerName}</bdi></span>}
              <span>{message.type === "whisper" ? audiences[message.visibility] : kinds[message.type] + " · " + audiences[message.visibility]}</span>
              <time dateTime={message.createdAt}>{formatDateTime(message.createdAt)}</time>
            </span>
            {message.visibility === "whisper" && message.recipientUserIds.length > 0 &&
              <WhisperRecipients ids={message.recipientUserIds} names={props.memberNames} query={filters.query} />}
            <span className="chat-log-snippet" dir="auto">{message.body}</span>
            <span className="sr-only">Jump to message</span>
          </button>
        </li>
      ))}
      {matches.length > limit && <li><button className="ghost-button" type="button" onClick={() => setLimit(limit + pageSize)}>Show earlier messages</button></li>}
    </ol>
    <footer>
      <span><Download size={14} aria-hidden="true" />Download all chat visible to you, regardless of filters</span>
      {(["json", "ndjson"] as const).map((format) => (
        <button key={format} type="button" disabled={Boolean(pending)} className="ghost-button small"
          aria-label={"Download chat as " + format.toUpperCase()} onClick={() => void exportHistory(format)}>{format.toUpperCase()}</button>
      ))}
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
    </footer>
  </dialog>;
}
