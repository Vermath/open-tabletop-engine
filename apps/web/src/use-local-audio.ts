import type { AudioCueLayer } from "@open-tabletop/api-contracts/audio-cue";
import type { AudioTrack } from "@open-tabletop/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { deskKey, previewTracks, readListeningPreferences, rememberAudio, type ListeningPreferences } from "./audio-cues.js";
import type { PlaybackStatus } from "./audio-player.js";

function saveData() {
  const navigator = globalThis.navigator as (Navigator & { connection?: { saveData?: boolean } }) | undefined;
  return navigator?.connection?.saveData === true;
}

export function useLocalAudio(campaignId: string, userId: string, panelOpen: boolean, canManage: boolean) {
  const key = deskKey(campaignId, userId);
  const defaults = useMemo(() => readListeningPreferences(key + ":listen", saveData()), [key]);
  const [edited, setEdited] = useState<{ key: string; prefs: ListeningPreferences; saved: boolean }>();
  const [preview, setPreview] = useState<{ key: string; name: string; tracks: AudioTrack[] }>();
  const [issue, setIssue] = useState<{ key: string; status: PlaybackStatus }>();
  const resumeRef = useRef<(() => void) | undefined>(undefined);
  const prefs = edited?.key === key ? edited.prefs : defaults;
  const audition = preview?.key === key && panelOpen && canManage ? preview : undefined;

  useEffect(() => {
    if (!audition) { setPreview(undefined); return; }
    const timer = window.setTimeout(() => setPreview(undefined), 12_000);
    return () => window.clearTimeout(timer);
  }, [audition]);

  function change(update: Partial<ListeningPreferences>) {
    const next = { ...prefs, ...update };
    setEdited({ key, prefs: next, saved: rememberAudio(key + ":listen", next) });
    if (next.muted || !next.masterVolume) setPreview(undefined);
  }
  const onStatus = useCallback((status: PlaybackStatus) => setIssue({ key, status }), [key]);
  const status = issue?.key === key ? issue.status : "ready";

  return {
    playback: { ...prefs, keyScope: key, preview: audition?.tracks, resumeRef, onStatus, status },
    listening: {
      auditionName: audition?.name,
      sessionOnly: edited?.key === key && !edited.saved,
      onMasterVolumeChange: (masterVolume: number) => change({ masterVolume }),
      onToggleMuted: () => change({ muted: !prefs.muted }),
      onFiles: (files: boolean) => change({ files }),
      onMapSounds: (mapSounds: boolean) => change({ mapSounds }),
      onLinked: (linked: boolean) => change({ linked }),
      onAudition: (name: string, layers: AudioCueLayer[], tracks: AudioTrack[]) => {
        if (!canManage || !panelOpen || prefs.muted || !prefs.masterVolume) return;
        setPreview({ key, name, tracks: previewTracks(layers, tracks, new Date().toISOString()) });
      },
      onEndAudition: () => setPreview(undefined),
    }
  };
}
