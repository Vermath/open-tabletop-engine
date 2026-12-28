import {
  canCampaign, canReadDiceRoll, canReadStoredChatMessage, canReadStoredDiceRoll, canUpdateActorForUser,
  inconsistentRollLinks, visibleChatHistory,
} from "./campaign-record-access.js";
import { activeCampaignSeat } from "./campaign-seat.js";
import { saveCampaignRecord } from "./campaign-record-write.js";
import { isRecord, normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import { badRequest, forbidden, notFound, conflict } from "./route-errors.js";
import { type ListPaginationQuery, normalizeListPagination, paginateList } from "./list-pagination.js";
import type { ServerAuditLogInput } from "./server-audit.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { apiContractPolicy } from "@open-tabletop/api-contracts";
import {
  allowsChatReply, chatSpeakerName, createTimestamped, isChatSpeaker, isMacroInvite, nowIso, validMacroInvitation,
  type ChatMessage, type ChatSpeaker, type DiceRoll, type MessageType,
} from "@open-tabletop/core";
import { parseInlineRoll, renderInlineRoll } from "@open-tabletop/dice-engine";
import { makeTableRoll, saveTableMessage } from "./table-roll.js";
import { beginTablePost } from "./table-post.js";
import { validateMacroTemplate } from "./dice-macro-roll.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { StateStore } from "./store.js";
import { countBy } from "./collection-counts.js";
import type { CampaignRouteDependencies, RequireUser } from "./campaign-route-types.js";

interface ChatRoutes extends CampaignRouteDependencies {
  requireUser: RequireUser;
  appendSerializedReadAudit(actorUserId: string, input: ServerAuditLogInput): void;
  workspaceIdForRequest(userId: string, headers: FastifyRequest["headers"]): string;
}

export function registerChatRoutes(app: FastifyInstance, dependencies: ChatRoutes) {
  const { store, requireCampaignPermission, requireUser, appendSerializedReadAudit, workspaceIdForRequest } = dependencies;
  const messagesFor = (userId: string, campaignId: string | ReadonlySet<string>) => visibleChatHistory(store, userId, campaignId).chat;

  app.get<{ Querystring: { campaignId?: string } & ListPaginationQuery }>("/api/v1/chat/messages", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const pagination = normalizeListPagination(request.query);
    if ("error" in pagination) return badRequest(reply, pagination.error);
    if (!request.query.campaignId) {
      const workspaceId = workspaceIdForRequest(userId, request.headers);
      const activeCampaignIds = new Set(store.state.campaigns
        .filter((campaign) => campaign.organizationId === workspaceId && canCampaign(store, userId, campaign.id, "chat.read"))
        .map((campaign) => campaign.id));
      const messages = messagesFor(userId, activeCampaignIds);
      return pagination.requested ? paginateList(messages, pagination) : messages;
    }
    const allowed = requireCampaignPermission(store, reply, request.headers, request.query.campaignId, "chat.read");
    if (allowed !== true) return allowed;
    const messages = messagesFor(userId, request.query.campaignId);
    return pagination.requested ? paginateList(messages, pagination) : messages;
  });

  app.get<{ Params: { campaignId: string }; Querystring: { format?: "json" | "ndjson" } }>("/api/v1/campaigns/:campaignId/chat/export", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "chat.read");
    if (allowed !== true) return allowed;
    const { campaignId } = request.params;
    const messages = messagesFor(userId, campaignId);
    const format = request.query.format === "ndjson" ? "ndjson" : "json";
    const summary = {
      count: messages.length,
      visibilityCounts: countBy(messages, (message) => message.visibility),
      typeCounts: countBy(messages, (message) => message.type)
    };
    appendSerializedReadAudit(userId, { campaignId, action: "chat.export", targetType: "chat", after: { format, ...summary } });
    if (format === "ndjson") {
      reply.header("content-type", "application/x-ndjson; charset=utf-8");
      return messages.map((message) => JSON.stringify(message)).join("\n") + (messages.length > 0 ? "\n" : "");
    }
    return { campaignId, exportedAt: nowIso(), ...summary, messages };
  });

  app.post<{ Body: unknown }>("/api/v1/chat/messages", async (request, reply) => {
    const parsedBody = parseChatMessageCreateBody(request.body, reply);
    if (!parsedBody.ok) return parsedBody.reply;
    const body = parsedBody.body;
    const allowed = requireCampaignPermission(store, reply, request.headers, body.campaignId, "chat.write");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Chat message creation requires an Idempotency-Key header");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (body.expectedUserId !== undefined && body.expectedUserId !== userId) return forbidden(reply, "The signed-in player changed. Reopen the table to send this message.");
    const post = beginTablePost(store, request, reply, body, userId);
    if ("reply" in post) return post.reply;
    const visibility = body.type === "whisper" ? "whisper" : (body.visibility ?? "public");
    const recipientUserIds = normalizeChatRecipients(store, body.campaignId, userId, visibility, body.recipientUserIds, reply);
    if (!Array.isArray(recipientUserIds)) return recipientUserIds;
    const rollLink = normalizeChatRollLink(store, body.campaignId, userId, body.rollId, visibility, recipientUserIds, reply);
    if (!rollLink.ok) return rollLink.reply;
    const replyToMessageId = normalizeChatReplyToMessageId(store, body.campaignId, userId, body.replyToMessageId, visibility, recipientUserIds, reply);
    if (replyToMessageId && typeof replyToMessageId !== "string") return replyToMessageId;
    let speakerName: string | undefined;
    const selection = body.speakAs;
    if (selection) {
      const seat = activeCampaignSeat(store.state, body.campaignId, userId);
      const actor = store.state.actors.find((item) => item.campaignId === body.campaignId && item.id === selection.actorId);
      if (seat && actor && canCampaign(store, userId, body.campaignId, "actor.read") &&
          canCampaign(store, userId, body.campaignId, "chat.read") && canUpdateActorForUser(store, userId, actor)) {
        speakerName = chatSpeakerName(seat.member, actor);
      }
      if (!actor || !speakerName) return forbidden(reply, "That character is unavailable. Choose another speaker.");
      if (actor.updatedAt !== selection.expectedActorUpdatedAt) {
        return conflict(reply, "The character changed. Review its current name before sending.");
      }
    }
    let roll: DiceRoll | undefined;
    let text: Pick<ChatMessage, "body" | "inlineRollAt"> = { body: body.body };
    const type = body.type ?? (visibility === "whisper" ? "whisper" : "plain");
    if (body.inlineRoll) {
      const canRoll = requireCampaignPermission(store, reply, request.headers, body.campaignId, "dice.roll");
      if (canRoll !== true) return canRoll;
      try {
        const expression = parseInlineRoll(body.body);
        roll = makeTableRoll({ id: post.rollId, campaignId: body.campaignId, userId, formula: expression.formula, label: "Inline roll", visibility });
        text = renderInlineRoll(expression, roll.total);
        if (!isChatText(text.body)) return badRequest(reply, CHAT_MESSAGE_BODY_VALIDATION_MESSAGE);
      } catch (error) {
        return badRequest(reply, error instanceof Error ? error.message : "Invalid inline dice formula.");
      }
    }
    const message = createTimestamped("msg", {
      id: post.id, campaignId: body.campaignId, sceneId: body.sceneId, userId, type, ...text, visibility, recipientUserIds,
      ...(speakerName && { speakerName }),
      rollId: roll?.id ?? rollLink.rollId, replyToMessageId, macroInvite: body.macroInvite,
    }) satisfies ChatMessage;
    const invite = body.macroInvite;
    if (invite) {
      if (!validMacroInvitation(message)) return badRequest(reply, "Use a short public prompt without commands or inline rolls.");
      for (const permission of ["campaign.update", "dice.roll", "chat.read"] as const) {
        if (!canCampaign(store, userId, body.campaignId, permission)) return forbidden(reply, "Missing permission: " + permission);
      }
      const macro = store.state.diceMacros.find((item) => item.campaignId === body.campaignId && item.id === invite.macroId);
      if (macro?.visibility !== "public") return notFound(reply, "Public campaign macro unavailable.");
      if (macro.updatedAt !== invite.expectedMacroUpdatedAt) return conflict(reply, "The macro changed. Review the current version before inviting players.");
      try { validateMacroTemplate(macro.formula, macro.visibility); }
      catch { return badRequest(reply, "Review the public macro formula before sharing it."); }
    }
    saveTableMessage(dependencies, message, roll);
    return message;
  });

  app.patch<{ Params: { messageId: string } }>("/api/v1/chat/messages/:messageId", async (request, reply) => {
    const message = store.state.chat.find((item) => item.id === request.params.messageId);
    if (!message) return notFound(reply, "Chat message not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const canModerate = canCampaign(store, userId, message.campaignId, "chat.moderate");
    const canEditOwn = message.userId === userId && canCampaign(store, userId, message.campaignId, "chat.write");
    if (!canModerate && !canEditOwn) return forbidden(reply, "Missing permission: chat.write or chat.moderate");
    if (!canReadStoredChatMessage(store, userId, message)) return notFound(reply, "Chat message not found");
    if (message.rollableTableId) return badRequest(reply, "Table draw results cannot be edited");
    if (message.cardDeckId) return badRequest(reply, "Card plays cannot be edited");
    if (message.inlineRollAt !== undefined) return badRequest(reply, "Inline roll results cannot be edited");
    if (message.macroInvite) return badRequest(reply, "Macro invitations cannot be edited");
    if (message.speakerName) return badRequest(reply, "Messages sent as a character cannot be edited");
    if (!isRecord(request.body)) return badRequest(reply, "Chat message payload must be an object");
    if (!isChatText(request.body.body)) return badRequest(reply, CHAT_MESSAGE_BODY_VALIDATION_MESSAGE);
    const before = messageAuditSummary(message);
    message.body = request.body.body;
    message.editedByUserId = userId;
    message.updatedAt = nextRevisionTimestamp(message.updatedAt);
    message.editedAt = message.updatedAt;
    saveCampaignRecord(dependencies, userId, message, {
      action: "chat.message.edit", targetType: "chat", event: "chat.message.updated",
      before, after: messageAuditSummary(message)
    });
    return message;
  });

  app.patch<{ Params: { messageId: string }; Body: { moderationStatus?: ChatMessage["moderationStatus"] } }>("/api/v1/chat/messages/:messageId/moderation", async (request, reply) => {
    const message = store.state.chat.find((item) => item.id === request.params.messageId);
    if (!message) return notFound(reply, "Chat message not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, message.campaignId, "chat.moderate");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const moderationStatus = normalizeChatModerationStatus(request.body.moderationStatus);
    if (!moderationStatus) return badRequest(reply, "moderationStatus must be open, follow_up, or reviewed");
    message.moderationStatus = moderationStatus;
    message.moderatedByUserId = userId;
    message.updatedAt = nextRevisionTimestamp(message.updatedAt);
    message.moderatedAt = message.updatedAt;
    saveCampaignRecord(dependencies, userId, message, {
      action: "chat.message.moderate", targetType: "chat", event: "chat.message.updated",
      after: { moderationStatus, visibility: message.visibility, type: message.type }
    });
    return message;
  });

  app.delete<{ Params: { messageId: string } }>("/api/v1/chat/messages/:messageId", async (request, reply) => {
    const message = store.state.chat.find((item) => item.id === request.params.messageId);
    if (!message) return notFound(reply, "Chat message not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, message.campaignId, "chat.moderate");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const refreshFor = removeChatMessages(store, message.campaignId, (item) => item.id === message.id);
    saveCampaignRecord(dependencies, userId, message, {
      action: "chat.message.delete", targetType: "chat", event: "chat.message.deleted", refreshFor,
      before: {
        ...messageAuditSummary(message), userId: message.userId, sceneId: message.sceneId,
        recipientCount: message.recipientUserIds.length, rollId: message.rollId
      },
      after: undefined
    });
    return message;
  });
}

// A removed link can be the only private part of an imported result.
// Check all links before deleting one message or a whole scene's chat.
export function removeChatMessages(store: StateStore, campaignId: string, matches: (message: ChatMessage) => boolean) {
  const affected = new Map<string, ChatMessage[]>();
  const remaining = store.state.chat.filter((message) => {
    if (message.campaignId !== campaignId || !matches(message)) return true;
    if (message.rollId && message.visibility !== "public") affected.set(message.rollId, []);
    return false;
  });
  const previous: { roll: DiceRoll; links: ChatMessage[] }[] = [];
  if (affected.size) {
    for (const link of store.state.chat) {
      if (link.campaignId === campaignId && link.rollId) affected.get(link.rollId)?.push(link);
    }
    for (const roll of store.state.rolls) {
      if (roll.campaignId !== campaignId || roll.requiresChatModeration) continue;
      const links = affected.get(roll.id);
      if (!links || !inconsistentRollLinks(roll, links)) continue;
      previous.push({ roll: { ...roll }, links });
      roll.requiresChatModeration = true;
      roll.updatedAt = nextRevisionTimestamp(roll.updatedAt);
    }
  }
  store.state.chat = remaining;
  if (!previous.length) return;
  return (userId: string) => canCampaign(store, userId, campaignId, "chat.read") &&
    !canCampaign(store, userId, campaignId, "chat.moderate") &&
    previous.some(({ roll, links }) => links.every((link) => canReadDiceRoll(store, userId, roll, link)));
}

interface ChatMessageCreateBody {
  campaignId: string;
  expectedUserId?: string;
  body: string;
  sceneId?: string;
  type?: MessageType;
  visibility?: ChatMessage["visibility"];
  recipientUserIds?: string[];
  rollId?: string;
  inlineRoll?: boolean;
  speakAs?: ChatSpeaker;
  macroInvite?: ChatMessage["macroInvite"];
  replyToMessageId?: unknown;
}

function messageAuditSummary({ body, visibility, type }: ChatMessage) {
  return { bodyLength: body.length, visibility, type };
}

const CHAT_MESSAGE_BODY_MAX_LENGTH = apiContractPolicy.chat.messageBodyMaxLength;

const CHAT_MESSAGE_BODY_VALIDATION_MESSAGE = `Chat message body must be a non-empty string up to ${CHAT_MESSAGE_BODY_MAX_LENGTH} characters`;

const CHAT_MESSAGE_TYPES = ["plain", "emote", "whisper", "gm", "ooc"] as const satisfies readonly MessageType[];

const CHAT_MESSAGE_VISIBILITIES = ["public", "gm_only", "whisper"] as const satisfies readonly ChatMessage["visibility"][];

function parseChatMessageCreateBody(input: unknown, reply: FastifyReply): { ok: true; body: ChatMessageCreateBody } | { ok: false; reply: FastifyReply } {
  if (!isRecord(input)) return { ok: false, reply: badRequest(reply, "Chat message payload must be an object") };
  const campaignId = normalizeNonEmptyString(input.campaignId);
  if (!campaignId) return { ok: false, reply: badRequest(reply, "Chat campaignId is required") };
  if (!isChatText(input.body)) {
    return { ok: false, reply: badRequest(reply, CHAT_MESSAGE_BODY_VALIDATION_MESSAGE) };
  }

  const body: ChatMessageCreateBody = { campaignId, body: input.body };
  if (input.expectedUserId !== undefined) {
    if (typeof input.expectedUserId !== "string" || !input.expectedUserId) return { ok: false, reply: badRequest(reply, "Expected user must be a player ID") };
    body.expectedUserId = input.expectedUserId;
  }
  if (input.sceneId !== undefined) {
    if (typeof input.sceneId !== "string") return { ok: false, reply: badRequest(reply, "Chat sceneId must be a string") };
    const sceneId = input.sceneId.trim();
    if (sceneId) body.sceneId = sceneId;
  }
  if (input.type !== undefined) {
    if (!isChatMessageType(input.type)) return { ok: false, reply: badRequest(reply, "Chat message type is invalid") };
    body.type = input.type;
  }
  if (input.visibility !== undefined) {
    if (!isChatVisibility(input.visibility)) return { ok: false, reply: badRequest(reply, "Chat visibility must be public, gm_only, or whisper") };
    body.visibility = input.visibility;
  }
  if (body.type === "gm" && body.visibility !== "gm_only") {
    return { ok: false, reply: badRequest(reply, "Messages to the GM must use GM-only visibility.") };
  }
  if (input.recipientUserIds !== undefined) {
    if (!Array.isArray(input.recipientUserIds) || input.recipientUserIds.some((recipientId) => typeof recipientId !== "string")) {
      return { ok: false, reply: badRequest(reply, "Whisper recipients must be an array of user ids") };
    }
    body.recipientUserIds = input.recipientUserIds;
  }
  if (input.rollId !== undefined) {
    if (typeof input.rollId !== "string") return { ok: false, reply: badRequest(reply, "Chat rollId must be a string") };
    const rollId = input.rollId.trim();
    if (rollId) body.rollId = rollId;
  }
  if (input.inlineRoll !== undefined) {
    if (typeof input.inlineRoll !== "boolean") return { ok: false, reply: badRequest(reply, "inlineRoll must be a boolean") };
    if (input.inlineRoll && (body.rollId || (body.type && !["plain", "emote", "ooc", "whisper", "gm"].includes(body.type)))) {
      return { ok: false, reply: badRequest(reply, "Use an inline roll in a new text message without a linked roll.") };
    }
    body.inlineRoll = input.inlineRoll;
  }
  if (input.speakAs !== undefined) {
    if (!isChatSpeaker(input.speakAs) || !body.expectedUserId || !body.visibility || body.rollId ||
      input.macroInvite !== undefined || (body.type && !["plain", "whisper", "emote", "gm"].includes(body.type)) ||
      (body.type === "gm" && body.visibility !== "gm_only") || (body.type === "whisper" && body.visibility !== "whisper") ||
      (body.visibility !== "whisper" && body.recipientUserIds?.length)) {
      return { ok: false, reply: badRequest(reply, "Confirm the account, audience and character revision for this message.") };
    }
    body.speakAs = input.speakAs;
  }
  if (input.macroInvite !== undefined) {
    if (!isMacroInvite(input.macroInvite) || !body.expectedUserId || body.visibility !== "public" || body.inlineRoll ||
      body.recipientUserIds?.length || (body.type !== undefined && body.type !== "plain") ||
      input.rollId !== undefined || input.sceneId !== undefined || input.replyToMessageId !== undefined) {
      return { ok: false, reply: badRequest(reply, "Confirm the account and public macro revision in a new public invitation.") };
    }
    body.macroInvite = input.macroInvite;
  }
  body.replyToMessageId = input.replyToMessageId;
  return { ok: true, body };
}

function isChatText(value: unknown): value is string {
  return typeof value === "string" && value.length <= CHAT_MESSAGE_BODY_MAX_LENGTH && value.trim().length > 0;
}

function isChatMessageType(value: unknown): value is MessageType {
  return typeof value === "string" && (CHAT_MESSAGE_TYPES as readonly string[]).includes(value);
}

function isChatVisibility(value: unknown): value is ChatMessage["visibility"] {
  return typeof value === "string" && (CHAT_MESSAGE_VISIBILITIES as readonly string[]).includes(value);
}

function normalizeChatRecipients(store: StateStore, campaignId: string, userId: string, visibility: ChatMessage["visibility"], recipientUserIds: string[] | undefined, reply: FastifyReply): string[] | FastifyReply {
  if (visibility !== "whisper") return [];
  const recipients = (recipientUserIds ?? []).map((id) => id.trim()).filter((id) => id && id !== userId);
  const uniqueRecipientIds = [...new Set(recipients)];
  if (uniqueRecipientIds.length === 0) return badRequest(reply, "Whisper messages require at least one recipient");
  if (uniqueRecipientIds.some((id) => !activeCampaignSeat(store.state, campaignId, id) || !canCampaign(store, id, campaignId, "chat.read"))) {
    return badRequest(reply, "Whisper recipients must be active campaign members with chat access");
  }
  return uniqueRecipientIds;
}

function normalizeChatRollLink(store: StateStore, campaignId: string, userId: string, rollId: string | undefined, visibility: ChatMessage["visibility"], recipientUserIds: string[], reply: FastifyReply): { ok: true; rollId?: string } | { ok: false; reply: FastifyReply } {
  if (!rollId) return { ok: true };
  const roll = store.state.rolls.find((item) => item.id === rollId && item.campaignId === campaignId);
  if (!roll || !canReadStoredDiceRoll(store, userId, roll)) {
    return { ok: false, reply: notFound(reply, "Dice roll not found") };
  }
  if (roll.requiresChatModeration) return { ok: false, reply: conflict(reply, "A protected imported roll cannot be linked to a new message") };
  if (store.state.chat.some((message) => message.campaignId === campaignId && message.rollId === roll.id)) {
    return { ok: false, reply: conflict(reply, "Dice roll is already linked to a chat message") };
  }
  if (visibility !== roll.visibility) {
    return { ok: false, reply: badRequest(reply, "Chat visibility must match the linked dice roll") };
  }
  if (roll.visibility === "whisper" && recipientUserIds.length === 0) {
    return { ok: false, reply: badRequest(reply, "Whisper roll links require at least one recipient") };
  }
  return { ok: true, rollId: roll.id };
}

function normalizeChatReplyToMessageId(
  store: StateStore, campaignId: string, userId: string, value: unknown,
  visibility: ChatMessage["visibility"], recipientUserIds: string[], reply: FastifyReply,
): string | undefined | FastifyReply {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") return badRequest(reply, "Reply target must be a chat message id");
  const messageId = value.trim();
  if (!messageId) return undefined;
  const parent = store.state.chat.find((message) => message.id === messageId && message.campaignId === campaignId);
  if (!parent) return badRequest(reply, "Reply target message not found");
  if (!canCampaign(store, userId, campaignId, "chat.read") || !canReadStoredChatMessage(store, userId, parent)) {
    return forbidden(reply, "Reply target message is not visible to this user");
  }
  if (!allowsChatReply(parent, visibility, recipientUserIds)) {
    return forbidden(reply, "A private reply cannot add readers. Start a separate message to change the audience.");
  }
  return parent.id;
}

function normalizeChatModerationStatus(value: unknown): ChatMessage["moderationStatus"] | undefined {
  return value === "open" || value === "follow_up" || value === "reviewed" ? value : undefined;
}
