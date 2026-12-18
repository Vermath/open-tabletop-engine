import { useState } from "react";
import { isCue, isPlaylist, readAudioDesk, rememberAudio, type AudioDesk, type Playlist, type TableCue } from "./audio-cues.js";
import { inspectLocalDraft } from "./local-draft-storage.js";
import { useDeviceDraft } from "./use-device-draft.js";

type Named = { id: string; name: string };
type InputCheck<T> = (value: unknown) => value is T;
interface Draft<T> { base?: T; value: T }
export type LibraryChange = "saved" | "removed";

function only(value: unknown, allowed: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every((key) => allowed.includes(key));
}

function title(value: Record<string, unknown>): value is Record<string, unknown> & Named {
  return typeof value.id === "string" && value.id !== "draft" &&
    typeof value.name === "string" && value.name.length <= 60;
}

/** Drafts may have an empty title or track list. The same source checks
 * apply as for a completed cue, with no room for URLs or playback state. */
export function cueInput(value: unknown): value is TableCue {
  return only(value, ["id", "name", "mix", "weather", "destinationId"]) && title(value) &&
    isCue({ ...value, id: value.id || "draft", name: value.name.trim() || "draft" }) &&
    only(value.mix, ["music", "ambient", "sfx"]) &&
    Object.values(value.mix).every((source) => only(source, ["ref", "volume"])) &&
    (value.weather == null || only(value.weather, ["kind", "intensity"]));
}

export function playlistInput(value: unknown): value is Playlist {
  return only(value, ["id", "name", "trackIds", "next"]) && title(value) && Array.isArray(value.trackIds) &&
    isPlaylist({ ...value, id: value.id || "draft", name: value.name.trim() || "draft",
      trackIds: value.trackIds.length ? value.trackIds : ["empty"] });
}

export function validAudioEdit<T extends Named>(input: unknown, check: InputCheck<T>): input is Draft<T> {
  if (!only(input, ["base", "value"]) || !check(input.value)) return false;
  return input.value.id ? check(input.base) && input.base.id === input.value.id : input.base === undefined;
}

export function originalChanged<T extends Named>(base: T | undefined, current: T[]) {
  return !!base && JSON.stringify(current.find((item) => item.id === base.id)) !== JSON.stringify(base);
}

/** Recheck the entire library before writing. A different tab may have
 * changed the playlist order while a play command was in flight. */
export function saveAudioDesk(key: string, baseline: AudioDesk, next: AudioDesk, draftKey?: string) {
  const latest = readAudioDesk(key);
  if (JSON.stringify(latest) !== JSON.stringify(baseline)) return { status: "conflict", desk: latest } as const;
  if (rememberAudio(key, next)) return { status: "saved", desk: next } as const;
  // Preserve an existing recovery copy if storage filled up between edits.
  if (draftKey && inspectLocalDraft(draftKey).status === "ready") return { status: "failed", desk: baseline } as const;
  return { status: "temporary", desk: next } as const;
}

/** Opening an editor alone never creates a draft. When another tab has
 * changed the saved original, the existing editor offers to save a copy. */
export function useAudioEdit<T extends Named>(key: string | undefined, check: InputCheck<T>, current: T[], limit: number) {
  const valid = (input: unknown): input is Draft<T> => validAudioEdit(input, check);
  const [stored, write, device] = useDeviceDraft<Draft<T> | undefined>(key, undefined, valid,
    (next) => valid(next) ? next : undefined);
  const [opened, begin] = useState<T>();
  // Browse the library without unmounting the draft or opening a second
  // writer. Only the exact edit the user left can stay folded away.
  const [paused, pause] = useState<Draft<T>>();
  // If the library write succeeded, retry only removing its draft. Keep the
  // exact submitted object so a later edit cannot be hidden or discarded.
  const [completed, setCompleted] = useState<{ draft: Draft<T>; change: LibraryChange }>();
  const cleanup = completed && completed.draft === stored ? {
    change: completed.change,
    retry: device.status === "conflict" ? undefined : () => {
      if (device.discard(undefined)) setCompleted(undefined);
    },
  } : undefined;
  const draft = cleanup ? undefined : stored;
  const browsing = !!draft && paused === draft;
  const base = draft?.base ?? (opened?.id ? opened : undefined);
  const changed = originalChanged(base, current);
  return {
    value: browsing ? undefined : draft?.value ?? opened,
    status: cleanup ? "idle" as const : device.status, begin, changed, cleanup,
    notice: cleanup ? null : device.notice, draftKey: draft ? key : undefined,
    full: (!base || changed) && current.length >= limit,
    update(value: T) {
      if (completed) setCompleted(undefined);
      write({ base, value });
    },
    back() {
      pause(draft);
      begin(undefined);
    },
    resume: browsing ? () => pause(undefined) : undefined,
    discard: draft && !browsing ? () => {
      if (device.discard(undefined)) begin(undefined);
    } : undefined,
    finish(change: LibraryChange) {
      if (draft && !device.discard(undefined)) setCompleted({ draft, change });
      begin(undefined);
    },
  };
}

export type AudioEdit<T extends Named> = ReturnType<typeof useAudioEdit<T>>;
