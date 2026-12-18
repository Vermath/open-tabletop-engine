import type { ChatMessage } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import ChatLogDialog, { chatLogMatches } from "./chat-log-dialog.js";
import { ChatLogLauncher } from "./chat-log-launcher.js";

const timestamp = "2026-09-01T19:00:00.000Z";
const message: ChatMessage = {
  id: "first", campaignId: "vault", userId: "a", type: "plain", body: "Across the drawbridge!",
  visibility: "public", recipientUserIds: [], createdAt: timestamp, updatedAt: timestamp
};
const messages: ChatMessage[] = [
  message,
  { ...message, id: "second", userId: "b", type: "whisper", visibility: "whisper", recipientUserIds: ["a", "c"], body: "Scout ahead?" },
  { ...message, id: "third", campaignId: "other", body: "A different game" },
  { ...message, id: "hidden", type: "roll", rollId: "concealed", body: "Unrevealed result" },
  { ...message, id: "fourth", userId: "b", type: "roll", visibility: "gm_only", body: "Stealth check" }
];
const log = {
  campaignId: "vault", currentUserId: "a", canModerate: false, messages, memberNames: new Map([["a", "Ari"], ["b", "Bex"], ["c", "Jay"]]),
  concealedRollIds: new Set(["concealed"]), onJump: vi.fn(), onExport: vi.fn(), onClose: vi.fn()
};
const ids = (query = "", type = "", visibility = "") => chatLogMatches(log, { query, type, visibility }).map((item) => item.id);

describe("chat log", () => {
  it("keeps loaded campaign results newest first without exposing a concealed roll", () => {
    expect(ids()).toEqual(["fourth", "second", "first"]);
    expect(ids("  BeX ")).toEqual(["fourth", "second"]);
    expect(ids("bridge")).toEqual(["first"]);
    expect(ids("Bex", "roll", "gm_only")).toEqual(["fourth"]);
    expect(ids("Bex", "roll", "whisper")).toEqual([]);
    expect(ids("unrevealed")).toEqual([]);
    expect(messages[0]).toBe(message);
  });

  it("finds only visible whisper recipients and stops matching revoked messages, members and moderation grants", () => {
    const filters = { query: " jAy ", type: "", visibility: "" };
    const whisper = messages[1]!;
    const search = (patch: Partial<typeof log>) => chatLogMatches({ ...log, ...patch }, filters);
    expect(search({})).toEqual([whisper]);
    expect(ids("jay", "whisper", "whisper")).toEqual(["second"]);
    expect(ids("jay", "", "public")).toEqual([]);
    expect(search({ currentUserId: "b" })).toEqual([whisper]);
    expect(search({ currentUserId: "mod", canModerate: true })).toEqual([whisper]);
    expect(search({ currentUserId: "mod", canModerate: false })).toEqual([]);
    expect(search({ messages: [{ ...whisper, recipientUserIds: ["c"] }] })).toEqual([]);
    expect(search({ memberNames: new Map([["a", "Ari"], ["b", "Bex"]]) })).toEqual([]);
    expect(search({ messages: [] })).toEqual([]);
    expect(search({ messages: [
      { ...whisper, rollId: "concealed" }, { ...whisper, campaignId: "other" }, { ...whisper, visibility: "public" },
    ] })).toEqual([]);
    expect(renderToStaticMarkup(<ChatLogDialog {...log} />)).toContain("Ari, Jay");
    expect(renderToStaticMarkup(<ChatLogDialog {...log} currentUserId="mod" />)).not.toContain("Jay");
    const group = [{ ...whisper, recipientUserIds: ["a", "d", "c"] }];
    expect(renderToStaticMarkup(<ChatLogDialog {...log} messages={group} />)).toContain(" + 1 other");
    expect(search({ messages: group })).toEqual(group);
    expect(log.onExport).not.toHaveBeenCalled();
  });

  it("matches both accent forms in author, speaker, recipient and body after visibility checks", () => {
    const row = { ...messages[1]!, body: "رسالة ٢ · Cafe\u0301", speakerName: "Océane" };
    const context = { ...log, messages: [row], memberNames: new Map([["b", "Rene\u0301"], ["c", "Noël"]]) };
    const search = (query: string, currentUserId = "a") => chatLogMatches({ ...context, currentUserId }, { query, type: "", visibility: "" });
    for (const query of ["CAFÉ", "René", "Oce\u0301ane", "Noe\u0308l"]) {
      expect(search(query)[0]).toBe(row);
      expect(search(query, "other")).toEqual([]);
    }
    expect(search("Cafe")).toEqual([]);
    expect(renderToStaticMarkup(<ChatLogDialog {...context} />)).toContain('<span class="chat-log-snippet" dir="auto">رسالة ٢ · Cafe\u0301</span>');
  });

  it("keeps search separate from explicit full-log exports and constrains the initial list", () => {
    const many = Array.from({ length: 120 }, (_, index) => ({ ...message, id: String(index), body: "Line " + index }));
    const closed = renderToStaticMarkup(<ChatLogLauncher {...log} />);
    expect(closed).toContain("Chat log");
    expect(closed).not.toContain("Scout ahead");
    const dialog = renderToStaticMarkup(<ChatLogDialog {...log} messages={many} />);
    expect(dialog).toContain("120 matches in loaded chat");
    expect(dialog).toContain("Show earlier messages");
    expect(dialog).toContain("Line 119");
    expect(dialog).not.toContain("Line 0");
    expect(dialog).toContain("Download chat as JSON");
    expect(dialog).toContain("Download chat as NDJSON");
    expect(dialog).toContain("regardless of filters");
    expect(log.onExport).not.toHaveBeenCalled();
  });
});
