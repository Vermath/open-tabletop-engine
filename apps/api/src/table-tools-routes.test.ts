import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createTimestamped, makeArchive, seedState, type EngineEvent, type ScheduleAnswer, type TableTools, type TableToolsCommand,
} from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { archiveWithRegeneratedIds, mergeArchive, stateForArchiveMerge } from "./archive-operations.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { MemoryStateStore, type StateStore } from "./store.js";
import { applyTableToolsCommand, tableToolsForUser } from "./table-tools.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const peer = "usr_peer";
const observer = "usr_observer";
const campaignId = "camp_demo";
const base = "/api/v1/campaigns/" + campaignId;
const path = base + "/table-tools";
const epoch = new Date(0).toISOString();
const initialPoll = {
  action: "poll.start", expectedUpdatedAt: epoch, question: "Which path?", choices: ["Moor", "Pass"], concealed: true,
} as const;
const initialTimer = { action: "timer.start", label: "Falling bridge", seconds: 300, expectedUpdatedAt: epoch } as const;
const initialClock = { action: "clock.add", label: "Vault alarm", segments: 6, color: "jade", expectedUpdatedAt: epoch } as const;
const target = ({ id, updatedAt }: { id: string; updatedAt: string }) => ({ id, expectedUpdatedAt: updatedAt });

function seats() {
  const state = seedState();
  for (const [userId, role] of [[peer, "player"], [observer, "observer"]] as const) {
    state.users.push(createTimestamped("usr", { id: userId, displayName: userId }));
    state.members.push(createTimestamped("mem", { campaignId, userId, role }));
    state.organizationMembers.push(createTimestamped("orgmem", { organizationId: "org_demo", userId, role: "member" }));
  }
  return new MemoryStateStore(state);
}

async function harness(store: StateStore = seats()) {
  const app = await buildApp({ store, rateLimit: { enabled: false } });
  const get = (userId = gm, url = path) => app.inject({ method: "GET", url, headers: { "x-user-id": userId } });
  const post = (userId: string, payload: object, key: string = randomUUID(), url = path) =>
    app.inject({ method: "POST", url, headers: { "x-user-id": userId, "idempotency-key": key }, payload });
  const act = async (userId: string, command: TableToolsCommand, key?: string) => {
    const result = await post(userId, command, key);
    expect(result.statusCode, result.body.slice(0, 400)).toBe(200);
    return result.json<TableTools>();
  };
  const socket = async (userId: string) => {
    await app.ready();
    const client = new Socket();
    const connection = await app.injectWS("/api/v1/realtime?campaignId=" + campaignId + "&userId=" + userId, wsUpgradeContext(client));
    const events: EngineEvent<TableTools>[] = [];
    connection.on("message", (raw: unknown) => {
      const event = JSON.parse(String(raw));
      if (event.type === "tableTools.updated") events.push(event);
    });
    return { events, close: () => { connection.terminate(); client.destroy(); } };
  };
  return { store, app, get, post, act, socket };
}

describe("live table tools", () => {
  it("accepts concurrent seat answers, guards each answer and closing revision, and excludes unavailable seats", async () => {
    const { app, store, get, post, act } = await harness();
    try {
      const start = { action: "ready.start", expectedUpdatedAt: epoch } as const;
      expect((await app.inject({ method: "POST", url: path, headers: { "x-user-id": gm }, payload: start })).statusCode).toBe(400);
      expect((await post(gm, { action: "ready.start" })).statusCode).toBe(400);
      expect((await post(player, start)).statusCode).toBe(403);
      expect((await post(observer, start)).statusCode).toBe(403);
      expect((await get(player, "/api/v1/campaigns/other/table-tools")).statusCode).not.toBe(200);
      expect((await post(player, { action: "pause.request" }, randomUUID(), "/api/v1/campaigns/other/table-tools")).statusCode).not.toBe(200);
      const first = await act(gm, start, "start-ready");
      const check = first.readyCheck!;
      expect((await post(gm, start)).statusCode).toBe(409);
      const answer = { action: "ready.answer", id: check.id, answer: "ready", expectedUpdatedAt: null } as const;
      expect((await post(gm, answer)).statusCode).toBe(403);
      expect((await post(observer, answer)).statusCode).toBe(403);
      expect((await post(player, { ...answer, userId: peer })).statusCode).toBe(400);
      await Promise.all([act(player, answer), act(peer, { ...answer, answer: "wait" })]);
      const current = (await get(gm, base + "/snapshot?historyLimit=1")).json().tableTools as TableTools;
      expect(current.readyCheck?.responses).toEqual(expect.arrayContaining([
        expect.objectContaining({ userId: player, answer: "ready" }), expect.objectContaining({ userId: peer, answer: "wait" }),
      ]));
      expect((await post(gm, { action: "ready.close", ...target(check) })).statusCode).toBe(409);
      expect((await post(peer, answer)).statusCode).toBe(409);
      const previous = current.readyCheck!.responses.find((entry) => entry.userId === peer)!;
      const changed = await act(peer, { ...answer, expectedUpdatedAt: previous.updatedAt });
      expect(changed.readyCheck!.responses.map((row) => row.answer)).toEqual(["ready", "ready"]);
      const replay = await post(gm, start, "start-ready");
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.json().readyCheck).toEqual(changed.readyCheck);
      expect((await post(gm, initialTimer, "start-ready")).statusCode).toBe(409);
      store.state.users.find((user) => user.id === peer)!.disabledAt = new Date().toISOString();
      expect((await get()).json().readyCheck.responses).toHaveLength(1);
      const closed = await act(gm, { action: "ready.close", ...target(changed.readyCheck!) });
      expect((await post(player, { ...answer, expectedUpdatedAt: changed.readyCheck!.responses[0]!.updatedAt })).statusCode).toBe(409);
      expect((await act(gm, { action: "ready.dismiss", ...target(closed.readyCheck!) })).readyCheck).toBeNull();
    } finally { await app.close(); }
  });

  it("sends private ballots only to their voter, releases totals at close and retains aggregate results", async () => {
    const { app, store, get, post, act, socket } = await harness();
    const host = await socket(gm);
    const watcher = await socket(peer);
    try {
      for (const choices of [["only one"], [" Yes ", "yes"], ["no", " "], Array.from({ length: 7 }, (_, i) => String(i))]) {
        expect((await post(gm, { ...initialPoll, choices })).statusCode).toBe(400);
      }
      const poll = (await act(gm, { ...initialPoll, choices: [...initialPoll.choices] })).poll!;
      const vote = { action: "poll.vote", id: poll.id, choice: 1, expectedUpdatedAt: null } as const;
      expect((await post(player, { ...vote, choice: 2 })).statusCode).toBe(400);
      expect((await post(observer, vote)).statusCode).toBe(403);
      expect((await post(gm, vote)).statusCode).toBe(403);
      const selected = (await act(player, vote, "player-ballot")).poll!;
      expect(selected.myVote?.choice).toBe(1);
      const snapshot = await get(player, base + "/snapshot");
      expect(snapshot.headers["cache-control"]).toBe("private, no-store");
      expect((await get(player)).headers["cache-control"]).toBe("private, no-store");
      expect(snapshot.json().tableTools.poll).toEqual(selected);
      await expect.poll(() => host.events.length).toBe(2);
      await expect.poll(() => watcher.events.length).toBe(2);
      for (const events of [host.events, watcher.events]) {
        expect(events[1]!.sequence).toBe(events[0]!.sequence! + 1);
        expect(events[1]!.payload.poll).toMatchObject({ totalVotes: 1 });
        expect(JSON.stringify(events[1])).not.toMatch(/actorUserId|usr_demo_player|myVote|"votes"|"counts"|"choice":/);
      }
      expect((await get(gm, "/api/v1/scenes/scn_vault_entry/player-preview?userId=" + player)).body).not.toContain("myVote");
      expect((await get(observer, base + "/snapshot")).json().tableTools.poll).toEqual(host.events[1]!.payload.poll);
      const changed = await act(player, { ...vote, choice: 0, expectedUpdatedAt: selected.myVote!.updatedAt });
      expect(changed.poll?.totalVotes).toBe(1);
      expect((await post(player, vote)).statusCode).toBe(409);
      const other = await act(peer, vote);
      expect(other.poll?.totalVotes).toBe(2);
      expect(other.poll?.myVote?.choice).toBe(1);
      expect((await post(player, { action: "poll.close", ...target(other.poll!) })).statusCode).toBe(403);
      const closed = (await act(gm, { action: "poll.close", ...target(other.poll!) })).poll!;
      expect(closed.counts).toEqual([1, 1]);
      expect(closed.votes).toBeUndefined();
      expect(store.state.tableTools[0]!.poll!.votes).toEqual([]);
      expect((await post(player, vote, "player-ballot")).json().poll).toEqual(closed);
      expect((await post(player, vote)).statusCode).toBe(409);
      const saved = await act(gm, { action: "poll.dismiss", ...target(closed) });
      expect(saved.poll).toBeNull();
      expect(saved.recentPolls[0]).toEqual({
        id: poll.id, closedAt: closed.closedAt, question: poll.question, choices: poll.choices, counts: closed.counts,
      });
      const open = await act(gm, { ...initialPoll, choices: ["Yes", "No"], concealed: false, expectedUpdatedAt: saved.updatedAt });
      await act(player, { ...vote, id: open.poll!.id });
      const named = (await get(peer)).json().poll;
      expect(named.votes).toEqual([{ userId: player, choice: 1 }]);
      expect(named.counts).toEqual([0, 1]);
      expect(named.myVote).toBeUndefined();
      expect((await act(gm, { action: "poll.clearHistory", expectedUpdatedAt: named.updatedAt })).recentPolls).toEqual([]);
      expect(store.state.idempotencyRecords.some((record) => record.path === path)).toBe(false);
    } finally { host.close(); watcher.close(); await app.close(); }
  });

  it.each([false, true])("keeps closed participation fixed after restoring a player role and restarting (concealed=%s)", (concealed) => {
    const dir = mkdtempSync(join(tmpdir(), "otte-participation-"));
    const file = join(dir, "tools.sqlite");
    let store = new SqliteStateStore(file, { seedDemo: false });
    try {
      store.state = seats().state;
      const member = (userId: string) => store.state.members.find((row) => row.campaignId === campaignId && row.userId === userId)!;
      const act = (userId: string, command: TableToolsCommand) => applyTableToolsCommand(store.state, member(userId), command);
      const check = act(gm, { action: "ready.start", expectedUpdatedAt: epoch }).readyCheck!;
      const poll = act(gm, { ...initialPoll, choices: ["East", "West"], concealed, expectedUpdatedAt: check.updatedAt }).poll!;
      for (const userId of [player, peer]) {
        act(userId, { action: "ready.answer", id: check.id, answer: "ready", expectedUpdatedAt: null });
        act(userId, { action: "poll.vote", id: poll.id, choice: userId === player ? 0 : 1, expectedUpdatedAt: null });
      }
      member(player).role = "observer";
      act(gm, { action: "ready.close", ...target(check) });
      act(gm, { action: "poll.close", ...target(poll) });
      const counts = concealed ? [1, 1] : [0, 1];
      expect(poll.finalCounts).toEqual(counts);
      expect(poll.votes.map((vote) => vote.seatKey)).toEqual(concealed ? [] : [member(peer).id]);
      member(player).role = "player";
      store.save();
      store.close();
      store = new SqliteStateStore(file, { seedDemo: false });

      const returned = tableToolsForUser(store.state, campaignId, player);
      expect(returned.readyCheck?.responses).toEqual([expect.objectContaining({ userId: peer, answer: "ready" })]);
      expect(returned.poll?.counts).toEqual(counts);
      expect(returned.poll?.totalVotes).toBe(concealed ? 2 : 1);
      expect(returned.poll?.myVote).toBeUndefined();
      expect(returned.poll?.votes).toEqual(concealed ? undefined : [{ userId: peer, choice: 1 }]);
      expect(tableToolsForUser(store.state, campaignId, peer).poll?.myVote?.choice).toBe(concealed ? undefined : 1);
      const saved = act(gm, { action: "poll.dismiss", ...target(returned.poll!) });
      expect(saved.recentPolls[0]?.counts).toEqual(counts);
    } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
  });

  it("keeps one concealed ballot across a membership change and bounds the saved history", () => {
    const { state } = seats();
    const host = state.members.find((row) => row.campaignId === campaignId && row.userId === gm)!;
    const member = state.members.find((row) => row.campaignId === campaignId && row.userId === player)!;
    const manage = (command: TableToolsCommand) => applyTableToolsCommand(state, host, command);
    const poll = manage({ ...initialPoll, choices: ["East", "West"] }).poll!;
    const vote = { action: "poll.vote", id: poll.id, choice: 1, expectedUpdatedAt: null } as const;
    applyTableToolsCommand(state, member, vote);
    expect(JSON.stringify(poll.votes)).not.toContain(member.id);
    expect(JSON.stringify(poll.votes)).not.toContain(player);
    member.role = "observer";
    expect(tableToolsForUser(state, campaignId, player).poll?.myVote).toBeUndefined();
    expect(tableToolsForUser(state, campaignId, gm).poll?.totalVotes).toBe(1);
    member.role = "player";
    member.id = "mem_returning";
    const saved = tableToolsForUser(state, campaignId, player).poll!.myVote!;
    expect(saved.choice).toBe(1);
    expect(() => applyTableToolsCommand(state, member, vote)).toThrow("answer changed");
    applyTableToolsCommand(state, member, { ...vote, choice: 0, expectedUpdatedAt: saved.updatedAt });
    state.members = state.members.filter((row) => row.id !== member.id);
    const closed = manage({ action: "poll.close", ...target(poll) }).poll!;
    expect(closed.finalCounts).toEqual([1, 0]);
    let tools = manage({ action: "poll.dismiss", ...target(closed) });
    for (let index = 1; index <= 6; index++) {
      const active = manage({
        ...initialPoll, choices: ["East", "West"], question: "Round " + index, expectedUpdatedAt: tools.updatedAt,
      }).poll!;
      const done = manage({ action: "poll.close", ...target(active) }).poll!;
      tools = manage({ action: "poll.dismiss", ...target(done) });
    }
    expect(tools.recentPolls.map(({ question }) => question)).toEqual(["Round 6", "Round 5", "Round 4", "Round 3", "Round 2"]);
  });

  it("freezes active countdowns for a nameless safety request, including while named responses are visible", async () => {
    const { app, store, post, act, socket } = await harness();
    const host = await socket(gm);
    try {
      expect((await post(player, initialTimer)).statusCode).toBe(403);
      expect((await post(gm, { ...initialTimer, seconds: 86401 })).statusCode).toBe(400);
      const started = await act(gm, initialTimer);
      const check = await act(gm, { action: "ready.start", expectedUpdatedAt: started.updatedAt });
      await act(player, { action: "ready.answer", id: check.readyCheck!.id, answer: "wait", expectedUpdatedAt: null });
      expect((await post(player, { action: "pause.request", userId: player })).statusCode).toBe(400);
      const paused = await act(player, { action: "pause.request" }, "request-pause");
      expect(paused.timer?.remainingMs).toBeGreaterThan(0);
      expect(paused.timer?.endsAt).toBeUndefined();
      await expect.poll(() => host.events.length).toBe(4);
      const alert = host.events.at(-1)!;
      expect(alert.payload.pauseRequestedAt).toBe(paused.pauseRequestedAt);
      expect(Object.keys(alert.payload).sort()).toEqual(["campaignId", "pauseRequestedAt", "serverNow", "timer", "updatedAt"]);
      expect(JSON.stringify(alert)).not.toMatch(/actorUserId|usr_demo_player|mem_demo_player|readyCheck/);
      const repeated = await act(observer, { action: "pause.request" });
      expect(repeated.updatedAt).toBe(paused.updatedAt);
      const resolve = { action: "pause.resolve", expectedUpdatedAt: paused.pauseRequestedAt! } as const;
      expect((await post(player, resolve)).statusCode).toBe(403);
      expect((await post(gm, { ...resolve, expectedUpdatedAt: epoch })).statusCode).toBe(409);
      expect((await post(gm, { action: "timer.resume", ...target(paused.timer!) })).statusCode).toBe(409);
      const resolved = await act(gm, resolve);
      expect(resolved.pauseRequestedAt).toBeNull();
      expect(resolved.timer).toEqual(paused.timer);
      const retry = await post(player, { action: "pause.request" }, "request-pause");
      expect(retry.headers["idempotency-replayed"]).toBe("true");
      expect(retry.json().pauseRequestedAt).toBeNull();
      const resumed = await act(gm, { action: "timer.resume", ...target(paused.timer!) });
      expect(resumed.timer?.endsAt).toBeDefined();
      expect((await post(gm, { action: "timer.clear", ...target(paused.timer!) })).statusCode).toBe(409);
      expect((await act(gm, { action: "timer.clear", ...target(resumed.timer!) })).timer).toBeNull();
      expect(store.state.idempotencyRecords.some((record) => record.path === path)).toBe(false);
    } finally { host.close(); await app.close(); }
  });

  it("bases timer pause and resume on precise server milliseconds and rejects pauses after expiry", () => {
    const state = seedState();
    const manager = state.members[0]!;
    const now = vi.spyOn(Date, "now");
    const start = Date.parse("2026-12-14T10:00:00.000Z");
    try {
      now.mockReturnValue(start);
      const timer = applyTableToolsCommand(state, manager, initialTimer).timer!;
      expect(Date.parse(timer.endsAt!)).toBe(start + 300000);
      now.mockReturnValue(start + 59999);
      const paused = applyTableToolsCommand(state, manager, { action: "timer.pause", ...target(timer) }).timer!;
      expect(paused.remainingMs).toBe(240001);
      now.mockReturnValue(start + 600000);
      const resumed = applyTableToolsCommand(state, manager, { action: "timer.resume", ...target(paused) }).timer!;
      expect(Date.parse(resumed.endsAt!)).toBe(start + 840001);
      now.mockReturnValue(start + 840001);
      expect(() => applyTableToolsCommand(state, manager, { action: "timer.pause", ...target(resumed) })).toThrow("running");
      const reset = applyTableToolsCommand(state, manager, { action: "timer.restart", ...target(resumed) }).timer!;
      expect(Date.parse(reset.endsAt!)).toBe(start + 1140001);
    } finally { now.mockRestore(); }
  });

  it("guards clock progress and carries only progress clocks through archives and campaign duplication", async () => {
    const { app, store, get, post, act } = await harness();
    try {
      expect((await post(player, initialClock)).statusCode).toBe(403);
      for (const segments of [1, 13, 3.5, "4"]) expect((await post(gm, { ...initialClock, segments })).statusCode).toBe(400);
      const [one, retry] = await Promise.all([act(gm, initialClock, "alarm-clock"), act(gm, initialClock, "alarm-clock")]);
      expect(one.clocks).toEqual(retry.clocks);
      const clock = one.clocks[0]!;
      expect((await post(gm, { action: "clock.set", ...target(clock), filled: 7 })).statusCode).toBe(400);
      const { clocks } = await act(gm, { action: "clock.set", ...target(clock), filled: 6 });
      expect(clocks).toHaveLength(1);
      expect((await post(gm, { action: "clock.set", ...target(clock), filled: 1 })).statusCode).toBe(409);
      const named = await act(gm, { action: "clock.edit", ...target(clocks[0]!), label: campaignId, color: "ember" });
      expect((await get(player)).json().clocks).toEqual(named.clocks);
      const poll = await act(gm, { ...initialPoll, choices: ["East", "West"], expectedUpdatedAt: named.updatedAt });
      await act(player, { action: "poll.vote", id: poll.poll!.id, choice: 0, expectedUpdatedAt: null });
      await act(observer, { action: "pause.request" });
      const archive = makeArchive(store.state, campaignId);
      expect(archive.data.tableTools).toEqual([]);
      expect(archive.data.tableClocks).toEqual(named.clocks);
      const selected = await get(gm, base + "/export?scope=selected_collections&collections=tableClocks");
      expect(selected.statusCode, selected.body.slice(0, 400)).toBe(200);
      expect(selected.json().data.tableClocks).toEqual(named.clocks);
      expect(selected.json().data.tableTools).toEqual([]);
      const regenerated = archiveWithRegeneratedIds(archive, { userId: gm, organizationId: "org_demo" });
      expect(regenerated.data.tableClocks[0]).toMatchObject({ campaignId: regenerated.data.campaigns[0]!.id, label: campaignId, color: "ember", filled: 6 });
      expect(regenerated.data.tableClocks[0]!.id).not.toBe(clock.id);
      const original = store.state.campaigns.find((item) => item.id === campaignId)!;
      const copied = await post(gm, { expectedUpdatedAt: original.updatedAt, name: "Copy" }, "duplicate-clocks", base + "/duplicate");
      expect(copied.statusCode, copied.body.slice(0, 400)).toBe(201);
      const copiedTools = (await get(gm, "/api/v1/campaigns/" + copied.json().campaign.id + "/table-tools")).json();
      expect(copiedTools).toMatchObject({ clocks: [{ label: campaignId, filled: 6 }], poll: null, pauseRequestedAt: null });
      const remove = { action: "clock.remove", ...target(named.clocks[0]!) } as const;
      expect((await post(gm, remove, "wrong-clock", "/api/v1/campaigns/" + copied.json().campaign.id + "/table-tools")).statusCode).toBe(409);
      expect((await act(gm, remove)).clocks).toEqual([]);
      const before = (await get(player)).json<TableTools>();
      const restored = await post(gm, {
        archive: selected.json(), scope: "selected_collections", collections: ["tableClocks"],
        expectedUpdatedAt: store.state.campaigns.find((row) => row.id === campaignId)!.updatedAt,
      }, "restore-progress", "/api/v1/import/campaign");
      expect(restored.statusCode, restored.body.slice(0, 400)).toBe(200);
      expect((await get(player)).json()).toMatchObject({ clocks: named.clocks, poll: before.poll, pauseRequestedAt: before.pauseRequestedAt });
      const check = () => validateCampaignArchiveShape(archive, { maxAssetBytes: 1024 * 1024 });
      expect(check().ok).toBe(true);
      archive.data.tableClocks[0]!.id = "x".repeat(257);
      expect(check().ok).toBe(false);
      archive.data.tableClocks[0]!.id = clock.id;
      archive.data.tableClocks[0]!.filled = 7;
      expect(check().ok).toBe(false);
      archive.data.tableClocks[0]!.filled = 0;
      archive.data.tableTools.push(store.state.tableTools[0]!);
      expect(check().ok).toBe(false);
    } finally { await app.close(); }
  });

  it("separates a date poll from the private session plan and requests fresh RSVPs for the selected time", async () => {
    const { app, store, get, post, act, socket } = await harness();
    const watcher = await socket(peer);
    try {
      const plan = await post(gm, { title: "Secret betrayal", notes: "Never reveal the vault", sceneIds: ["scn_vault_entry"] },
        "plan-session", base + "/sessions");
      expect(plan.statusCode, plan.body.slice(0, 400)).toBe(200);
      const session = plan.json();
      const url = "/api/v1/campaign-sessions/" + session.id;
      const publish = {
        action: "schedule.publish" as const, sessionId: session.id, expectedUpdatedAt: session.updatedAt, timeZone: "America/New_York",
        label: "Friday game", durationMinutes: 180, times: ["2090-03-04T00:00:00.000Z", "2090-03-17T23:00:00.000Z"],
      };
      expect((await post(player, publish)).statusCode).toBe(403);
      expect((await post(observer, publish)).statusCode).toBe(403);
      expect((await post(gm, { ...publish, expectedUpdatedAt: epoch })).statusCode).toBe(409);
      expect((await post(gm, { ...publish, sessionId: "other" })).statusCode).toBe(409);
      for (const patch of [
        { timeZone: "No/Zone" }, { durationMinutes: 0 }, { times: [] }, { times: [epoch] },
        { times: [publish.times[0], "2090-03-03T19:00:00-05:00"] }, { times: ["2090-03-04T00:00:59.000Z"] },
      ]) expect((await post(gm, { ...publish, ...patch })).statusCode).toBe(400);
      const shared = (await act(gm, publish, "share-dates")).schedules[0]!;
      expect((await post(gm, publish)).statusCode).toBe(409);
      expect((await get(gm, url)).json().scheduledFor).toBeUndefined();
      const reply = { action: "schedule.reply" as const, id: shared.id, expectedUpdatedAt: null, answers: ["yes", "maybe"] as ScheduleAnswer[] };
      expect((await post(peer, { ...reply, answers: ["yes"] })).statusCode).toBe(400);
      expect((await post(peer, { ...reply, userId: player })).statusCode).toBe(400);
      await Promise.all([act(player, reply, "choose-date"), act(observer, { ...reply, answers: ["no", "yes"] })]);
      await expect.poll(() => watcher.events.length).toBe(3);
      const wire = JSON.stringify(watcher.events);
      for (const hidden of [session.id, session.title, session.notes, "scn_vault_entry", player, "replies", "myReply", "actorUserId"]) {
        expect(wire).not.toContain(hidden);
      }
      const mine = (await get(player, base + "/snapshot")).json().tableTools.schedules[0];
      expect(mine.myReply.answers).toEqual(["yes", "maybe"]);
      expect(mine).not.toHaveProperty("replies");
      expect(mine).not.toHaveProperty("sessionId");
      expect((await post(player, reply)).statusCode).toBe(409);
      await act(player, { ...reply, expectedUpdatedAt: mine.myReply.updatedAt, answers: ["maybe", "yes"] });
      const current = (await get(gm)).json<TableTools>().schedules[0]!;
      expect(current.counts).toEqual([{ yes: 0, no: 1, maybe: 1 }, { yes: 2, no: 0, maybe: 0 }]);
      expect(current.replies).toEqual(expect.arrayContaining([{ userId: observer, answers: ["no", "yes"] }, { userId: player, answers: ["maybe", "yes"] }]));
      const confirm = { action: "schedule.confirm" as const, ...target(current), sessionId: session.id, expectedSessionUpdatedAt: session.updatedAt, choice: 1 };
      expect((await post(player, confirm)).statusCode).toBe(403);
      expect((await post(gm, { ...confirm, expectedSessionUpdatedAt: epoch })).statusCode).toBe(409);
      expect((await post(gm, { ...confirm, ...target(shared) })).statusCode).toBe(409);
      const final = (await act(gm, confirm, "final-time")).schedules[0]!;
      expect(final.id).not.toBe(current.id);
      expect(final.times).toEqual([publish.times[1]]);
      expect(final.replies).toEqual([]);
      expect((await post(player, reply)).statusCode).toBe(409);
      const rsvp = await act(player, { ...reply, id: final.id, answers: ["yes"] });
      expect(rsvp.schedules[0]?.myReply?.answers).toEqual(["yes"]);
      expect((await post(gm, confirm, "final-time")).json().schedules[0].counts[0].yes).toBe(1);
      const saved = (await get(gm, url)).json();
      expect(saved.scheduledFor).toBe(publish.times[1]);
      expect(saved.notes).toBe(session.notes);
      expect(saved.updatedAt).not.toBe(session.updatedAt);
      const archive = makeArchive(store.state, campaignId);
      expect(archive.data.campaignSessions.find((item) => item.id === saved.id)?.scheduledFor).toBe(saved.scheduledFor);
      expect(archive.data.tableTools).toEqual([]);
      const patch = await app.inject({
        method: "PATCH", url, headers: { "x-user-id": gm, "idempotency-key": "date-edit" },
        payload: { expectedUpdatedAt: saved.updatedAt, scheduledFor: publish.times[0] },
      });
      expect(patch.statusCode).toBe(409);
      const live = await post(gm, { expectedUpdatedAt: saved.updatedAt }, "begin-game", url + "/start");
      expect(live.statusCode).toBe(200);
      expect((await get(player)).json().schedules).toEqual([]);
      expect((await post(gm, { ...publish, expectedUpdatedAt: live.json().updatedAt })).statusCode).toBe(409);
      const completed = await post(gm, { expectedUpdatedAt: live.json().updatedAt }, "end-game", url + "/complete");
      expect(completed.statusCode).toBe(200);
      expect((await get(player, base + "/snapshot")).json().campaignSessions.some((item: { id: string }) => item.id === saved.id)).toBe(false);
    } finally { watcher.close(); await app.close(); }
  });

  it("lets a GM post one date directly, withdraw it without losing the private time, and retire replaced sessions", async () => {
    const { app, store, get, post, act } = await harness();
    try {
      const session = (await post(gm, { title: "Planning" }, "single-date", base + "/sessions")).json();
      const publish = {
        action: "schedule.publish" as const, sessionId: session.id, expectedUpdatedAt: session.updatedAt, label: "Game night",
        timeZone: "Europe/Paris", durationMinutes: 90, times: ["2090-07-10T17:00:00.000Z"],
      };
      const shared = (await act(gm, publish)).schedules[0]!;
      const withdraw = { action: "schedule.withdraw", ...target(shared) } as const;
      expect((await post(player, withdraw)).statusCode).toBe(403);
      const response = await act(peer, { action: "schedule.reply", id: shared.id, answers: ["no"], expectedUpdatedAt: null });
      expect((await post(gm, withdraw)).statusCode).toBe(409);
      const removed = await act(gm, { ...withdraw, ...target(response.schedules[0]!) });
      expect(removed.schedules).toEqual([]);
      const saved = (await get(gm, "/api/v1/campaign-sessions/" + session.id)).json();
      expect(saved.scheduledFor).toBe(publish.times[0]);
      await act(gm, { ...publish, expectedUpdatedAt: saved.updatedAt });
      const archive = makeArchive(store.state, campaignId);
      archive.data.campaignSessions.find((row) => row.id === session.id)!.scheduledFor = "2090-07-11T17:00:00.000Z";
      const detached = stateForArchiveMerge(store.state, archive);
      mergeArchive(detached, archive);
      expect(tableToolsForUser(detached, campaignId, player).schedules).toEqual([]);
      expect(tableToolsForUser(store.state, campaignId, player).schedules).toHaveLength(1);
    } finally { await app.close(); }
  });

  it("round-trips live state and retry digests through a SQLite restart", async () => {
    const dir = mkdtempSync(join(tmpdir(), "otte-tools-"));
    const file = join(dir, "tools.sqlite");
    let store = new SqliteStateStore(file);
    try {
      const first = await harness(store);
      try {
        const clock = await first.act(gm, initialClock, "persist-clock");
        const timer = await first.act(gm, { ...initialTimer, expectedUpdatedAt: clock.updatedAt });
        const poll = await first.act(gm, { ...initialPoll, choices: ["East", "West"], expectedUpdatedAt: timer.updatedAt });
        await first.act(player, { action: "poll.vote", id: poll.poll!.id, choice: 1, expectedUpdatedAt: null });
        await first.act(player, { action: "pause.request" });
      } finally { await first.app.close(); }
      store.close();
      store = new SqliteStateStore(file);
      const tools = tableToolsForUser(store.state, campaignId, player);
      expect(tools.poll?.myVote?.choice).toBe(1);
      expect(tools.timer?.remainingMs).toBeGreaterThan(0);
      expect(tools.pauseRequestedAt).toBeTruthy();
      const second = await harness(store);
      try {
        const retry = await second.post(gm, initialClock, "persist-clock");
        expect(retry.headers["idempotency-replayed"]).toBe("true");
        expect(retry.json().clocks).toHaveLength(1);
        expect(retry.json().poll.myVote).toBeUndefined();
      } finally { await second.app.close(); }
    } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
  });
});
