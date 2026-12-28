import type { ChatMessage, DiceRoll } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import type { Snapshot } from "./api.js";
import { blankCanvasDemoCampaignId as campaignId, blankCanvasDemoUserId as userId, createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { createSnapshotRequests } from "./snapshot-requests.js";

const at = "2026-07-01T12:00:00.000Z";
const author = { campaignId, userId, createdAt: at, updatedAt: at };

function snapshot(eventSequence = 10): Snapshot {
  const table = createBlankCanvasDemoSnapshot(at);
  table.membershipScope = { campaignId, userId, sessionEpoch: 2 };
  table.eventSequence = eventSequence;
  return table;
}

function message(id: string): ChatMessage {
  return { ...author, id, type: "plain", body: id, visibility: "gm_only", recipientUserIds: [] };
}

const roll: DiceRoll = {
  ...author, id: "roll", formula: "1d6", visibility: "gm_only", total: 4,
  terms: [{ type: "die", sides: 6, count: 1, results: [4] }]
};

describe("chat and dice arriving during a campaign read", () => {
  it("keeps the requested scene and replays a weighted draw, edit, deletion and linked roll in order", () => {
    const requests = createSnapshotRequests();
    const read = requests.start();
    const next = snapshot(11);
    next.scenes[0]!.name = "Freshly loaded scene";
    next.chat = [message("edit"), message("delete")];
    const draw: ChatMessage = {
      ...message("draw"), type: "system", body: "A silver key", rollableTableId: "loot",
      tableDraws: [{ tableId: "loot", tableUpdatedAt: at, entryIndex: 2, ticket: 7, ticketCount: 9 }]
    };
    const edited = { ...message("edit"), body: "Revised text", updatedAt: "2026-07-01T12:01:00.000Z" };
    const linked: ChatMessage = { ...message("result"), type: "roll", rollId: roll.id };
    requests.recordHistory({ kind: "message", message: draw }, 12);
    requests.recordHistory({ kind: "message", message: edited }, 13);
    requests.recordHistory({ kind: "delete", id: "delete" }, 14);
    requests.recordHistory({ kind: "roll", roll }, 15);
    requests.recordHistory({ kind: "message", message: linked }, 16);

    const merged = read.mergeHistory(snapshot(), next, 16);
    expect(merged?.eventSequence).toBe(16);
    expect(merged?.scenes[0]?.name).toBe("Freshly loaded scene");
    expect(merged?.chat).toEqual([edited, draw, linked]);
    expect(merged?.rolls).toEqual([roll]);
    expect(read.current()).toBe(true);
  });

  it("ignores the covered prefix without duplicating a roll or undoing a later edit", () => {
    const requests = createSnapshotRequests();
    const read = requests.start();
    requests.recordHistory({ kind: "message", message: message("one") }, 11);
    requests.recordHistory({ kind: "roll", roll }, 12);
    requests.recordHistory({ kind: "message", message: message("two") }, 14);
    const next = snapshot(13);
    const revised = { ...message("one"), body: "Newer server text" };
    next.chat = [revised];
    next.rolls = [roll];
    const merged = read.mergeHistory(snapshot(), next, 14);
    expect(merged?.chat).toEqual([revised, message("two")]);
    expect(merged?.rolls).toEqual([roll]);
  });

  it.each<[string, (table: Snapshot) => void]>([
    ["campaign", table => { table.membershipScope!.campaignId = "different"; }],
    ["account", table => { table.membershipScope!.userId = "different"; }],
    ["session", table => { table.membershipScope!.sessionEpoch++; }],
    ["replacement membership", table => { table.members[0]!.id = "replacement"; }],
    ["role", table => { table.members[0]!.role = "player"; }],
    ["permissions", table => { table.members[0]!.permissions = ["campaign.read"]; }],
    ["inactive membership", table => { table.members[0]!.active = false; }]
  ])("requires a new authorized read after a change of %s", (_label, change) => {
    const requests = createSnapshotRequests();
    const read = requests.start();
    requests.recordHistory({ kind: "message", message: message("private") }, 11);
    const next = snapshot();
    change(next);
    expect(read.mergeHistory(snapshot(), next, 11)).toBeUndefined();
    expect(read.current()).toBe(false);
    expect(next.chat).toEqual([]);
  });

  it.each([
    { received: 12, latest: 12 },
    { received: 11, latest: 12 }
  ])("rejects a sequence gap with event $received and cursor $latest", ({ received, latest }) => {
    const requests = createSnapshotRequests();
    const read = requests.start();
    requests.recordHistory({ kind: "roll", roll }, received);
    expect(read.mergeHistory(snapshot(), snapshot(), latest)).toBeUndefined();
    expect(read.current()).toBe(false);
  });

  it("does not let a superseded read clear its successor's changes", () => {
    const requests = createSnapshotRequests();
    const first = requests.start();
    const current = requests.start();
    requests.recordHistory({ kind: "message", message: message("latest") }, 11);
    first.finish();
    expect(first.current()).toBe(false);
    expect(current.mergeHistory(snapshot(), snapshot(), 11)?.chat).toEqual([message("latest")]);
    expect(current.current()).toBe(true);
  });

  it.each([200, 201])("bounds the replay window during a burst of %i events", count => {
    const requests = createSnapshotRequests();
    const read = requests.start();
    const next = snapshot();
    next.chat = [message("older")];
    const messages = Array.from({ length: count }, (_, i) => message(String(i)));
    messages.forEach((message, i) => requests.recordHistory({ kind: "message", message }, 11 + i));
    const merged = read.mergeHistory(snapshot(), next, 10 + count);
    if (count === 200) {
      expect(merged?.chat).toEqual(messages);
      expect(read.current()).toBe(true);
    } else {
      expect(merged).toBeUndefined();
      expect(read.current()).toBe(false);
    }
  });
});

it("replays history across private cursors but rejects an unaccounted public event", () => {
  for (const filteredFrom of [11, 12]) {
    const requests = createSnapshotRequests();
    const read = requests.start();
    requests.recordHistory({ kind: "message", message: message("latest") }, 15, filteredFrom);
    const merged = read.mergeHistory(snapshot(), snapshot(), 15);
    if (filteredFrom === 11) expect(merged?.eventSequence).toBe(15);
    else expect(merged).toBeUndefined();
  }
});
