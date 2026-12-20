import { createEvent, type CampaignMember, type CampaignSession, type EngineEvent, type PermissionName, type TableToolsCommand } from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { StateStore } from "./store.js";
import { applyTableToolsCommand, tableToolsCommand, tableToolsForUser } from "./table-tools.js";
import { TableToolsError } from "./table-tools-validation.js";

type Headers = FastifyRequest["headers"];
interface Dependencies {
  store: StateStore;
  hashStableJson(value: unknown): string;
  logScheduledTime(session: CampaignSession, previousDate?: string): void;
  requirePermission(reply: FastifyReply, headers: Headers, campaignId: string, permission: PermissionName): true | FastifyReply;
  currentUserId(headers: Headers): string;
  broadcast(event: EngineEvent): void;
}

function actionPermission(member: CampaignMember, command: TableToolsCommand): PermissionName | undefined {
  if (member.role === "plugin" || member.role === "ai_assistant") return;
  if (command.action === "pause.request" || command.action === "schedule.reply") return "campaign.read";
  if (command.action === "ready.answer" || command.action === "poll.vote") return member.role === "player" ? "chat.write" : undefined;
  if (member.role === "owner" || member.role === "gm" || member.role === "assistant_gm") {
    return command.action.startsWith("schedule.") ? "campaign.update" : "combat.manage";
  }
}

export function registerTableToolsRoutes(app: FastifyInstance, dependencies: Dependencies): void {
  const { store, currentUserId, requirePermission, broadcast, hashStableJson } = dependencies;
  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/table-tools", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const { campaignId } = request.params;
    const allowed = requirePermission(reply, request.headers, campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    return tableToolsForUser(store.state, campaignId, currentUserId(request.headers));
  });

  app.post<{ Params: { campaignId: string }; Body: TableToolsCommand }>("/api/v1/campaigns/:campaignId/table-tools", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const { campaignId } = request.params;
    const allowed = requirePermission(reply, request.headers, campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    const userId = currentUserId(request.headers);
    const member = store.state.members.find((item) => item.campaignId === campaignId && item.userId === userId);
    if (!member) return reply.code(403).send({ error: "forbidden", message: "Join this table to participate." });
    const key = request.headers["idempotency-key"];
    if (typeof key !== "string" || key.trim().length < 8 || key.length > 160) {
      return reply.code(400).send({ error: "bad_request", message: "Supply an Idempotency-Key of 8–160 characters." });
    }
    if (request.body?.action !== "pause.request" && request.body?.expectedUpdatedAt === undefined) {
      return reply.code(400).send({ error: "bad_request", message: "Supply expectedUpdatedAt for this action." });
    }
    try {
      const command = tableToolsCommand(request.body);
      const permission = actionPermission(member, command);
      if (!permission) return reply.code(403).send({ error: "forbidden", message: "This action is unavailable to your seat." });
      const permitted = requirePermission(reply, request.headers, campaignId, permission);
      if (permitted !== true) return permitted;

      // The global replay ledger stores user IDs and full response bodies. Keep only
      // bounded digests here, and always project the latest state for the caller.
      const safety = command.action === "pause.request" || command.action === "pause.resolve";
      const keyHash = hashStableJson([campaignId, safety ? "safety" : member.id, key.trim()]);
      const inputHash = hashStableJson([key.trim(), command]);
      const previous = store.state.tableTools.find((item) => item.campaignId === campaignId);
      const receipt = previous?.receipts.find((item) => item.keyHash === keyHash);
      if (receipt) {
        if (receipt.inputHash !== inputHash) return reply.code(409).send({ error: "conflict", message: "This key already identifies another action." });
        reply.header("Idempotency-Replayed", "true");
      } else {
        const revision = previous?.updatedAt;
        const session = "sessionId" in command
          ? store.state.campaignSessions.find((item) => item.campaignId === campaignId && item.id === command.sessionId)
          : undefined;
        const sessionRevision = session?.updatedAt;
        const before = session?.scheduledFor;
        const updated = applyTableToolsCommand(store.state, member, command);
        updated.receipts = [{ keyHash, inputHash }, ...updated.receipts.slice(0, 127)];
        const rescheduled = session && session.updatedAt !== sessionRevision;
        if (rescheduled) dependencies.logScheduledTime(session, before);
        store.save();
        if (revision !== updated.updatedAt) {
          // No sender metadata, even for moderators. Project per recipient after commit.
          broadcast(createEvent({ campaignId, type: "tableTools.updated", payload: { safety } }));
        }
        if (rescheduled) broadcast(createEvent({ campaignId, type: "campaign.session.updated", actorUserId: userId, targetId: session.id, payload: session }));
      }
      return tableToolsForUser(store.state, campaignId, userId);
    } catch (cause) {
      if (!(cause instanceof TableToolsError)) throw cause;
      return reply.code(cause.status).send({ error: cause.status === 409 ? "conflict" : "bad_request", message: cause.message });
    }
  });
}
