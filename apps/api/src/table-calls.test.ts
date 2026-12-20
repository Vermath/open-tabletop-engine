import type { CallEnvelope, CallEvent, CallPeer } from "@open-tabletop/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RealtimeHub, type RealtimeClient } from "./realtime.js";
import { tableCallConfig } from "./table-call-config.js";
import { TableCalls } from "./table-calls.js";

function fixture(mode = "direct") {
  const hub = new RealtimeHub();
  const revoked = new Set<string>();
  const calls = new TableCalls(hub, tableCallConfig({ OTTE_TABLE_CALLS: mode }), {
    allowed: (client) => !revoked.has(client.userId!),
    name: (_, user) => "Guest " + user,
  });
  function connect(userId: string, campaignId = "first") {
    const events: CallEvent[] = [];
    const client: RealtimeClient = {
      userId, campaignId, sessionId: userId + "-session",
      send(data) {
        const envelope = JSON.parse(data) as CallEnvelope;
        expect(envelope.campaignId).toBe(campaignId);
        events.push(envelope.event);
      },
    };
    hub.add(client);
    const last = <T extends CallEvent["type"]>(type: T) => events.filter((e) => e.type === type).at(-1) as Extract<CallEvent, { type: T }>;
    const id = () => last("joined")?.id;
    const send = (action: string, extra?: object) => calls.receive(client, { id: id(), action, ...extra });
    const join = () => { send("join"); return id(); };
    return { client, id, events, send, last, join, peers: () => last("room").peers };
  }
  return { hub, calls, connect, revoked };
}

const offer = { kind: "description", type: "offer", sdp: "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n" };
const candidate = { kind: "candidate", candidate: "candidate:0", sdpMid: "0", sdpMLineIndex: 0 };

afterEach(() => vi.restoreAllMocks());

describe("first-party table calls", () => {
  it("stays off unless explicitly configured and never silently downgrades relay-only calls", () => {
    const { calls, connect } = fixture("off");
    const a = connect("a");
    calls.pulse(a.client);
    a.join();
    expect(a.events).toEqual([]);
    for (const urls of ["", "stun:example.test", "turn://example.test", "turn:user@example.test", "turn:example.test:65536"]) {
      expect(tableCallConfig({ OTTE_TABLE_CALLS: "relay", OTTE_TABLE_CALL_ICE_URLS: urls, OTTE_TABLE_CALL_TURN_SECRET: "t".repeat(32) })).toBeUndefined();
    }
    expect(tableCallConfig({ OTTE_TABLE_CALLS: "direct", OTTE_TABLE_CALL_ICE_URLS: "turn:relay.test" })).toBeUndefined();
    expect(tableCallConfig({ OTTE_TABLE_CALLS: "direct" })?.servers("x")).toEqual([]);
  });

  it("gives only short-lived credentials to the opted-in peer", () => {
    const secret = "a".repeat(32);
    const urls = "turn:example.test:3478?transport=udp,turns:example.test:5349?transport=tcp";
    const config = tableCallConfig({ OTTE_TABLE_CALLS: "relay", OTTE_TABLE_CALL_TURN_SECRET: secret, OTTE_TABLE_CALL_ICE_URLS: urls })!;
    expect(config.hosts).toEqual(["example.test"]);
    const servers = config.servers("unique");
    expect(servers[0]).toMatchObject({ urls: urls.split(","), username: expect.stringMatching(/^\d+:unique$/), credential: expect.any(String) });
    expect(JSON.stringify(servers)).not.toContain(secret);
    expect(config.servers("another")[0]?.credential).not.toEqual(servers[0]?.credential);
    expect(Number(servers[0]?.username?.split(":")[0])).toBeGreaterThan(Math.floor(Date.now() / 1000) + 3500);
  });

  it("requires authorized connected members and tracks at most one seat per user and eight per campaign", () => {
    const { connect, revoked, calls } = fixture();
    const a = connect("a");
    calls.pulse(a.client);
    expect(a.events).toEqual([{ type: "available", mode: "direct", capacity: 8, publicCount: 0, hosts: [] }]);
    delete a.client.sessionId;
    a.join();
    expect(a.last("issue").reason).toBe("denied");
    const observer = connect("observer");
    revoked.add("observer");
    observer.join();
    expect(observer.last("issue").reason).toBe("denied");
    const started = Array.from({ length: 8 }, (_, i) => connect(String(i)));
    for (const member of started) member.join();
    const otherTab = connect("2");
    otherTab.join();
    expect(otherTab.last("issue").reason).toBe("duplicate");
    const late = connect("late");
    late.join();
    expect(late.last("issue").reason).toBe("full");
    started[1]!.send("leave");
    expect(late.join()).toBeTruthy();
    expect(late.peers()).toHaveLength(8);
    expect(connect("2", "other").join()).toBeTruthy();
  });

  it("projects attributed, bounded signalling to one joined peer on this table only", () => {
    const { connect, calls, hub } = fixture();
    const [a, b, outsider, bystander, foreign] = [connect("a"), connect("b"), connect("off"), connect("c"), connect("d", "second")] as const;
    a.join(); b.join(); bystander.join(); foreign.join();
    calls.pulse(outsider.client);
    expect(outsider.events).toEqual([expect.objectContaining({ type: "available", publicCount: 3 })]);
    for (const data of [candidate, offer]) {
      for (const to of [b.id(), foreign.id(), "nobody"]) {
        a.send("signal", { to, signal: { ...data, metadata: "ignored" }, from: "forged" });
      }
    }
    a.send("signal", { to: b.id(), signal: { ...offer, sdp: "v=0\r\nm=application data" } });
    a.send("signal", { to: b.id(), signal: { ...candidate, candidate: "candidate:" + "c".repeat(2100) } });
    a.send("media", { media: { mic: true, video: "screen", name: "Not me" } });
    expect(b.peers().find((peer) => peer.id === a.id())).toMatchObject({ name: "Guest a", mic: true, video: "screen" });
    expect(b.events.filter(({ type }) => type === "signal")).toEqual([candidate, offer].map((signal) => ({ type: "signal", id: b.id(), from: a.id(), signal })));
    for (const other of [a, outsider, bystander, foreign]) expect(other.last("signal")).toBeUndefined();
    hub.remove(a.client);
    a.send("signal", { to: b.id(), signal: candidate });
    expect(b.events.filter(({ type }) => type === "signal")).toHaveLength(2);
  });

  it("requires a personal invitation, replaces the old connection ids and resets every device before returning", () => {
    const { connect } = fixture();
    const host = connect("host");
    const invited = connect("one");
    const more = connect("two");
    const outsider = connect("other");
    const oldHost = host.join();
    const oldGuest = invited.join();
    more.join(); outsider.join();
    host.send("media", { media: { mic: true, video: "camera" } });
    host.send("aside", { invite: [invited.id(), more.id()] });
    expect(host.id()).not.toEqual(oldHost);
    expect(host.last("room")).toMatchObject({ private: true, inviting: 2 });
    expect(host.peers()).toEqual([expect.objectContaining({ mic: false, video: "off" })]);
    expect(invited.last("invitation")).toMatchObject({ host: "Guest host", guests: ["Guest two"] });
    expect(outsider.last("invitation")).toBeUndefined();
    expect(outsider.peers().map(({ name }) => name)).not.toContain("Guest host");
    const invitation = invited.last("invitation").invitation;
    outsider.send("answer", { invitation, accept: true });
    expect(outsider.last("issue").reason).toBe("expired");
    invited.send("answer", { invitation, accept: true });
    more.send("answer", { invitation: more.last("invitation").invitation, accept: false });
    expect(invited.id()).not.toBe(oldGuest);
    expect(host.last("room").inviting).toBe(0);
    const names = (peers: CallPeer[]) => peers.map((peer) => peer.name).sort();
    expect(names(host.peers())).toEqual(["Guest host", "Guest one"]);
    expect(names(outsider.peers())).toEqual(["Guest other", "Guest two"]);
    host.send("signal", { id: oldHost, to: invited.id(), signal: offer });
    host.send("signal", { to: outsider.id(), signal: offer });
    expect(invited.last("signal")).toBeUndefined();
    expect(outsider.last("signal")).toBeUndefined();
    host.send("signal", { to: invited.id(), signal: candidate });
    expect(invited.last("signal").from).toBe(host.id());
    invited.send("media", { media: { mic: true, video: "screen" } });
    invited.send("return");
    expect(host.peers()).toHaveLength(1);
    expect(more.peers().find((peer) => peer.id === invited.id())).toMatchObject({ mic: false, video: "off" });
    expect(invited.last("room").private).toBe(false);
  });

  it("updates idle lobbies on public seat changes and isolates private microphone activity", () => {
    const { connect, calls } = fixture();
    const host = connect("host");
    const guest = connect("guest");
    const other = connect("other");
    const waiting = connect("lobby");
    calls.pulse(waiting.client);
    host.join(); guest.join(); other.join();
    expect(waiting.last("available").publicCount).toBe(3);
    host.send("aside", { invite: [guest.id()] });
    guest.send("answer", { invitation: guest.last("invitation").invitation, accept: true });
    expect(waiting.last("available").publicCount).toBe(1);
    const network = [waiting.events.length, other.events.length];
    for (let i = 0; i < 40; i++) {
      host.send("media", { media: { mic: i % 2 === 0, video: "off" } });
      expect(guest.peers().find((member) => member.id === host.id())!.mic).toBe(i % 2 === 0);
    }
    expect([waiting.events.length, other.events.length]).toEqual(network);
    expect(waiting.events.every((event) => event.type === "available")).toBe(true);
    guest.send("return");
    host.send("return");
    expect(host.last("room").private).toBe(false);
    expect(waiting.last("available").publicCount).toBe(3);
    guest.send("leave");
    expect(waiting.last("available").publicCount).toBe(2);
  });

  it("withdraws expired invitations and tears down peers on leave, revocation or failed delivery", () => {
    const { connect, hub, calls, revoked } = fixture();
    const host = connect("host");
    const guest = connect("guest");
    const third = connect("third");
    host.join(); guest.join(); third.join();
    host.send("aside", { invite: [guest.id(), third.id()] });
    const id = guest.last("invitation").invitation;
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 46_000);
    calls.pulse(guest.client);
    expect(guest.last("withdraw").invitation).toBe(id);
    guest.send("answer", { invitation: id, accept: true });
    expect(guest.last("room").private).toBe(false);
    host.send("return");
    guest.send("aside", { invite: [third.id()] });
    hub.disconnectSession(guest.client.sessionId!);
    expect(third.last("withdraw").invitation).toBe(third.last("invitation").invitation);
    revoked.add("third");
    calls.recheck(third.client);
    expect(host.peers()).toHaveLength(1);
    expect(third.last("issue").reason).toBe("denied");
    const newcomer = connect("new");
    newcomer.join();
    newcomer.client.send = () => { throw new Error("tab closed"); };
    host.send("signal", { to: newcomer.id(), signal: candidate });
    expect(host.peers()).toHaveLength(1);
  });
});
