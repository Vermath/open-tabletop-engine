import { beforeEach, expect, it, vi } from "vitest";
import { devicePreferenceKey } from "./device-preference.js";

// Re-render one signed-in visit without opening its account settings.
const hooks = vi.hoisted(() => ({ index: 0, slots: [] as unknown[] }));
const { apiGet, apiPost, apiDelete } = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiDelete: vi.fn() }));
vi.mock("./api.js", () => ({ apiGet, apiPost, apiDelete }));
vi.mock("./use-offline-shell.js", () => ({ useOfflineShell: () => true }));
vi.mock("react", async () => {
  function useState<T>(initial: T | (() => T)) {
    const slot = (hooks.slots[hooks.index++] ??= { value: typeof initial === "function" ? (initial as () => T)() : initial }) as { value: T };
    return [slot.value, (next: T) => { slot.value = next; }];
  }
  function useEffect(effect: () => void | (() => void), deps: unknown[]) {
    const slot = (hooks.slots[hooks.index++] ??= {}) as { deps?: unknown[]; stop?: void | (() => void) };
    if (slot.deps && deps.every((value, index) => Object.is(slot.deps![index], value))) return;
    slot.stop?.();
    slot.deps = deps;
    slot.stop = effect();
  }
  return { ...await vi.importActual<typeof import("react")>("react"), useState, useEffect, useSyncExternalStore: (_: unknown, get: () => unknown) => get() };
});
const { usePushDevice } = await import("./push-notifications.js");

const topics = { turns: true, rolls: false, sessions: true };
const saved = new Map<string, string>();
const notification = { permission: "granted" };

function visit(userId: string | undefined, sessionEpoch: number) {
  hooks.index = 0;
  return usePushDevice(userId, sessionEpoch);
}

beforeEach(() => {
  vi.resetAllMocks();
  hooks.slots.length = 0;
  saved.clear();
  notification.permission = "granted";
  const senderKey = Buffer.alloc(65, 4);
  const subscription = {
    unsubscribe: vi.fn(async () => true),
    endpoint: "https://fcm.googleapis.com/fcm/send/device", options: { applicationServerKey: new Uint8Array(senderKey).buffer },
    getKey: () => new Uint8Array(16).buffer,
  };
  vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) });
  vi.stubGlobal("window", { PushManager: class {}, Notification: notification });
  vi.stubGlobal("Notification", notification);
  vi.stubGlobal("navigator", { serviceWorker: { ready: Promise.resolve({ pushManager: { getSubscription: async () => subscription } }) } });
  apiGet.mockResolvedValue({ publicKey: senderKey.toString("base64url"), devices: 1 });
  apiPost.mockResolvedValue({ id: "push_1", topics });
  apiDelete.mockResolvedValue({});
  saved.set(devicePreferenceKey("push", "account", "gm"), JSON.stringify({ id: "push_1", topics }));
});

it("renews a saved device at every sign-in, without its settings open", async () => {
  visit("gm", 1);
  await vi.waitFor(() => expect(apiPost).toHaveBeenCalledTimes(1));
  expect(apiPost).toHaveBeenCalledWith("/api/v1/notifications/push", expect.objectContaining({ topics }));
  visit("gm", 1);
  visit(undefined, 2);
  await Promise.resolve();
  expect(apiPost).toHaveBeenCalledTimes(1);
  visit("gm", 3);
  await vi.waitFor(() => expect(apiPost).toHaveBeenCalledTimes(2));
});

it("leaves an account without a saved device, or without permission, alone", async () => {
  visit("player", 1);
  notification.permission = "denied";
  visit("gm", 1);
  await new Promise((resolve) => setTimeout(resolve));
  expect(apiGet).not.toHaveBeenCalled();
});


const settings = { publicKey: Buffer.alloc(65, 4).toString("base64url"), devices: 1 };

it.each(["off", "topics", "sign-out", "other account", "new session"])(
  "discards a delayed renewal read after %s", async action => {
    let release!: () => void;
    apiGet.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve(settings); }));
    const device = visit("gm", 1);
    await vi.waitFor(() => expect(apiGet).toHaveBeenCalledTimes(1));
    const next = { ...topics, turns: false };
    if (action === "off") await device.save(null);
    if (action === "topics") {
      apiPost.mockResolvedValueOnce({ id: "push_1", topics: next });
      await device.save(next);
    }
    if (action === "sign-out") visit(undefined, 2);
    if (action === "other account") visit("player", 2);
    if (action === "new session") visit("gm", 2);
    release();
    await new Promise(resolve => setTimeout(resolve));
    expect(apiPost).toHaveBeenCalledTimes(action === "topics" || action === "new session" ? 1 : 0);
    expect(apiDelete).toHaveBeenCalledTimes(action === "off" ? 1 : 0);
    if (action === "topics") expect(visit("gm", 1).device?.topics).toEqual(next);
    if (action === "off") expect(visit("gm", 1).device).toBeNull();
  }
);

it("serializes Turn off after a renewal POST, including a newly rotated server address", async () => {
  let release!: () => void;
  apiPost.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve({ id: "push_rotated", topics }); }));
  const device = visit("gm", 1);
  await vi.waitFor(() => expect(apiPost).toHaveBeenCalledOnce());
  const off = device.save(null);
  await new Promise(resolve => setTimeout(resolve));
  expect(apiDelete).not.toHaveBeenCalled();
  release();
  await off;
  expect(apiDelete.mock.calls.map(([path]) => path)).toEqual(["/api/v1/notifications/push/push_1", "/api/v1/notifications/push/push_rotated"]);
  expect(visit("gm", 1).device).toBeNull();
});

it("does not renew a newly enabled address until the next session", async () => {
  vi.stubGlobal("Notification", { ...notification, requestPermission: async () => "granted" });
  await visit("new", 1).save(topics, true);
  expect(visit("new", 1).device?.topics).toEqual(topics);
  await new Promise(resolve => setTimeout(resolve));
  expect(apiPost).toHaveBeenCalledOnce();
});
