import type { CampaignPresence, RealtimePresenceEnvelope } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { applyPresenceEnvelope, openingRealtime, reconnectEvents, realtimeSequenceDecision, updatePresenceRoster } from "./realtime-sequence.js";

const presence = (userId: string, displayName = userId): CampaignPresence => ({
  campaignId: "campaign-one",
  userId,
  displayName,
  role: "player",
  connectionCount: 1,
  connectedAt: "2026-07-13T00:00:00.000Z",
  lastSeenAt: "2026-07-13T00:00:01.000Z",
  activeSceneIds: ["scene-one"],
});

describe("realtimeSequenceDecision", () => {
  it("accepts only the next authoritative event and detects duplicates and gaps", () => {
    expect(realtimeSequenceDecision(JSON.stringify({ type: "scene.updated", sequence: 8 }), 7)).toMatchObject({ kind: "contiguous", sequence: 8 });
    expect(realtimeSequenceDecision({ type: "scene.updated", sequence: 7 }, 7)).toMatchObject({ kind: "duplicate", sequence: 7 });
    expect(realtimeSequenceDecision({ type: "scene.updated", sequence: 10 }, 7)).toEqual({
      kind: "gap",
      event: { type: "scene.updated", sequence: 10 },
      expectedSequence: 8,
      sequence: 10,
    });
  });

  it("keeps unsequenced channels compatible without assigning a fake cursor", () => {
    expect(realtimeSequenceDecision({ type: "ai.message.delta", payload: {} }, 7)).toMatchObject({ kind: "legacy" });
    expect(realtimeSequenceDecision({ type: "ai.reasoning.delta", payload: {} }, 7)).toMatchObject({ kind: "legacy" });
    expect(realtimeSequenceDecision({ type: "agent.boardCaptureRequested", payload: {} }, 7)).toMatchObject({ kind: "legacy" });
    expect(realtimeSequenceDecision("not-json", 7)).toEqual({ kind: "legacy", event: "not-json" });
  });

  it("uses the campaign cursor for stable AI state and detects a missed AI completion", () => {
    expect(realtimeSequenceDecision({ type: "ai.thread.started", sequence: 8, payload: {} }, 7)).toMatchObject({ kind: "contiguous", sequence: 8 });
    expect(realtimeSequenceDecision({ type: "ai.message.completed", sequence: 10, payload: {} }, 7)).toEqual({
      kind: "gap",
      event: { type: "ai.message.completed", sequence: 10, payload: {} },
      expectedSequence: 8,
      sequence: 10,
    });
  });

  it("routes presence outside the persisted event sequence", () => {
    const envelope = { channel: "presence", type: "presence.updated", campaignId: "campaign-one", timestamp: "2026-07-13T00:00:01.000Z", presence: presence("user-one") } satisfies RealtimePresenceEnvelope;
    expect(realtimeSequenceDecision(JSON.stringify(envelope), 7)).toEqual({ kind: "presence", envelope, needsRefresh: false });
  });

  it("catches up after even one missed write without treating the roster as a replay", () => {
    const roster = { channel: "presence", type: "presence.snapshot", campaignId: "campaign-one", timestamp: "2026-07-13T00:00:01.000Z", presences: [] };
    expect(realtimeSequenceDecision({ ...roster, eventSequence: 8 }, 7)).toMatchObject({ kind: "presence", needsRefresh: true });
    for (const eventSequence of [undefined, 7, 6, 7.5, "8", Number.MAX_SAFE_INTEGER + 1]) {
      expect(realtimeSequenceDecision({ ...roster, eventSequence }, 7)).toMatchObject({ kind: "presence", needsRefresh: false });
    }
    expect(realtimeSequenceDecision({ ...roster, type: "presence.updated", eventSequence: 9 }, 7)).toMatchObject({ needsRefresh: false });
  });
});

describe("a live connection waiting for its authorized snapshot", () => {
  const roster = {
    channel: "presence", type: "presence.snapshot", campaignId: "campaign-one",
    timestamp: "2026-07-13T00:00:00.000Z", eventSequence: 10, presences: [presence("user-one")]
  } satisfies RealtimePresenceEnvelope;

  it("keeps the latest presence roster and compares the subscription cursor with the first read", () => {
    const opening = openingRealtime(roster.campaignId);
    opening.receive(roster);
    opening.receive({ ...roster, campaignId: "other", presences: [], eventSequence: 999 });
    opening.receive({ ...roster, type: "presence.joined", presence: presence("user-two") });
    opening.receive({ ...roster, type: "presence.left", presence: presence("user-one") });
    expect(opening.afterSnapshot(9)).toEqual({ needsRefresh: true, presences: [presence("user-two")] });
    expect(opening.afterSnapshot(10).needsRefresh).toBe(false);
    expect(opening.afterSnapshot(11).needsRefresh).toBe(false);
  });

  it("re-reads writes during the first response without replaying their payloads or losing a gap", () => {
    const opening = openingRealtime(roster.campaignId);
    opening.receive(roster);
    opening.receive({ type: "chat.created", sequence: 11, payload: { body: "late clue" } });
    expect(opening.afterSnapshot(10)).toEqual({ needsRefresh: true, presences: roster.presences });
    opening.receive({ type: "actor.updated", sequence: 14 });
    opening.receive({ type: "chat.created", sequence: 11 });
    expect(opening.afterSnapshot(13).needsRefresh).toBe(true);
    expect(opening.afterSnapshot(14).needsRefresh).toBe(false);
  });
});

describe("applyPresenceEnvelope", () => {
  it("replaces from snapshots, upserts updates, and removes departures", () => {
    const snapshot = { channel: "presence", type: "presence.snapshot", campaignId: "campaign-one", timestamp: "2026-07-13T00:00:00.000Z", presences: [presence("user-two", "Zara"), presence("user-one", "Ari")] } satisfies RealtimePresenceEnvelope;
    expect(applyPresenceEnvelope([], snapshot).map((item) => item.userId)).toEqual(["user-one", "user-two"]);

    const updated = { channel: "presence", type: "presence.updated", campaignId: "campaign-one", timestamp: "2026-07-13T00:00:02.000Z", presence: { ...presence("user-two", "Bea"), connectionCount: 2 } } satisfies RealtimePresenceEnvelope;
    const current = applyPresenceEnvelope(snapshot.presences, updated);
    expect(current.find((item) => item.userId === "user-two")?.connectionCount).toBe(2);

    const left = { ...updated, type: "presence.left" } satisfies RealtimePresenceEnvelope;
    expect(applyPresenceEnvelope(current, left).map((item) => item.userId)).toEqual(["user-one"]);
  });
});

describe("updatePresenceRoster", () => {
  const current = { presences: [presence("user-one")], scenes: ["scene-one"] };
  const timestamp = "2026-07-13T00:00:16.000Z";
  const heartbeat = {
    channel: "presence", type: "presence.updated", campaignId: "campaign-one", timestamp,
    presence: { ...presence("user-one"), lastSeenAt: timestamp }
  } satisfies RealtimePresenceEnvelope;

  it("keeps the rendered table stable for timestamp-only heartbeats while raw events retain the timestamp", () => {
    expect(updatePresenceRoster(current, heartbeat)).toBe(current);
    expect(current.presences[0]?.lastSeenAt).toBe("2026-07-13T00:00:01.000Z");
    expect(applyPresenceEnvelope(current.presences, heartbeat)).toEqual([heartbeat.presence]);
  });

  it.each([
    { displayName: "New name" }, { role: "gm" }, { connectionCount: 2 }, { connectedAt: timestamp },
    { activeSceneIds: ["scene-two"] }, { activeSceneIds: ["scene-one", "scene-two"] }, { activeSceneIds: [] }
  ])("keeps changes reported by a heartbeat %j", (change) => {
    const participant = { ...heartbeat.presence, ...change };
    const result = updatePresenceRoster(current, { ...heartbeat, presence: participant });
    expect(result.presences).toEqual([participant]);
    expect(result.scenes).toBe(current.scenes);
  });

  it("applies full snapshots, joins, newly seen participants and departures", () => {
    const snapshot = { channel: "presence", type: "presence.snapshot", campaignId: "campaign-one", timestamp, presences: [heartbeat.presence] } satisfies RealtimePresenceEnvelope;
    expect(updatePresenceRoster(current, snapshot).presences).toEqual(snapshot.presences);
    expect(updatePresenceRoster(current, { ...heartbeat, type: "presence.joined" }).presences).toEqual(snapshot.presences);
    expect(updatePresenceRoster({ presences: [] as CampaignPresence[] }, heartbeat).presences).toEqual(snapshot.presences);
    expect(updatePresenceRoster(current, { ...heartbeat, type: "presence.left" }).presences).toEqual([]);
  });
});


describe("events received while a reconnect snapshot is pending", () => {
  const wire = (sequence: number, type = "chat.message.created") => JSON.stringify({ sequence, type });

  it("drains only the contiguous suffix once, including moves that need a separate vision update", () => {
    const pending = reconnectEvents();
    const seen: number[] = [];
    for (const n of [7, 8, 8, 9, 10, 10, 11]) pending.receive(wire(n, n === 10 ? "token.moved" : undefined));
    const replay = (data: unknown) => {
      const event = data as { sequence: number; type: string };
      seen.push(event.sequence);
      return event.type === "token.moved" ? "vision" as const : "applied" as const;
    };
    expect(pending.drain(8, replay)).toEqual({ sequence: 11, needsRefresh: false });
    expect(pending.drain(11, replay)).toEqual({ sequence: 11, needsRefresh: false });
    expect(seen).toEqual([9, 10, 11]);
  });

  it.each(["gap", "snapshot", "ignored"] as const)("stops before an unsafe suffix after %s", reason => {
    const pending = reconnectEvents();
    pending.receive(wire(7));
    if (reason !== "gap") pending.receive(wire(8, "membership.changed"));
    pending.receive(wire(9));
    const seen: number[] = [];
    const outcome = pending.drain(6, value => {
      const { sequence } = value as { sequence: number };
      seen.push(sequence);
      return sequence === 8 && reason !== "gap" ? reason : "applied";
    });
    expect(seen).toEqual(reason === "gap" ? [7] : [7, 8]);
    expect(outcome).toEqual({ sequence: 7, needsRefresh: true });
    expect(pending.drain(9, () => "applied")).toEqual({ sequence: 9, needsRefresh: false });
  });

  it("bounds retained data during failed reads and clears a batch on a new connection", () => {
    const pending = reconnectEvents();
    const unexpected = () => { throw new Error("A partial batch was replayed"); };
    for (let i = 1; i <= 10_000; i++) pending.receive(wire(i));
    expect(pending.drain(0, unexpected).needsRefresh).toBe(true);
    pending.receive("x".repeat(512 * 1024 + 1));
    expect(pending.drain(0, unexpected).needsRefresh).toBe(true);
    pending.receive(wire(1));
    pending.clear();
    expect(pending.drain(0, unexpected)).toEqual({ sequence: 0, needsRefresh: false });
    pending.receive(wire(1));
    expect(pending.drain(0, () => "applied")).toEqual({ sequence: 1, needsRefresh: false });
  });
});

it("crosses an authorized skip only when the cursor covers every earlier event", () => {
  const frame = { type: "chat.message.created", filteredFrom: 7, sequence: 10 };
  for (const last of [6, 7, 8, 9]) expect(realtimeSequenceDecision(frame, last).kind).toBe("contiguous");
  expect(realtimeSequenceDecision(frame, 5).kind).toBe("gap");
  expect(realtimeSequenceDecision(frame, 10).kind).toBe("duplicate");
  for (const filteredFrom of [-1, 0, 1.2, NaN, "7", 8, undefined]) {
    expect(realtimeSequenceDecision({ ...frame, filteredFrom }, 6).kind).toBe("gap");
  }
  const pending = reconnectEvents();
  pending.receive(JSON.stringify(frame));
  expect(pending.drain(7, () => "applied")).toEqual({ sequence: 10, needsRefresh: false });
});
