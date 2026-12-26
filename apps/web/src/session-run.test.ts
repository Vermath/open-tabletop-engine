import { runStepLimits, validRunSteps, type CampaignSession } from "@open-tabletop/api-contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { submittedPartyRoll } from "./party-roll-state.js";
import { validSessionPlan } from "./session-plan-draft.js";
import {
  agendaLines, canConvertAgenda, changeStepAction, currentStep, notesWithClue, pinStep, plannedRoll, plannedRollEditor, playableSteps,
  resumeSession, runKey, splitAgendaLine, stepReceiptId, validPosition, withSavedReceipts, type RollStep, type SessionRun, type Step,
} from "./session-run.js";

const timestamps = { createdAt: "2026-06-01T00:00:00Z", updatedAt: "2026-06-02T00:00:00Z" };
const gm: CampaignMemberInfo = {
  ...timestamps, id: "seat", userId: "gm", user: { id: "gm", displayName: "Game Master", email: "gm@example.test" },
  active: true, role: "gm", campaignId: "campaign", permissions: ["campaign.update"],
};
const session: CampaignSession = {
  ...timestamps, id: "session", campaignId: "campaign", title: "The crossing", status: "live", number: 1,
  agenda: "  Follow the trail\r\n \r\nSignal the watch  ", sceneIds: ["bridge"], encounterIds: ["ambush"],
  notes: "", createdBy: gm.userId, updatedBy: gm.userId,
};
const roll: RollStep = {
  id: "roll", kind: "roll", title: "Keep the ambush secret", note: "Hidden watcher", recapNote: "The map is a decoy",
  rollId: "skill-perception", dc: 14, recipients: [{ actorId: "scout", recipientVersion: "a".repeat(64) }],
};
const map: Step = { id: "clue", kind: "handout", title: "Clue", targetId: "map" };

describe("running a live session", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("runs old plans in order without modifying or truncating them, then uses the authored order", () => {
    const steps = playableSteps(session);
    expect(steps.map((step) => step.kind)).toEqual(["note", "note", "scene", "encounter"]);
    expect(steps.map((step) => "targetId" in step ? step.targetId : step.title))
      .toEqual(["Follow the trail", "Signal the watch", "bridge", "ambush"]);
    expect(session).not.toHaveProperty("runSteps");
    expect(playableSteps({ ...session, runSteps: [] })).toEqual(steps);
    expect(playableSteps({ ...session, runSteps: [map, roll] })).toEqual([map, roll]);
    const long = "a".repeat(runStepLimits.title + runStepLimits.note);
    expect(canConvertAgenda(agendaLines(long))).toBe(true);
    expect(canConvertAgenda([long + "!"])).toBe(false);
    const boundary = "a".repeat(runStepLimits.title - 1);
    expect(splitAgendaLine(boundary + "🏰")).toEqual({ title: boundary, note: "🏰" });
    expect(canConvertAgenda([boundary + "🏰" + "n".repeat(runStepLimits.note - 1)])).toBe(false);
    expect(playableSteps({ ...session, agenda: long + "!" })[0]?.title).toBe(long + "!");
    expect(canConvertAgenda(Array<string>(runStepLimits.count + 1).fill("One"))).toBe(false);
    expect(canConvertAgenda(agendaLines("\r\n   "))).toBe(false);
  });

  it("never copies a GM cue into instructions or an unrelated action", () => {
    const draft = plannedRoll(roll, "key");
    expect(draft).toEqual({
      key: "key", rollId: "skill-perception", instruction: "", recipients: roll.recipients, dc: "14", audience: "gm_only", rule: "half",
    });
    expect(plannedRoll({ ...roll, instruction: "Search the path" }, "key").instruction).toBe("Search the path");
    const scene = changeStepAction(roll, "scene");
    expect(scene).toEqual({ id: roll.id, title: roll.title, note: roll.note, recapNote: roll.recapNote, kind: "scene" });
    expect(changeStepAction(scene, "roll")).not.toHaveProperty("recipients");
    expect(changeStepAction(map, "encounter")).not.toHaveProperty("targetId");
  });

  it("keeps only an unconfirmed roll command with its seat and step, then retires it on receipt", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    } });
    const { editor, key } = plannedRollEditor(gm, session.id, roll);
    const edited = { ...editor.snapshot().value, instruction: "Listen by the gate", dc: "17", rule: "all" as const, audience: "recipients" as const };
    editor.setValue(edited);
    expect(values.size).toBe(0);
    editor.setValue({ ...edited, key });
    expect(values.size).toBe(1);
    expect([...values.values()][0]).not.toMatch(/ambush|Hidden watcher|decoy/);
    expect(plannedRollEditor({ ...gm, id: "other" }, session.id, roll).editor.snapshot().status).toBe("idle");
    expect(plannedRollEditor(gm, "another", roll).editor.snapshot().status).toBe("idle");
    expect(plannedRollEditor(gm, session.id, { ...roll, dc: 20 }).editor.snapshot().status).toBe("idle");
    const retry = plannedRollEditor(gm, session.id, { ...roll, title: "Updated title" });
    const pending = retry.editor.snapshot();
    expect(pending.status).toBe("restored");
    expect(pending.value.key).toBe(key);
    expect(submittedPartyRoll(pending.value)).toEqual({
      rollId: roll.rollId, actorIds: ["scout"], expectedRecipients: roll.recipients, instruction: edited.instruction,
      challenge: { dc: 17, rule: "all", audience: "recipients" },
    });
    expect(retry.editor.reset(plannedRoll(roll, ""), pending)).toBe(true);
    expect(values.size).toBe(0);
  });

  it("pins by id, keeps receipts across reordering, and retires receipts after a target change", () => {
    const sent = [roll, map].map((step) => ({ actionId: stepReceiptId(step) }));
    const start = { sent, skipped: [map.id, "deleted"], stepId: roll.id };
    const reordered = [map, { ...roll, title: "New cue" }];
    expect(currentStep(reordered, start)).toBe(1);
    const resumed = pinStep(start, reordered, 1);
    expect(resumed).toEqual({ sent, skipped: [map.id], stepId: roll.id });
    const next = pinStep(start, [{ ...map, targetId: "other" }, { ...roll, dc: 10 }], 2);
    expect(next).toMatchObject({ sent: [], finished: true });
    expect(currentStep(reordered, next)).toBe(2);
    expect(currentStep([map], start)).toBe(0);
    expect(stepReceiptId({ ...roll, recipients: [] })).not.toBe(stepReceiptId(roll));
    expect(stepReceiptId({ ...roll, instruction: "Climb" })).not.toBe(stepReceiptId(roll));
    const recipients = [...roll.recipients!, { actorId: "bard", recipientVersion: "b".repeat(64) }];
    expect(stepReceiptId({ ...roll, recipients, instruction: " Climb " })).toBe(
      stepReceiptId({ ...roll, recipients: [...recipients].reverse(), instruction: "Climb" }));
  });

  it("resumes with the first added step after reaching the end of a live plan", () => {
    const end = pinStep({ sent: [] }, [map], 1);
    expect(currentStep([map], end)).toBe(1);
    expect(currentStep([map, roll, { ...map, id: "last" }], end)).toBe(1);
    expect(currentStep([roll], end)).toBe(0);
    expect(currentStep([map], pinStep({ sent: [] }, [], 0))).toBe(0);
  });

  it("keeps each tab's place while merging only current sent actions for the same seat", () => {
    const key = runKey(gm, session)!;
    const request = { actionId: stepReceiptId(roll), requestId: "request" };
    const shown = { actionId: stepReceiptId(map) };
    const tab = { sent: [request], stepId: map.id, skipped: [roll.id] };
    const other = { sent: [shown, shown], stepId: roll.id };
    vi.stubGlobal("localStorage", { getItem: (name: string) => name === key ? JSON.stringify(other) : null });
    const merged = withSavedReceipts(key, tab, [map, roll]);
    expect(merged).toEqual({ ...tab, sent: [request, shown] });
    expect(withSavedReceipts(key, merged, [map, roll])).toBe(merged);
    expect(withSavedReceipts(key, tab, [{ ...map, targetId: "changed" }, roll])).toBe(tab);
    expect(withSavedReceipts("other", tab, [map, roll])).toBe(tab);
    expect(withSavedReceipts(key, pinStep({ sent: [] }, [map, roll], 2), [map, roll]))
      .toEqual({ finished: true, stepId: roll.id, sent: [shown] });
  });

  it("allows only the current managing seat to resume that table and session", () => {
    const key = runKey(gm, session);
    expect(key).toBeTruthy();
    expect(runKey({ ...gm, permissions: [] }, session)).toBeUndefined();
    expect(runKey({ ...gm, active: false }, session)).toBeUndefined();
    expect(runKey({ ...gm, userId: "other" }, session)).toBeUndefined();
    expect(runKey(gm, { ...session, campaignId: "other" })).toBeUndefined();
    expect(runKey(gm, { ...session, status: "completed" })).toBeUndefined();
    expect(runKey({ ...gm, id: "reissued" }, session)).not.toBe(key);
    expect(runKey({ ...gm, role: "assistant_gm" }, session)).not.toBe(key);
    expect(runKey(gm, { ...session, id: "tomorrow" })).not.toBe(key);
  });

  it("remembers Run from here immediately and stores only identifiers on this device", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => values.get(key), setItem: (key: string, value: string) => values.set(key, value) });
    const run = vi.fn<(state: SessionRun) => void>();
    const plan = { ...session, runSteps: [map, roll] };
    resumeSession(gm, plan, run, roll.id);
    expect(Array.from(values.values())).toEqual([JSON.stringify({ sent: [], stepId: "roll" })]);
    resumeSession(gm, plan, run);
    expect(run.mock.lastCall?.[0].position.stepId).toBe(roll.id);
    resumeSession({ ...gm, id: "other" }, plan, run);
    expect(run.mock.lastCall?.[0].position.stepId).toBe(map.id);
    resumeSession({ ...gm, permissions: [] }, plan, run);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("keeps running if device storage is blocked or invalid", () => {
    vi.stubGlobal("localStorage", { getItem: () => "{", setItem: () => { throw new Error("blocked"); } });
    const run = vi.fn<(state: SessionRun) => void>();
    resumeSession(gm, session, run, "line-1");
    expect(run.mock.lastCall?.[0]).toMatchObject({ unsaved: true, position: { stepId: "line-1" } });
    for (const invalid of [null, {}, { sent: [null] }, { sent: [{}] }, { sent: [], skipped: [false] }, { sent: [], finished: 1 }]) {
      expect(validPosition(invalid)).toBe(false);
    }
  });

  it("appends a clue once, preserving existing Markdown and matching full lines only", () => {
    expect(notesWithClue("Gate closed.  ", "  Gate  ")).toBe("Gate closed.  \nGate");
    expect(notesWithClue("Gate\r\nOpen", " Gate ")).toBe("Gate\r\nOpen");
    expect(notesWithClue("Gate\n", "Open")).toBe("Gate\nOpen");
    expect(notesWithClue("Gate", " \n ")).toBe("Gate");
    expect(notesWithClue("", "Open")).toBe("Open");
  });

  it("can restore a recoverable unfinished draft without submitting it to the server", () => {
    const runSteps = [{ ...roll, title: "", dc: 0 }];
    const draft = { title: "", scheduledFor: "", agenda: "", notes: "", sceneIds: [], encounterIds: [], runSteps };
    const saved = { draft, requestKey: "a".repeat(36), timeZone: "UTC" };
    expect(validSessionPlan(saved)).toBe(true);
    expect(validRunSteps(runSteps)).toBe(false);
    expect(validSessionPlan({ ...saved, draft: { ...draft, runSteps: [{ ...roll, kind: "unknown" }] } })).toBe(false);
  });
});
