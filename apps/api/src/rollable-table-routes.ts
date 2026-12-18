import { canCampaign } from "./campaign-record-access.js";
import { opaqueHeaderText } from "./route-input.js";
import { hashStableJson } from "./stable-json.js";
import { badRequest, forbidden, notFound, conflict } from "./route-errors.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { createEvent, createTimestamped, type ChatMessage, type RollableTable } from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply } from "fastify";
import { drawTableEntry, publishTableChange, validatedTable, visibleRollableTables } from "./rollable-tables.js";
import type { CampaignRouteDependencies, CurrentUserId } from "./campaign-route-types.js";

interface RollableTableRoutes extends CampaignRouteDependencies {
  currentUserId: CurrentUserId;
}

export function registerRollableTableRoutes(app: FastifyInstance, dependencies: RollableTableRoutes) {
  const { store, broadcast, requireCampaignPermission, currentUserId } = dependencies;
  type TableParams = { campaignId: string; tableId: string };
  const getTable = ({ campaignId, tableId }: TableParams) => store.state.rollableTables.find((table) => table.id === tableId && table.campaignId === campaignId);

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/rollable-tables", async (request, reply) => {
    const { campaignId } = request.params;
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const canManage = canCampaign(store, userId, campaignId, "campaign.update");
    if (!canManage && !canCampaign(store, userId, campaignId, "dice.roll")) return forbidden(reply, "Cannot read rollable tables");
    return visibleRollableTables(store.state.rollableTables, campaignId, canManage);
  });

  app.post<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/rollable-tables", async (request, reply) => {
    const { campaignId } = request.params;
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Creating a rollable table requires an Idempotency-Key header");
    const input = validatedTable(request.body);
    if (!input) return badRequest(reply, "Provide a name, category, visibility and 1–100 text entries with integer weights from 1 to 10000");
    const table = createTimestamped("tbl", { campaignId, ...input }) satisfies RollableTable;
    store.state.rollableTables.push(table);
    publishTableChange(store, campaignId, currentUserId(store, request.headers)!, broadcast);
    return table;
  });

  app.patch<{ Params: TableParams; Body: Partial<RollableTable> & { expectedUpdatedAt?: unknown } }>("/api/v1/campaigns/:campaignId/rollable-tables/:tableId", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const table = getTable(request.params);
    if (!table) return notFound(reply, "Rollable table not found");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Updating a rollable table requires an Idempotency-Key header");
    const revision = requireTableRevision(reply, table, request.body?.expectedUpdatedAt);
    if (revision !== true) return revision;
    const input = validatedTable({ ...table, ...request.body });
    if (!input) return badRequest(reply, "Invalid rollable table definition");
    Object.assign(table, input, { updatedAt: nextRevisionTimestamp(table.updatedAt) });
    publishTableChange(store, table.campaignId, currentUserId(store, request.headers)!, broadcast);
    return table;
  });

  app.delete<{ Params: TableParams; Querystring: { expectedUpdatedAt?: string } }>("/api/v1/campaigns/:campaignId/rollable-tables/:tableId", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const table = getTable(request.params);
    if (!table) return notFound(reply, "Rollable table not found");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Deleting a rollable table requires an Idempotency-Key header");
    const revision = requireTableRevision(reply, table, request.query.expectedUpdatedAt);
    if (revision !== true) return revision;
    store.state.rollableTables = store.state.rollableTables.filter((item) => item.id !== table.id);
    publishTableChange(store, table.campaignId, currentUserId(store, request.headers)!, broadcast);
    return table;
  });

  app.post<{ Params: TableParams; Body: { visibility?: unknown } }>("/api/v1/campaigns/:campaignId/rollable-tables/:tableId/draw", async (request, reply) => {
    const { campaignId } = request.params;
    for (const permission of ["dice.roll", "chat.write"] as const) {
      const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, permission);
      if (allowed !== true) return allowed;
    }
    const userId = currentUserId(store, request.headers)!;
    const canManage = canCampaign(store, userId, campaignId, "campaign.update");
    const table = getTable(request.params);
    if (!table || (!canManage && table.visibility === "gm_only")) return notFound(reply, "Rollable table not found");
    const key = opaqueHeaderText(request.headers["idempotency-key"]);
    if (!key) return badRequest(reply, "Drawing from a table requires an Idempotency-Key header");
    const visibility = request.body?.visibility;
    if (visibility !== "gm_only" && visibility !== "public") return badRequest(reply, "Choose a draw audience");
    if (visibility === "gm_only" && !canManage) return forbidden(reply, "Only campaign managers can draw privately");
    if (visibility === "public" && table.visibility === "gm_only") return badRequest(reply, "This table only allows GM-private draws");
    // Chat outlives the bounded replay ledger. Retrying the same draw can recover
    // its result even after ledger rotation or a session change.
    const messageId = `msg_table_${hashStableJson([userId, key])}`;
    const previous = store.state.chat.find((item) => item.id === messageId);
    if (previous) {
      if (previous.rollableTableId !== table.id || previous.campaignId !== campaignId || previous.visibility !== visibility || previous.userId !== userId) return conflict(reply, "Idempotency-Key was already used for a different draw");
      return reply.header("Idempotency-Replayed", "true").send(previous);
    }
    const entry = drawTableEntry(table.entries);
    const message = createTimestamped("msg", { id: messageId, campaignId, userId, type: "system" as const, visibility, recipientUserIds: [], rollableTableId: table.id, body: `${table.name}: ${entry.text}` }) satisfies ChatMessage;
    store.state.chat.push(message);
    store.save();
    broadcast(createEvent({ campaignId, type: "chat.message.created", actorUserId: userId, targetId: message.id, payload: message }));
    return message;
  });
}

function requireTableRevision(reply: FastifyReply, table: RollableTable, expectedUpdatedAt: unknown) {
  return requireExpectedRevision(reply, {
    resourceType: "rollable_table", resourceId: table.id, label: "Rollable table",
    currentUpdatedAt: table.updatedAt, current: table, expectedUpdatedAt
  });
}
