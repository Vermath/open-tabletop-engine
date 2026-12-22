import { createHash } from "node:crypto";
import type { PushDevice, PushSettings, PushSubscribeRequest } from "@open-tabletop/api-contracts";
import type { StoredPushSubscription } from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PushNotifier } from "./push-notifier.js";
import { requestBaseUrl } from "./request-origin.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, notFound } from "./route-errors.js";
import type { StateStore } from "./store.js";
import { isPushEndpoint, validPushKeys } from "./web-push.js";

interface PushRouteDependencies {
  store: StateStore;
  push: PushNotifier;
  requireUser(store: StateStore, reply: FastifyReply, headers: FastifyRequest["headers"]): string | FastifyReply;
  /** Undefined for accounts that sign in without a stored session. */
  sessionId(headers: FastifyRequest["headers"]): string | undefined;
}

const maxDevices = 10;

export function registerPushNotificationRoutes(app: FastifyInstance, { store, push, requireUser, sessionId }: PushRouteDependencies) {
  const device = ({ id, topics }: StoredPushSubscription): PushDevice => ({ id, topics });
  const mine = (userId: string) => store.state.pushSubscriptions.filter((row) => row.userId === userId);

  app.get("/api/v1/notifications/push", async (request, reply): Promise<PushSettings | FastifyReply> => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    return { publicKey: push.senderKey().publicKey, devices: mine(userId).length };
  });

  app.post<{ Body: PushSubscribeRequest }>("/api/v1/notifications/push", async (request, reply): Promise<PushDevice | FastifyReply> => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const { endpoint, keys, topics, senderKey } = request.body;
    if (!isPushEndpoint(endpoint)) return badRequest(reply, "This browser's notification service isn't supported");
    if (!validPushKeys(keys)) return badRequest(reply, "This browser sent an invalid notification key");
    if (senderKey !== push.senderKey().publicKey) return conflict(reply, "The table's notification key changed. Turn notifications on again");
    push.keepSenderKey();
    // One browser profile has one address. It belongs to whoever signed in there last.
    const id = "push_" + createHash("sha256").update(endpoint).digest("hex").slice(0, 32);
    const saved = store.state.pushSubscriptions.find((row) => row.id === id);
    const now = new Date().toISOString();
    const session = sessionId(request.headers);
    const row: StoredPushSubscription = {
      id, userId, endpoint, keys, topics, senderKey, origin: requestBaseUrl(request.headers),
      ...(session && { sessionId: session }), ...(saved?.userId === userId && saved.reminded && { reminded: saved.reminded }),
      createdAt: saved?.userId === userId ? saved.createdAt : now, updatedAt: saved ? nextRevisionTimestamp(saved.updatedAt) : now,
    };
    const others = store.state.pushSubscriptions.filter((entry) => entry.id !== id);
    const surplus = new Set(others.filter((entry) => entry.userId === userId)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)).slice(maxDevices - 1).map((entry) => entry.id));
    store.state.pushSubscriptions = [...others.filter((entry) => !surplus.has(entry.id)), row];
    store.save();
    return device(row);
  });

  const own = (request: FastifyRequest<{ Params: { subscriptionId: string } }>, reply: FastifyReply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return { denied: userId };
    const row = mine(userId).find((entry) => entry.id === request.params.subscriptionId);
    return row ? { row } : { denied: notFound(reply, "Notifications are already off on this device") };
  };

  app.delete<{ Params: { subscriptionId: string } }>("/api/v1/notifications/push/:subscriptionId", async (request, reply) => {
    const { row, denied } = own(request, reply);
    if (!row) return denied;
    store.state.pushSubscriptions = store.state.pushSubscriptions.filter((entry) => entry !== row);
    store.save();
    return { id: row.id };
  });

  app.post<{ Params: { subscriptionId: string } }>("/api/v1/notifications/push/:subscriptionId/test", async (request, reply) => {
    const { row, denied } = own(request, reply);
    if (!row) return denied;
    const result = await push.test(row);
    if (result === "gone") return notFound(reply, "This browser stopped its notifications. Turn them on again");
    return result === "sent" ? device(row) : conflict(reply, "The browser's notification service didn't accept the test. Try again shortly");
  });
}
