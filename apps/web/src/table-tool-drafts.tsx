import type { TableClock } from "@open-tabletop/api-contracts";
import { localDraftKeyForSeat } from "./table-seat.js";
import type { TableToolControls } from "./table-tools-common.js";
import { DeviceDraftNotice, useDeviceDraft } from "./use-device-draft.js";

type ActivityKind = "table-poll" | "table-timer" | "table-clock";

export function activityKey({ seat, tools, canManage }: TableToolControls, kind: ActivityKind, ...scope: string[]) {
  if (!canManage || seat?.campaignId !== tools.campaignId ||
      !seat.permissions.includes("campaign.read") || !seat.permissions.includes("combat.manage")) return;
  return localDraftKeyForSeat(kind, seat, ...scope);
}

/** Persist fields the GM has actually edited. Never persist other players' responses or confirmations. */
export function useTableDraft<T extends object>(key: string | undefined, initial: T, validate: (value: unknown) => value is T,
  busy: boolean, afterDiscard?: () => void) {
  const [saved, setSaved, device] = useDeviceDraft<T | undefined>(key, undefined, validate);
  const reset = () => device.reset(undefined);
  return {
    draft: saved ?? initial,
    update(patch: Partial<T>) {
      if (!busy) setSaved((current) => ({ ...(current ?? initial), ...patch }));
    },
    reset,
    notice: <>
      <DeviceDraftNotice status={device.status} />
      {saved && <button type="button" disabled={busy} className="ghost-button" onClick={() => {
        if (!busy && device.discard(undefined)) afterDiscard?.();
      }}>Discard draft</button>}
    </>,
  };
}

interface PollDraft { question: string; choices: string[]; concealed: boolean }
interface TimerDraft { label: string; minutes: string; seconds: string }
interface ClockDraft extends Pick<TableClock, "label" | "segments" | "color"> {
  revision: string | null;
}

const text = (value: unknown, max: number) => typeof value === "string" && value.length <= max;
const only = (value: object, fields: string[]) => Object.keys(value).every((key) => fields.includes(key));

export function validPollDraft(value: unknown): value is PollDraft {
  if (!value || typeof value !== "object") return false;
  const { question, choices, concealed } = value as PollDraft;
  return only(value, ["question", "choices", "concealed"]) && text(question, 160) && typeof concealed === "boolean" && Array.isArray(choices)
    && choices.length >= 2 && choices.length <= 6 && choices.every((choice) => text(choice, 80));
}

export function validTimerDraft(value: unknown): value is TimerDraft {
  if (!value || typeof value !== "object") return false;
  const { label, minutes, seconds } = value as TimerDraft;
  return only(value, ["label", "minutes", "seconds"]) && text(label, 60) && text(minutes, 16) && text(seconds, 16);
}

export function timerDuration({ minutes, seconds }: TimerDraft) {
  if (!/^\d*$/.test(minutes) || !/^\d*$/.test(seconds) || Number(seconds) >= 60) return;
  const result = Number(minutes) * 60 + Number(seconds);
  return result > 0 && result <= 86400 ? result : undefined;
}

export function validClockDraft(value: unknown, clock?: TableClock): value is ClockDraft {
  if (!value || typeof value !== "object") return false;
  const { label, segments, color, revision } = value as ClockDraft;
  return only(value, ["label", "segments", "color", "revision"]) && text(label, 60) && Number.isInteger(segments) && segments >= 2 && segments <= 12
    && ["gold", "jade", "ember", "sky"].includes(color)
    && (clock ? segments === clock.segments && text(revision, 64) : revision === null);
}
