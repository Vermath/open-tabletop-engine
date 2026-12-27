import type { AudioTrack } from "@open-tabletop/core";
import { Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createAudioPlayer } from "./audio-player.js";
import { heroCaptionMs, heroVoice, type HeroVoice } from "./hero-voices.js";
import { listeningTracks, useAudibleMap } from "./map-audio.js";
import type { useSoundboard } from "./use-soundboard.js";
import "./audio-workspace.css";

export type Playback = ReturnType<typeof useSoundboard>["playback"] & { tracks: AudioTrack[] };

export function audioTrackNameFromFile(file: File): string {
  return file.name.replace(/\.[^.]+$/, "").trim() || file.name || "Uploaded audio";
}

export function AudioPlaybackLayer(props: Playback & { panelOpen: boolean; onToggleMuted(): void }) {
  const player = useRef<ReturnType<typeof createAudioPlayer> | undefined>(undefined);
  const [caption, setCaption] = useState<HeroVoice>();
  const { resumeRef, onStatus, onPreviewEnded, tracks, preview, masterVolume, muted, files, linked } = props;
  const mix = useAudibleMap(props.seat, tracks, props.mapSounds !== false);
  useEffect(() => {
    let timer: number | undefined;
    const next = createAudioPlayer({
      element: () => new Audio(), report: onStatus, onPreviewEnded,
      // File resolution and soundscape workers are only needed for an audible track.
      load: async (state, signal) => (await import("./audio-source.js")).loadSound(state, signal),
      onEffect(track) {
        const voice = heroVoice(track.url);
        if (!voice) return;
        window.clearTimeout(timer);
        setCaption(voice);
        timer = window.setTimeout(() => setCaption(undefined), heroCaptionMs);
      },
    });
    player.current = next;
    resumeRef.current = next.resume;
    return () => {
      window.clearTimeout(timer);
      next.close();
      resumeRef.current = player.current = undefined;
    };
  }, [resumeRef, onStatus, onPreviewEnded]);

  useEffect(() => {
    player.current?.sync(listeningTracks(tracks, mix), { masterVolume, muted, linked, files }, preview);
  }, [tracks, masterVolume, muted, linked, files, preview, mix]);

  // Keep the announcement mounted even if the desk opens or closes mid-line.
  // Only the visual copy moves between the table and its space in the desk.
  const subtitles = <div className="audio-caption" lang="en" aria-hidden="true">
    {caption && <><strong>{caption.speaker}</strong> {caption.text}</>}
  </div>;
  return <>
    <span className="sr-only" role="status" lang="en" aria-atomic="true">
      {caption && `${caption.speaker} ${caption.text}`}
    </span>
    {props.panelOpen && props.captionTarget ? createPortal(subtitles, props.captionTarget) : subtitles}
    {props.status === "blocked" && !muted && masterVolume > 0 && !props.panelOpen &&
      <div className="audio-unlock" role="group" aria-label="Table audio paused by your browser">
        <button className="primary-button small" type="button" onClick={() => resumeRef.current?.()}><Volume2 size={15} /> Enable table audio</button>
        <button className="ghost-button small" type="button" onClick={props.onToggleMuted}>Stay muted</button>
      </div>}
  </>;
}
