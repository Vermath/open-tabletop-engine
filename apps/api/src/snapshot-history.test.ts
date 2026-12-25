import { describe, expect, it } from "vitest";
import { boundCampaignSnapshotHistory, DEFAULT_SNAPSHOT_HISTORY_LIMIT, MAX_SNAPSHOT_HISTORY_LIMIT, snapshotHistoryLimit } from "./snapshot-history.js";

describe("campaign snapshot history bounds", () => {
  it("defaults invalid limits and caps oversized requests", () => {
    expect(snapshotHistoryLimit(undefined)).toBe(DEFAULT_SNAPSHOT_HISTORY_LIMIT);
    expect(snapshotHistoryLimit("not-a-number")).toBe(DEFAULT_SNAPSHOT_HISTORY_LIMIT);
    expect(snapshotHistoryLimit(0)).toBe(DEFAULT_SNAPSHOT_HISTORY_LIMIT);
    expect(snapshotHistoryLimit(String(MAX_SNAPSHOT_HISTORY_LIMIT + 100))).toBe(MAX_SNAPSHOT_HISTORY_LIMIT);
    expect(snapshotHistoryLimit("12")).toBe(12);
  });

  it("keeps the newest history records while preserving source order", () => {
    const snapshot = {
      chat: [
        { id: "old", createdAt: "2026-01-01T00:00:00.000Z" },
        { id: "newest", createdAt: "2026-01-03T00:00:00.000Z" },
        { id: "middle", createdAt: "2026-01-02T00:00:00.000Z" }
      ],
      rolls: [],
      bundled: { aiThreads: [{ id: "one", createdAt: "2026-01-01T00:00:00.000Z" }, { id: "two", createdAt: "2026-01-02T00:00:00.000Z" }] }
    };

    const bounded = boundCampaignSnapshotHistory(snapshot, 2);

    expect(bounded.chat.map((record) => record.id)).toEqual(["newest", "middle"]);
    expect(bounded.bundled.aiThreads.map((record) => record.id)).toEqual(["one", "two"]);
    expect(bounded.history).toEqual({
      limit: 2,
      collections: {
        chat: { total: 3, returned: 2, truncated: true },
        rolls: { total: 0, returned: 0, truncated: false },
        "bundled.aiThreads": { total: 2, returned: 2, truncated: false }
      }
    });
  });

  it("keeps the later insertion at a tied boundary and falls back when the clock moves backwards", () => {
    const first = { id: "first", createdAt: "2026-01-01T00:00:00.000Z" };
    const tied = [1, 2, 3].map((id) => ({ id, updatedAt: "2026-01-02T00:00:00.000Z" }));
    const tail = { id: "tail", createdAt: "2026-01-03T00:00:00.000Z" };
    const chat = [first, ...tied, tail];
    const rolls = [first, tail, ...tied];
    const bounded = boundCampaignSnapshotHistory({ chat, rolls }, 2);
    expect(bounded.chat).toEqual([tied[2], tail]);
    expect(bounded.rolls).toEqual([tail, tied[2]]);
    expect(chat).toEqual([first, ...tied, tail]);
    expect(rolls).toEqual([first, tail, ...tied]);
  });

  it("agrees with a complete priority sort on large imports, tied clocks and too many actionable rows", () => {
    const imported = Array.from({ length: 1_023 }, (_, id) => ({
      id, active: id % 3 === 1, updatedAt: String(id * 113 % 43), createdAt: id % 7 ? String(id * 53 % 17) : undefined,
    }));
    const newestFirst = imported.map((row) => ({ ...row, createdAt: String(imported.length - row.id).padStart(4, "0") }));
    for (const rows of [
      imported, imported.slice().reverse(), imported.map((row) => ({ ...row, active: row.id % 29 === 0 })),
      newestFirst, imported.slice(0, 201), imported.slice(0, 400), imported.slice(0, 401),
    ]) {
      for (const limit of [1, 2, 17, 200]) {
        const expected = rows.map((row, index) => ({ index, active: row.active, time: row.createdAt ?? row.updatedAt }))
          .sort((a, b) => Number(b.active) - Number(a.active) || b.time.localeCompare(a.time) || b.index - a.index)
          .slice(0, limit).map(({ index }) => index).sort((a, b) => a - b);
        const result = boundCampaignSnapshotHistory({ combats: rows }, limit);
        expect(result.combats).toEqual(expected.map((index) => rows[index]));
        expect(result.history.collections.combats).toEqual({ total: rows.length, returned: limit, truncated: true });
      }
    }
  });

  it("prioritizes actionable state ahead of newer completed history", () => {
    const snapshot = {
      campaignSessions: [
        { id: "live-old", status: "live", createdAt: "2026-01-01T00:00:00.000Z" },
        { id: "completed-new", status: "completed", createdAt: "2026-01-03T00:00:00.000Z" },
        { id: "completed-middle", status: "completed", createdAt: "2026-01-02T00:00:00.000Z" }
      ],
      combats: [
        { id: "active-old", active: true, createdAt: "2026-01-01T00:00:00.000Z" },
        { id: "ended-new", active: false, createdAt: "2026-01-03T00:00:00.000Z" },
        { id: "ended-middle", active: false, createdAt: "2026-01-02T00:00:00.000Z" }
      ],
      bundled: {
        aiThreads: [
          { id: "running-old", status: "running", createdAt: "2026-01-01T00:00:00.000Z" },
          { id: "complete-new", status: "completed", createdAt: "2026-01-03T00:00:00.000Z" },
          { id: "complete-middle", status: "completed", createdAt: "2026-01-02T00:00:00.000Z" }
        ]
      }
    };

    const bounded = boundCampaignSnapshotHistory(snapshot, 2);

    expect(bounded.campaignSessions.map((record) => record.id)).toEqual(["live-old", "completed-new"]);
    expect(bounded.combats.map((record) => record.id)).toEqual(["active-old", "ended-new"]);
    expect(bounded.bundled.aiThreads.map((record) => record.id)).toEqual(["running-old", "complete-new"]);
  });
});
