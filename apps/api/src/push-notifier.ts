import type { CampaignSession, Combat, EngineEvent, StoredPushSubscription, PushTopics } from "@open-tabletop/core";
import type { PushMessage } from "@open-tabletop/api-contracts";
import { hasPermission } from "@open-tabletop/core";
import type { StateStore } from "./store.js";
import { createPushSenderKey, sendWebPush, type PushSendResult, type PushSenderKey, type PushTransport } from "./web-push.js";

const reminderWindowMs = 60 * 60_000;
const maxPendingSends = 500;
const maxRememberedReminders = 20;
const ttlSeconds = { turns: 10 * 60, rolls: 30 * 60, sessions: 60 * 60 } as const;

interface Notice {
  topic: keyof PushTopics;
  campaignId: string;
  userIds: Iterable<string>;
  message: PushMessage;
  /** Kept with the subscription, so a restart can't repeat a reminder. */
  once?: string;
}

const turnKey = ({ round, turnIndex, combatants }: Combat) => [round, combatants[turnIndex]?.id ?? turnIndex].join(":");
const tablePath = (campaignId: string) => `/#/c/${encodeURIComponent(campaignId)}/live`;

/** Tells players away from the table that something needs them. Every notice is
 * rebuilt from saved state, so it can only name what its reader may already see. */
export function createPushNotifier(
  store: Pick<StateStore, "state" | "save">,
  /** Runs a saved change between requests, never inside one. */
  exclusive: (change: () => void) => Promise<void>,
  transport: PushTransport = sendWebPush,
) {
  const turns = new Map(store.state.combats.filter((combat) => combat.active).map((combat) => [combat.id, turnKey(combat)]));
  const requests = new Set(store.state.partyRollRequests.map((request) => request.id));
  const pending = new Set<Promise<unknown>>();
  let unsaved: PushSenderKey | undefined;

  /** Offered to browsers from memory, and saved with the first device that uses it. */
  function senderKey(): PushSenderKey {
    const configured = process.env.OTTE_WEB_PUSH_PRIVATE_KEY?.trim();
    if (configured) return createPushSenderKey(configured);
    return store.state.pushKeys[0] ?? (unsaved ??= createPushSenderKey());
  }

  function keepSenderKey() {
    if (process.env.OTTE_WEB_PUSH_PRIVATE_KEY?.trim() || store.state.pushKeys.length) return;
    const { publicKey, privateKey } = senderKey();
    const now = new Date().toISOString();
    store.state.pushKeys = [{ id: "web-push", publicKey, privateKey, createdAt: now, updatedAt: now }];
  }

  /** Signing out, losing the seat or being disabled stops notifications at once. */
  function allowed(row: StoredPushSubscription, campaignId?: string) {
    const { users, sessions, members } = store.state;
    if (!users.some((user) => user.id === row.userId && !user.disabledAt)) return false;
    if (row.sessionId && !sessions.some((session) => session.id === row.sessionId && Date.parse(session.expiresAt) > Date.now())) return false;
    return !campaignId || members.some((member) => member.userId === row.userId && member.campaignId === campaignId);
  }

  function deliver(row: StoredPushSubscription, message: PushMessage, ttl: number): Promise<PushSendResult> {
    const key = senderKey();
    const contact = process.env.OTTE_WEB_PUSH_CONTACT?.trim() || row.origin;
    return track(transport(row, JSON.stringify(message), { key, contact, ttlSeconds: ttl }).catch(() => "failed" as const).then((result) => {
      // Not awaited: the caller may be a request that is still holding the table's turn to save.
      if (result === "gone") void track(exclusive(() => forget(row)));
      return result;
    }));
  }

  function track<T>(work: Promise<T>): Promise<T> {
    const settled = work.then(() => undefined, () => undefined).finally(() => pending.delete(settled));
    pending.add(settled);
    return work;
  }

  /** The browser withdrew this address. A replacement arrives when the player opens the table. */
  function forget(row: StoredPushSubscription) {
    const remaining = store.state.pushSubscriptions.filter((entry) => entry.id !== row.id || entry.updatedAt !== row.updatedAt);
    if (remaining.length === store.state.pushSubscriptions.length) return;
    store.state.pushSubscriptions = remaining;
    store.save();
  }

  function notify({ topic, campaignId, userIds, message, once }: Notice) {
    const recipients = new Set(userIds);
    let remembered = false;
    for (const row of store.state.pushSubscriptions) {
      if (!recipients.has(row.userId) || !row.topics[topic] || !allowed(row, campaignId) || pending.size >= maxPendingSends) continue;
      if (once) {
        if (row.reminded?.includes(once)) continue;
        row.reminded = [once, ...row.reminded ?? []].slice(0, maxRememberedReminders);
        remembered = true;
      }
      // A missed notice never affects the table.
      void deliver(row, message, ttlSeconds[topic]);
    }
    if (remembered) store.save();
  }

  const campaignName = (campaignId: string) => store.state.campaigns.find((campaign) => campaign.id === campaignId)?.name ?? "Your table";

  function observeCombat(event: EngineEvent) {
    const combat = store.state.combats.find((row) => row.id === event.targetId && row.campaignId === event.campaignId);
    if (!combat?.active) {
      if (event.targetId) turns.delete(event.targetId);
      return;
    }
    const key = turnKey(combat);
    if (turns.get(combat.id) === key) return;
    turns.set(combat.id, key);
    const current = combat.combatants[combat.turnIndex];
    const actor = current?.actorId && !current.defeated
      ? store.state.actors.find((row) => row.id === current.actorId && row.campaignId === combat.campaignId && row.type === "character") : undefined;
    if (!actor?.ownerUserId || actor.ownerUserId === event.actorUserId) return;
    notify({
      topic: "turns", campaignId: combat.campaignId, userIds: [actor.ownerUserId],
      message: {
        title: "Your turn", body: `${actor.name} is up in ${campaignName(combat.campaignId)} · round ${combat.round}`,
        tag: `turn:${combat.id}`, path: tablePath(combat.campaignId),
      },
    });
  }

  function observeRequest(event: EngineEvent) {
    const request = store.state.partyRollRequests.find((row) => row.id === event.targetId && row.campaignId === event.campaignId);
    if (!request || requests.has(request.id)) return;
    requests.add(request.id);
    if (request.closedAt) return;
    for (const row of request.recipients) {
      if (row.result) continue;
      notify({
        topic: "rolls", campaignId: request.campaignId, userIds: [row.userId],
        message: {
          title: `Roll ${request.label}`, body: `Your GM asked ${row.actorName} for a check in ${campaignName(request.campaignId)}`,
          tag: `roll:${request.id}:${row.actorId}`, path: tablePath(request.campaignId),
        },
      });
    }
  }

  /** Players see a date only after the GM shares it. Anyone who said no is left alone. */
  function audience(session: CampaignSession, time: string) {
    const { members, permissionGrants: grants, tableTools } = store.state;
    const shared = tableTools.find((row) => row.campaignId === session.campaignId)?.schedules
      ?.find((row) => row.sessionId === session.id && row.times.length === 1 && Date.parse(row.times[0]!) === Date.parse(time));
    return members.filter((member) => {
      if (member.campaignId !== session.campaignId || member.role === "plugin" || member.role === "ai_assistant") return false;
      if (shared) return shared.replies.find((reply) => reply.seatKey === member.id)?.answers[0] !== "no";
      return hasPermission({ userId: member.userId, campaignId: session.campaignId, permission: "campaign.update", members, grants });
    }).map((member) => member.userId);
  }

  function remind(now = Date.now()) {
    if (!store.state.pushSubscriptions.length) return;
    for (const session of store.state.campaignSessions) {
      const time = session.status === "planned" ? session.scheduledFor : undefined;
      const wait = time ? Date.parse(time) - now : Number.NaN;
      if (!time || !(wait > 0 && wait <= reminderWindowMs)) continue;
      const minutes = Math.max(1, Math.round(wait / 60_000));
      notify({
        topic: "sessions", campaignId: session.campaignId, userIds: audience(session, time), once: `${session.id}@${time}`,
        message: {
          title: campaignName(session.campaignId), body: `Your session starts in ${minutes === 60 ? "an hour" : minutes === 1 ? "a minute" : `${minutes} minutes`}`,
          tag: `session:${session.id}`, path: tablePath(session.campaignId),
        },
      });
    }
  }

  /** Signed-out devices and addresses made with an older sender key can never work again. */
  function prune() {
    const { publicKey } = senderKey();
    const usable = store.state.pushSubscriptions.filter((row) => row.senderKey === publicKey && allowed(row));
    if (usable.length === store.state.pushSubscriptions.length) return;
    store.state.pushSubscriptions = usable;
    store.save();
  }

  return {
    senderKey, keepSenderKey,
    observe(event: EngineEvent) {
      if (event.type === "combat.started" || event.type === "combat.turnChanged" || event.type === "combat.roundAdvanced" || event.type === "combat.ended") observeCombat(event);
      else if (event.type === "partyRoll.updated") observeRequest(event);
    },
    maintain: () => exclusive(() => {
      prune();
      remind();
    }),
    remind,
    prune,
    test(row: StoredPushSubscription) {
      return deliver(row, { title: "Notifications are on", body: "This device will hear from your table.", tag: "test", path: "/" }, 60);
    },
    /** Waits for sends already under way, including any device they remove. */
    async settled() {
      while (pending.size) await Promise.all(pending);
    },
  };
}

export type PushNotifier = ReturnType<typeof createPushNotifier>;
