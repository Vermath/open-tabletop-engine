import type { AudioTrack } from "@open-tabletop/core";
import { Volume2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { createAudioPlayer } from "./audio-player.js";
import { loadSound } from "./audio-source.js";
import { listeningTracks, useAudibleMap } from "./map-audio.js";
import type { useSoundboard } from "./use-soundboard.js";
import "./audio-workspace.css";

export type Playback = ReturnType<typeof useSoundboard>["playback"] & { tracks: AudioTrack[] };

export function audioTrackNameFromFile(file: File): string {
  return file.name.replace(/\.[^.]+$/, "").trim() || file.name || "Uploaded audio";
}

export function AudioPlaybackLayer(props: Playback & { panelOpen: boolean; onToggleMuted(): void }) {
  const player = useRef<ReturnType<typeof createAudioPlayer> | undefined>(undefined);
  const { resumeRef, onStatus, tracks, preview, masterVolume, muted, files, linked } = props;
  const mix = useAudibleMap(props.seat, tracks, props.mapSounds !== false);
  useEffect(() => {
    const next = createAudioPlayer({ element: () => new Audio(), load: loadSound, report: onStatus });
    player.current = next;
    resumeRef.current = next.resume;
    return () => {
      next.close();
      resumeRef.current = player.current = undefined;
    };
  }, [resumeRef, onStatus]);

  useEffect(() => {
    player.current?.sync(listeningTracks(tracks, mix), { masterVolume, muted, linked, files }, preview);
  }, [tracks, masterVolume, muted, linked, files, preview, mix]);

  if (props.status !== "blocked" || muted || !masterVolume || props.panelOpen) return null;
  return <div className="audio-unlock" role="group" aria-label="Table audio paused by your browser">
    <button className="primary-button small" type="button" onClick={() => resumeRef.current?.()}><Volume2 size={15} /> Enable table audio</button>
    <button className="ghost-button small" type="button" onClick={props.onToggleMuted}>Stay muted</button>
  </div>;
}
