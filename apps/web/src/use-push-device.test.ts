import { beforeEach, expect, it, vi } from "vitest";
import { devicePreferenceKey } from "./device-preference.js";

// Re-render one signed-in visit without opening its account settings.
const hooks = vi.hoisted(() => ({ index: 0, slots: [] as unknown[] }));
const { apiGet, apiPost } = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn() }));
vi.mock("./api.js", () => ({ apiGet, apiPost, apiDelete: vi.fn() }));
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
    endpoint: "https://fcm.googleapis.com/fcm/send/device", options: { applicationServerKey: new Uint8Array(senderKey).buffer },
    getKey: () => new Uint8Array(16).buffer,
  };
  vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) });
  vi.stubGlobal("window", { PushManager: class {}, Notification: notification });
  vi.stubGlobal("Notification", notification);
  vi.stubGlobal("navigator", { serviceWorker: { ready: Promise.resolve({ pushManager: { getSubscription: async () => subscription } }) } });
  apiGet.mockResolvedValue({ publicKey: senderKey.toString("base64url"), devices: 1 });
  apiPost.mockResolvedValue({ id: "push_1", topics });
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
