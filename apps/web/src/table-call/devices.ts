import type { CallMedia } from "@open-tabletop/core";
import { readDevicePreference, writeDevicePreference } from "../device-preference.js";
import type { LocalTracks } from "./peer.js";

export type DeviceSource = "microphone" | "camera" | "screen";
export const devicesOff: CallMedia = { mic: false, video: "off" };

export function captureError(name: string, source: DeviceSource) {
  if (name === "NotAllowedError" || name === "AbortError") return source === "screen"
    ? "Screen sharing was cancelled or blocked. Nothing is being shared."
    : "Access to your " + source + " was blocked. Check the browser’s site permissions and try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "This " + source + " is unavailable. Choose another device.";
  if (name === "NotReadableError") return "Your " + source + " is busy. Close other apps using it and try again.";
  return "Couldn’t start your " + source + ". You can still listen.";
}

export interface DeviceView {
  media: CallMedia;
  preview?: MediaStream;
  audio?: MediaStreamTrack;
  pending?: DeviceSource;
  pushToTalk: boolean;
}

/** No device enumeration or capture on join. A late browser permission grant
 * belongs only to the exact room and request which initiated it. */
export class CallDevices {
  readonly tracks: LocalTracks = {};
  private serial = 0;
  private state: DeviceView;

  constructor(
    private changed: (view: DeviceView, error?: string) => void,
    private connected: () => boolean,
    private pushToTalkKey?: string,
  ) {
    // Read once per call. A storage event must never change an active input.
    const pushToTalk = readDevicePreference(pushToTalkKey, (v) => typeof v === "boolean") ?? false;
    this.state = { media: devicesOff, pushToTalk };
  }

  snapshot() { return this.state; }

  private emit(next: Partial<DeviceView>, error?: string) {
    this.state = { ...this.state, ...next };
    this.changed(this.state, error);
  }

  private detach(kind: keyof LocalTracks) {
    const track = this.tracks[kind];
    if (track) {
      track.onended = null;
      track.stop();
      delete this.tracks[kind];
    }
  }

  stop(kind: keyof LocalTracks) {
    const pending = this.state.pending;
    const cancel = pending && (pending === "microphone") === (kind === "audio");
    if (cancel) this.serial++;
    this.detach(kind);
    this.emit({
      pending: cancel ? undefined : pending,
      ...(kind === "audio"
        ? { audio: undefined, media: { ...this.state.media, mic: false } }
        : { preview: undefined, media: { ...this.state.media, video: "off" as const } }),
    });
  }

  async start(source: DeviceSource, deviceId?: string) {
    if (this.state.pending || !this.connected()) return;
    const kind = source === "microphone" ? "audio" : "video";
    if (this.tracks[kind]) this.stop(kind);
    const serial = ++this.serial;
    this.emit({ pending: source });
    try {
      const device = deviceId ? { deviceId: { exact: deviceId } } : {};
      const media = navigator.mediaDevices;
      const stream = await (source === "screen"
        ? media.getDisplayMedia({ video: { frameRate: { ideal: 12, max: 24 } }, audio: false })
        : media.getUserMedia(source === "camera"
          ? { video: { ...device, width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 20 } }, audio: false }
          : { audio: { ...device, echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }));
      const track = stream.getTracks().find((item) => item.kind === kind && item.readyState === "live");
      for (const other of stream.getTracks()) if (other !== track || serial !== this.serial) other.stop();
      if (serial !== this.serial) return;
      if (!track) throw new Error("No track");
      this.tracks[kind] = track;
      track.onended = () => { if (this.tracks[kind] === track) this.stop(kind); };
      if (source === "microphone") {
        track.enabled = !this.state.pushToTalk;
        this.emit({ pending: undefined, audio: track, media: { ...this.state.media, mic: track.enabled } });
      } else {
        this.emit({ pending: undefined, preview: stream, media: { ...this.state.media, video: source } });
      }
    } catch (error) {
      if (serial === this.serial) this.emit({ pending: undefined, media: this.state.media }, captureError(error instanceof Error ? error.name : "", source));
    }
  }

  setPushToTalk(pushToTalk: boolean) {
    if (pushToTalk === this.state.pushToTalk) return;
    // Changing modes can silence a live mic, never open one.
    if (this.tracks.audio || this.state.pending === "microphone") this.stop("audio");
    writeDevicePreference(this.pushToTalkKey, pushToTalk);
    this.emit({ pushToTalk });
  }
  hold(pressed: boolean) {
    const track = this.tracks.audio;
    if (!this.state.pushToTalk || !track || track.enabled === pressed) return;
    track.enabled = pressed;
    this.emit({ media: { ...this.state.media, mic: pressed } });
  }

  reset(): DeviceView {
    this.serial++;
    this.detach("audio");
    this.detach("video");
    return this.state = { media: devicesOff, pushToTalk: this.state.pushToTalk };
  }
}
