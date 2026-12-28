import { createEvent } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import { RealtimeHub, type RealtimeClient } from "./realtime.js";

describe("RealtimeHub", () => {
  it("emits bounded lifecycle outcomes without client identity", () => {
    const events: string[] = [];
    const hub = new RealtimeHub((event) => events.push(event));
    const client: RealtimeClient = { campaignId: "camp_secret", sessionId: "sess_secret", send: () => { throw new Error("closed"); } };
    hub.add(client);
    hub.broadcast(createEvent({ campaignId: "camp_secret", type: "scene.updated", targetId: "scene_secret", payload: {} }));
    expect(events).toEqual(["connected", "send_failure"]);
    expect(JSON.stringify(events)).not.toContain("secret");
  });

  it("removes a failed client without aborting delivery to healthy clients", () => {
    const hub = new RealtimeHub();
    const failedClient: RealtimeClient = {
      campaignId: "camp_test",
      userId: "usr_failed",
      send: () => {
        throw new Error("socket closed");
      }
    };
    const healthySend = vi.fn();
    hub.add(failedClient);
    hub.add({
      campaignId: "camp_test",
      userId: "usr_healthy",
      send: healthySend
    });
    const event = createEvent({
      campaignId: "camp_test",
      type: "chat.message.created",
      targetId: "msg_test",
      payload: { id: "msg_test" }
    });

    expect(() => hub.broadcast(event)).not.toThrow();
    expect(healthySend).toHaveBeenCalledOnce();
    expect(hub.countMatching({ campaignId: "camp_test" })).toBe(1);
  });

  it("disconnects every client that no longer passes the current authorization predicate", () => {
    const events: string[] = [];
    const revokedClose = vi.fn();
    const retainedClose = vi.fn();
    const hub = new RealtimeHub((event) => events.push(event));
    hub.add({ campaignId: "camp_test", sessionId: "sess_revoked", send: vi.fn(), close: revokedClose });
    hub.add({ campaignId: "camp_test", sessionId: "sess_current", send: vi.fn(), close: retainedClose });

    expect(hub.disconnectWhere((client) => client.sessionId === "sess_revoked")).toHaveLength(1);
    expect(revokedClose).toHaveBeenCalledOnce();
    expect(retainedClose).not.toHaveBeenCalled();
    expect(hub.countMatching({ campaignId: "camp_test" })).toBe(1);
    expect(events).toEqual(["connected", "connected", "revoked"]);
  });

  it("shares only the unchanged encoding after authorization for each client", () => {
    const hub = new RealtimeHub();
    const calls: string[] = [];
    const original = vi.fn(() => ({ audience: "table" }));
    const projection = vi.fn(() => ({ audience: "private" }));
    const event = Object.freeze(createEvent({
      campaignId: "camp_test", type: "chat.message.created", targetId: "message", payload: Object.freeze({ toJSON: original }),
    }));
    const privateEvent = { ...event, payload: { toJSON: projection } };
    for (const userId of ["hidden", "failed", "gm", "player", "revoked", "display", "owner"]) {
      hub.add({ campaignId: event.campaignId, userId, sessionId: userId, send: (text) => {
        calls.push(userId + ":" + JSON.parse(text).payload.audience);
        if (userId === "failed") throw new Error("disconnected");
      } });
    }

    hub.broadcast(event, () => undefined);
    expect(original).not.toHaveBeenCalled();
    hub.broadcast(event, (candidate, client) => {
      const id = client.userId;
      calls.push("check " + id);
      if (id === "hidden") return;
      if (id === "revoked") { hub.disconnectSession(id); return; }
      return id === "gm" || id === "owner" ? privateEvent : candidate;
    });
    expect(calls).toEqual([
      "check hidden", "check failed", "failed:table", "check gm", "gm:private", "check player", "player:table",
      "check revoked", "check display", "display:table", "check owner", "owner:private",
    ]);
    expect(original).toHaveBeenCalledOnce();
    expect(projection).toHaveBeenCalledTimes(2);
    expect(hub.countMatching({ campaignId: event.campaignId })).toBe(5);
    hub.broadcast(event);
    expect(original).toHaveBeenCalledTimes(2);
  });

  it("propagates serialization defects without evicting healthy clients", () => {
    const hub = new RealtimeHub();
    const send = vi.fn();
    hub.add({ campaignId: "camp_test", userId: "usr_healthy", send });
    const cyclicPayload: Record<string, unknown> = {};
    cyclicPayload.self = cyclicPayload;
    const event = createEvent({
      campaignId: "camp_test",
      type: "chat.message.created",
      targetId: "msg_cyclic",
      payload: cyclicPayload
    });

    expect(() => hub.broadcast(event)).toThrow();
    expect(send).not.toHaveBeenCalled();
    expect(hub.countMatching({ campaignId: "camp_test" })).toBe(1);
  });
});

it("accounts only for adjacent private cursors per socket and never sends private frames", () => {
  const hub = new RealtimeHub();
  const visible: string[] = [];
  const privileged: string[] = [];
  const campaignId = "camp_test";
  const player = { campaignId, userId: "player", send: (s: string) => visible.push(s) };
  hub.add(player);
  hub.add({ campaignId, userId: "gm", send: (s) => privileged.push(s) });
  const emit = (sequence?: number, hidden = false) => hub.broadcast(
    createEvent({ campaignId, sequence, type: "chat.message.created", payload: { body: hidden ? "private" : "visible" } }),
    (event, client) => hidden && client.userId === "player" ? undefined : event,
  );
  emit(4, true);
  emit(5, true);
  expect(visible).toHaveLength(0);
  emit();
  emit(6);
  emit(7);
  expect(visible.map((s) => JSON.parse(s).filteredFrom)).toEqual([undefined, 4, undefined]);
  expect(visible.join("")).not.toContain("private");
  expect(privileged.join("")).not.toContain("filteredFrom");
  emit(8, true);
  emit(10, true);
  emit(11);
  expect(JSON.parse(visible.at(-1)!)).toMatchObject({ filteredFrom: 10, sequence: 11 });
  emit(12, true);
  hub.remove(player);
  hub.add(player);
  emit(13);
  expect(JSON.parse(visible.at(-1)!)).not.toHaveProperty("filteredFrom");
});
