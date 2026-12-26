import { Children, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CampaignMemberInfo, CampaignSessionInfo } from "./api.js";
import { readLocalDraft, writeLocalDraft } from "./local-draft-storage.js";
import { SessionEditor, sessionDraftFromSession } from "./session-desk-panel.js";
import { useLivePlan, usePlanEditor } from "./session-plan-draft.js";
import { discardReplayDrafts, useReplayDraft } from "./session-replay-draft.js";
import { useTableDraft, validTimerDraft } from "./table-tool-drafts.js";

const start = "2026-10-01T19:00:00.000Z";
const end = "2026-10-01T20:00:00.000Z";
const session: CampaignSessionInfo = {
  id: "session", campaignId: "camp", number: 1, title: "The crossing", status: "planned",
  agenda: "Board the ferry", notes: "", sceneIds: [], encounterIds: [],
  createdBy: "gm", updatedBy: "gm", createdAt: start, updatedAt: end,
};
const seat: CampaignMemberInfo = {
  id: "seat", campaignId: session.campaignId, active: true, role: "gm", userId: "gm",
  user: { id: "gm", displayName: "Game master" }, permissions: ["campaign.read"], createdAt: start, updatedAt: end,
};

let blocked: string | undefined;
beforeEach(() => {
  blocked = undefined;
  const values = new Map<string, string>();
  vi.stubGlobal("window", { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem(key: string) {
      if (blocked && key.endsWith(blocked)) throw new Error("Storage is unavailable");
      values.delete(key);
    },
  } });
});
afterEach(() => { vi.unstubAllGlobals(); });

// Each render opens the real device copies as another tab or a reload would.
function open<T>(read: () => T) {
  let current!: T;
  function Probe() { current = read(); return null; }
  renderToStaticMarkup(<Probe />);
  return current;
}

function clickDiscard(node: ReactNode, label = "Discard draft") {
  let click: (() => void) | undefined;
  function visit(tree: ReactNode) {
    Children.forEach(tree, (child) => {
      if (!isValidElement<{ children?: ReactNode; onClick?(): void }>(child)) return;
      if (child.type === "button" && child.props.children === label) click = child.props.onClick;
      else visit(child.props.children);
    });
  }
  visit(node);
  expect(click).toBeDefined();
  click!();
}

it.each([false, true])("keeps the session plan and retry key until discard succeeds (stale %s)", (stale) => {
  const key = "plan";
  const plan = {
    draft: { ...sessionDraftFromSession(session), agenda: "My edits", expectedUpdatedAt: stale ? start : end },
    requestKey: "00000000-0000-4000-8000-000000000001", timeZone: "UTC",
  };
  writeLocalDraft(key, plan);
  const onDraftChange = vi.fn();
  const onSave = vi.fn();
  const discard = () => clickDiscard(open(() => SessionEditor({
    session, draftKey: key, onDraftChange, nextNumber: 2, scenes: [], encounters: [],
    canManage: true, canStart: false, busy: false, onSave,
    onStart: vi.fn(), onComplete: vi.fn(), onDelete: vi.fn(), onCancel: vi.fn(),
  })), stale ? "Discard draft and load latest" : "Discard draft");

  blocked = key;
  discard();
  expect(onDraftChange).not.toHaveBeenCalled();
  expect(readLocalDraft(key)).toEqual(plan);
  blocked = undefined;
  discard();
  expect(onDraftChange).toHaveBeenCalledOnce();
  expect(readLocalDraft(key)).toBeUndefined();
  expect(onSave).not.toHaveBeenCalled();
});

it("retains in-memory live edits across reopening without giving another seat or session the draft", () => {
  const gm: CampaignMemberInfo = { ...seat, permissions: ["campaign.update"] };
  const live = { ...session, status: "live" as const };
  const plan = open(() => useLivePlan(gm, live, 1))!;
  const reopen = () => open(() => usePlanEditor(plan.key, live, plan));
  const update = vi.fn();
  plan.subscribe(update);
  vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem: () => { throw new Error("Quota exceeded"); } } });
  const limited = open(() => useLivePlan(gm, live, 1))!;
  const edit = { draft: { ...sessionDraftFromSession(live), notes: "Wait for the signal" }, requestKey: "a".repeat(36), timeZone: "UTC" };
  open(() => usePlanEditor(limited.key, live, limited))[1](edit);
  expect(limited.snapshot()).toMatchObject({ value: edit, status: "failed" });
  expect(open(() => usePlanEditor(limited.key, live, limited))[0]).toEqual(edit);
  expect(open(() => useLivePlan(seat, live, 1))).toBeUndefined();
  expect(open(() => useLivePlan(gm, session, 1))).toBeUndefined();
  const other = open(() => useLivePlan({ ...gm, id: "other-seat" }, live, 1))!;
  expect(open(() => usePlanEditor(other.key, live, limited))[0]).toBeUndefined();
  expect(reopen()[0]).toBeUndefined();
  reopen()[1](edit);
  expect(update).toHaveBeenCalledOnce();
  expect(reopen()[0]).toEqual(edit);
  expect(reopen()[2].discard(undefined)).toBe(true);
  expect(plan.snapshot().value).toBeUndefined();
});

it("only dismisses a table tool editor after removing the reviewed draft", () => {
  const initial = { label: "", minutes: "5", seconds: "0" };
  const close = vi.fn();
  const tool = () => open(() => useTableDraft("timer", initial, validTimerDraft, false, close));
  tool().update({ label: "Edited break" });
  const reviewed = tool();
  reviewed.update({ label: "Later edit" });
  clickDiscard(reviewed.notice);
  expect(tool().draft.label).toBe("Later edit");
  blocked = "timer";
  clickDiscard(tool().notice);
  expect(close).not.toHaveBeenCalled();
  blocked = undefined;
  clickDiscard(tool().notice);
  expect(close).toHaveBeenCalledOnce();
  expect(tool().draft).toEqual(initial);
});

function highlights() {
  const scope = { session, startsAt: new Date(start), endsAt: new Date(end) };
  return open(() => ({
    public: useReplayDraft(seat, scope, "public"), gm_only: useReplayDraft(seat, scope, "gm_only"),
  }));
}

function editHighlights() {
  const drafts = highlights();
  drafts.public.update({ ...drafts.public.draft, intro: "Public opening" });
  drafts.gm_only.update({ ...drafts.gm_only.draft, intro: "GM opening" });
  return highlights();
}

it("leaves both highlights intact if another tab changed the GM copy before discard", () => {
  const reviewed = editHighlights();
  const other = highlights().gm_only;
  other.update({ ...other.draft, intro: "New private edit" });
  expect(discardReplayDrafts(reviewed)).toEqual({ blocked: "gm_only" });
  expect(highlights().gm_only.draft.intro).toBe("New private edit");
  expect(highlights().public.draft.intro).toBe("Public opening");
});

it("never removes another tab's newly created draft for an untouched audience", () => {
  const shared = highlights().public;
  shared.update({ ...shared.draft, intro: "Public opening" });
  const reviewed = highlights();
  const other = highlights().gm_only;
  other.update({ ...other.draft, intro: "New private edit" });
  expect(discardReplayDrafts(reviewed)).toBeUndefined();
  expect(highlights().public.edited).toBe(false);
  expect(highlights().gm_only.draft.intro).toBe("New private edit");
});

it.each(["public", "gm_only"])("reports a blocked %s highlights discard and allows retry", (audience) => {
  const reviewed = editHighlights();
  blocked = audience;
  expect(discardReplayDrafts(reviewed)).toEqual(audience === "public"
    ? { blocked: "public" } : { blocked: "gm_only", discarded: "public" });
  const remaining = highlights();
  expect(remaining.public.edited).toBe(audience === "public");
  expect(remaining.gm_only.draft.intro).toBe("GM opening");
  blocked = undefined;
  expect(discardReplayDrafts(remaining)).toBeUndefined();
  expect(highlights().public.edited).toBe(false);
  expect(highlights().gm_only.edited).toBe(false);
});
