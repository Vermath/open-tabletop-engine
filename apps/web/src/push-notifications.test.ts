import { beforeEach, expect, it, vi } from "vitest";

const { apiGet, apiPost } = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn() }));
vi.mock("./api.js", () => ({ apiGet, apiPost, apiDelete: vi.fn() }));
const { subscribeDevice } = await import("./push-notifications.js");

const senderKey = Buffer.alloc(65, 251).toString("base64url");
const topics = { turns: true, rolls: false, sessions: true };

function browser(currentKey?: Uint8Array) {
  const unsubscribe = vi.fn(async () => true);
  const make = (applicationServerKey: Uint8Array) => ({
    endpoint: "https://fcm.googleapis.com/fcm/send/device", unsubscribe, options: { applicationServerKey: new Uint8Array(applicationServerKey).buffer },
    getKey: (name: string) => new Uint8Array(name === "auth" ? 16 : 65).fill(255).buffer,
  });
  const subscribe = vi.fn(async (options: { applicationServerKey: Uint8Array }) => make(options.applicationServerKey));
  const registration = { pushManager: { getSubscription: async () => currentKey ? make(currentKey) : null, subscribe } };
  return { unsubscribe, subscribe, registration: registration as unknown as ServiceWorkerRegistration };
}

beforeEach(() => {
  vi.resetAllMocks();
  apiGet.mockResolvedValue({ publicKey: senderKey, devices: 0 });
  apiPost.mockResolvedValue({ id: "push_1", topics });
});

it("subscribes once and sends URL-safe keys", async () => {
  const { registration, subscribe } = browser();
  expect(await subscribeDevice(registration, topics)).toEqual({ id: "push_1", topics });
  expect(subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: new Uint8Array(65).fill(251) });
  expect(apiPost).toHaveBeenCalledWith("/api/v1/notifications/push", {
    endpoint: "https://fcm.googleapis.com/fcm/send/device", topics, senderKey,
    keys: { p256dh: "_".repeat(86) + "8", auth: "_".repeat(21) + "w" },
  });
});

it("keeps a current subscription and replaces one made for another server key", async () => {
  const current = browser(new Uint8Array(65).fill(251));
  await subscribeDevice(current.registration, topics);
  expect(current.subscribe).not.toHaveBeenCalled();
  const moved = browser(new Uint8Array(65).fill(4));
  await subscribeDevice(moved.registration, topics);
  expect(moved.unsubscribe).toHaveBeenCalledOnce();
  expect(moved.subscribe).toHaveBeenCalledOnce();
});
