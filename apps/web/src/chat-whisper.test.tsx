import type { ChatMessage } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { ChatComposer } from "./chat-rail.js";
import { chatAudience, chatMemberNames } from "./chat-recipient.js";
import ChatWhisperDialog from "./chat-whisper-dialog.js";
import { plainDraft } from "./table-device.js";

const now = "2026-12-18T06:00:00.000Z";
function member(userId: string, displayName: string, overrides: Partial<CampaignMemberInfo> = {}): CampaignMemberInfo {
  return {
    id: "seat-" + userId, userId, user: { id: userId, displayName, email: userId + "@example.test" },
    campaignId: "vault", role: "player", active: true, createdAt: now, updatedAt: now, permissions: ["chat.read"], ...overrides,
  };
}

const members = [
  member("self", "Myself"), member("fern", "Robin"), member("ash", "robin"), member("elm", "Pine"),
  member("oak", "Dormant", { active: false }), member("ivy", "No chat", { permissions: [] }),
  member("off", "Other campaign", { campaignId: "away" }),
];
const settings = { members, campaignId: "vault", choose: vi.fn() };
const names = chatMemberNames(members, settings.campaignId);
const reply: ChatMessage = {
  id: "original", campaignId: settings.campaignId, userId: "fern", type: "whisper", visibility: "whisper",
  recipientUserIds: ["self", "ash"], body: "A lantern", createdAt: now, updatedAt: now,
};

it("offers only eligible other readers, distinguishes namesakes and narrows replies", () => {
  const picker = (selected?: string[], target?: ChatMessage) => renderToStaticMarkup(
    <ChatWhisperDialog settings={{ ...settings, selected }} userId="self" names={names} reply={target} hasText close={vi.fn()} />);
  const available = picker();
  expect(available).toContain("Robin (fern)");
  expect(available).toContain("robin (ash)");
  expect(available).toContain("Pine");
  for (const hidden of ["Myself", "Dormant", "Other campaign", "No chat", "example.test"]) expect(available).not.toContain(hidden);
  expect(picker([], reply)).not.toContain("Pine");
  const stale = picker(["fern", "elm"], reply);
  expect(stale).toContain("Uncheck unavailable recipients");
  expect(stale).toMatch(/disabled=""[^>]*>Use recipients/);
  expect(settings.choose).not.toHaveBeenCalled();
});

it("distinguishes visually identical names without changing recipients or their original spelling", () => {
  const seats = [member("self", "Me"), member("one", "René"), member("two", "Rene\u0301")];
  const labels = chatMemberNames(seats, "vault");
  expect(labels.get("one")).toBe("René (one)");
  expect(labels.get("two")).toBe("Rene\u0301 (two)");
  expect(chatAudience(undefined, seats, "vault", "self", undefined, ["two"])).toEqual({
    visibility: "whisper", recipientUserIds: ["two"],
  });
});

it("keeps the actual readers visible while a whispered inline expression is invalid", () => {
  const selected = ["fern", "ash"];
  const commandAudience = chatAudience(undefined, members, settings.campaignId, "self", undefined, selected);
  const html = renderToStaticMarkup(<ChatComposer command="[[1d0]]" currentUserId="self" memberNames={names} setCommand={vi.fn()}
    onSubmitCommand={vi.fn()} onClearReply={vi.fn()} whisper={{ ...settings, selected }} commandAudience={commandAudience}
    inlinePreview={{ error: "Check the expression" }} />);
  expect(html).toContain("Whisper to Robin (fern), robin (ash) · Moderators can read");
  expect(html).toContain("Check the expression");
  expect(html).toContain('aria-pressed="true"');
  expect(html).not.toContain("Roll and send");
  expect(plainDraft({ campaignId: "vault", currentUserId: "self", replyId: "", command: "private", whisperTo: selected })).toBeUndefined();
});

it("rejects stale, ambiguous or inaccessible selections as a unit", () => {
  for (const selected of [[], ["self"], ["fern", "off"], ["fern", "ivy"], ["fern", "oak"], ["unknown"], ["fern", "elm"]]) {
    expect(chatAudience(undefined, members, settings.campaignId, "self", reply, selected)).toHaveProperty("error");
  }
  expect(chatAudience(undefined, members, settings.campaignId, "self", reply, ["ash", "fern", "ash"])).toEqual({
    visibility: "whisper", recipientUserIds: ["ash", "fern"],
  });
});
