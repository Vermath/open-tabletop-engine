import type { CallSignal } from "@open-tabletop/core";

export interface LocalTracks {
  audio?: MediaStreamTrack;
  video?: MediaStreamTrack;
}
export type LinkQuality = RTCPeerConnectionState | "negotiation-error";

interface Options {
  configuration: RTCConfiguration;
  offerer: boolean;
  outgoing(): LocalTracks;
  emit(signal: CallSignal): void;
  changed(): void;
}

/**
 * One connection per remote participant. The smaller id offers two transceivers,
 * even when both people join muted. Swapping camera, screen and microphone
 * tracks never races a second offer or needs a user to reconnect.
 */
export class PeerLink {
  readonly stream = new MediaStream();
  status: LinkQuality = "new";
  private pc: RTCPeerConnection;
  private work = Promise.resolve();
  private pending: RTCIceCandidateInit[] = [];
  private stopped = false;
  private restarted = false;

  constructor(private options: Options) {
    const pc = this.pc = new RTCPeerConnection(options.configuration);
    pc.ontrack = ({ track }) => {
      if (this.stopped) return;
      this.stream.addTrack(track);
      options.changed();
    };
    pc.onicecandidate = ({ candidate }) => {
      if (candidate?.candidate && !this.stopped) {
        const { sdpMid, sdpMLineIndex } = candidate;
        options.emit({ kind: "candidate", candidate: candidate.candidate, sdpMid, sdpMLineIndex });
      }
    };
    pc.onconnectionstatechange = () => {
      if (this.stopped) return;
      this.status = pc.connectionState;
      if (this.status === "failed" && options.offerer && !this.restarted) {
        this.restarted = true;
        this.queue(() => this.offer(true));
      }
      options.changed();
    };
    if (options.offerer) {
      pc.addTransceiver("audio", { direction: "sendrecv" });
      pc.addTransceiver("video", { direction: "sendrecv" });
      this.queue(() => this.offer(false));
    }
  }

  private queue(task: () => Promise<void>) {
    this.work = this.work.then(() => this.stopped ? undefined : task()).catch(() => {
      if (this.stopped) return;
      this.status = "negotiation-error";
      this.options.changed();
    });
  }

  private async offer(restart: boolean) {
    if (this.pc.signalingState !== "stable") return;
    await this.replace();
    const offer = await this.pc.createOffer({ iceRestart: restart });
    await this.send(offer);
  }

  private async send(description: RTCSessionDescriptionInit) {
    if (this.stopped) return;
    await this.pc.setLocalDescription(description);
    const local = this.pc.localDescription;
    if (!this.stopped && local && (local.type === "offer" || local.type === "answer")) {
      this.options.emit({ kind: "description", type: local.type, sdp: local.sdp });
    }
  }

  private async replace() {
    const tracks = this.options.outgoing();
    for (const transceiver of this.pc.getTransceivers()) {
      if (this.stopped) return;
      const next = transceiver.receiver.track.kind === "audio" ? tracks.audio : tracks.video;
      if (transceiver.sender.track !== (next ?? null)) await transceiver.sender.replaceTrack(next ?? null);
    }
  }

  updateTracks() { this.queue(() => this.replace()); }
  configure(config: RTCConfiguration) { this.queue(async () => this.pc.setConfiguration(config)); }

  receive(signal: CallSignal) {
    this.queue(async () => {
      const pc = this.pc;
      if (signal.kind === "candidate") {
        const { candidate, sdpMid, sdpMLineIndex } = signal;
        if (pc.remoteDescription) await pc.addIceCandidate({ candidate, sdpMid, sdpMLineIndex });
        else if (this.pending.length < 64) this.pending.push({ candidate, sdpMid, sdpMLineIndex });
        return;
      }
      if (this.options.offerer !== (signal.type === "answer")) return;
      if (pc.signalingState !== (this.options.offerer ? "have-local-offer" : "stable")) return;
      await pc.setRemoteDescription({ type: signal.type, sdp: signal.sdp });
      if (this.stopped) return;
      for (const candidate of this.pending.splice(0)) await pc.addIceCandidate(candidate);
      if (signal.type === "offer") {
        for (const transceiver of pc.getTransceivers()) transceiver.direction = "sendrecv";
        await this.replace();
        await this.send(await pc.createAnswer());
      }
    });
  }

  speaking(): boolean {
    if (this.stopped || this.status !== "connected") return false;
    const audio = this.pc.getReceivers().find((receiver) => receiver.track.kind === "audio");
    return audio?.getSynchronizationSources?.().some((source) => (source.audioLevel ?? 0) > 0.04) ?? false;
  }

  close() {
    this.stopped = true;
    this.pc.ontrack = null;
    this.pc.onicecandidate = null;
    this.pc.onconnectionstatechange = null;
    this.pc.close();
    for (const track of this.stream.getTracks()) track.stop();
    this.pending.length = 0;
  }
}
