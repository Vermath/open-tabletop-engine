import type { TablePoll, TableTimer, TableToolsUpdate } from "@open-tabletop/api-contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo, Snapshot } from "./api.js";
import { writeLocalDraft } from "./local-draft-storage.js";
import { activityKey, timerDuration, validClockDraft, validPollDraft, validTimerDraft } from "./table-tool-drafts.js";
import { TableToolsPanel, watchTableVisibility } from "./table-tools-panel.js";
import { PollPanel, ReadyCheckPanel } from "./table-tools-questions.js";
import { TableClocksPanel, TableTimerPanel } from "./table-tools-time.js";
import {
  countdownLabel, countdownMs, isTableToolsUpdate, tableToolsStatus, withTableTools,
  type ReceivedTableTools,
} from "./table-tools-state.js";

const now = "2026-12-01T12:00:00.000Z";
const later = "2026-12-01T12:00:01.000Z";
const campaignId = "camp";
const userId = "player";
const activity = { id: "activity", createdAt: now, updatedAt: now };
const initial: ReceivedTableTools = {
  campaignId, serverNow: now, receivedAt: 1000, updatedAt: now, pauseRequestedAt: null,
  timer: null, readyCheck: null, poll: null, clocks: [], schedules: [], recentPolls: [],
};
const poll: TablePoll = {
  ...activity, question: "Which path?", choices: ["North", "South"], concealed: true, totalVotes: 1,
};
const timer: TableTimer = { ...activity, label: "Break", seconds: 5, endsAt: "2026-12-01T12:00:05.000Z" };
const readyCheck = { ...activity, responses: [{ userId, answer: "ready" as const, updatedAt: now }] };
const controls = {
  tools: initial, playerId: userId, players: [{ id: userId, name: "Ada" }],
  canManage: false, busy: false, send: async () => true,
};

describe("table visibility for catch-up and countdowns", () => {
  afterEach(() => vi.unstubAllGlobals());

  function watch() {
    const tab = new EventTarget();
    const page = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal("window", tab);
    vi.stubGlobal("document", page);
    const updates: boolean[] = [];
    const stop = watchTableVisibility(visible => updates.push(visible));
    return { tab, page, updates, stop };
  }

  it("marks regular tab switches and a return from the back/forward cache", () => {
    const { tab, page, updates, stop } = watch();
    page.hidden = true;
    page.dispatchEvent(new Event("visibilitychange"));
    page.hidden = false;
    page.dispatchEvent(new Event("visibilitychange"));
    tab.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
    tab.dispatchEvent(new Event("pageshow"));
    stop();
    page.hidden = true;
    page.dispatchEvent(new Event("visibilitychange"));
    expect(updates).toEqual([true, false, true, false, true]);
  });

  it("stops before the final visibility event of a discarded Firefox tab", () => {
    const { tab, page, updates, stop } = watch();
    tab.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: false }));
    page.hidden = true;
    page.dispatchEvent(new Event("visibilitychange"));
    expect(updates).toEqual([true]);
    stop();
  });
});

describe("table tools state", () => {
  it("keeps safety-only updates local to the matching seat and protects newer activity from late HTTP responses", () => {
    const snapshot = { tableTools: { ...initial, poll, readyCheck }, session: { user: { id: userId } } } as Snapshot;
    const safety: TableToolsUpdate = { campaignId, updatedAt: later, serverNow: later, pauseRequestedAt: later, timer: null };
    expect(isTableToolsUpdate(safety)).toBe(true);
    expect(isTableToolsUpdate({ ...safety, poll })).toBe(false);
    expect(isTableToolsUpdate({ ...safety, pauseRequestedAt: true })).toBe(false);
    expect(isTableToolsUpdate({ ...initial, poll, readyCheck })).toBe(true);
    expect(withTableTools(snapshot, safety, "gm")).toBe(snapshot);
    expect(withTableTools(snapshot, { ...safety, campaignId: "other" }, userId)).toBe(snapshot);
    const next = withTableTools(snapshot, safety, userId);
    expect(next.tableTools).toMatchObject({ readyCheck, poll, pauseRequestedAt: later, updatedAt: later });
    expect(withTableTools(next, initial, userId)).toBe(next);
    expect(withTableTools(next, safety, userId)).toBe(next);
  });

  it("uses elapsed local time and the server deadline, even on a skewed device or after sleep", () => {
    const tools = { ...initial, timer };
    expect(countdownMs(tools, 1000)).toBe(5000);
    expect(countdownMs(tools, 3750)).toBe(2250);
    expect(countdownMs(tools, 7_000_000)).toBe(0);
    expect(countdownMs({ ...tools, timer: { ...activity, label: "Break", seconds: 5, remainingMs: 2250 } }, 7_000_000)).toBe(2250);
    expect(countdownLabel(0)).toBe("00:00");
    expect(countdownLabel(61)).toBe("01:01");
    expect(countdownLabel(3602)).toBe("1:00:02");
    expect(countdownLabel(86400)).toBe("24:00:00");
  });

  it("prioritizes safety and unanswered questions over the running countdown", () => {
    const all = { ...initial, readyCheck: { ...activity, responses: [] }, poll, timer };
    expect(tableToolsStatus(all, userId, 1, 5)).toMatchObject({ tab: "ready", text: "Ready?" });
    const ready = { ...all, readyCheck };
    expect(tableToolsStatus(ready, userId, 1, 5)).toMatchObject({ tab: "poll", text: "Vote" });
    const voted = { ...ready, poll: { ...poll, myVote: { choice: 0, updatedAt: now } } };
    expect(tableToolsStatus(voted, userId, 1, 5)).toMatchObject({ tab: "timer", text: "00:05" });
    expect(tableToolsStatus({ ...all, pauseRequestedAt: later }, userId, 1, 5)).toMatchObject({ text: "Pause", tone: "pause" });
    const launch = renderToStaticMarkup(<TableToolsPanel tools={{ ...initial, pauseRequestedAt: later }}
      members={[]} currentUserId={userId} canManage={false} onUpdate={() => {}} />);
    expect(launch).toContain('aria-haspopup="dialog"');
    expect(launch).toContain('role="alert"');
    expect(launch).toContain("Pause requested");
    expect(launch).not.toContain(userId);
  });
});

describe("table activity controls", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("restores unfinished activities for the exact GM seat without posting, voting or starting a timer", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    } });
    const seat: CampaignMemberInfo = {
      ...activity, campaignId, active: true, role: "gm", userId: "gm", user: { id: "gm", displayName: "Game master" },
      permissions: ["campaign.read", "combat.manage"],
    };
    const gm = { ...controls, seat, canManage: true, send: vi.fn(async () => true) };
    writeLocalDraft(activityKey(gm, "table-poll")!, { question: "North or south?", choices: ["North", ""], concealed: true });
    writeLocalDraft(activityKey(gm, "table-timer")!, { label: "Sunset", minutes: "3", seconds: "45" });
    writeLocalDraft(activityKey(gm, "table-clock", "new")!, { label: "Pursuit", color: "sky", segments: 8, revision: null });
    expect(renderToStaticMarkup(<PollPanel {...gm} />)).toContain("North or south?");
    expect(renderToStaticMarkup(<TableTimerPanel {...gm} seconds={0} />)).toContain("Sunset");
    expect(renderToStaticMarkup(<TableClocksPanel {...gm} />)).toContain("Pursuit");
    expect(renderToStaticMarkup(<TableClocksPanel {...gm} />)).toContain("Draft restored from this device");
    for (const other of [{ ...seat, id: "new" }, { ...seat, active: false }, { ...seat, permissions: [] }, { ...seat, campaignId: "elsewhere" }]) {
      expect(renderToStaticMarkup(<PollPanel {...gm} seat={other} />)).not.toContain("North or south?");
    }
    expect(renderToStaticMarkup(<TableTimerPanel {...gm} canManage={false} seconds={0} />)).not.toContain("Sunset");
    expect(gm.send).not.toHaveBeenCalled();
    expect(values.size).toBe(3);
  });

  it("accepts incomplete fields and rejects malformed clocks, out-of-range timers and ballot data", () => {
    const draft = { choices: ["", ""], question: "", concealed: false };
    expect(validPollDraft(draft)).toBe(true);
    expect(validPollDraft({ ...draft, myVote: { choice: 1 } })).toBe(false);
    expect(validPollDraft({ ...draft, choices: ["", null] })).toBe(false);
    expect(validPollDraft({ ...draft, choices: Array(7).fill("a") })).toBe(false);
    const clock = { label: "Sunrise", segments: 6, color: "ember" as const, revision: null };
    expect(validClockDraft(clock)).toBe(true);
    expect(validClockDraft({ ...clock, segments: 90000 })).toBe(false);
    expect(validClockDraft({ ...clock, revision: now })).toBe(false);
    const existing = { ...activity, campaignId, label: clock.label, color: clock.color, segments: 6, filled: 4 };
    expect(validClockDraft(clock, existing)).toBe(false);
    expect(validClockDraft({ ...clock, revision: now }, existing)).toBe(true);
    const duration = (minutes: string, seconds: string) => timerDuration({ minutes, seconds, label: "" });
    expect(validTimerDraft({ minutes: 1, seconds: "0", label: "" })).toBe(false);
    expect(duration("", "1")).toBe(1);
    expect(duration("1440", "0")).toBe(86400);
    for (const [minutes, seconds] of [["", ""], ["1", "-1"], ["0.5", "30"], ["0", "60"], ["1440", "1"]] as const) {
      expect(duration(minutes, seconds)).toBeUndefined();
    }
  });

  it("keeps observers read-only and supplies named replies and a changeable answer for players", () => {
    const tools = { ...initial, readyCheck };
    const viewer = renderToStaticMarkup(<ReadyCheckPanel {...controls} tools={tools} playerId={undefined} />);
    expect(viewer).toContain("Ada");
    expect(viewer).not.toContain("<button");
    const player = renderToStaticMarkup(<ReadyCheckPanel {...controls} tools={tools} />);
    expect(player).toContain('aria-pressed="true"');
    expect(player).toContain("Wait");
    expect(player).not.toContain("Close check");
    const gm = renderToStaticMarkup(<ReadyCheckPanel {...controls} tools={tools} canManage playerId={undefined} />);
    expect(gm).toContain("Close check");
    expect(gm).not.toContain("Your answer");
  });

  it("shows only the seat’s ballot for a concealed poll, then displays totals without names", () => {
    const tools = { ...initial, poll: { ...poll, myVote: { choice: 1, updatedAt: now } } };
    const player = renderToStaticMarkup(<PollPanel {...controls} tools={tools} />);
    expect(player).toContain("You chose South");
    expect(player).not.toContain("table-poll-fill");
    const closed = renderToStaticMarkup(<PollPanel {...controls} tools={{ ...initial, poll: { ...poll, counts: [0, 1], closedAt: later } }} />);
    expect(closed).toContain("Poll closed");
    expect(closed).toContain("table-poll-fill");
    expect(closed).not.toContain("Ada");
    expect(closed).not.toContain("Vote for");
    const open = renderToStaticMarkup(<PollPanel {...controls} tools={{ ...initial, poll: { ...poll, concealed: false, counts: [0, 1], votes: [{ userId, choice: 1 }] } }} />);
    expect(open).toContain("Voting by name");
    expect(open).toContain("Ada");
  });

  it("displays a deadline and segmented progress without exposing GM actions to a player", () => {
    const clock = { ...activity, campaignId, label: "Alarm <trap>", color: "jade" as const, filled: 3, segments: 6 };
    const tools = { ...initial, timer, clocks: [clock] };
    const clocks = renderToStaticMarkup(<TableClocksPanel {...controls} tools={tools} />);
    expect(clocks).toContain('role="meter"');
    expect(clocks).toContain('aria-valuemax="6"');
    expect(clocks).toContain('aria-valuenow="3"');
    expect(clocks).toContain("Alarm &lt;trap&gt;");
    expect(clocks.match(/class="filled"/g)).toHaveLength(3);
    expect(clocks).not.toContain("<button");
    const time = renderToStaticMarkup(<TableTimerPanel {...controls} tools={tools} seconds={0} />);
    expect(time).toContain('role="timer"');
    expect(time).toContain("Time’s up");
    expect(time).not.toContain("<button");
    const frozen = renderToStaticMarkup(<TableTimerPanel {...controls} canManage
      tools={{ ...tools, timer: { ...activity, label: "Break", seconds: 5, remainingMs: 2300 }, pauseRequestedAt: later }} seconds={3} />);
    expect(frozen).toContain("Resume timer");
    expect(frozen).toContain('disabled=""');
  });
});
