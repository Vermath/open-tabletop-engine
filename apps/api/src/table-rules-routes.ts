import type { TableRuleCommand } from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import type { CampaignRouteDependencies, CurrentUserId } from "./campaign-route-types.js";
import { badRequest, conflict, forbidden } from "./route-errors.js";
import { updateRules } from "./table-rules.js";
import { registerTableRuleObservation } from "./table-rules-observer.js";
import { ruleManager, tableRulesForUser } from "./table-rules-preview.js";
import { ruleCommand, ruleDigest, TableRuleError } from "./table-rules-validation.js";

export function registerTableRulesRoutes(app: FastifyInstance, dependencies: CampaignRouteDependencies & { currentUserId: CurrentUserId }): void {
  const { store, currentUserId, requireCampaignPermission } = dependencies;
  registerTableRuleObservation(app, dependencies);
  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/table-rules", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const { campaignId } = request.params;
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    return tableRulesForUser(store, campaignId, userId) ?? forbidden(reply, "Only a GM with scene and campaign access can manage rules.");
  });

  app.post<{ Params: { campaignId: string }; Body: TableRuleCommand }>("/api/v1/campaigns/:campaignId/table-rules", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const { campaignId } = request.params;
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const member = ruleManager(store, campaignId, userId);
    if (!member || request.body?.expectedUserId !== userId) return forbidden(reply, "Reopen Table rules as a GM with current campaign access.");
    const key = request.headers["idempotency-key"];
    if (typeof key !== "string" || key.trim().length < 8 || key.length > 160) return badRequest(reply, "Supply an Idempotency-Key of 8–160 characters.");
    if (request.body.expectedUpdatedAt === undefined) return badRequest(reply, "Supply the latest rules revision.");
    try {
      const command = ruleCommand(request.body);
      const previous = store.state.tableRules.find((row) => row.campaignId === campaignId);
      const keyHash = ruleDigest([campaignId, userId, member.id, key.trim()]);
      const inputHash = ruleDigest([key.trim(), command]);
      const receipt = previous?.receipts.find((row) => row.keyHash === keyHash);
      if (receipt) {
        if (inputHash !== receipt.inputHash) return conflict(reply, "That key already identifies another table rule action.");
        reply.header("Idempotency-Replayed", "true");
      } else updateRules(dependencies, member, command, previous, { keyHash, inputHash });
      return tableRulesForUser(store, campaignId, userId);
    } catch (error) {
      if (!(error instanceof TableRuleError)) throw error;
      if (error.status === 409) return conflict(reply, error.message);
      if (error.status === 403) return forbidden(reply, error.message);
      return badRequest(reply, error.message);
    }
  });
}
