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
  { ...message, id: "second", userId: "b", type: "whisper", visibility: "whisper", body: "Scout ahead?" },
  { ...message, id: "third", campaignId: "other", body: "A different game" },
  { ...message, id: "hidden", type: "roll", rollId: "concealed", body: "Unrevealed result" },
  { ...message, id: "fourth", userId: "b", type: "roll", visibility: "gm_only", body: "Stealth check" }
];
const log = {
  campaignId: "vault", messages, memberNames: new Map([["a", "Ari"], ["b", "Bex"]]),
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
