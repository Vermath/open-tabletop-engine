import type { Actor, ChatMessage } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { chatLogMatches } from "./chat-log-dialog.js";
import { ChatComposer, ChatMessageItem } from "./chat-rail.js";
import { chatSpeakers, reviewSpeaker } from "./chat-speaker.js";

const time = "2026-09-01T19:00:00.000Z";
const seat: CampaignMemberInfo = {
  id: "seat", userId: "a", user: { id: "a", displayName: "Ari" }, role: "player", active: true, campaignId: "vault",
  permissions: ["actor.read", "actor.updateOwned", "chat.read", "chat.write"], createdAt: time, updatedAt: time,
};
const hero: Actor = {
  id: "hero", campaignId: "vault", systemId: "basic", type: "character", ownerUserId: "a", name: "Juniper",
  permissions: {}, data: { secret: "The other name" }, createdAt: time, updatedAt: time,
};
const message: ChatMessage = {
  id: "one", campaignId: "vault", userId: "a", type: "emote", body: "turns the key.", speakerName: hero.name,
  visibility: "whisper", recipientUserIds: ["b"], createdAt: time, updatedAt: time,
};
const names = new Map([["a", "Ari"], ["b", "Bex"]]);
const options = chatSpeakers(seat, [hero]);
const choice = options[0]!.actor;

describe("Speak as", () => {
  it("offers only controlled, readable, single-line names, including unassigned GM characters", () => {
    const unowned = { ...hero, id: "npc", ownerUserId: undefined, name: "The Weaver" };
    const choices = [hero, unowned, { ...hero, id: "foreign", campaignId: "other" },
      { ...hero, id: "newline", name: "Name\nLine" }, { ...hero, id: "bidi", name: "\u202Ereverse" },
      { ...hero, id: "theirs", ownerUserId: "different", permissions: { a: ["actor.readPrivate" as const] } }];
    expect(chatSpeakers(seat, choices)).toEqual([{ actor: { actorId: "hero", expectedActorUpdatedAt: time }, name: hero.name, label: hero.name }]);
    expect(chatSpeakers({ ...seat, active: false }, choices)).toEqual([]);
    expect(chatSpeakers({ ...seat, permissions: ["actor.update", "chat.write"] }, choices)).toEqual([]);
    const gm = { ...seat, role: "assistant_gm" as const, permissions: [...seat.permissions, "actor.update" as const] };
    expect(chatSpeakers(gm, choices).map((entry) => entry.name)).toEqual(["Juniper", "The Weaver"]);
    expect(chatSpeakers(seat, [hero, { ...hero, id: "copy" }]).map(({ label }) => label)).toEqual(["Juniper (copy)", "Juniper (hero)"]);
  });

  it("previews this message's exact audience only after opting in and blocks stale submissions", () => {
    const render = (speaker?: ReturnType<typeof reviewSpeaker>, pickingSpeaker = false) => renderToStaticMarkup(
      <ChatComposer currentUserId="a" memberNames={names} command="/w Bex Hello" setCommand={vi.fn()}
        onSubmitCommand={vi.fn()} onClearReply={vi.fn()} speakerOptions={options} speaker={speaker} onSpeakAs={vi.fn()}
        pickingSpeaker={pickingSpeaker} pickSpeaker={vi.fn()} commandAudience={{ visibility: "whisper", recipientUserIds: ["b"] }} />,
    );
    expect(render()).toContain("Speak as a character");
    expect(render()).not.toContain(hero.name);
    expect(render(undefined, true)).toContain("Choose for one message");
    const preview = render(reviewSpeaker(choice, options));
    expect(preview).toContain(hero.name);
    expect(preview).toContain("Whisper to Bex");
    expect(preview).toContain("Your account name stays visible");
    expect(preview).not.toContain("The other name");
    const stale = render(reviewSpeaker(choice, []));
    expect(stale).toContain("Character changed");
    expect(stale).not.toContain(hero.name);
    expect(stale).toMatch(/aria-label="Send chat command" disabled=""/);
  });

  it("isolates the author, speaker, emote and recipient from surrounding text", () => {
    const html = renderToStaticMarkup(<ChatMessageItem campaignId="vault" message={{ ...message, body: "يصل عند 7." }}
      memberNames={new Map([["a", "יעל"], ["b", "Player 2"]])} />);
    for (const value of ["יעל", hero.name, "يصل عند 7.", "Player 2"]) expect(html).toContain(`<bdi>${value}</bdi>`);
  });

  it("keeps account attribution in history and searches the agreed name without looking up the actor", () => {
    const markup = renderToStaticMarkup(<ChatMessageItem campaignId="vault" message={message} memberNames={names}
      canEdit onEditMessage={vi.fn()} onReplyToMessage={vi.fn()} />);
    expect(markup).toContain("Ari");
    expect(markup).toContain("Juniper");
    expect(markup).toContain("turns the key.");
    expect(markup).toContain("Reply to message from Ari");
    expect(markup).not.toContain("Edit message");
    const log = { messages: [message], campaignId: "vault", memberNames: names, concealedRollIds: new Set<string>(), currentUserId: "a", canModerate: false };
    for (const query of ["ari", "juniper", "key"]) expect(chatLogMatches(log, { query, type: "", visibility: "" })).toEqual([message]);
    expect(chatLogMatches(log, { query: "juniper", type: "", visibility: "public" })).toEqual([]);
  });
});
