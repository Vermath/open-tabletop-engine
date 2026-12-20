import type { AuditLog, ChatMessage, DiceRoll, IdempotencyRecord } from "@open-tabletop/core";
import type { FastifyReply, FastifyRequest } from "fastify";
import { canReadStoredChatMessage } from "./campaign-record-access.js";
import { reviewedTablePost } from "./campaign-seat.js";
import { creationIdentity } from "./creation-identity.js";
import { idempotencyContextSymbol, requestBodyHash, type IdempotencyContext } from "./request-body-identity.js";
import { conflict } from "./route-errors.js";
import type { StateStore } from "./store.js";

const postId = /^(?:msg|roll)_([a-f0-9]{32})_[a-f0-9]{32}$/;
const pairedRoll = (messageId: string) => messageId.replace(/^msg_/, "roll_");

// These collections append in place and are replaced on removal or restore.
// Index only our opaque keys, so fresh posts need no repeated history scans.
function postKeys<T>(target: (row: T) => string | undefined) {
  const cache = new WeakMap<T[], { size: number; prefixes: Set<string> }>();
  return (rows: T[], prefix: string) => {
    let index = cache.get(rows);
    if (!index || index.size > rows.length) {
      index = { size: 0, prefixes: new Set() };
      cache.set(rows, index);
    }
    for (; index.size < rows.length; index.size++) {
      const id = target(rows[index.size]!);
      const match = id && postId.exec(id);
      if (match) index.prefixes.add("msg_" + match[1] + "_");
    }
    return index.prefixes.has(prefix);
  };
}

const posted = postKeys<ChatMessage>((row) => row.id);
const rolled = postKeys<DiceRoll>((row) => row.id);
const deleted = postKeys<AuditLog>((row) => row.action === "chat.message.delete" ? row.targetId : undefined);
const unavailable = (reply: FastifyReply) => conflict(reply, "This post changed or was removed. Check chat before sending again.");

// Only acknowledge the current message and its original pair. This also
// preserves moderator edits and prevents replaying removed private text.
function replayPost(store: StateStore, reply: FastifyReply, userId: string, campaignId: string,
  message: ChatMessage | undefined, direct: boolean, expectedRollId?: string) {
  if (!message || message.campaignId !== campaignId || message.userId !== userId ||
      message.rollId !== expectedRollId || !canReadStoredChatMessage(store, userId, message)) return unavailable(reply);
  let result: ChatMessage | DiceRoll = message;
  if (expectedRollId) {
    const roll = store.state.rolls.find((row) => row.campaignId === campaignId && row.id === expectedRollId);
    if (!roll || (direct && (roll.userId !== userId || (postId.test(roll.id) && pairedRoll(message.id) !== roll.id)))) return unavailable(reply);
    if (direct) result = roll;
  }
  return reply.header("Idempotency-Replayed", "true").send(result);
}

/** Legacy HTTP receipts have random IDs. Resolve them against live history too. */
export function replayCachedTablePost(store: StateStore, request: FastifyRequest, reply: FastifyReply, record: IdempotencyRecord) {
  const direct = request.routeOptions.url === "/api/v1/dice/roll";
  if (request.method !== "POST" || (!direct && request.routeOptions.url !== "/api/v1/chat/messages") || !record.userId) return false;
  const saved: Pick<ChatMessage, "id" | "campaignId" | "rollId"> = JSON.parse(record.responseBody);
  const message = store.state.chat.find((row) => direct ? row.rollId === saved.id : row.id === saved.id);
  replayPost(store, reply, record.userId, saved.campaignId, message, direct, direct ? saved.id : saved.rollId);
  return true;
}

/** A filtered or rotated HTTP receipt must never cause another send or roll.
 * The key prefix survives session changes. Bind the content digest to the
 * private authorization context as well, even for predictable client keys. */
export function beginTablePost(store: StateStore, request: FastifyRequest, reply: FastifyReply,
  input: { campaignId: string; inlineRoll?: boolean; rollId?: string }, userId: string
): { id: string; rollId: string } | { reply: FastifyReply } {
  const { campaignId } = input;
  const context = Reflect.get(request, idempotencyContextSymbol) as IdempotencyContext | undefined;
  if (!context || context.userId !== userId) return { reply: unavailable(reply) };
  const identity = (hash: string) => creationIdentity("msg", campaignId, userId, context.key, [context.path, context.authorizationHash, hash]);
  const { id, prefix } = identity(context.requestHash);
  const { chat, rolls, auditLogs } = store.state;
  if (!posted(chat, prefix) && !rolled(rolls, prefix) && !deleted(auditLogs, prefix)) return { id, rollId: pairedRoll(id) };

  const prior = chat.find((message) => message.id.startsWith(prefix));
  if (!prior) return { reply: unavailable(reply) };
  if (prior.id !== id) {
    const legacy = reviewedTablePost(store.state, userId, request.routeOptions.url, request.body);
    if (!legacy || prior.id !== identity(requestBodyHash(legacy)).id) {
      return { reply: conflict(reply, "Idempotency-Key was already used for a different request or session") };
    }
  }
  const direct = request.routeOptions.url === "/api/v1/dice/roll";
  const pairedId = direct || input.inlineRoll ? pairedRoll(prior.id) : input.rollId;
  return { reply: replayPost(store, reply, userId, campaignId, prior, direct, pairedId) };
}
