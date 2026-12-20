import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTableOutbox } from "./table-outbox.js";
import { clearOutboxes, loadOutbox, outboxLimit, outboxMaxAge, outboxSeatKey, storeOutbox, type OutboundAction, type PendingPost } from "./table-outbox-store.js";
import type { ChatMessage, DiceRoll } from "@open-tabletop/core";
import type { CampaignMemberInfo } from "./api.js";

const whisper: OutboundAction = { kind: "chat", data: { campaignId: "c", body: "The third door", type: "whisper", visibility: "whisper", recipientUserIds: ["rowan"] } };
const publicText = { campaignId: "c", body: "I see [[1d6]] lights", visibility: "public" as const, recipientUserIds: [], type: "plain" as const };
const roll: OutboundAction = { kind: "roll", data: { campaignId: "c", formula: "1d6+2", visibility: "public" } };
const options = (id: string) => ({ idempotencyKey: "append:queue-test:" + id });
const seat: CampaignMemberInfo = {
  campaignId: "c", userId: "player", id: "member", role: "player", active: true, permissions: ["chat.read", "chat.write", "dice.roll"],
  user: { id: "player", displayName: "Ari", email: "test@example.test" }, createdAt: "2026-12-18T00:00:00Z", updatedAt: "2026-12-18T00:00:00Z",
};
const binding = outboxSeatKey(seat)!;

function harness() {
  const state = { online: false, active: true, allowed: true };
  const send = vi.fn(async (_item: PendingPost, _signal: AbortSignal) => ({ id: "sent" } as ChatMessage | DiceRoll));
  const reconciled = vi.fn();
  const instance = (member = seat) => createTableOutbox("c", "player", outboxSeatKey(member), {
    online: () => state.online, current: () => state.active, allowed: () => state.allowed,
    send, reconciled, retryable: (error) => error instanceof TypeError,
  });
  return { state, send, reconciled, instance };
}
let memory: Map<string, string>;
beforeEach(() => {
  vi.useFakeTimers();
  memory = new Map();
  vi.stubGlobal("sessionStorage", {
    get length() { return memory.size; },
    key: (i: number) => Array.from(memory.keys())[i],
    setItem: (name: string, value: string) => memory.set(name, value),
    getItem: (name: string) => memory.get(name) ?? null,
    removeItem: (name: string) => memory.delete(name),
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("table outbox", () => {
  it("rejects an oversized chat body before offline queueing or online transmission and preserves old drafts", async () => {
    const { instance, state, send } = harness();
    const tab = instance();
    const oversized: OutboundAction = { kind: "chat", data: {
      campaignId: "c", body: "a".repeat(4097), type: "plain", recipientUserIds: [], visibility: "public",
    } };
    await expect(tab.post(oversized, options("offline"))).rejects.toThrow("4096");
    state.online = true;
    await expect(tab.post(oversized, options("online"))).rejects.toThrow("4096");
    expect(tab.snapshot().items).toEqual([]);
    expect(memory.size).toBe(0);
    const old = { ...oversized, ...options("previous"), userId: "player", queuedAt: Date.now() };
    expect(storeOutbox("c", "player", [old], binding)).toBe(true);
    const restored = instance();
    await restored.retry();
    expect(restored.snapshot().error).toContain("Copy the text");
    expect(loadOutbox("c", "player", binding)).toEqual([old]);
    expect(send).not.toHaveBeenCalled();
  });

  it("binds new posts to a live seat, including role and issue time, across reloads", async () => {
    const { instance, state, send } = harness();
    await instance().post(whisper, options("private"));
    expect(loadOutbox("c", "player")).toEqual([]);
    expect(storeOutbox("other", "player", [], binding)).toBe(false);
    state.online = true;
    for (const member of [
      { ...seat, id: "new-seat" }, { ...seat, role: "gm" as const }, { ...seat, createdAt: "2026-12-18T01:00:00Z" },
      { ...seat, active: false }, { ...seat, userId: "someone-else" }, { ...seat, campaignId: "other" },
    ]) {
      const next = instance(member);
      expect(next.snapshot().items).toEqual([]);
      await next.retry();
    }
    await expect(instance({ ...seat, active: false }).post(whisper, options("blocked"))).rejects.toThrow("table changed");
    expect(send).not.toHaveBeenCalled();
    await instance().retry();
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0]![0]).toMatchObject({ ...options("private"), ...whisper });
  });

  it("requires each unbound post to be reviewed separately and preserves the original receipt and audience", async () => {
    const { instance, state, send } = harness();
    const legacy = [whisper, roll].map((action, i) => ({ ...action, ...options("old" + i), queuedAt: Date.now(), userId: "player" }));
    expect(storeOutbox("c", "player", legacy)).toBe(true);
    const tab = instance();
    await tab.post(roll, options("new"));
    state.online = true;
    tab.start();
    await vi.runAllTimersAsync();
    expect(send).not.toHaveBeenCalled();
    expect(tab.snapshot().legacyCount).toBe(2);
    const first = tab.snapshot().items[0]!;
    await tab.retry(first);
    await tab.retry(first);
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0]![0]).toEqual(legacy[0]);
    expect(loadOutbox("c", "player")).toEqual(legacy.slice(1));
    expect(loadOutbox("c", "player", binding)).toMatchObject([options("new")]);
    const restored = instance();
    await restored.retry();
    expect(send).toHaveBeenCalledOnce();
    restored.discard(options("old1").idempotencyKey);
    await vi.runAllTimersAsync();
    expect(send.mock.calls.map(([item]) => item.idempotencyKey)).toEqual([options("old0").idempotencyKey, options("new").idempotencyKey]);
    expect(memory.size).toBe(0);
  });

  it("keeps a rejected action paused through reload and regrant until the current item is approved", async () => {
    const { instance, state, send } = harness();
    const tab = instance();
    await tab.post(whisper, options("denied"));
    state.online = true;
    send.mockRejectedValueOnce(new Error("Recipient unavailable"));
    await tab.retry();
    expect(tab.snapshot().error).toContain("Recipient unavailable");
    expect([...memory.values()].join("")).not.toContain("Recipient unavailable");
    const reopened = instance();
    reopened.start();
    await reopened.retry();
    expect(send).toHaveBeenCalledTimes(1);
    const first = reopened.snapshot().items[0]!;
    expect(first.reviewRequired).toBe(true);
    state.allowed = false;
    await reopened.retry(first);
    expect(reopened.snapshot().error).toContain("permission");
    await expect(reopened.post(roll, options("nope"))).rejects.toThrow("permission");
    state.allowed = true;
    await reopened.retry();
    expect(send).toHaveBeenCalledTimes(1);
    await reopened.retry(first);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]![0]).toMatchObject({ ...whisper, ...options("denied") });
    expect(memory.size).toBe(0);
  });

  it("only acknowledges a durable removal, even when a browser silently ignores removeItem", async () => {
    const { instance, state, send } = harness();
    const tab = instance();
    await tab.post(whisper, options("remove"));
    const blocked = vi.spyOn(sessionStorage, "removeItem").mockImplementation(() => {});
    tab.discard(options("remove").idempotencyKey);
    expect(tab.snapshot()).toMatchObject({ items: [{ reviewRequired: true }], error: expect.stringContaining("Could not remove") });
    blocked.mockRestore();
    state.online = true;
    const restored = instance();
    restored.start();
    await vi.runAllTimersAsync();
    expect(send).not.toHaveBeenCalled();
    restored.discard(options("remove").idempotencyKey);
    expect(memory.size).toBe(0);
    await instance().retry();
    expect(send).not.toHaveBeenCalled();
  });

  it("leaves a delivered item paused if the browser blocks storage during transmission", async () => {
    const { instance, state, send } = harness();
    const tab = instance();
    await tab.post(roll, options("answer"));
    state.online = true;
    send.mockImplementationOnce(async () => {
      vi.spyOn(sessionStorage, "removeItem").mockImplementationOnce(() => { throw new DOMException("blocked"); });
      return { id: "sent" } as DiceRoll;
    });
    await tab.retry();
    expect(tab.snapshot().error).toContain("Delivered");
    const reopened = instance();
    await reopened.retry();
    expect(send).toHaveBeenCalledOnce();
    reopened.discard(options("answer").idempotencyKey);
    expect(memory.size).toBe(0);
  });

  it("does not send or overwrite a saved queue changed since the page opened", async () => {
    const { instance, state, send } = harness();
    const tab = instance();
    await tab.post(whisper, options("offline"));
    const newer = instance();
    await newer.post(roll, options("later"));
    state.online = true;
    await tab.retry();
    expect(tab.snapshot().error).toContain("changed");
    tab.discard(options("offline").idempotencyKey);
    expect(loadOutbox("c", "player", binding)).toEqual(newer.snapshot().items);
    expect(send).not.toHaveBeenCalled();
  });

  it("retries a group emote only for the original sender and never widens contradictory stored audiences", async () => {
    const { instance, state, send } = harness();
    const tab = instance();
    const stop = tab.start();
    const data = { ...whisper.data, type: "emote" as const, recipientUserIds: ["rowan", "fox"] };
    await tab.post({ kind: "chat", data }, options("group"));
    stop();
    const key = [...memory.keys()][0]!;
    const [stored] = JSON.parse(memory.get(key)!);
    const broken = [
      { visibility: "public" }, { visibility: "gm_only" }, { type: "whisper", visibility: "public", recipientUserIds: [] },
      { recipientUserIds: [] }, { recipientUserIds: ["rowan", "player"] }, { recipientUserIds: ["fox", " "] },
    ].map((patch, index) => ({ ...stored, ...options("broken-" + index), data: { ...data, ...patch } }));
    memory.set(key, JSON.stringify([stored, ...broken, { ...stored, userId: "gm" }]));
    const restored = instance();
    expect(restored.snapshot().items).toHaveLength(1);
    state.online = true;
    send.mockRejectedValueOnce(new Error("A member left the campaign."));
    await restored.retry();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toMatchObject({ data, userId: "player", ...options("group") });
    expect(restored.snapshot()).toMatchObject({ error: "A member left the campaign.", items: [{ data }] });
  });

  it("keeps a queued speaker reference and recipient on reload and stops on a rejected revision", async () => {
    const { instance, state, send } = harness();
    const tab = instance();
    const stop = tab.start();
    const speakAs = { actorId: "hero", expectedActorUpdatedAt: "2026-09-01T00:00:00.000Z" };
    const data = { ...whisper.data, speakAs };
    await tab.post({ kind: "chat", data }, options("speaker"));
    stop();
    const key = [...memory.keys()][0]!;
    const [stored] = JSON.parse(memory.get(key)!);
    memory.set(key, JSON.stringify([stored, { ...stored, data: { ...data, speakAs: { actorId: "hero" } } }]));
    const reopened = instance();
    expect(reopened.snapshot().items).toHaveLength(1);
    state.online = true;
    send.mockRejectedValueOnce(new Error("The character changed."));
    await reopened.retry();
    expect(send.mock.calls[0]![0]).toMatchObject({ data, ...options("speaker") });
    expect(reopened.snapshot()).toMatchObject({ error: "The character changed.", items: [{ data }] });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("preserves literal vs inline intent and the exact private audience over a reload", async () => {
    const { instance, state, send } = harness();
    const tab = instance();
    const stop = tab.start();
    const data = { ...whisper.data, body: "[[1d20]]", replyToMessageId: "thread" };
    await tab.post({ kind: "chat", data }, options("literal"));
    await tab.post({ kind: "chat", data: { ...data, inlineRoll: true } }, options("inline"));
    stop();
    state.online = true;
    const restored = instance();
    restored.start();
    await vi.runAllTimersAsync();
    expect(send.mock.calls.map(([item]) => item.data)).toEqual([data, { ...data, inlineRoll: true }]);
    expect(send.mock.calls.map(([item]) => item.idempotencyKey)).toEqual(["literal", "inline"].map((id) => options(id).idempotencyKey));
  });

  it("sends ordered commands once after a reload, including deliberate repeated rolls", async () => {
    const { instance, state, send, reconciled } = harness();
    const tab = instance();
    const stop = tab.start();
    await tab.post(whisper, options("a"));
    await tab.post(roll, options("b"));
    await tab.post(roll, options("b"));
    await tab.post(roll, options("c"));
    expect(send).not.toHaveBeenCalled();
    expect(tab.snapshot().items).toHaveLength(3);
    expect(loadOutbox("c", "gm")).toEqual([]);
    expect(loadOutbox("other", "player")).toEqual([]);
    stop();
    const afterReload = instance();
    afterReload.start();
    state.online = true;
    afterReload.connectionChanged();
    afterReload.connectionChanged();
    await vi.runAllTimersAsync();
    expect(send.mock.calls.map(([item]) => item.idempotencyKey)).toEqual(["a", "b", "c"].map((id) => options(id).idempotencyKey));
    expect(send.mock.calls[0]![0].data).toMatchObject({ visibility: "whisper", recipientUserIds: ["rowan"] });
    expect(memory.size).toBe(0);
    expect(reconciled).toHaveBeenCalledTimes(1);
  });

  it("retains the exact same payload and receipt key across uncertain deliveries", async () => {
    const { instance, state, send } = harness();
    state.online = true;
    const tab = instance();
    tab.start();
    send.mockRejectedValueOnce(new TypeError("lost reply")).mockRejectedValueOnce(new TypeError("offline"));
    await tab.post(roll, options("a"));
    expect(tab.snapshot().items).toHaveLength(1);
    await vi.runAllTimersAsync();
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[0]![0]).toEqual(send.mock.calls[2]![0]);
    expect(tab.snapshot().items).toEqual([]);
  });

  it.each([false, true])("holds an interrupted online draft for review with its original receipt (inline %s)", async (inline) => {
    const { instance, state, send } = harness();
    state.online = true;
    const tab = instance();
    const stop = tab.start();
    const data = { ...publicText, ...(inline && { inlineRoll: true as const }) };
    let release!: () => void;
    send.mockImplementationOnce(async () => {
      await new Promise<void>(resolve => { release = resolve; });
      return { id: "original" } as ChatMessage;
    });
    const key = options("interrupted");
    const restore = vi.fn();
    const pending = tab.post({ kind: "chat", data }, { ...key, takeDraft() {
      expect(loadOutbox("c", "player", binding)).toMatchObject([{ ...key, reviewRequired: true, data }]);
      return restore;
    } });
    expect(send).toHaveBeenCalledOnce();
    stop();
    const restored = instance();
    restored.start();
    release();
    await pending;
    await vi.runAllTimersAsync();
    expect(send).toHaveBeenCalledOnce();
    expect(restore).not.toHaveBeenCalled();
    expect(instance({ ...seat, id: "replacement" }).snapshot().items).toEqual([]);
    const first = restored.snapshot().items[0]!;
    expect(first).toMatchObject({ ...key, reviewRequired: true });
    expect(first.data).toEqual(data);
    await restored.retry(first);
    expect(send.mock.calls[1]![0]).toEqual(first);
    expect(memory.size).toBe(0);
  });

  it("restores a rejected draft, keeps an uncertain attempt queued and only takes durable copies", async () => {
    const { instance, state, send } = harness();
    state.online = true;
    const tab = instance();
    const action = { kind: "chat", data: publicText } satisfies OutboundAction;
    const restore = vi.fn();
    const takeDraft = vi.fn(() => restore);
    send.mockRejectedValueOnce(new Error("Rejected"));
    await expect(tab.post(action, { ...options("denied"), takeDraft })).rejects.toThrow("Rejected");
    expect(restore).toHaveBeenCalledOnce();
    expect(memory.size).toBe(0);
    const fail = vi.spyOn(sessionStorage, "setItem").mockImplementationOnce(() => { throw new Error("Blocked"); });
    await tab.post(action, { ...options("unstored"), takeDraft });
    fail.mockRestore();
    expect(takeDraft).toHaveBeenCalledOnce();
    send.mockRejectedValueOnce(new TypeError("lost response"));
    await tab.post(action, { ...options("unknown"), takeDraft });
    expect(takeDraft).toHaveBeenCalledTimes(2);
    expect(loadOutbox("c", "player", binding)).toMatchObject([options("unknown")]);
    await vi.runAllTimersAsync();
    expect(send.mock.calls[3]![0]).toEqual(send.mock.calls[2]![0]);
    expect(restore).toHaveBeenCalledOnce();
    expect(memory.size).toBe(0);
  });

  it("keeps a rejected whisper private and stops retries until reviewed", async () => {
    const { instance, state, send } = harness();
    const tab = instance();
    tab.start();
    await tab.post(whisper, options("a"));
    await tab.post(roll, options("b"));
    send.mockRejectedValueOnce(new Error("Recipient left the table"));
    state.online = true;
    await tab.retry();
    tab.connectionChanged();
    await vi.runAllTimersAsync();
    expect(send).toHaveBeenCalledTimes(1);
    expect(tab.snapshot().error).toMatch(/Recipient/);
    tab.discard(options("a").idempotencyKey);
    await vi.runAllTimersAsync();
    expect(send).toHaveBeenCalledTimes(2);
    expect(tab.snapshot().items).toHaveLength(0);
  });

  it("does not use another user's connection or clear unrelated tab data on logout", async () => {
    const { instance, state, send } = harness();
    const tab = instance();
    tab.start();
    await tab.post(whisper, options("a"));
    state.active = false;
    state.online = true;
    tab.connectionChanged();
    await expect(tab.post(roll, options("b"))).rejects.toThrow("table changed");
    expect(send).not.toHaveBeenCalled();
    memory.set("other", "unchanged");
    expect(clearOutboxes()).toBe(true);
    expect([...memory.keys()]).toEqual(["other"]);
  });

  it.each(["ignored", "rejected"])("verifies a blank replacement when queue removal is %s", async mode => {
    await harness().instance().post(whisper, options("private"));
    const key = [...memory.keys()][0]!;
    vi.spyOn(sessionStorage, "removeItem").mockImplementation(() => {
      if (mode === "rejected") throw new Error("blocked");
    });
    expect(clearOutboxes()).toBe(true);
    expect(memory.get(key)).toBe("");
    expect(loadOutbox("c", "player", binding)).toEqual([]);
  });

  it.each(["ignored", "rejected"])("reports a blocked queue and still clears the other seats when replacement is %s", async mode => {
    const { instance } = harness();
    await instance().post(whisper, options("private"));
    const key = [...memory.keys()][0]!;
    await instance({ ...seat, id: "second" }).post(roll, options("other"));
    const foreign = "/t/another:otte:outbox:1:elsewhere";
    memory.set(foreign, "another table");
    vi.spyOn(sessionStorage, "removeItem").mockImplementation(name => {
      if (name !== key) memory.delete(name);
    });
    vi.spyOn(sessionStorage, "setItem").mockImplementation(() => {
      if (mode === "rejected") throw new Error("blocked");
    });
    expect(clearOutboxes()).toBe(false);
    expect([...memory.keys()]).toEqual([key, foreign]);
    expect(loadOutbox("c", "player", binding)).toMatchObject([whisper]);
    expect(memory.get(foreign)).toBe("another table");
  });

  it("does not blank a replacement queue or report a failure when there is no storage API", async () => {
    await harness().instance().post(roll, options("old"));
    const key = [...memory.keys()][0]!;
    vi.spyOn(sessionStorage, "removeItem").mockImplementation(name => { memory.set(name, "newer queue"); });
    expect(clearOutboxes()).toBe(false);
    expect(memory.get(key)).toBe("newer queue");
    vi.stubGlobal("sessionStorage", undefined);
    expect(clearOutboxes()).toBe(true);
  });

  it("stops a late reply from changing the next seat's queue", async () => {
    const { instance, state, send, reconciled } = harness();
    const tab = instance();
    const stop = tab.start();
    await tab.post(roll, options("a"));
    state.online = true;
    tab.connectionChanged();
    stop();
    expect(send.mock.calls[0]![1].aborted).toBe(true);
    await vi.runAllTimersAsync();
    expect(reconciled).not.toHaveBeenCalled();
    expect(loadOutbox("c", "player", binding)).toHaveLength(1);
  });

  it("bounds the backlog and never resubmits a day-old request automatically", async () => {
    const { instance, state, send } = harness();
    const tab = instance();
    for (let i = 0; i < outboxLimit; i++) await tab.post(roll, options(String(i)));
    await expect(tab.post(roll, options("extra"))).rejects.toThrow("Outbox full");
    vi.setSystemTime(Date.now() + outboxMaxAge + 1);
    state.online = true;
    await tab.retry();
    expect(tab.snapshot().error).toContain("day old");
    expect(send).not.toHaveBeenCalled();
  });

  it("ignores invalid storage and works in memory when the browser blocks storage", async () => {
    const { instance } = harness();
    await instance().post(whisper, options("a"));
    const name = [...memory.keys()][0]!;
    memory.set(name, '[null, {"data":{}}, {"kind":"arbitrary"}]');
    expect(loadOutbox("c", "player")).toEqual([]);
    vi.stubGlobal("sessionStorage", undefined);
    const tab = instance();
    await tab.post(roll, options("b"));
    expect(tab.snapshot()).toMatchObject({ persisted: false, items: [{ kind: "roll" }] });
  });
});
