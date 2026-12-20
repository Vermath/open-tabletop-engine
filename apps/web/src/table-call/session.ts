import type { CallCommand, CallEvent, CallInvitation, CallPeer } from "@open-tabletop/core";
import { CallDevices, type DeviceView } from "./devices.js";
import type { TableCallLink } from "./link.js";
import { PeerLink } from "./peer.js";

type Roster = Extract<CallEvent, { type: "room" }>;
export interface CallView {
  phase: "ready" | "waiting" | "connected";
  room?: Roster;
  devices: DeviceView;
  invite?: CallInvitation;
  message?: string;
}

const issues = {
  expired: "That invitation expired. Ask for a new one.",
  full: "All seats in this call are occupied.",
  duplicate: "You’re in this call on another tab or device. Leave there first.",
  unavailable: "Someone is no longer available. Check who’s at the table and try again.",
  denied: "You no longer have access to this call.",
  wait: "Too many changes at once. Try again in a moment.",
};

export class CallSession {
  private listeners = new Set<() => void>();
  private peers = new Map<string, PeerLink>();
  private id?: string;
  private previousId?: string;
  private config?: RTCConfiguration;
  private deadline?: ReturnType<typeof setTimeout>;
  private inviteTimer?: ReturnType<typeof setTimeout>;
  private state: CallView;
  readonly devices: CallDevices;

  constructor(private link: TableCallLink, pushToTalkKey?: string) {
    this.devices = new CallDevices(this.devicesChanged, () => this.state.phase === "connected", pushToTalkKey);
    this.state = { phase: "ready", devices: this.devices.snapshot() };
  }

  private devicesChanged = (devices: DeviceView, message?: string) => {
    if (this.state.phase !== "connected" || !this.id) return;
    const previous = this.state.devices.media;
    const { mic, video } = devices.media;
    this.update({ devices, message });
    this.peers.forEach((connection) => connection.updateTracks());
    if ((previous.mic !== mic || previous.video !== video) && !this.link.send({ action: "media", id: this.id, media: devices.media })) {
      this.leave("Lost the connection to this table.");
    }
  };

  attach() {
    const stop = this.link.listen((event) => event ? this.receive(event) : this.leave("Connection interrupted."));
    const leave = () => this.leave();
    const release = () => this.devices.hold(false);
    window.addEventListener("pagehide", leave);
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", release);
    return () => {
      stop();
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("blur", release);
      document.removeEventListener("visibilitychange", release);
      this.leave();
    };
  }

  snapshot = () => this.state;
  subscribe = (callback: () => void) => {
    this.listeners.add(callback);
    return () => { this.listeners.delete(callback); };
  };
  private update(next: Partial<CallView>) {
    this.state = { ...this.state, ...next };
    for (const notify of this.listeners) notify();
  }

  peer(id: string) { return this.peers.get(id); }

  private clear() {
    clearTimeout(this.deadline);
    clearTimeout(this.inviteTimer);
    if (this.id) this.previousId = this.id;
    this.id = undefined;
    this.config = undefined;
    this.peers.forEach((connection) => connection.close());
    this.peers.clear();
    return this.devices.reset();
  }

  leave(message?: string) {
    const joined = this.state.phase !== "ready";
    const devices = this.clear();
    this.update({ phase: "ready", devices, room: undefined, invite: undefined, message });
    if (joined) this.link.send({ action: "leave" });
  }

  private changeAudience(command: CallCommand) {
    // Close the previous connections and stop all capture before asking the
    // server to move the seat. A failure must never fall back to old media.
    const devices = this.clear();
    this.update({ phase: "waiting", devices, invite: undefined, room: undefined, message: undefined });
    this.deadline = setTimeout(() => this.leave("No reply from this table. Try joining again."), 12_000);
    if (!this.link.send(command)) this.leave("Connect to the table before joining a call.");
  }

  join() {
    if (this.state.phase === "ready") this.changeAudience({ action: "join" });
  }
  aside(invite: string[]) {
    if (this.id && invite.length && !this.state.room?.private) this.changeAudience({ action: "aside", id: this.id, invite });
  }
  answer(accept: boolean) {
    if (!this.id || !this.state.invite) return;
    const command: CallCommand = { action: "answer", id: this.id, invitation: this.state.invite.invitation, accept };
    if (accept) this.changeAudience(command);
    else {
      clearTimeout(this.inviteTimer);
      this.update({ invite: undefined });
      this.link.send(command);
    }
  }
  returnToTable() {
    if (this.id && this.state.room?.private) this.changeAudience({ action: "return", id: this.id });
  }

  private receive(event: CallEvent) {
    if (this.state.phase === "ready" || event.type === "available") return;
    if (event.type === "issue") {
      const message = issues[event.reason];
      if (this.state.phase === "waiting" || event.reason === "denied") this.leave(message);
      else this.update({ message });
      return;
    }
    if (event.type === "joined") {
      // A credential refresh for the old room can cross an audience change.
      if (event.id === this.previousId || (this.state.phase !== "waiting" && event.id !== this.id)) return;
      this.id = event.id;
      const config: RTCConfiguration = {
        iceServers: event.servers, iceTransportPolicy: event.mode === "relay" ? "relay" : "all", bundlePolicy: "max-bundle",
      };
      this.config = config;
      this.peers.forEach((peer) => peer.configure(config));
      return;
    }
    if (event.type === "invitation") {
      if (!this.state.room || this.state.room.private) return;
      this.update({ invite: event });
      clearTimeout(this.inviteTimer);
      this.inviteTimer = setTimeout(() => this.update({ invite: undefined }), event.validForMs);
      return;
    }
    if (event.type === "withdraw") {
      if (this.state.invite?.invitation === event.invitation) this.update({ invite: undefined });
      return;
    }
    if (event.id !== this.id || !this.config) return;
    if (event.type === "signal") return this.peers.get(event.from)?.receive(event.signal);
    clearTimeout(this.deadline);
    if (!event.peers.some((peer) => peer.id === event.id)) return this.leave("This seat is no longer in the call.");
    try {
      this.reconcile(event.id, event.peers, this.config);
      this.update({ phase: "connected", room: event });
    } catch {
      this.leave("The browser couldn’t connect this call. Check WebRTC support and the host’s network settings.");
    }
  }

  private reconcile(id: string, peers: CallPeer[], configuration: RTCConfiguration) {
    for (const [key, connection] of this.peers) {
      if (peers.some((peer) => peer.id === key)) continue;
      connection.close();
      this.peers.delete(key);
    }
    for (const remote of peers) {
      if (remote.id === id || this.peers.has(remote.id)) continue;
      const connection = new PeerLink({
        configuration, offerer: id < remote.id,
        outgoing: () => this.devices.tracks,
        changed: () => { if (this.id === id) this.update({}); },
        emit: (signal) => {
          if (this.id === id) this.link.send({ action: "signal", id, to: remote.id, signal });
        },
      });
      this.peers.set(remote.id, connection);
    }
  }
}
