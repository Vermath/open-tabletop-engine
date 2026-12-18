import type { TableSchedule } from "@open-tabletop/api-contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo, CampaignSessionInfo } from "./api.js";
import { writeLocalDraft } from "./local-draft-storage.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import { sessionDraftFromSession, sessionDraftPayload } from "./session-desk-panel.js";
import { sessionCalendar } from "./table-schedule-calendar.js";
import { ScheduleComposer, validDateDraft } from "./table-schedule-composer.js";
import { TableDatesPanel } from "./table-schedule-panel.js";
import { bestTimes, localMinute, matchingInstants, weekLater } from "./table-schedule-time.js";
import { tableToolsStatus, type ReceivedTableTools } from "./table-tools-state.js";

const now = "2027-01-01T00:00:00.000Z";
const later = "2027-11-07T06:30:00.000Z";
const start = Date.parse(now);
const times = [later, "2027-11-09T18:30:00.000Z"];
const plan: TableSchedule = {
  id: "date-1", sessionId: "secret-session", label: "Ember game", durationMinutes: 150, timeZone: "America/New_York",
  times, createdAt: now, updatedAt: now, counts: [{ yes: 1, maybe: 1, no: 0 }, { yes: 2, maybe: 0, no: 0 }],
  replies: [{ userId: "private-player", answers: ["maybe", "yes"] }],
};
const confirmed: TableSchedule = { ...plan, times: [later], counts: [plan.counts[0]!] };
const tools: ReceivedTableTools = {
  campaignId: "camp", updatedAt: now, serverNow: now, receivedAt: start, pauseRequestedAt: null,
  timer: null, readyCheck: null, poll: null, recentPolls: [], clocks: [], schedules: [plan],
};
const session = {
  id: "secret-session", campaignId: "camp", number: 4, title: "Secret route", notes: "Reveals the vault", agenda: "",
  updatedAt: now, createdAt: now, status: "planned", sceneIds: [], encounterIds: [], createdBy: "gm", updatedBy: "gm",
} satisfies CampaignSessionInfo;

describe("time zone aware session planning", () => {
  it("refuses skipped hours, offers both repeated hours and accepts half- and quarter-hour offsets", () => {
    expect(matchingInstants("2027-03-14T02:30", "America/New_York")).toEqual([]);
    const fallback = matchingInstants("2027-11-07T01:30", "America/New_York");
    expect(fallback).toEqual(["2027-11-07T05:30:00.000Z", later]);
    expect(fallback.map((time) => localMinute(time, "America/Los_Angeles"))).toEqual(["2027-11-06T22:30", "2027-11-06T23:30"]);
    expect(matchingInstants("2026-04-05T01:45", "Australia/Lord_Howe")).toEqual(["2026-04-04T14:45:00.000Z", "2026-04-04T15:15:00.000Z"]);
    expect(matchingInstants("2027-06-14T21:30", "Asia/Kathmandu")).toEqual(["2027-06-14T15:45:00.000Z"]);
    expect(matchingInstants("2027-02-29T21:30", "UTC")).toEqual([]);
  });

  it("holds the same local time across a clock change and preserves a saved instant during unrelated edits", () => {
    const from = "2027-03-10T19:00";
    expect(weekLater(from)).toBe("2027-03-17T19:00");
    expect(matchingInstants(from, "America/New_York")).toEqual(["2027-03-11T00:00:00.000Z"]);
    expect(matchingInstants(weekLater(from), "America/New_York")).toEqual(["2027-03-17T23:00:00.000Z"]);
    const scheduledFor = "2027-11-07T06:30:37.000Z";
    const draft = sessionDraftFromSession({ ...session, scheduledFor });
    expect(sessionDraftPayload({ ...draft, notes: "Changed" }).scheduledFor).toBe(scheduledFor);
    expect(sessionDraftPayload({ ...draft, scheduledFor: "" }).scheduledFor).toBeNull();
  });

  it("highlights all tied options while ignoring past choices and support-free polls", () => {
    expect(bestTimes(plan, start)).toEqual([1]);
    const tied = { ...plan, counts: [plan.counts[0]!, plan.counts[0]!] };
    expect(bestTimes(tied, start)).toEqual([0, 1]);
    expect(bestTimes(tied, Date.parse(later))).toEqual([1]);
    expect(bestTimes({ ...confirmed, counts: [{ yes: 0, no: 3, maybe: 0 }] }, start)).toEqual([]);
    expect(bestTimes({ ...plan, counts: [{ yes: 2, no: 0, maybe: 1 }, { yes: 2, no: 1, maybe: 0 }] }, start)).toEqual([0]);
  });

  it("exports only the confirmed public event with CRLF folding, escaping and exact UTC endpoints", () => {
    expect(() => sessionCalendar(plan)).toThrow("final time");
    const label = "Guild, dusk; west\\gate\r\nATTENDEE:test " + "🗺".repeat(34);
    const calendar = sessionCalendar({ ...confirmed, label });
    expect(calendar.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(calendar.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(calendar).toContain("DTSTART:20271107T063000Z\r\nDTEND:20271107T090000Z");
    expect(calendar).not.toMatch(/secret-session|private-player|\r\nATTENDEE|ORGANIZER|METHOD/);
    expect(calendar.replace(/\r\n /g, "")).toContain("SUMMARY:Guild\\, dusk\\; west\\\\gate\\nATTENDEE:test " + "🗺".repeat(34));
    for (const line of calendar.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });
});

describe("dates at the table", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("recovers a repeated hour and an incomplete seat reply without publishing either", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    } });
    const draft = { label: "Autumn", zone: "America/New_York", duration: "120", revision: now,
      options: [{ local: "2027-11-07T01:30", instant: later }] };
    writeLocalDraft("session-dates", draft);
    const send = vi.fn(async () => true);
    const html = renderToStaticMarkup(<ScheduleComposer draftKey="session-dates" now={start} session={session} busy={false}
      onSend={send} onClose={() => {}} />);
    expect(html).toContain("Draft restored from this device");
    expect(html).toMatch(/checked="" value="2027-11-07T06:30:00.000Z"/);
    expect(validDateDraft({ ...draft, zone: "Nowhere/Here" })).toBe(false);
    expect(validDateDraft({ ...draft, options: [null] })).toBe(false);
    expect(validDateDraft({ ...draft, options: [] })).toBe(false);
    const seat: CampaignMemberInfo = { id: "mem", userId: "person", campaignId: "camp", active: true, role: "player",
      user: { id: "person", displayName: "Player" }, createdAt: now, updatedAt: now, permissions: ["campaign.read"] };
    writeLocalDraft(localDraftKeyForSeat("session-reply", seat, plan.id)!, { answers: ["yes", null], revision: null });
    const options = { canManage: false, seat, busy: false, send, now: start, tools };
    const restored = renderToStaticMarkup(<TableDatesPanel {...options} />);
    expect(restored).toContain("Draft restored from this device");
    expect(restored).toMatch(/disabled="">Save availability/);
    expect(restored).toContain('aria-pressed="true"');
    const other = renderToStaticMarkup(<TableDatesPanel {...options} seat={{ ...seat, id: "fresh" }} />);
    expect(other).not.toContain("Draft restored");
    expect(other).not.toContain('aria-pressed="true"');
    const updated = { ...plan, myReply: { updatedAt: now, answers: ["no", "no"] as ("no")[] } };
    const stale = renderToStaticMarkup(<TableDatesPanel {...options} tools={{ ...tools, schedules: [updated] }} />);
    expect(stale).toContain("You replied elsewhere");
    expect(send).not.toHaveBeenCalled();
  });

  it("starts with an independent public name and keeps a planner’s notes private", () => {
    const form = renderToStaticMarkup(<ScheduleComposer now={start} session={session} busy={false} onSend={async () => true} onClose={() => {}} />);
    expect(form).toContain("Session 4");
    expect(form).not.toContain(session.title);
    expect(form).not.toContain(session.notes);
    expect(form).toContain("Ask availability");
  });

  it("prioritizes unanswered dates, shows a changeable RSVP and keeps names out of the public response controls", () => {
    const common = { canManage: false, busy: false, send: async () => true, now: start };
    expect(tableToolsStatus(tools, "player", 2, 0)).toMatchObject({ tab: "dates", text: "Dates?" });
    const dates = renderToStaticMarkup(<TableDatesPanel {...common} tools={tools} />);
    expect(dates).toContain("Save availability");
    expect(dates).not.toMatch(/private-player|secret-session|calendar file/);
    const single = { ...tools, schedules: [confirmed] };
    expect(tableToolsStatus(single, "player", 2, 0)).toMatchObject({ tab: "dates", text: "RSVP" });
    const saved = { ...tools, schedules: [{ ...confirmed, myReply: { answers: ["yes" as const], updatedAt: now } }] };
    const rsvp = renderToStaticMarkup(<TableDatesPanel {...common} tools={saved} />);
    expect(rsvp).toContain("RSVP saved");
    expect(rsvp).toContain("Save calendar file");
    expect(tableToolsStatus(saved, "player", 2, 0)).toMatchObject({ tab: "dates", text: "Dates" });
    expect(tableToolsStatus(single, "player", 2, 0, Date.parse(later)).text).toBe("");
  });
});
