import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTableOutbox } from "./table-outbox.js";
import { clearOutboxes, loadOutbox, outboxLimit, outboxMaxAge, type OutboundAction, type PendingPost } from "./table-outbox-store.js";
import type { ChatMessage, DiceRoll } from "@open-tabletop/core";

const whisper: OutboundAction = { kind: "chat", data: { campaignId: "c", body: "The third door", type: "whisper", visibility: "whisper", recipientUserIds: ["rowan"] } };
const roll: OutboundAction = { kind: "roll", data: { campaignId: "c", formula: "1d6+2", visibility: "public" } };
const options = (id: string) => ({ idempotencyKey: "append:queue-test:" + id });

function harness() {
  const state = { online: false, active: true };
  const send = vi.fn(async (_item: PendingPost, _signal: AbortSignal) => ({ id: "sent" } as ChatMessage | DiceRoll));
  const reconciled = vi.fn();
  const instance = () => createTableOutbox("c", "player", {
    online: () => state.online, current: () => state.active, send, reconciled, retryable: (error) => error instanceof TypeError,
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
    clearOutboxes();
    expect([...memory.keys()]).toEqual(["other"]);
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
    expect(loadOutbox("c", "player")).toHaveLength(1);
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
