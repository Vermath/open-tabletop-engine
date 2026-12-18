import { composingKey, searchKey } from "./player-text.js";
import { chatReplyParticipants, type ChatMessage } from "@open-tabletop/core";
import { LockKeyhole, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { Snapshot } from "./api.js";
import { canReceiveWhisper } from "./chat-recipient.js";
import "./chat-whisper.css";

export interface WhisperSettings {
  campaignId: string;
  members: Snapshot["members"];
  selected?: readonly string[];
  choose(ids?: readonly string[]): void;
}

export default function ChatWhisperDialog({ settings, userId, names, reply, hasText, close }: {
  settings: WhisperSettings;
  userId: string;
  names: ReadonlyMap<string, string>;
  reply?: ChatMessage;
  hasText: boolean;
  close(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selection, setSelection] = useState(() => new Set(settings.selected));
  const [query, setQuery] = useState("");
  const [ending, setEnding] = useState(false);
  const participants = reply && reply.visibility !== "public" ? chatReplyParticipants(reply) : undefined;
  const available = new Set(settings.members
    .filter((member) => canReceiveWhisper(member, settings.campaignId, userId) && (!participants || participants.has(member.user.id)))
    .map((member) => member.user.id));
  const unavailable = [...selection].filter((id) => !available.has(id));
  const label = (id: string) => names.get(id) ?? id;
  const term = searchKey(query.trim());
  const visible = [...available].filter((id) => searchKey(label(id)).includes(term))
    .sort((a, b) => label(a).localeCompare(label(b)));

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  function apply(ids?: readonly string[]) {
    settings.choose(ids);
    close();
  }

  function toggle(id: string) {
    const next = new Set(selection);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelection(next);
  }

  return <dialog className="chat-whisper-dialog" aria-label="Whisper recipients" aria-modal="true" ref={dialog}
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <header>
      <h2><LockKeyhole size={17} aria-hidden="true" /> Whisper recipients</h2>
      <button className="icon-button" type="button" onClick={close} aria-label="Close recipients"><X size={17} /></button>
    </header>
    {ending ? <>
      <p role="alert">Ending this whisper discards your unsent text, reply and speaker. Your next message starts in public chat.</p>
      <footer>
        <button className="ghost-button" type="button" onClick={() => setEnding(false)}>Keep whisper</button>
        <button className="primary-button" type="button" onClick={() => apply()}>Discard and end</button>
      </footer>
    </> : <>
      <p>You, the selected members and moderators can read these messages. Whisper stays on in this tab until you end it or leave this seat.</p>
      {participants && <p>Only participants in the original message can receive this reply.</p>}
      {(available.size > 6 || query) && <input type="search" dir="auto" aria-label="Find a member" placeholder="Find a member" value={query}
        onKeyDown={(event) => { if (event.key === "Enter" && !composingKey(event.nativeEvent)) event.preventDefault(); }}
        onChange={(event) => setQuery(event.target.value)} />}
      <div className="chat-whisper-choices" role="group" aria-label="Available recipients">
        {unavailable.map((id) => <label key={id}>
          <input type="checkbox" checked onChange={() => toggle(id)} /><span><bdi>{label(id)}</bdi> · Unavailable</span>
        </label>)}
        {visible.map((id) => <label key={id}>
          <input type="checkbox" checked={selection.has(id)} onChange={() => toggle(id)} /><bdi>{label(id)}</bdi>
        </label>)}
        {!visible.length && <p>{term ? "No matching members." : "No recipients available."}</p>}
      </div>
      <p role="status">{unavailable.length ? "Uncheck unavailable recipients to continue." : selection.size + " selected"}
        {term && selection.size > 0 && <span className="chat-whisper-selected">{[...selection].map(label).join(", ")}</span>}
      </p>
      <footer>
        {settings.selected && <button className="ghost-button" type="button" onClick={() => hasText ? setEnding(true) : apply()}>End whisper</button>}
        <button className="ghost-button" type="button" onClick={close}>Cancel</button>
        <button className="primary-button" type="button" disabled={!selection.size || unavailable.length > 0}
          onClick={() => apply([...selection])}>Use recipients</button>
      </footer>
    </>}
  </dialog>;
}
