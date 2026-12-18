import { createId, parseTableSignal, tableSignalCooldownMs, type LiveTableSignal, type MapSignal } from "@open-tabletop/core";
import type { RealtimeClient, RealtimeHub } from "./realtime.js";

interface SignalPolicy {
  authorized(client: RealtimeClient): boolean;
  allowed(userId: string, campaignId: string, permission: "chat.write" | "chat.read" | "scene.update"): boolean;
  name(campaignId: string, userId: string): string | undefined;
  castAudience(campaignId: string, cast: MapSignal): (userId: string) => boolean;
}

/** Project a one-shot signal directly to open sockets. Nothing enters event replay. */
export function receiveTableSignal(hub: RealtimeHub, policy: SignalPolicy, sender: RealtimeClient, input: unknown) {
  const { campaignId, userId } = sender;
  if (!campaignId || !userId || !policy.authorized(sender)) return;
  const reject = (reason: "wait" | "unavailable") =>
    hub.deliver(sender, JSON.stringify({ channel: "table.signal.rejected", campaignId, reason }));
  const signal = parseTableSignal(input);
  if (!signal || !policy.allowed(userId, campaignId, "chat.write")) return reject("unavailable");

  if (signal.kind === "spotlight" && !policy.allowed(userId, campaignId, "scene.update")) return reject("unavailable");

  // Share a short cooldown across tabs. It disappears with the last socket.
  const now = performance.now();
  const seats = hub.clientsMatching({ campaignId, userId });
  if (!seats.includes(sender)) return;
  if (seats.some((seat) => (seat.nextSignalAt ?? 0) > now)) return reject("wait");
  for (const seat of seats) seat.nextSignalAt = now + tableSignalCooldownMs;
  const displayName = policy.name(campaignId, userId);
  const audience = signal.kind === "reaction" ? undefined : policy.castAudience(campaignId, signal);
  if (!displayName || (audience && !audience(userId))) return reject("unavailable");
  const body = JSON.stringify({ channel: "table.signal", campaignId, id: createId("fx"), userId, displayName, signal } satisfies LiveTableSignal);
  for (const seat of hub.clientsMatching({ campaignId })) {
    if (!seat.userId || !policy.authorized(seat) || !policy.allowed(seat.userId, campaignId, "chat.read")) continue;
    if (audience && !audience(seat.userId)) continue;
    hub.deliver(seat, body);
  }
}
