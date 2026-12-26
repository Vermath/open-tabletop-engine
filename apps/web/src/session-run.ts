import { runStepLimits, type CampaignSession, type CampaignSessionStep } from "@open-tabletop/api-contracts";
import type { CampaignMemberInfo } from "./api.js";
import { readDevicePreference, writeDevicePreference } from "./device-preference.js";
import { t } from "./i18n.js";
import { opaqueMutationKey } from "./shared-mutation.js";
import { devicePreferenceKeyForSeat, localDraftKeyForSeat } from "./table-seat.js";
import { emptyPartyRoll, partyRollDraft, submittedPartyRoll, type PartyRollDraft } from "./party-roll-state.js";
import { createDeviceDraft } from "./use-device-draft.js";

export type Step = CampaignSessionStep;
export type RollStep = Extract<Step, { kind: "roll" }>;

export function stepActions(): Record<Step["kind"], string> {
  return {
    note: t("Private cue"), roll: t("Party roll"), scene: t("Open scene"),
    encounter: t("Open encounter"), handout: t("Show handout"), rewards: t("Rewards"), recap: t("Session recap"),
  };
}

export function changeStepAction(step: Step, kind: Step["kind"]): Step {
  const { id, title, note, recapNote } = step;
  const base = { id, title, note, recapNote };
  return kind === "roll" ? { ...base, kind, rollId: emptyPartyRoll().rollId } : { ...base, kind };
}

/** Intentionally keep the GM title, note and recap text out of the public instruction. */
export function plannedRoll(step: RollStep, key: string): PartyRollDraft {
  return {
    ...emptyPartyRoll(step.rollId), key, instruction: step.instruction ?? "",
    dc: step.dc === undefined ? "" : String(step.dc), recipients: step.recipients ?? [],
  };
}

/** Keep an unconfirmed command separate from both the plan and the regular
 * party-roll editor. Do not persist its contents before the GM chooses Send. */
export function plannedRollEditor(member: CampaignMemberInfo, sessionId: string, step: RollStep) {
  const action = stepReceiptId(step);
  const key = opaqueMutationKey("session-roll", [sessionId, action]);
  const draftKey = localDraftKeyForSeat("party-roll", member, sessionId, action);
  const editor = createDeviceDraft<PartyRollDraft>(draftKey, () => plannedRoll(step, ""),
    (value): value is PartyRollDraft => partyRollDraft(value, key) && !!submittedPartyRoll(value),
    (draft) => draft.key === key ? draft : undefined);
  return { key, editor };
}

export function agendaLines(agenda: string) {
  return agenda.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

/** Keep a supplementary character together if it lands on the title boundary. */
export function splitAgendaLine(line: string) {
  const title = line.slice(0, runStepLimits.title).replace(/[\uD800-\uDBFF]$/, "");
  return { title, note: line.slice(title.length) };
}

export function canConvertAgenda(lines: string[]) {
  return !!lines.length && lines.length <= runStepLimits.count &&
    lines.every((line) => splitAgendaLine(line).note.length <= runStepLimits.note);
}

/** Old plans can be run immediately. Never write the derived steps back on a read. */
export function playableSteps(session: CampaignSession): Step[] {
  if (session.runSteps?.length) return session.runSteps;
  return [
    ...agendaLines(session.agenda).map((title, index) => ({ id: "line-" + index, title, kind: "note" as const })),
    ...session.sceneIds.map((targetId) => ({ id: "scene-" + targetId, title: t("Linked scene"), kind: "scene" as const, targetId })),
    ...session.encounterIds.map((targetId) => ({ id: "encounter-" + targetId, title: t("Linked encounter"), kind: "encounter" as const, targetId })),
  ];
}

/** Persist only an opaque reference to the planned action, never a cue or a player's name.
 * Changing prose preserves a receipt. Changing the action invalidates it. */
export function stepReceiptId(step: Step) {
  const target = step.kind === "roll" ? [step.rollId, step.dc, step.instruction?.trim() ?? "",
    step.recipients?.map((row) => [row.actorId, row.recipientVersion]).sort() ?? []] : "targetId" in step ? step.targetId : undefined;
  return opaqueMutationKey("step", [step.id, step.kind, target]);
}

export type RunPosition = {
  stepId?: string;
  finished?: boolean;
  sent: { actionId: string; requestId?: string }[];
  skipped?: string[];
};

export function validPosition(value: unknown): value is RunPosition {
  if (!value || typeof value !== "object") return false;
  const { stepId, finished, sent, skipped } = value as RunPosition;
  return (stepId === undefined || typeof stepId === "string") && (finished === undefined || typeof finished === "boolean")
    && (skipped === undefined || (Array.isArray(skipped) && skipped.every((id) => typeof id === "string")))
    && Array.isArray(sent) && sent.length <= runStepLimits.count && sent.every((row) => row
      && typeof row.actionId === "string" && (row.requestId === undefined || typeof row.requestId === "string"));
}

export function currentStep(steps: Step[], position: RunPosition) {
  const index = steps.findIndex((step) => step.id === position.stepId);
  // A GM can append to a live plan from Wrap up, even if it started empty.
  return position.finished ? index + 1 : Math.max(0, index);
}

function activeReceipts(receipts: RunPosition["sent"], steps: Step[]) {
  const actions = new Set(steps.filter((row) => row.kind === "roll" || row.kind === "handout").map(stepReceiptId));
  return receipts.filter((row) => actions.delete(row.actionId));
}

export function pinStep(position: RunPosition, steps: Step[], index: number): RunPosition {
  const sent = activeReceipts(position.sent, steps);
  const ids = new Set(steps.map((row) => row.id));
  const skipped = position.skipped?.filter((id) => ids.has(id));
  const step = steps[Math.max(0, index)];
  return step ? { sent, skipped, stepId: step.id } : { sent, skipped, finished: true, stepId: steps.at(-1)?.id };
}

/** Tabs keep their own place. A navigation in another tab must not forget
 * which actions this seat has already sent for the current plan. */
export function withSavedReceipts(key: string, position: RunPosition, steps: Step[]): RunPosition {
  const saved = readDevicePreference(key, validPosition);
  if (!saved?.sent.length) return position;
  const sent = activeReceipts([...position.sent, ...saved.sent], steps);
  if (sent.length === position.sent.length && sent.every((row, index) => row === position.sent[index])) return position;
  return { ...position, sent };
}

export interface SessionRun {
  key: string;
  position: RunPosition;
  unsaved?: boolean;
  focusCue?: boolean;
}

export function runKey(member: CampaignMemberInfo, session: CampaignSession) {
  if (session.status !== "live" || session.campaignId !== member.campaignId || !member.permissions.includes("campaign.update")) return;
  return devicePreferenceKeyForSeat("run-session", member, session.id);
}

export function resumeSession(member: CampaignMemberInfo, session: CampaignSession, onRun: (run: SessionRun) => void, at?: string) {
  const key = runKey(member, session);
  if (!key) return;
  const steps = playableSteps(session);
  const position = readDevicePreference(key, validPosition) ?? { sent: [] };
  const start = at ? steps.findIndex((step) => step.id === at) : currentStep(steps, position);
  const next = pinStep(position, steps, start);
  onRun({ key, position: next, focusCue: true, unsaved: !!at && !writeDevicePreference(key, next) });
}

export function notesWithClue(notes: string, clue: string) {
  const line = clue.trim();
  if (!line || ("\n" + notes.replace(/\r\n/g, "\n") + "\n").includes("\n" + line.replace(/\r\n/g, "\n") + "\n")) return notes;
  return notes + (notes && !notes.endsWith("\n") ? "\n" : "") + line;
}
