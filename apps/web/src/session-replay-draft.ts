import { useMemo } from "react";
import type { CampaignMemberInfo } from "./api.js";
import type { SessionRecapScope } from "./session-recap.js";
import { CAPTION_LIMIT, initialReplayDraft, INTRO_LIMIT, REPLAY_LIMIT, replayJournal, type Replay, type ReplayAudience, type ReplayDraft } from "./session-replay.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import { useDeviceDraft } from "./use-device-draft.js";

/** Keep user edits and references only. No chat, roll results or combat transcript. */
interface SavedReplay {
  audience: ReplayAudience;
  start: string;
  end: string;
  title: string;
  intro: string;
  captions: Array<[string, string]>;
  picked?: string[];
  previousPicks?: string[];
  notes: Array<{ key: string; at: string }>;
}

export function saveReplayEdits(draft: ReplayDraft, scope: SessionRecapScope, audience: ReplayAudience): SavedReplay {
  return {
    audience, start: scope.startsAt.toISOString(), end: scope.endsAt.toISOString(), title: draft.title, intro: draft.intro,
    captions: [...draft.captions], picked: draft.picked && [...draft.picked],
    previousPicks: draft.previousPicks && [...draft.previousPicks],
    notes: draft.notes.map(({ key, at }) => ({ key, at })),
  };
}

const momentKey = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 512;
function validPicks(value: unknown) {
  return value === undefined || (Array.isArray(value) && value.length <= REPLAY_LIMIT && value.every(momentKey));
}

export function validReplayEdits(value: unknown, audience: ReplayAudience): value is SavedReplay {
  if (!value || typeof value !== "object") return false;
  const draft = value as SavedReplay;
  return draft.audience === audience
    && typeof draft.start === "string" && typeof draft.end === "string" && Date.parse(draft.start) <= Date.parse(draft.end)
    && typeof draft.title === "string" && draft.title.length <= 120 && typeof draft.intro === "string" && draft.intro.length <= INTRO_LIMIT
    && validPicks(draft.picked) && validPicks(draft.previousPicks)
    && Array.isArray(draft.captions) && draft.captions.every((row) => Array.isArray(row) && row.length === 2
      && momentKey(row[0]) && typeof row[1] === "string" && row[1].length <= CAPTION_LIMIT)
    && Array.isArray(draft.notes) && draft.notes.every((note) => note && momentKey(note.key) && note.key.startsWith("highlights:")
      && typeof note.at === "string" && Number.isFinite(Date.parse(note.at)));
}

export function restoreReplayEdits(saved: SavedReplay): ReplayDraft {
  return {
    title: saved.title, intro: saved.intro,
    captions: new Map(saved.captions),
    picked: saved.picked && new Set(saved.picked), previousPicks: saved.previousPicks && new Set(saved.previousPicks),
    notes: saved.notes.map(({ key, at }) => ({ key, at, kind: "Note", text: "", original: "" })),
  };
}

export function useReplayDraft(seat: CampaignMemberInfo | undefined, current: SessionRecapScope, audience: ReplayAudience) {
  const key = localDraftKeyForSeat("session-recap", seat, current.session?.id ?? "campaign", audience);
  const [saved, setSaved, device] = useDeviceDraft<SavedReplay | undefined>(key, undefined,
    (value): value is SavedReplay => validReplayEdits(value, audience));
  const scope = useMemo(() => {
    if (!saved || current.session) return current;
    // A separate recap may have been shared since this edit. Reopen the
    // original time window, then intersect picks with the latest seat view.
    return { ...current, startsAt: new Date(saved.start), endsAt: new Date(saved.end) };
  }, [current, saved?.start, saved?.end]);
  const draft = useMemo(() => saved ? restoreReplayEdits(saved) : initialReplayDraft(scope, audience), [saved, scope, audience]);
  return {
    draft, scope, edited: !!saved, status: device.status,
    canKeep: () => !saved || device.hasStoredCopy(),
    update: (next: ReplayDraft) => setSaved(saveReplayEdits(next, scope, audience)),
    discard: () => !saved || device.discard(undefined),
    clear: () => device.reset(undefined),
  };
}

export interface BlockedReplayDiscard {
  blocked: ReplayAudience;
  discarded?: ReplayAudience;
}

/** Check an uncertain copy first. The two keys cannot be removed atomically,
 * so report any completed removal and leave the refused editor available. */
export function discardReplayDrafts(
  copies: Record<ReplayAudience, Pick<ReturnType<typeof useReplayDraft>, "edited" | "canKeep" | "discard">>,
): BlockedReplayDiscard | undefined {
  const first = copies.gm_only.canKeep() ? "public" : "gm_only";
  const second = first === "public" ? "gm_only" : "public";
  if (!copies[first].discard()) return { blocked: first };
  if (!copies[second].discard()) return { blocked: second, discarded: copies[first].edited ? first : undefined };
}

type ReplayCopy = Pick<ReturnType<typeof useReplayDraft>, "draft" | "canKeep" | "clear">;

/** Submit only the previewed audience. A delayed response may arrive after
 * another tab has changed or removed the other draft's device copy. */
export async function saveReviewedReplay(
  replay: Replay, audience: ReplayAudience, key: string,
  create: (entry: ReturnType<typeof replayJournal>) => Promise<void>,
  copies: { current: Record<ReplayAudience, ReplayCopy> },
): Promise<ReplayAudience | undefined> {
  const submitted = copies.current[audience];
  await create(replayJournal(replay, audience, key));
  if (copies.current[audience].draft !== submitted.draft) return audience;
  submitted.clear();
  const other = audience === "public" ? "gm_only" : "public";
  if (!copies.current[other].canKeep()) return other;
}
