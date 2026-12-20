import { isMacroPrompt, validMacroInvitation, type ChatMessage } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Snapshot } from "./api.js";
import { blankCanvasChatMessage } from "./blank-canvas-demo.js";
import { ChatMessageItem } from "./chat-rail.js";
import { DiceMacroInvite } from "./dice-macro-invite.js";
import { DiceMacroReview } from "./dice-macro-review.js";
import { invitedMacro, macroSeat, prepareMacroRoll, publicCampaignMacro, type MacroEntry } from "./dice-macro-state.js";

const entry: MacroEntry = {
  id: "macro", updatedAt: "2026-10-03T12:00:00.000Z", name: "Keep watch", scope: "campaign", visibility: "public", formula: "1d8+7",
};
const message: ChatMessage = {
  ...blankCanvasChatMessage({ id: "invite", campaignId: "campaign", userId: "gm" }, {
    body: "Who keeps watch?", visibility: "public", type: "plain", recipientUserIds: [],
  }),
  macroInvite: { macroId: entry.id, expectedMacroUpdatedAt: entry.updatedAt },
};

describe("public macro invitations", () => {
  it("requires distinct permission for posting and reviewing in the current seat", () => {
    const permissions = ["dice.roll"];
    const snapshot = {
      session: { user: { id: "p" } }, membershipScope: { campaignId: "c", userId: "p", sessionEpoch: 4 },
      members: [{ userId: "p", user: { id: "p" }, campaignId: "c", active: true, permissions }],
      actors: [], diceMacros: [],
    } as unknown as Snapshot;
    const read = () => macroSeat(snapshot, "c", "p", 4);
    expect(read()).toMatchObject({ canRespond: false, canInvite: false });
    permissions.push("chat.read", "chat.write");
    expect(read()).toMatchObject({ canRespond: true, canInvite: false });
    permissions.push("campaign.update");
    expect(read()).toMatchObject({ canRespond: true, canInvite: true });
    expect(macroSeat(snapshot, "c", "p", 5)).toBeUndefined();
    permissions.splice(permissions.indexOf("chat.write"), 1);
    expect(read()).toMatchObject({ canRespond: true, canInvite: false });
    permissions.shift();
    expect(read()).toBeUndefined();
  });

  it("only resolves the exact public campaign revision without interpreting the prompt", () => {
    const device = { ...entry, scope: "device" as const };
    expect(invitedMacro("campaign", message, [device, entry])).toBe(entry);
    expect(invitedMacro("other", message, [entry])).toBeUndefined();
    for (const change of [device, { updatedAt: "changed" }, { visibility: "gm_only" as const }, { formula: "/gmroll d8" }]) {
      expect(invitedMacro("campaign", message, [{ ...entry, ...change }])).toBeUndefined();
    }
    for (const body of ["  ", "First\n  /w gm secret", "a".repeat(241), "Sneak [[1d4]]"]) {
      expect(isMacroPrompt(body)).toBe(false);
      expect(invitedMacro("campaign", { ...message, body }, [entry])).toBeUndefined();
    }
    expect(validMacroInvitation({ ...message, visibility: "gm_only" })).toBe(false);
    expect(validMacroInvitation({ ...message, replyToMessageId: "reply" })).toBe(false);
    expect(validMacroInvitation({ ...message, recipientUserIds: ["p"] })).toBe(false);
    expect(publicCampaignMacro(device)).toBe(false);
  });

  it("only offers an explicit review when available and keeps chat free of resolved values", () => {
    const reviewInvitation = vi.fn();
    const chat = (entries: MacroEntry[], allowed = true) => renderToStaticMarkup(
      <ChatMessageItem campaignId="campaign" message={message} canEdit memberNames={new Map()} messageById={new Map()}
        macroTools={{ entries, reviewInvitation: allowed ? reviewInvitation : undefined }} />,
    );
    const ready = chat([entry]);
    expect(ready).toContain('aria-haspopup="dialog"');
    expect(ready).toContain("Review Keep watch");
    expect(ready).not.toContain("Edit message");
    expect(ready).not.toContain(entry.formula);
    for (const unavailable of [chat([entry], false), chat([{ ...entry, visibility: "gm_only" }]), chat([])]) {
      expect(unavailable).toContain("Roll invitation unavailable");
      expect(unavailable).not.toContain(entry.name);
    }
    expect(reviewInvitation).not.toHaveBeenCalled();
  });

  it("requires explicit posting and rolling even for a fixed formula", () => {
    const post = vi.fn();
    const invite = renderToStaticMarkup(<DiceMacroInvite entry={entry} busy={false} post={post} />);
    expect(invite).toContain("Public chat preview");
    expect(invite).toContain("Post invitation");
    expect(invite).not.toContain('type="submit"');
    const review = renderToStaticMarkup(<DiceMacroReview campaignId="campaign" source={entry} visibility="public" actors={[]}
      busy={false} inviteMessageId={message.id} onRoll={post} />);
    expect(review).toContain(entry.formula);
    expect(review).toContain("Roll for everyone");
    expect(review).toContain("GM only");
    expect(post).not.toHaveBeenCalled();
    const options = { inviteMessageId: message.id };
    expect(prepareMacroRoll("campaign", entry, "gm_only", options)).toMatchObject({
      visibility: "gm_only", macro: { ...message.macroInvite, inviteMessageId: message.id, visibility: "gm_only" },
    });
    expect(() => prepareMacroRoll("campaign", { ...entry, scope: "device" }, "public", options)).toThrow("unavailable");
    expect(() => prepareMacroRoll("campaign", { ...entry, visibility: "gm_only" }, "public", options)).toThrow("unavailable");
  });
});
