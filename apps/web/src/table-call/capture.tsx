import { Mic, MicOff, MonitorUp, ScreenShareOff, Settings2, Video, VideoOff } from "lucide-react";
import { useEffect, useState } from "react";
import type { CallDevices, DeviceView } from "./devices.js";

type Props = { devices: CallDevices; view: DeviceView };

export function HoldToTalk({ devices, view }: Props) {
  const release = () => devices.hold(false);
  useEffect(() => () => devices.hold(false), [devices]);
  return <button className="ghost-button call-hold" type="button" aria-pressed={view.media.mic}
    onContextMenu={(event) => event.preventDefault()}
    onPointerDown={(event) => {
      if (event.button !== 0 || !event.isPrimary) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      devices.hold(true);
    }}
    onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release} onBlur={release}
    onKeyDown={(event) => {
      if ((event.key === " " || event.key === "Enter") && !event.repeat) {
        event.preventDefault();
        devices.hold(true);
      }
    }}
    onKeyUp={(event) => { if (event.key === " " || event.key === "Enter") release(); }}>
    <Mic size={15} /> {view.media.mic ? "Talking…" : "Hold to talk"}
  </button>;
}

function InputPicker({ devices, kind, value, change }: {
  devices: MediaDeviceInfo[];
  kind: "audioinput" | "videoinput";
  value: string;
  change(id: string): void;
}) {
  const label = kind === "audioinput" ? "Microphone" : "Camera";
  return <label>{label}<select value={value} onChange={(event) => change(event.currentTarget.value)}>
    <option value="">System default</option>
    {devices.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== "default").map((device, index) =>
      <option value={device.deviceId} key={device.deviceId}>{device.label || label + " " + (index + 1)}</option>)}
  </select></label>;
}

export function Capture({ devices, view }: Props) {
  const [settings, setSettings] = useState(false);
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [microphone, setMicrophone] = useState("");
  const [camera, setCamera] = useState("");
  const [warning, setWarning] = useState(false);
  const { audio, pushToTalk, pending, media } = view;
  const canCapture = typeof navigator.mediaDevices?.getUserMedia === "function";
  const canShare = typeof navigator.mediaDevices?.getDisplayMedia === "function";
  useEffect(() => {
    if (!settings || !canCapture) return;
    let active = true;
    const load = () => {
      navigator.mediaDevices.enumerateDevices().then((items) => {
        if (active) { setInputs(items); setWarning(false); }
      }, () => { if (active) setWarning(true); });
    };
    load();
    navigator.mediaDevices.addEventListener("devicechange", load);
    return () => { active = false; navigator.mediaDevices.removeEventListener("devicechange", load); };
  }, [settings, canCapture, audio, view.preview]);
  const micLabel = audio ? (pushToTalk ? "Disconnect microphone" : "Mute microphone")
    : pushToTalk ? "Enable push to talk" : "Unmute microphone";
  const cameraLabel = media.video === "camera" ? "Turn off camera" : "Start camera";
  const shareLabel = media.video === "screen" ? "Stop sharing" : "Share screen";
  return <section className="call-capture" aria-label="Your controls">
    {!canCapture && <p role="status">Listen only. A compatible browser on HTTPS or localhost is needed for capture.</p>}
    {settings && <div className="call-settings">
      <label className="call-check"><input type="checkbox" checked={pushToTalk} disabled={Boolean(pending)}
        onChange={(event) => devices.setPushToTalk(event.target.checked)} /> Push to talk</label>
      <InputPicker kind="audioinput" value={microphone} devices={inputs} change={(id) => {
        setMicrophone(id);
        if (audio) devices.stop("audio");
      }} />
      <InputPicker kind="videoinput" value={camera} devices={inputs} change={(id) => {
        setCamera(id);
        if (media.video === "camera") devices.stop("video");
      }} />
      <p>{warning ? "Device list unavailable. Try the system default." : "Changing an input switches it off. Turn it on when ready."}</p>
    </div>}
    {pending && <div className="call-pending" role="status">
      Waiting for {pending} access…
      <button type="button" className="ghost-button" onClick={() => devices.stop(pending === "microphone" ? "audio" : "video")}>Cancel</button>
    </div>}
    {audio && pushToTalk && <HoldToTalk devices={devices} view={view} />}
    <div className="call-buttons">
      <button type="button" aria-label={micLabel} title={micLabel} aria-pressed={Boolean(audio)}
        disabled={!audio && (!canCapture || Boolean(pending))}
        onClick={() => audio ? devices.stop("audio") : void devices.start("microphone", microphone)}>
        {audio ? <Mic size={18} /> : <MicOff size={18} />}
        {audio ? (pushToTalk ? "Mic off" : "Mute") : (pushToTalk ? "Connect" : "Unmute")}
      </button>
      <button type="button" aria-label={cameraLabel} title={cameraLabel} aria-pressed={media.video === "camera"}
        disabled={media.video !== "camera" && (!canCapture || Boolean(pending))}
        onClick={() => media.video === "camera" ? devices.stop("video") : void devices.start("camera", camera)}>
        {media.video === "camera" ? <Video size={18} /> : <VideoOff size={18} />} Camera
      </button>
      {canShare && <button type="button" aria-label={shareLabel} title={shareLabel} aria-pressed={media.video === "screen"}
        disabled={media.video !== "screen" && Boolean(pending)}
        onClick={() => media.video === "screen" ? devices.stop("video") : void devices.start("screen")}>
        {media.video === "screen" ? <ScreenShareOff size={18} /> : <MonitorUp size={18} />} Screen
      </button>}
      <button type="button" aria-label="Device settings" title="Device settings" aria-expanded={settings} disabled={!canCapture}
        onClick={() => setSettings(!settings)}><Settings2 size={18} /> Inputs</button>
    </div>
  </section>;
}
