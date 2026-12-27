import type { AudioCueLayer } from "@open-tabletop/api-contracts/audio-cue";
import type { AudioTrack } from "@open-tabletop/core";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { deskKey, previewTracks } from "./audio-cues.js";
import { listeningDevice } from "./audio-listening.js";
import type { PlaybackStatus } from "./audio-player.js";
import { heroVoice } from "./hero-voices.js";

function saveData() {
  const navigator = globalThis.navigator as (Navigator & { connection?: { saveData?: boolean } }) | undefined;
  return navigator?.connection?.saveData === true;
}

export function useLocalAudio(campaignId: string, userId: string, panelOpen: boolean, canManage: boolean) {
  const key = deskKey(campaignId, userId);
  const device = useMemo(() => listeningDevice(key + ":listen", saveData()), [key]);
  const { prefs, saved } = useSyncExternalStore(device.subscribe, device.snapshot, device.snapshot);
  const [preview, setPreview] = useState<{ key: string; name: string; tracks: AudioTrack[]; voice: boolean }>();
  const [issue, setIssue] = useState<{ key: string; status: PlaybackStatus }>();
  const resumeRef = useRef<(() => void) | undefined>(undefined);
  const audition = preview?.key === key && panelOpen && canManage && !prefs.muted && prefs.masterVolume > 0 &&
    (!preview.voice || prefs.files) ? preview : undefined;
  const onPreviewEnded = useCallback((track: AudioTrack) => {
    setPreview(current => current?.voice && current.tracks[0] === track ? undefined : current);
  }, []);

  useEffect(() => {
    if (!audition) { setPreview(undefined); return; }
    // Voice previews end with the media. Only cap a stalled request so it can't take over the mix indefinitely.
    const timer = window.setTimeout(() => setPreview(current => current === audition ? undefined : current),
      audition.voice ? 30_000 : 12_000);
    return () => window.clearTimeout(timer);
  }, [audition]);

  const { change } = device;
  const onStatus = useCallback((status: PlaybackStatus) => setIssue({ key, status }), [key]);
  const status = issue?.key === key ? issue.status : "ready";

  return {
    playback: { ...prefs, readDevice: device.snapshot, keyScope: key, preview: audition?.tracks, resumeRef, onStatus, onPreviewEnded, status },
    listening: {
      auditionName: audition?.name,
      sessionOnly: !saved,
      onMasterVolumeChange: (masterVolume: number) => change({ masterVolume }),
      onToggleMuted: () => change({ muted: !prefs.muted }),
      onFiles: (files: boolean) => change({ files }),
      onMapSounds: (mapSounds: boolean) => change({ mapSounds }),
      onLinked: (linked: boolean) => change({ linked }),
      onAudition: (name: string, layers: AudioCueLayer[], tracks: AudioTrack[]) => {
        if (!canManage || !panelOpen || prefs.muted || !prefs.masterVolume) return;
        const clips = previewTracks(layers, tracks, new Date().toISOString());
        const voice = clips.length === 1 && clips[0]!.kind === "sfx" && Boolean(heroVoice(clips[0]!.url));
        setPreview({ key, name, tracks: clips, voice });
      },
      onEndAudition: () => setPreview(undefined),
    }
  };
}
