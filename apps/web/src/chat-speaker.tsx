import { chatSpeakerName, type Actor, type ChatSpeaker } from "@open-tabletop/core";
import { X } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import type { CampaignMemberInfo } from "./api.js";
import type { ParsedChatCommand } from "./chat-command.js";
import "./chat-speaker.css";

export interface SpeakerOption {
  actor: ChatSpeaker;
  name: string;
  label: string;
}

export function chatSpeakers(seat: CampaignMemberInfo | undefined, actors: readonly Actor[] = []): SpeakerOption[] {
  const options: SpeakerOption[] = [];
  if (!seat?.active || seat.userId !== seat.user.id || !seat.permissions.includes("actor.read") ||
      !seat.permissions.includes("chat.read") || !seat.permissions.includes("chat.write")) return options;
  const seen = new Set<string>(), duplicates = new Set<string>();
  const edit = seat.permissions.includes("actor.update"), owned = seat.permissions.includes("actor.updateOwned");
  for (const actor of actors) {
    if (!edit && !(owned && actor.ownerUserId === seat.userId)) continue;
    const name = chatSpeakerName(seat, actor);
    if (!name) continue;
    if (seen.has(name)) duplicates.add(name);
    seen.add(name);
    options.push({ actor: { actorId: actor.id, expectedActorUpdatedAt: actor.updatedAt }, name, label: name });
  }
  for (const option of options) if (duplicates.has(option.name)) option.label += " (" + option.actor.actorId + ")";
  return options.sort((a, b) => a.label.localeCompare(b.label));
}

export function reviewSpeaker(selected: ChatSpeaker | undefined, options: SpeakerOption[], command?: ParsedChatCommand, incomplete = false) {
  if (!selected) return;
  const live = options.find(({ actor }) => actor.actorId === selected.actorId && actor.expectedActorUpdatedAt === selected.expectedActorUpdatedAt);
  if (!live) return { error: "Character changed or unavailable. Choose again or clear the speaker." };
  if (incomplete) return { name: live.name, error: "Finish the chat command to check who will see this name." };
  if (command && (command.kind !== "chat" || command.messageType === "ooc")) {
    return { name: live.name, error: "Use text, /me, /w or /gm. Clear the speaker for other commands." };
  }
  return { name: live.name };
}

export type ChatVoiceProps = {
  speakerOptions?: SpeakerOption[];
  speaker?: ReturnType<typeof reviewSpeaker>;
  onSpeakAs?(actor?: ChatSpeaker): void;
};

export function ChatSpeakerPicker({ options, choose, disabled }: {
  options: SpeakerOption[]; choose(actor?: ChatSpeaker): void; disabled: boolean;
}) {
  const input = useRef<HTMLSelectElement>(null);
  useLayoutEffect(() => input.current?.focus(), []);
  return <div className="chat-speaker-picker">
    <label>Speak as
      <select ref={input} disabled={disabled} value="" onChange={(event) => {
        const selected = options.find(({ actor }) => actor.actorId === event.target.value);
        if (selected) choose(selected.actor);
      }} onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); choose(); }
      }}>
        <option value="" disabled>Choose for one message</option>
        {options.map(({ actor, label }) => <option key={actor.actorId} value={actor.actorId}>{label}</option>)}
      </select>
    </label>
    <button className="icon-button" type="button" disabled={disabled} aria-label="Speak as myself" title="Speak as myself" onClick={() => choose()}>
      <X size={16} aria-hidden="true" />
    </button>
  </div>;
}
