import { canCampaign } from "./campaign-record-access.js";
import { creationIdentity } from "./creation-identity.js";
import { opaqueHeaderText } from "./route-input.js";
import { hashStableJson } from "./stable-json.js";
import { badRequest, forbidden, notFound, conflict } from "./route-errors.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { createEvent, createTimestamped, type ChatMessage, type RollableTable } from "@open-tabletop/core";
import { rollableTableLimits, type RollableTableDraw } from "@open-tabletop/api-contracts";
import type { FastifyInstance, FastifyReply } from "fastify";
import { canUseTableLinks, drawDistinctResults, drawTableEntry, publishTableChange, tableForUser, validatedTable, visibleRollableTables } from "./rollable-tables.js";
import type { CampaignRouteDependencies, CurrentUserId } from "./campaign-route-types.js";

const invalidLink = (reply: FastifyReply) => badRequest(reply, "Choose a journal entry, character or item you can read in this campaign.");

interface RollableTableRoutes extends CampaignRouteDependencies {
  currentUserId: CurrentUserId;
}

export function registerRollableTableRoutes(app: FastifyInstance, dependencies: RollableTableRoutes) {
  const { store, broadcast, requireCampaignPermission, currentUserId } = dependencies;
  type TableParams = { campaignId: string; tableId: string };
  const getTable = ({ campaignId, tableId }: TableParams) => store.state.rollableTables.find((table) => table.id === tableId && table.campaignId === campaignId);

  function requireTableRevision(reply: FastifyReply, userId: string, table: RollableTable, expectedUpdatedAt: unknown) {
    return requireExpectedRevision(reply, {
      resourceType: "rollable_table", resourceId: table.id, label: "Rollable table",
      currentUpdatedAt: table.updatedAt, expectedUpdatedAt,
      // Only a stale revision needs the current, reader-filtered links.
      get current() { return tableForUser(store, userId, table); },
    });
  }

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/rollable-tables", async (request, reply) => {
    const { campaignId } = request.params;
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const canManage = canCampaign(store, userId, campaignId, "campaign.update");
    if (!canManage && !canCampaign(store, userId, campaignId, "dice.roll")) return forbidden(reply, "Cannot read rollable tables");
    return visibleRollableTables(store, campaignId, userId, canManage);
  });

  app.post<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/rollable-tables", async (request, reply) => {
    const { campaignId } = request.params;
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const key = opaqueHeaderText(request.headers["idempotency-key"]);
    if (!key) return badRequest(reply, "Creating a rollable table requires an Idempotency-Key header");
    const input = validatedTable(request.body);
    if (!input) return badRequest(reply, "Provide a name, category, visibility and 1–100 text entries with integer weights from 1 to 10000");
    // The original request remains identifiable even after edits and receipt rotation.
    const userId = currentUserId(store, request.headers)!;
    const { prefix, id } = creationIdentity("tbl", campaignId, userId, key, input);
    const prior = store.state.rollableTables.find((table) => table.campaignId === campaignId && table.id.startsWith(prefix));
    if (prior) {
      if (prior.id !== id) return conflict(reply, "Idempotency-Key was already used for a different table");
      return reply.header("Idempotency-Replayed", "true").send(tableForUser(store, userId, prior));
    }
    if (request.headers["x-otte-replay-only"] === "1") {
      return conflict(reply, "No matching table is available. Check your tables before starting a new save.");
    }
    if (!canUseTableLinks(store, userId, campaignId, input)) return invalidLink(reply);
    const table = createTimestamped("tbl", { id, campaignId, ...input }) satisfies RollableTable;
    store.state.rollableTables.push(table);
    publishTableChange(store, campaignId, userId, broadcast);
    return table;
  });

  app.patch<{ Params: TableParams; Body: Partial<RollableTable> & { expectedUpdatedAt?: unknown } }>("/api/v1/campaigns/:campaignId/rollable-tables/:tableId", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const table = getTable(request.params);
    if (!table) return notFound(reply, "Rollable table not found");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Updating a rollable table requires an Idempotency-Key header");
    const userId = currentUserId(store, request.headers)!;
    const revision = requireTableRevision(reply, userId, table, request.body?.expectedUpdatedAt);
    if (revision !== true) return revision;
    const input = validatedTable({ ...table, ...request.body });
    if (!input) return badRequest(reply, "Invalid rollable table definition");
    if (request.body?.entries && !canUseTableLinks(store, userId, table.campaignId, input)) return invalidLink(reply);
    Object.assign(table, input, { updatedAt: nextRevisionTimestamp(table.updatedAt) });
    publishTableChange(store, table.campaignId, userId, broadcast);
    return tableForUser(store, userId, table);
  });

  app.delete<{ Params: TableParams; Querystring: { expectedUpdatedAt?: string } }>("/api/v1/campaigns/:campaignId/rollable-tables/:tableId", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const table = getTable(request.params);
    if (!table) return notFound(reply, "Rollable table not found");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Deleting a rollable table requires an Idempotency-Key header");
    const userId = currentUserId(store, request.headers)!;
    const revision = requireTableRevision(reply, userId, table, request.query.expectedUpdatedAt);
    if (revision !== true) return revision;
    store.state.rollableTables = store.state.rollableTables.filter((item) => item.id !== table.id);
    publishTableChange(store, table.campaignId, userId, broadcast);
    return tableForUser(store, userId, table);
  });

  app.post<{ Params: TableParams; Body: RollableTableDraw }>("/api/v1/campaigns/:campaignId/rollable-tables/:tableId/draw", async (request, reply) => {
    const { campaignId } = request.params;
    for (const permission of ["campaign.read", "dice.roll", "chat.write"] as const) {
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
    const { count, linked, expectedUpdatedAt } = request.body;
    const selected = [table];
    if (linked) {
      if (count !== undefined || !linked.length || linked.length > rollableTableLimits.linked) return badRequest(reply, "Add one or two other tables.");
      for (const { tableId } of linked) {
        const other = getTable({ campaignId, tableId });
        if (!other || (!canManage && other.visibility === "gm_only")) return notFound(reply, "Rollable table not found");
        if (selected.includes(other)) return badRequest(reply, "Choose different tables to combine.");
        selected.push(other);
      }
    }
    if (visibility === "public" && selected.some((item) => item.visibility === "gm_only")) return badRequest(reply, "This selection only allows GM-private draws.");
    // Chat outlives the bounded replay ledger. Retrying the same draw can recover
    // its result even after ledger rotation or a session change.
    const keyId = `msg_table_${hashStableJson([userId, key])}`;
    // Legacy single draws retain their exact identifier. A batch also binds
    // the revisions and order, even after the generic retry ledger rotates.
    const messageId = linked || count !== undefined ? keyId + "_" + hashStableJson(request.body).slice(0, 32) : keyId;
    const previous = store.state.chat.find((item) => item.id === keyId || item.id.startsWith(keyId + "_"));
    if (previous) {
      if (previous.id !== messageId || previous.rollableTableId !== table.id || previous.campaignId !== campaignId || previous.visibility !== visibility || previous.userId !== userId) return conflict(reply, "Idempotency-Key was already used for a different draw");
      return reply.header("Idempotency-Replayed", "true").send(previous);
    }
    if (linked || count !== undefined) {
      for (const [i, item] of selected.entries()) {
        const revision = requireTableRevision(reply, userId, item, i === 0 ? expectedUpdatedAt : linked![i - 1]!.expectedUpdatedAt);
        if (revision !== true) return revision;
      }
    }
    const results = count === undefined ? selected.map((item) => drawTableEntry(item)) : drawDistinctResults(table, count);
    if (!results) return badRequest(reply, "Choose 2–6 different results within the number of unique entries.");
    const body = count === undefined
      ? results.map(({ text }, index) => `${selected[index]!.name}: ${text}`).join("\n")
      : [table.name, ...results.map(({ text }, index) => `${index + 1}. ${text}`)].join("\n");
    const message = createTimestamped("msg", {
      id: messageId, campaignId, userId, type: "system" as const, visibility, recipientUserIds: [],
      rollableTableId: table.id, tableDraws: results.map(({ receipt }) => receipt), body,
    }) satisfies ChatMessage;
    store.state.chat.push(message);
    store.save();
    broadcast(createEvent({ campaignId, type: "chat.message.created", actorUserId: userId, targetId: message.id, payload: message }));
    return message;
  });
}
