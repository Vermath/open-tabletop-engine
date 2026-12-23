import type { PushDevice, PushSettings, PushTopics } from "@open-tabletop/api-contracts";
import { Bell } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { apiDelete, apiGet, apiPost } from "./api.js";
import { devicePreferenceKey, useDevicePreference } from "./device-preference.js";
import { errorMessage } from "./sheet-format.js";
import { useOfflineShell } from "./use-offline-shell.js";
import { t } from "./i18n.js";

const path = "/api/v1/notifications/push";
const topics = [
  { id: "turns", label: "My turn in combat" },
  { id: "rolls", label: "Checks my GM asks for" },
  { id: "sessions", label: "An hour before a session" },
] as const satisfies ReadonlyArray<{ id: keyof PushTopics; label: string }>;
const everything: PushTopics = { turns: true, rolls: true, sessions: true };

function isPushDevice(value: unknown): value is PushDevice {
  const row = value as PushDevice | null;
  return typeof row?.id === "string" && !!row.topics && topics.every(({ id }) => typeof row.topics[id] === "boolean");
}

function keyBytes(value: string) {
  const text = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(text, (letter) => letter.charCodeAt(0));
}

const keyText = (value: ArrayBuffer | null) => value
  ? btoa(String.fromCharCode(...new Uint8Array(value))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : "";

/** Give the server this browser's current address. A changed sender key needs a new one. */
export async function subscribeDevice(registration: ServiceWorkerRegistration, wanted: PushTopics): Promise<PushDevice> {
  const { publicKey } = await apiGet<PushSettings>(path);
  let subscription = await registration.pushManager.getSubscription();
  const current = subscription?.options.applicationServerKey;
  if (subscription && (!current || keyText(current) !== publicKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  return apiPost<PushDevice>(path, {
    endpoint: subscription.endpoint, topics: wanted, senderKey: publicKey,
    keys: { p256dh: keyText(subscription.getKey("p256dh")), auth: keyText(subscription.getKey("auth")) },
  });
}

export function pushSupported() {
  return "PushManager" in window && "Notification" in window && "serviceWorker" in navigator;
}

/** Runs for the whole visit. Signing in again starts a new session, and browsers
 * replace addresses, so the saved device can't wait for its settings to open. */
export function usePushDevice(userId: string | undefined, sessionEpoch: number) {
  const [device, setDevice] = useDevicePreference<PushDevice | null>(userId && devicePreferenceKey("push", "account", userId), null,
    (value): value is PushDevice | null => value === null || isPushDevice(value));
  const supported = useOfflineShell() && pushSupported();
  const saved = device?.id;
  // Refresh quietly, but never ask for permission outside a click.
  useEffect(() => {
    if (!supported || !saved || Notification.permission !== "granted") return;
    let current = true;
    void navigator.serviceWorker.ready.then((registration) => subscribeDevice(registration, device!.topics))
      .then((next) => { if (current && next.id !== saved) setDevice(next); }).catch(() => { /* The next visit tries again. */ });
    return () => { current = false; };
    // Topic changes are saved by their own control.
  }, [supported, userId, saved, sessionEpoch]);
  return { supported, device, setDevice };
}

export function PushNotifications({ push: { supported, device, setDevice } }: { push: ReturnType<typeof usePushDevice> }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const run = useCallback(async (work: () => Promise<string>) => {
    setBusy(true);
    setError("");
    setStatus("");
    try { setStatus(await work()); }
    catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }, []);

  const turnOn = () => run(async () => {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") throw new Error("Allow notifications for this site in your browser's settings, then try again.");
    setDevice(await subscribeDevice(await navigator.serviceWorker.ready, device?.topics ?? everything));
    return "Notifications are on for this device.";
  });
  const change = (next: PushTopics) => run(async () => {
    setDevice(await subscribeDevice(await navigator.serviceWorker.ready, next));
    return "Saved.";
  });
  const turnOff = () => run(async () => {
    const subscription = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    await subscription?.unsubscribe();
    // The browser's address is already dead, so a missing server row is fine.
    await apiDelete(`${path}/${encodeURIComponent(device!.id)}`).catch(() => undefined);
    setDevice(null);
    return "Notifications are off for this device.";
  });

  return <section className="account-box push-notifications" aria-label={t("Notifications")} aria-busy={busy}>
    <div className="operator-heading">
      <div><div className="section-title">{t("Notifications")}</div><h2>{t("When you’re away from the table")}</h2></div>
      <Bell size={17} aria-hidden="true" />
    </div>
    {!supported ? <p className="account-summary">{t("This device can’t receive notifications from this address. Use a current browser over HTTPS. On iPhone and iPad, add the table to the Home Screen first.")}</p> : !device ? <>
      <p className="account-summary">{t("Get a notification for your turn, a requested check or an upcoming session. Only this device is affected.")}</p>
      <button className="primary-button" type="button" disabled={busy} onClick={() => void turnOn()}>{t("Turn on notifications")}</button>
    </> : <>
      <fieldset disabled={busy}>
        <legend>{t("Notify this device about")}</legend>
        {topics.map(({ id, label }) => <label key={id} className="inline-check">
          <input type="checkbox" checked={device.topics[id]} onChange={(event) => void change({ ...device.topics, [id]: event.target.checked })} />
          <span>{t(label)}</span>
        </label>)}
      </fieldset>
      <div className="button-row">
        <button className="ghost-button" type="button" disabled={busy} onClick={() => void run(async () => {
          await apiPost(`${path}/${encodeURIComponent(device.id)}/test`, {});
          return "Test sent.";
        })}>{t("Send a test")}</button>
        <button className="ghost-button" type="button" disabled={busy} onClick={() => void turnOff()}>{t("Turn off")}</button>
      </div>
    </>}
    {status && <p role="status">{status}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
