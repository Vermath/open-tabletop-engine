import type { ChatMessage, DiceRoll } from "@open-tabletop/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { blankCanvasDemoCampaignId as campaignId, blankCanvasDemoUserId as userId, createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { applyHistoryChange } from "./realtime-history.js";
import { partialRecapHistory, recapRolls } from "./session-recap-sources.js";
import { correctReplayHistory, initialReplayHistory, loadReplayHistory, withReplayHistory } from "./session-replay-history.js";

const at = "2026-07-15T16:00:00.000Z";
const author = { campaignId, userId, createdAt: at, updatedAt: at };
const message = (id: number): ChatMessage => ({
  ...author, id: "m" + id, type: "plain", body: "Message " + id, visibility: "public", recipientUserIds: [],
});
const roll = (id: number): DiceRoll => ({
  ...author, id: "r" + id, formula: "1d6", total: 4, visibility: "public", terms: [{ type: "die", sides: 6, results: [4] }],
});

function windowOf(chat: ChatMessage[], rolls: DiceRoll[], limit = 1): api.Snapshot {
  const count = (total: number) => ({ total, returned: Math.min(total, limit), truncated: total > limit });
  const history = { limit, collections: { chat: count(chat.length), rolls: count(rolls.length) } };
  return { ...createBlankCanvasDemoSnapshot(at), chat: chat.slice(-limit), rolls: rolls.slice(-limit), history };
}

function page<T>(items: T[], totalCount = items.length, nextCursor?: string) {
  return { items, pagination: { totalCount, nextCursor } };
}

function load(source: api.Snapshot, earlier = initialReplayHistory(source)) {
  return loadReplayHistory(campaignId, earlier, source, new AbortController().signal);
}

afterEach(() => { vi.restoreAllMocks(); });

describe("session replay history completeness", () => {
  it("trusts an explicitly complete 200-row window and stays conservative on legacy snapshots", () => {
    const source = windowOf(Array.from({ length: 200 }, (_, i) => message(i)), Array.from({ length: 200 }, (_, i) => roll(i)), 200);
    expect(initialReplayHistory(source)).toMatchObject({ chat: { more: false }, rolls: { more: false } });
    expect(initialReplayHistory({ ...source, history: undefined })).toMatchObject({ chat: { more: true }, rolls: { more: true } });
  });

  it("keeps a result private when a live append evicts its whisper after the editor finished paging", async () => {
    const whisper: ChatMessage = { ...message(2), type: "whisper", visibility: "whisper", recipientUserIds: ["player"], rollId: roll(1).id };
    const chat = [message(1), whisper];
    const source = windowOf(chat, [roll(1)]);
    const get = vi.spyOn(api, "apiGet").mockResolvedValueOnce(page(chat));
    const earlier = await load(source);
    expect(partialRecapHistory(withReplayHistory(source, earlier), "public")).toBe(false);

    const next = applyHistoryChange(source, { kind: "message", message: message(3) });
    const incomplete = withReplayHistory(next, earlier);
    expect(incomplete.history?.collections.chat).toEqual({ total: 3, returned: 2, truncated: true });
    expect(recapRolls(incomplete, "public")).toEqual([]);

    get.mockResolvedValueOnce(page([...chat, message(3)]));
    const restored = withReplayHistory(next, await load(next, earlier));
    expect(partialRecapHistory(restored, "public")).toBe(false);
    expect(restored.chat).toContainEqual(whisper);
    expect(recapRolls(restored, "public")).toEqual([]);
  });

  it("restarts just the rolls after an eviction and preserves the completed chat pages", async () => {
    const chat = [message(1), message(2)];
    const source = windowOf(chat, [roll(1)]);
    const get = vi.spyOn(api, "apiGet").mockResolvedValueOnce(page(chat));
    const earlier = await load(source);
    const next = applyHistoryChange(source, { kind: "roll", roll: roll(2) });
    expect(withReplayHistory(next, earlier).history?.collections.rolls).toEqual({ total: 2, returned: 1, truncated: true });

    get.mockResolvedValueOnce(page([roll(1), roll(2)]));
    const retried = await load(next, earlier);
    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls[1]?.[0]).toContain("/rolls?limit=200");
    expect(retried.chat).toBe(earlier.chat);
    expect(withReplayHistory(next, retried).rolls).toEqual([roll(1), roll(2)]);
  });

  it("counts distinct rows against the final page when the snapshot has not yet caught up", async () => {
    const source = windowOf([message(1), message(2)], []);
    vi.spyOn(api, "apiGet").mockResolvedValueOnce(page([message(1), message(2)], 3));
    const history = withReplayHistory(source, await load(source));
    expect(history.history?.collections.chat).toEqual({ total: 3, returned: 2, truncated: true });
  });

  it("does not trust a shorter page if a deletion and an append leave the live count unchanged", async () => {
    const chat = [message(1), message(2), message(3)];
    const source = windowOf(chat, []);
    const removed = { kind: "delete" as const, id: chat[0]!.id };
    vi.spyOn(api, "apiGet").mockResolvedValueOnce(page(chat.slice(1)));
    const earlier = correctReplayHistory(await load(source), removed);
    const next = applyHistoryChange(applyHistoryChange(source, removed), { kind: "message", message: message(4) });
    const current = withReplayHistory(next, earlier);
    expect(current.chat).toEqual([message(2), message(4)]);
    expect(current.history?.collections.chat).toEqual({ total: 3, returned: 2, truncated: true });
  });

  it("detects a skipped row when deleting the first message shifts the second page mid-read", async () => {
    const chat = Array.from({ length: 401 }, (_, i) => message(i + 1));
    const source = windowOf(chat, []);
    const get = vi.spyOn(api, "apiGet")
      .mockResolvedValueOnce(page(chat.slice(0, 200), 401, "second"))
      // Offset 200 now points to message 202 instead of 201.
      .mockResolvedValueOnce(page(chat.slice(201), 400));
    const change = { kind: "delete" as const, id: message(1).id };
    const next = applyHistoryChange(source, change);
    const earlier = correctReplayHistory(await load(source), change);
    const incomplete = withReplayHistory(next, earlier);
    expect(incomplete.history?.collections.chat).toEqual({ total: 400, returned: 399, truncated: true });
    expect(incomplete.chat).not.toContainEqual(message(201));

    get.mockResolvedValueOnce(page(chat.slice(1, 201), 400, "second")).mockResolvedValueOnce(page(chat.slice(201), 400));
    const restored = withReplayHistory(next, await load(next, earlier));
    expect(get.mock.calls[2]?.[0]).toBe(get.mock.calls[0]?.[0]);
    expect(restored.chat).toEqual(chat.slice(1));
    expect(partialRecapHistory(restored, "public")).toBe(false);
  });
});
