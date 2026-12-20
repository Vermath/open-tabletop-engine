import type { CallAvailability, CallCommand, CallEvent } from "@open-tabletop/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tableCallLink } from "./link.js";
import { CallSession } from "./session.js";

const pulse: CallAvailability = { type: "available", mode: "direct", publicCount: 0, capacity: 8, hosts: [] };

function fixture(pushToTalkKey?: string) {
  vi.useFakeTimers();
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", new EventTarget());
  const getUserMedia = vi.fn();
  const getDisplayMedia = vi.fn();
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia, getDisplayMedia } });
  const sent: CallCommand[] = [];
  const link = tableCallLink("campaign");
  link.connect((command) => { sent.push(command); return true; });
  const session = new CallSession(link, pushToTalkKey);
  const detach = session.attach();
  const send = (event: CallEvent, campaignId = "campaign") => link.receive({ campaignId, event, channel: "table.call" });
  const joined = (id = "self", aside = false) => {
    send({ type: "joined", id, mode: "direct", servers: [] });
    send({ type: "room", id, inviting: 0, private: aside, peers: [
      { id, name: "Member", userId: "member", mic: false, video: "off" },
    ] });
  };
  const join = () => {
    send(pulse);
    link.open();
    session.join();
    joined();
  };
  return { getUserMedia, getDisplayMedia, link, sent, session, send, joined, join, detach };
}

function input(kind = "audio") {
  const track = { kind, enabled: true, readyState: "live", stop: vi.fn(), onended: null as null | (() => void) };
  return { track, stream: { getTracks: () => [track] } };
}

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("local device and audience lifetime", () => {
  it("waits for the active campaign server and leaves closed on reconnect", () => {
    const { session, send, link, sent, join, detach } = fixture();
    expect(link.receive({ type: "chat.posted" })).toBe(false);
    send(pulse, "elsewhere");
    link.open();
    expect(link.snapshot()).toEqual({ open: false });
    join();
    expect(sent).toEqual([{ action: "join" }]);
    link.disconnect();
    expect(link.snapshot()).toEqual({ open: false });
    expect(session.snapshot().phase).toBe("ready");
    send(pulse);
    expect(link.snapshot().available).toBeUndefined();
    link.connect(() => true);
    send(pulse);
    expect(link.snapshot()).toMatchObject({ open: false, available: pulse });
    expect(sent).toHaveLength(1);
    detach();
  });

  it("cancels late permission grants on a room change and never reuses the previous audience", async () => {
    const { session, getUserMedia, getDisplayMedia, join, joined, sent } = fixture();
    const { devices } = session;
    await devices.start("camera");
    expect(getUserMedia).not.toHaveBeenCalled();
    join();
    const mic = input();
    const camera = input("video");
    getUserMedia.mockResolvedValueOnce(mic.stream).mockResolvedValueOnce(camera.stream);
    await devices.start("microphone");
    const pending = devices.start("camera");
    expect(sent.at(-1)).toMatchObject({ id: "self", action: "media", media: { mic: true } });
    session.aside(["guest"]);
    expect(mic.track.stop).toHaveBeenCalledOnce();
    joined();
    expect(session.snapshot().phase).toBe("waiting");
    await devices.start("screen");
    expect(getDisplayMedia).not.toHaveBeenCalled();
    joined("new", true);
    await pending;
    expect(camera.track.stop).toHaveBeenCalledOnce();
    expect(session.snapshot().devices.media).toEqual({ mic: false, video: "off" });
    expect(session.snapshot().room?.private).toBe(true);
    expect(sent.at(-1)).toMatchObject({ id: "self", action: "aside" });
    session.returnToTable();
    joined("public");
    expect(devices.tracks).toEqual({});
    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });

  it("makes cancellation final even if a newer capture has already succeeded", async () => {
    const { session, join, getDisplayMedia, getUserMedia } = fixture();
    const { devices } = session;
    join();
    const old = input("video");
    const current = input("video");
    let grant!: (stream: typeof old.stream) => void;
    getDisplayMedia.mockReturnValueOnce(new Promise((resolve) => { grant = resolve; }));
    const capture = devices.start("screen");
    devices.stop("video");
    getUserMedia.mockResolvedValueOnce(current.stream);
    await devices.start("camera");
    grant(old.stream);
    await capture;
    expect(old.track.stop).toHaveBeenCalledOnce();
    expect(current.track.stop).not.toHaveBeenCalled();
    expect(session.snapshot().devices.media.video).toBe("camera");
    current.track.onended!();
    expect(session.snapshot().devices.media.video).toBe("off");
  });

  it("remembers only the selected mode and never requests or enables capture on rejoin", async () => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    });
    const first = fixture("key");
    first.join();
    expect(values.size).toBe(0);
    first.session.devices.setPushToTalk(true);
    first.getUserMedia.mockResolvedValueOnce(input().stream);
    await first.session.devices.start("microphone", "input-device-id");
    first.session.devices.hold(true);
    first.detach();
    expect([...values]).toEqual([["key", "true"]]);

    const again = fixture("key");
    again.join();
    expect(again.session.snapshot().devices).toEqual({ media: { mic: false, video: "off" }, pushToTalk: true });
    expect(again.getUserMedia).not.toHaveBeenCalled();
    expect(again.sent).toEqual([{ action: "join" }]);
    const microphone = input();
    again.getUserMedia.mockResolvedValueOnce(microphone.stream);
    await again.session.devices.start("microphone");
    expect(microphone.track.enabled).toBe(false);
    again.session.devices.setPushToTalk(false);
    expect([...values]).toEqual([["key", "false"]]);
    again.detach();
  });

  it("ignores invalid mode data and cancels a pending mic request when changing modes", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => '"true"',
      setItem: () => { throw new Error("Storage unavailable"); },
    });
    const { session, getUserMedia, join, sent } = fixture("key");
    join();
    expect(session.snapshot().devices.pushToTalk).toBe(false);
    session.devices.setPushToTalk(true);
    expect(session.snapshot().devices.pushToTalk).toBe(true);
    const mic = input();
    getUserMedia.mockResolvedValueOnce(mic.stream);
    const late = session.devices.start("microphone");
    session.devices.setPushToTalk(false);
    await late;
    expect(mic.track.stop).toHaveBeenCalledOnce();
    expect(session.snapshot().devices.audio).toBeUndefined();
    expect(sent).toEqual([{ action: "join" }]);
  });

  it("keeps push-to-talk quiet on permission, focus loss and mode change", async () => {
    const { session, getUserMedia, join, sent } = fixture();
    const mic = input();
    getUserMedia.mockResolvedValueOnce(mic.stream);
    join();
    session.devices.setPushToTalk(true);
    await session.devices.start("microphone");
    expect(mic.track.enabled).toBe(false);
    expect(sent).toHaveLength(1);
    for (const [target, event] of [[window, "blur"], [document, "visibilitychange"]] as const) {
      session.devices.hold(true);
      expect(mic.track.enabled).toBe(true);
      target.dispatchEvent(new Event(event));
      expect(mic.track.enabled).toBe(false);
      expect(sent.at(-1)).toMatchObject({ action: "media", media: { mic: false } });
    }
    session.devices.setPushToTalk(false);
    expect(mic.track.stop).toHaveBeenCalledOnce();
    expect(session.snapshot().devices.audio).toBeUndefined();
  });

  it.each(["expired", "denied", "pagehide", "disconnect", "detach"])("stops every capture on %s", async (end) => {
    const { session, getUserMedia, getDisplayMedia, link, send, join, detach } = fixture();
    const mic = input();
    const share = input("video");
    getUserMedia.mockResolvedValueOnce(mic.stream);
    getDisplayMedia.mockResolvedValueOnce(share.stream);
    join();
    await session.devices.start("microphone");
    await session.devices.start("screen");
    if (end === "expired") {
      vi.advanceTimersByTime(40_000);
      send(pulse);
      vi.advanceTimersByTime(15_000);
      expect(session.snapshot().phase).toBe("connected");
      vi.advanceTimersByTime(35_000);
    } else if (end === "denied") send({ type: "issue", reason: "denied" });
    else if (end === "pagehide") window.dispatchEvent(new Event("pagehide"));
    else if (end === "disconnect") link.disconnect();
    else detach();
    expect(mic.track.stop).toHaveBeenCalledOnce();
    expect(share.track.stop).toHaveBeenCalledOnce();
    expect(session.snapshot()).toMatchObject({ phase: "ready", devices: { media: { mic: false, video: "off" } } });
    expect(session.snapshot().room).toBeUndefined();
  });

  it("does not transfer someone who declines an invitation or lets it expire", () => {
    const { session, join, send, sent } = fixture();
    join();
    const invite = { type: "invitation", host: "GM", guests: [], invitation: "one", validForMs: 3000 } as const;
    send({ ...invite, guests: [] });
    session.answer(false);
    expect(sent.at(-1)).toEqual({ action: "answer", id: "self", invitation: "one", accept: false });
    send({ ...invite, guests: [], invitation: "two" });
    send({ type: "withdraw", invitation: "one" });
    expect(session.snapshot().invite?.invitation).toBe("two");
    vi.advanceTimersByTime(3000);
    expect(session.snapshot().invite).toBeUndefined();
    expect(session.snapshot().room?.id).toBe("self");
    expect(sent).toHaveLength(2);
  });

  it("recovers after an unanswered join, permission denial or capacity error", async () => {
    const { send, session, joined, getUserMedia } = fixture();
    send(pulse);
    session.join();
    vi.advanceTimersByTime(12_000);
    joined("stale");
    expect(session.snapshot().phase).toBe("ready");
    session.join();
    send({ type: "issue", reason: "full" });
    expect(session.snapshot().message).toMatch(/occupied/);
    session.join();
    joined("valid");
    getUserMedia.mockRejectedValueOnce(new DOMException("denied", "NotAllowedError"));
    await session.devices.start("microphone");
    expect(session.snapshot().message).toMatch(/site permissions/);
    expect(session.snapshot().phase).toBe("connected");
    expect(session.snapshot().devices.pending).toBeUndefined();
    getUserMedia.mockResolvedValueOnce(input().stream);
    await session.devices.start("microphone");
    expect(session.snapshot().message).toBeUndefined();
    expect(session.snapshot().devices.media.mic).toBe(true);
  });
});
