import { randomUUID } from "node:crypto";
import type { CallEnvelope, CallEvent, CallPeer, CallSignal } from "@open-tabletop/core";
import type { RealtimeClient, RealtimeHub } from "./realtime.js";
import { isRecord } from "./route-input.js";
import type { TableCallConfig } from "./table-call-config.js";

const capacity = 8;
const inviteMs = 45_000;

interface Policy {
  allowed(client: RealtimeClient): boolean;
  name(campaignId: string, userId: string): string | undefined;
}
interface Seat {
  client: RealtimeClient;
  peer: CallPeer;
  room?: string;
  invitation?: { id: string; hostId: string; room: string; expires: number };
  renewAt: number;
}
type Issue = Extract<CallEvent, { type: "issue" }>["reason"];

function signalFrom(input: unknown): CallSignal | undefined {
  if (!isRecord(input)) return;
  const { kind, type, sdp, candidate, sdpMid, sdpMLineIndex } = input;
  if (kind === "description" && (type === "offer" || type === "answer") &&
      typeof sdp === "string" && sdp.length <= 48_000 && sdp.startsWith("v=0") &&
      !/^m=(?!audio |video )/m.test(sdp)) return { kind, type, sdp };
  if (kind === "candidate" && typeof candidate === "string" && candidate.startsWith("candidate:") && candidate.length <= 2048 &&
      (sdpMid === null || (typeof sdpMid === "string" && sdpMid.length <= 64)) &&
      (sdpMLineIndex === null || sdpMLineIndex === 0 || sdpMLineIndex === 1)) return { kind, candidate, sdpMid, sdpMLineIndex };
}

/**
 * The socket owns the seat. Room changes replace the peer id, so a delayed
 * offer, answer or invitation cannot be used for a different conversation.
 * The server forwards negotiation only. It never handles media or stores SDP.
 */
export class TableCalls {
  private readonly seats = new WeakMap<RealtimeClient, Seat>();
  private readonly lobby = new WeakMap<RealtimeClient, number>();
  private readonly rate = new WeakMap<RealtimeClient, { until: number; actions: number; signals: number; bytes: number; media: number }>();

  constructor(private hub: RealtimeHub, private config: TableCallConfig | undefined, private policy: Policy) {}

  private allowed(client: RealtimeClient) {
    return client.userId && client.campaignId && client.sessionId && client.isOpen?.() !== false && this.policy.allowed(client);
  }

  private send(client: RealtimeClient, event: CallEvent) {
    if (client.campaignId) this.hub.deliver(client, JSON.stringify({
      channel: "table.call", campaignId: client.campaignId, event,
    } satisfies CallEnvelope));
  }

  private members(campaignId: string): Seat[] {
    return this.hub.clientsMatching({ campaignId }).flatMap((client) => {
      const seat = this.seats.get(client);
      return seat && this.allowed(client) ? [seat] : [];
    });
  }

  private announce(client: RealtimeClient, publicCount: number) {
    if (!this.config) return;
    this.lobby.set(client, publicCount);
    this.send(client, { type: "available", mode: this.config.mode, hosts: this.config.hosts, capacity, publicCount });
  }

  private activeInvite(seat: Seat, members: Seat[]) {
    const pending = seat.invitation;
    if (pending && pending.expires > Date.now() && members.some((host) => host.room === pending.room && host.peer.id === pending.hostId)) return pending;
    if (pending) {
      delete seat.invitation;
      this.send(seat.client, { type: "withdraw", invitation: pending.id });
    }
  }

  private publish(campaignId: string, mediaChange?: Seat) {
    const members = this.members(campaignId);
    if (!mediaChange) {
      for (const seat of members) this.activeInvite(seat, members);
      // A heartbeat subscribes to lobby occupancy. Only a change to the public
      // count is observable outside a conversation. No names or device states.
      const publicCount = members.filter((member) => !member.room).length;
      for (const client of this.hub.clientsMatching({ campaignId })) {
        if (this.lobby.has(client) && this.lobby.get(client) !== publicCount && this.allowed(client)) {
          this.announce(client, publicCount);
        }
      }
    }
    for (const seat of members) {
      if (mediaChange && seat.room !== mediaChange.room) continue;
      // Sending to a disconnected socket can synchronously remove it. Re-read
      // the current seats before telling a different browser whom to call.
      if (this.seats.get(seat.client) !== seat) continue;
      const current = members.filter((member) => this.seats.get(member.client) === member);
      this.send(seat.client, {
        type: "room", id: seat.peer.id, private: Boolean(seat.room),
        peers: current.filter((member) => member.room === seat.room).map((member) => member.peer),
        inviting: current.filter((member) => member.invitation?.hostId === seat.peer.id).length,
      });
    }
  }

  private remove(client: RealtimeClient) {
    delete client.onRemoved;
    if (this.seats.delete(client) && client.campaignId) this.publish(client.campaignId);
  }

  private welcome(seat: Seat) {
    if (!this.config) return;
    const id = seat.peer.id;
    seat.renewAt = Date.now() + 45 * 60_000;
    this.send(seat.client, { type: "joined", id, mode: this.config.mode, servers: this.config.servers(id) });
  }

  /** Recheck grants on heartbeats and after membership or session changes. */
  recheck(client: RealtimeClient) {
    if (this.seats.has(client) && !this.allowed(client)) {
      this.remove(client);
      this.send(client, { type: "issue", reason: "denied" });
    }
  }

  pulse(client: RealtimeClient) {
    if (!this.config || !client.campaignId) return;
    this.recheck(client);
    if (!this.allowed(client)) return;
    const members = this.members(client.campaignId);
    this.announce(client, members.filter((member) => !member.room).length);
    const seat = this.seats.get(client);
    if (!seat) return;
    if (seat.renewAt <= Date.now()) this.welcome(seat);
    if (seat.invitation && !this.activeInvite(seat, members)) this.publish(client.campaignId);
  }

  private enter(client: RealtimeClient, name: string, room?: string) {
    const seat: Seat = {
      client, room, renewAt: 0,
      peer: { id: randomUUID(), userId: client.userId!, name, mic: false, video: "off" },
    };
    this.seats.set(client, seat);
    client.onRemoved = () => this.remove(client);
    this.welcome(seat);
    return seat;
  }

  receive(client: RealtimeClient, input: unknown) {
    const { campaignId, userId } = client;
    if (!this.config || !campaignId || !userId || !isRecord(input)) return;
    if (!this.hub.clientsMatching({ campaignId, userId }).includes(client)) return;
    if (input.action === "leave") return this.remove(client);
    const issue = (reason: Issue) => this.send(client, { type: "issue", reason });
    if (!this.allowed(client)) {
      this.remove(client);
      return issue("denied");
    }
    const now = Date.now();
    let bucket = this.rate.get(client);
    if (!bucket || now >= bucket.until) {
      bucket = { until: now + 10_000, actions: 0, signals: 0, bytes: 0, media: 0 };
      this.rate.set(client, bucket);
    }
    const seat = this.seats.get(client);
    if (input.action === "signal") {
      if (!seat || seat.peer.id !== input.id || typeof input.to !== "string" || ++bucket.signals > 200) return;
      const signal = signalFrom(input.signal);
      if (!signal) return;
      bucket.bytes += signal.kind === "description" ? signal.sdp.length : signal.candidate.length;
      if (bucket.bytes > 512_000) return;
      const target = this.members(campaignId).find((candidate) => candidate.peer.id === input.to);
      if (target && target !== seat && target.room === seat.room) {
        this.send(target.client, { type: "signal", from: seat.peer.id, id: target.peer.id, signal });
      }
      return;
    }
    // Frequent press/release pairs must not take away a participant's
    // ability to return to the table. Media never changes room membership.
    if (input.action === "media") {
      if (!seat || seat.peer.id !== input.id || !isRecord(input.media)) return;
      if (++bucket.media > 100) return issue("wait");
      const { mic, video } = input.media;
      if (typeof mic !== "boolean" || (video !== "off" && video !== "screen" && video !== "camera")) return;
      if (seat.peer.mic === mic && seat.peer.video === video) return;
      seat.peer = { ...seat.peer, mic, video };
      return this.publish(campaignId, seat);
    }
    if (++bucket.actions > 32) return issue("wait");
    const members = this.members(campaignId);
    if (input.action === "join") {
      if (members.some((other) => other.peer.userId === userId)) return issue("duplicate");
      if (members.length >= capacity) return issue("full");
      const name = this.policy.name(campaignId, userId);
      if (!name) return issue("unavailable");
      this.enter(client, name);
      return this.publish(campaignId);
    }
    if (!seat || seat.peer.id !== input.id) return;
    switch (input.action) {
      case "aside": {
        if (seat.room || !Array.isArray(input.invite) || !input.invite.length || input.invite.length >= capacity) return issue("unavailable");
        const ids = new Set(input.invite);
        const invited = members.filter((other) => other !== seat && !other.room && ids.has(other.peer.id));
        if (invited.length !== ids.size || invited.some((other) => this.activeInvite(other, members))) return issue("unavailable");
        const room = randomUUID();
        const host = this.enter(client, seat.peer.name, room);
        for (const other of invited) {
          const id = randomUUID();
          other.invitation = { id, hostId: host.peer.id, room, expires: now + inviteMs };
          this.send(other.client, {
            type: "invitation", invitation: id, host: seat.peer.name, validForMs: inviteMs,
            guests: invited.filter((guest) => guest !== other).map((guest) => guest.peer.name),
          });
        }
        break;
      }
      case "answer": {
        const pending = this.activeInvite(seat, members);
        if (!pending || pending.id !== input.invitation || typeof input.accept !== "boolean") return issue("expired");
        delete seat.invitation;
        if (input.accept) this.enter(client, seat.peer.name, pending.room);
        break;
      }
      case "return":
        if (!seat.room) return;
        this.enter(client, seat.peer.name);
        break;
      default: return;
    }
    this.publish(campaignId);
  }
}
