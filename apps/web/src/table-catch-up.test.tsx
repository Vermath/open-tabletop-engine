import type { ChatMessage, DiceRoll, TableTools } from "@open-tabletop/api-contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { TableCatchUpPanel } from "./table-catch-up-panel.js";
import { synchronizePosition } from "./table-catch-up-position.js";
import {
  advanceCursor, boardPosition, catchUpProjection, changesSince, loadPosition, pendingChecks, pendingHandouts,
  savePosition, type CatchUpContext, type CatchUpCursor,
} from "./table-catch-up.js";

const campaignId = "camp";
const userId = "player";
const before = "2026-11-08T04:40:00.000Z";
const after = "2026-11-08T05:20:00.000Z";
const time = { createdAt: after, updatedAt: after };
const seat: CampaignMemberInfo = {
  id: "member", campaignId, userId, active: true, role: "player", createdAt: before, updatedAt: before,
  user: { id: userId, displayName: "Aster", email: "irrelevant" },
  permissions: ["campaign.read", "chat.read", "journal.read", "scene.read", "actor.read", "dice.roll", "chat.write"],
};
const line: ChatMessage = {
  ...time, id: "line", campaignId, userId: "gm", type: "plain", body: "Cross the bridge", visibility: "public", recipientUserIds: [],
};
const roll: DiceRoll = {
  ...time, campaignId, userId: "gm", id: "roll", formula: "1d20+5", label: "Secret label", total: 23,
  terms: [{ type: "die", sides: 20, results: [18] }], visibility: "public",
};

function fixture(): CatchUpContext {
  const snapshot = {
    members: [seat], membershipScope: { campaignId, userId, sessionEpoch: 2 }, session: { user: { id: userId } },
    actors: [{ id: "hero", campaignId, ownerUserId: userId }, { id: "npc", campaignId, ownerUserId: "gm" }],
    chat: [
      { ...line }, { ...line, id: "other", campaignId: "other", body: "Secret table" },
      { ...line, id: "own", userId, body: "My own speech" },
      { ...line, id: "whisper", visibility: "whisper", recipientUserIds: [userId], body: "Secret whisper" },
      { ...line, id: "reply", replyToMessageId: "whisper", body: "Secret quote" },
      { ...line, id: "follow", moderationStatus: "follow_up", body: "Secret moderation" },
      { ...line, id: "hidden-link", rollId: "hidden", visibility: "gm_only" },
      { ...line, id: "cast", rollId: "cast" }, { ...line, id: "roll-link", rollId: "roll" },
    ],
    rolls: [{ ...roll }, { ...roll, id: "hidden", total: 902 }, { ...roll, id: "cast", total: 903 },
      { ...roll, id: "orphan", total: 904 }, { ...roll, id: "private", visibility: "gm_only", total: 905 }],
    journals: [
      { ...time, id: "note", campaignId, title: "Belltower", body: "Secret note body", visibility: "public" },
      { ...time, id: "folder", campaignId, title: "Secret folder", visibility: "public", kind: "folder" },
      { ...time, id: "private", campaignId, title: "Secret entry", visibility: "specific_players" },
    ],
    combats: [{ id: "battle", campaignId, active: true, round: 3, turnIndex: 0,
      turnPresentation: {}, combatants: [{ id: "wrong", name: "Secret combatant" }, { id: "hidden", hidden: true, name: "Secret foe" }] }],
    scenes: [{ id: "prep", campaignId, active: false, name: "Secret map" }, { id: "active", campaignId, active: true, name: "The spire" }],
    history: { limit: 25, collections: { chat: { truncated: true, returned: 25, total: 88 } } },
  } as unknown as CatchUpContext["snapshot"];
  return {
    member: seat, snapshot, epoch: 2, connected: true, concealedRollIds: new Set(["cast"]),
    requests: [{ ...time, campaignId, id: "request", label: "Perception", rollId: "perception", recipients: [
      { userId, actorId: "hero", actorName: "Wren" }, { userId: "gm", actorId: "hero", actorName: "Secret other" },
      { userId, actorId: "npc", actorName: "Secret former" }, { userId, actorId: "hero", actorName: "Secret unavailable", unavailable: true },
      { userId, actorId: "hero", actorName: "Secret done", result: { formula: "1d20", total: 8, id: "done" } },
    ] }],
    selectJournal: vi.fn(), selectHandout: vi.fn(), selectScene: vi.fn(), selectInspectorTab: vi.fn(), openChatItem: vi.fn(), openRequest: vi.fn(),
  };
}
function project(context: CatchUpContext) {
  return catchUpProjection(context.snapshot, context.member, context.epoch, context.concealedRollIds)!;
}
afterEach(() => vi.unstubAllGlobals());

describe("returning to a live table", () => {
  it("projects standalone public activity for players and managers, including only revealed, linked rolls", () => {
    const context = fixture();
    for (const role of ["player", "gm"] as const) {
      const view = project({ ...context, member: { ...seat, role } });
      expect(view.timeline.map((item) => item.text)).toEqual(["Cross the bridge", "1d20+5 = 23", "Belltower"]);
      expect(JSON.stringify(view)).not.toMatch(/Secret|My own speech|902|903|904|905|irrelevant/);
      expect(view.partial).toBe(true);
    }
    context.snapshot.chat[0]!.visibility = "whisper";
    context.snapshot.journals[0]!.visibility = "gm_only";
    expect(project(context).timeline.map((row) => row.kind)).toEqual(["roll"]);
    const restricted = project({ ...context, member: { ...seat, permissions: ["campaign.read"] } });
    expect(restricted.timeline).toEqual([]);
    expect(restricted.scene).toBeUndefined();
    expect(restricted.partial).toBe(false);
  });

  it("fails closed for a stale session, inactive membership and mismatched identity", () => {
    const context = fixture();
    expect(project({ ...context, epoch: 1 })).toBeUndefined();
    expect(project({ ...context, member: { ...seat, active: false } })).toBeUndefined();
    expect(project({ ...context, member: { ...seat, campaignId: "new" } })).toBeUndefined();
    expect(project({ ...context, member: { ...seat, userId: "other" } })).toBeUndefined();
    expect(project({ ...context, member: { ...seat, permissions: [] } })).toBeUndefined();
    expect(project({ ...context, member: { ...seat, role: "gm" } }).key).not.toBe(project(context).key);
    expect(project({ ...context, member: { ...seat, id: "rejoined" } }).key).not.toBe(project(context).key);
  });

  it("holds the last connected position while away, until acknowledged, and respects a manual bookmark", () => {
    const view = project(fixture());
    const prior = { ...view, timeline: [], scene: undefined, combat: undefined };
    const mark = boardPosition(prior, Date.parse(before));
    const current = boardPosition(view, Date.parse(after));
    const start: CatchUpCursor = { key: view.key, mode: "live", mark };
    const away = advanceCursor(start, current, false, true);
    expect(away).toMatchObject({ mode: "away", mark });
    const updates = changesSince(view, away.mark);
    expect(updates).toMatchObject({ count: 5, scene: true, combat: true });
    expect(advanceCursor(away, current, true, !!updates.count)).toBe(away);
    expect(advanceCursor(away, current, true, false)).toMatchObject({ mode: "live", mark: current });
    expect(advanceCursor({ ...start, mode: "bookmark" }, current, true, true)).toMatchObject({ mark, mode: "bookmark" });
    expect(advanceCursor(start, current, true, true)).toMatchObject({ mark: current, mode: "live" });
    expect(changesSince(view, current).count).toBe(0);
  });

  it("compares only visible turn identities and detects a round change or ended combat", () => {
    const context = fixture();
    const combat = context.snapshot.combats[0]!;
    const mark = boardPosition(project(context), Date.parse(after));
    combat.turnPresentation = { currentCombatantId: "hidden" };
    expect(changesSince(project(context), mark).combat).toBe(false);
    combat.turnPresentation = { currentCombatantId: "wrong" };
    expect(changesSince(project(context), mark).combat).toBe(true);
    combat.turnPresentation = {};
    combat.round++;
    expect(changesSince(project(context), mark).combat).toBe(true);
    combat.active = false;
    expect(changesSince(project(context), mark).combat).toBe(true);
  });

  it("stores only the visible position, separates seats and tolerates damaged or unavailable storage", () => {
    const context = fixture();
    const view = project(context);
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => store.get(key), setItem: (key: string, value: string) => store.set(key, value) });
    const mark = boardPosition(view, Date.parse(after));
    expect(savePosition(view.key, mark)).toBe(true);
    expect(JSON.parse(store.get(view.key)!)).toEqual({ through: Date.parse(after), scene: "active", combat: "battle", round: 3, turn: "" });
    expect(loadPosition(view.key)).toEqual(mark);
    expect(savePosition(view.key, mark, "bookmark")).toBe(true);
    expect(loadPosition(view.key)).toEqual({ ...mark, bookmarked: true });
    const next = { ...mark, round: 4 };
    expect(savePosition(view.key, next)).toBe(true);
    expect(loadPosition(view.key)).toEqual({ ...mark, bookmarked: true });
    const held = synchronizePosition({ key: view.key, mode: "live", mark: next }, next, loadPosition(view.key));
    expect(held.mode).toBe("bookmark");
    const cleared = synchronizePosition(held, next, undefined);
    expect(cleared.mode).toBe("live");
    expect(advanceCursor(cleared, next, true, false)).toBe(cleared);
    expect(savePosition(view.key, next, "live")).toBe(true);
    expect(loadPosition(view.key)).toEqual(next);
    expect(loadPosition(project({ ...context, member: { ...seat, id: "rejoined" } }).key)).toBeUndefined();
    for (const raw of ["damaged", "null", "{}", JSON.stringify({ ...mark, through: -3 })]) {
      store.set(view.key, raw);
      expect(loadPosition(view.key)).toBeUndefined();
    }
    vi.stubGlobal("localStorage", undefined);
    expect(savePosition(view.key, mark)).toBe(false);
    expect(loadPosition(view.key)).toBeUndefined();
  });

  it("lists only current unread handouts this player can open, outside the public timeline", () => {
    const context = fixture();
    context.member = { ...seat, permissions: [...seat.permissions, "handout.read"] };
    const handout = {
      ...time, id: "note", campaignId, title: "Letter", body: "Private body", visibility: "specific_characters" as const,
      visibleToUserIds: [], visibleToActorIds: ["hero"], tags: [], assetIds: [], readByUserIds: [],
    };
    context.snapshot.handouts = [
      handout, { ...handout, id: "elsewhere", campaignId: "other" },
      { ...handout, id: "read", readByUserIds: [userId] }, { ...handout, id: "targeted", visibleToActorIds: ["npc"] },
      { ...handout, id: "secret", visibility: "gm_only", visibleToUserIds: [userId] },
    ];
    expect(pendingHandouts(context)).toEqual([{ id: "note", title: "Letter" }]);
    expect(pendingHandouts({ ...context, epoch: 3 })).toEqual([]);
    expect(pendingHandouts({ ...context, member: seat })).toEqual([]);
    expect(JSON.stringify(project(context))).not.toContain("Letter");
  });

  it("shows the exact outstanding requests, explains history bounds and withholds content while reconnecting", () => {
    const context = fixture();
    expect(pendingChecks(context)).toEqual([{ id: "request", label: "Perception", actors: ["Wren"] }]);
    expect(pendingChecks({ ...context, requests: context.requests.map((row) => ({ ...row, closedAt: after })) })).toEqual([]);
    expect(pendingChecks({ ...context, member: { ...seat, role: "gm" } })).toEqual([]);
    const view = project(context);
    const since = Date.parse(before);
    const missed = changesSince(view, { through: since, scene: "", combat: "", round: 0, turn: "" });
    const tools: TableTools = {
      campaignId, serverNow: after, updatedAt: after, timer: null, pauseRequestedAt: null,
      poll: { ...time, id: "poll", question: "Which way?", choices: ["East", "West"], concealed: true, totalVotes: 0 },
      readyCheck: { ...time, id: "ready", responses: [] }, recentPolls: [], clocks: [], schedules: [],
    };
    const render = () => renderToStaticMarkup(<TableCatchUpPanel
      review={{ context, view, pending: true, bookmarked: false, since, missed, saved: true, mark: vi.fn() }}
      playerId={userId} tools={tools} now={since} close={vi.fn()} onTool={vi.fn()} onItem={vi.fn()} />);
    const html = render();
    for (const text of ["5 new updates", "Mark as seen", "Ready to continue", "Which way?", "Perception · Wren", "Round 3", "Belltower", "Earlier updates may be missing"]) {
      expect(html).toContain(text);
    }
    expect(html).not.toContain("Secret");
    context.connected = false;
    expect(render()).not.toMatch(/Cross the bridge|Belltower|Which way|Perception/);
  });
});
