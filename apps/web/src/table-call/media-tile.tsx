import type { CallPeer } from "@open-tabletop/core";
import { AudioLines, Expand, Mic, MicOff, MonitorUp, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PeerLink, LinkQuality } from "./peer.js";

const connectionLabel: Record<LinkQuality, string> = {
  new: "Connecting…", connecting: "Connecting…", connected: "Connected",
  closed: "Disconnected", disconnected: "Reconnecting…", failed: "Couldn’t connect",
  "negotiation-error": "Connection error",
};

function Video({ stream, peer, local }: { stream: MediaStream; peer: CallPeer; local: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [canPlay, setCanPlay] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    const element = video.current!;
    element.srcObject = stream;
    return () => { element.srcObject = null; };
  }, [stream]);
  return <>
    <video ref={video} autoPlay muted playsInline onPlaying={() => setCanPlay(true)}
      className={local && peer.video === "camera" ? "mirrored" : undefined}
      aria-label={peer.name + (peer.video === "screen" ? " screen" : " camera")} />
    {canPlay && document.fullscreenEnabled && <button className="icon-button" type="button"
      aria-label={"Enlarge " + peer.name} title="Show full screen"
      onClick={() => void video.current?.requestFullscreen().catch(() => setError(true))}><Expand size={15} /></button>}
    {error && <small role="status">Full screen is unavailable</small>}
  </>;
}

/** Audio has its own lifetime so a camera change or panel collapse keeps the conversation going. */
function Audio({ name, connection, mic }: { name: string; connection: PeerLink; mic: boolean }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [volume, setVolume] = useState(100);
  const [muted, setMuted] = useState(false);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const element = audio.current!;
    element.srcObject = connection.stream;
    return () => { element.srcObject = null; };
  }, [connection]);
  useEffect(() => {
    const element = audio.current!;
    if (!mic || connection.status !== "connected") return;
    let attached = true;
    void element.play().catch(() => { if (attached) setBlocked(true); });
    return () => { attached = false; };
  }, [mic, connection, connection.status]);
  useEffect(() => { audio.current!.volume = volume / 100; }, [volume]);
  const action = (muted ? "Hear " : "Silence ") + name + " on this device";
  return <div className="call-volume">
    <audio ref={audio} muted={muted} onPlaying={() => setBlocked(false)} />
    <button className="icon-button" type="button" aria-label={action} title={action} onClick={() => setMuted(!muted)}>
      {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
    </button>
    {blocked && mic
      ? <button type="button" className="ghost-button" onClick={() => void audio.current?.play().catch(() => setBlocked(true))}>Play audio</button>
      : <input aria-label={name + " volume"} type="range" min={0} max={100} step={1} value={volume} disabled={muted}
          onChange={(event) => setVolume(event.currentTarget.valueAsNumber)} />}
  </div>;
}

function useSpeaker(connection: PeerLink | undefined, live: boolean) {
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    if (!connection || !live) return;
    const interval = window.setInterval(() => setSpeaking(connection.speaking()), 250);
    return () => window.clearInterval(interval);
  }, [connection, live]);
  return live && speaking;
}

export function MediaTile({ peer, connection, preview }: {
  peer: CallPeer;
  connection?: PeerLink;
  preview?: MediaStream;
}) {
  const stream = connection?.stream ?? preview;
  const speaking = useSpeaker(connection, peer.mic && connection?.status === "connected");
  const Voice = peer.mic ? (speaking ? AudioLines : Mic) : MicOff;
  const status = connection && connectionLabel[connection.status];
  const share = peer.video === "screen";
  const initials = peer.name.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join("").toUpperCase();
  return <article className="call-tile" aria-label={connection ? peer.name : "Your devices"} data-speaking={speaking || undefined}
    data-video={peer.video} data-connection={connection?.status}>
    <div className="call-feed">
      {stream && peer.video !== "off" ? <Video stream={stream} peer={peer} local={!connection} />
        : <span className="call-avatar" aria-hidden="true">{initials}</span>}
    </div>
    <div className="call-name">
      <Voice role="img" aria-label={peer.mic ? (speaking ? "Speaking" : "Mic on") : "Muted"} size={15} />
      <strong title={peer.name}>{connection ? peer.name : "You"}</strong>
      {share && <MonitorUp role="img" aria-label="Screen sharing" size={15} />}
    </div>
    {connection && <>
      {connection.status !== "connected" && <small role="status">{status}</small>}
      <Audio connection={connection} name={peer.name} mic={peer.mic} />
    </>}
  </article>;
}
