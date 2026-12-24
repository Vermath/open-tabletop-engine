import {
  createEvent, createTimestamped, nowIso, type OpportunityCommand, type OpportunityReceipt, type StoredOpportunityAttack,
} from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import { canReadActorPrivateData, canUpdateActorForUser } from "./campaign-record-access.js";
import type { CampaignRouteDependencies, CurrentUserId, MomentRouteDependencies } from "./campaign-route-types.js";
import { liveOpportunity, opportunitiesForUser, opportunitySeat, ownsOpportunity } from "./opportunity-access.js";
import { commitOpportunity } from "./opportunity-commit.js";
import { changedOpportunity, opportunityContext, OpportunityError, type OpportunityChecks } from "./opportunity-context.js";
import { resolveOpportunity } from "./opportunity-resolution.js";
import { holdWithdrawnDice, spendActorDice } from "./held-dice.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { opaqueHeaderText } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";
import { suspended } from "./table-rules.js";

interface Dependencies extends CampaignRouteDependencies, MomentRouteDependencies, Pick<OpportunityChecks, "canMoveToken" | "movementContextForUser"> {
  currentUserId: CurrentUserId;
  sightForRequest(): Pick<OpportunityChecks, "sight" | "visible">;
}

export function registerOpportunityAttackRoutes(app: FastifyInstance, runtime: Dependencies) {
  const { store, broadcast, currentUserId, requireCampaignPermission, canMoveToken, movementContextForUser, sightForRequest } = runtime;
  app.post<{ Params: { campaignId: string }; Body: OpportunityCommand }>("/api/v1/campaigns/:campaignId/opportunity-attacks", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const { campaignId } = request.params;
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "token.move");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const seat = opportunitySeat(store, campaignId, userId);
    const input = request.body;
    if (!seat || input.expectedUserId !== userId) return forbidden(reply, "Reopen the movement planner from the current seat.");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Opportunity attacks require an Idempotency-Key.");
    const player = seat.role === "player";
    if (player && input.action !== "review" && !(input.action === "dismiss" && input.reason === "cancel")) {
      return forbidden(reply, "A GM must resolve reactions.");
    }
    if (input.action !== "dismiss" && suspended(store, campaignId)) return conflict(reply, "Resume the table before resolving reactions.");

    const checks = { store, canMoveToken, movementContextForUser, ...sightForRequest() };
    const live = store.state.opportunityAttacks.filter(liveOpportunity);
    const local = live.filter(row => row.campaignId === campaignId);
    const now = nowIso();
    function finish(entry: StoredOpportunityAttack, status: OpportunityReceipt["status"], undo?: OpportunityReceipt["undo"]): OpportunityReceipt {
      const next = live.filter(row => row.id !== entry.id);
      const closed = status === "closed" || status === "applied";
      if (!closed) next.push(entry);
      store.state.opportunityAttacks = next;
      store.save();
      broadcast(createEvent({ campaignId, type: "opportunityAttack.updated", payload: {} }), {
        refreshFor: viewer => (status === "requested" || closed) && viewer === entry.authorId,
      });
      return { id: entry.id, status, ...(undo && { undo }) };
    }

    try {
      if (input.action === "review") {
        if (opportunitiesForUser(store, campaignId, userId, checks.visible).some(row => row.mine)) {
          return conflict(reply, "Withdraw or finish your previous route review first.");
        }
        if (local.length >= 12) return conflict(reply, "Finish a pending review first.");
        const context = opportunityContext(checks, seat, input, 1, now);
        return finish(createTimestamped("opportunity", {
          campaignId, authorId: userId, memberId: seat.id, memberRevision: seat.updatedAt,
          sceneId: input.sceneId, moverTokenId: context.mover.id, request: input,
          revision: context.revision, review: context.review, firstStep: 1, dice: [],
        }), "requested");
      }

      const pending = local.find(row => row.id === input.id);
      if (!pending || (player && !ownsOpportunity(seat, pending))) {
        return notFound(reply, "This review ended or expired. Recheck the route if needed.");
      }
      const entry = structuredClone(pending);
      if ((player ? entry.createdAt : entry.updatedAt) !== input.expectedUpdatedAt) return conflict(reply, "Review changed. Refresh and try again.");
      if (input.action === "dismiss") {
        if (!player) appendServerAuditLog(store, userId, {
          campaignId, action: "combat.opportunity.dismissed", targetType: "token", targetId: entry.moverTokenId,
          after: { id: entry.id, reason: input.reason },
        });
        const attacker = store.state.actors.find(row => row.id === entry.rolledActorId && row.campaignId === campaignId);
        if (attacker) holdWithdrawnDice(store, { actor: attacker, purpose: "opportunity" }, entry.dice, userId, entry.id, "Opportunity attack");
        return finish(entry, "closed");
      }

      const author = opportunitySeat(store, campaignId, entry.authorId);
      if (!author || !ownsOpportunity(author, entry)) throw changedOpportunity();
      const context = opportunityContext(checks, author, entry.request, entry.firstStep, now);
      if (context.revision !== entry.revision) throw changedOpportunity();
      const result = entry.review.result;
      if (input.action === "roll" && result) return conflict(reply, "Review this roll before applying it or dismissing it.");
      const selection = input.action === "roll" ? input : result;
      if (!selection) return conflict(reply, "Roll the attack and review it before applying.");
      if (input.action === "roll" && context.choices[input.option]?.option.player && !input.ownerAgreed) {
        return badRequest(reply, "Confirm the player agreed to spend their Reaction.");
      }
      let resolution;
      try {
        resolution = resolveOpportunity(store, userId, entry, context, selection.option, selection.mode, now);
      } catch (error) {
        if (error instanceof OpportunityError) throw error;
        return badRequest(reply, error instanceof Error ? error.message : "Review the weapon and combatants.");
      }
      for (const actor of resolution.actors) {
        if (!canReadActorPrivateData(store, userId, campaignId, actor) || !canUpdateActorForUser(store, userId, actor)) {
          return forbidden(reply, "A linked character requires GM access.");
        }
      }
      entry.updatedAt = nextRevisionTimestamp(entry.updatedAt);
      if (input.action === "roll") {
        entry.review.result = resolution.result;
        entry.dice = resolution.dice;
        entry.rolledActorId = resolution.actor.id;
        return finish(entry, "rolled");
      }
      spendActorDice(store, { actor: resolution.actor, purpose: "opportunity" }, userId);
      const undo = commitOpportunity(runtime, userId, entry, context, resolution);
      // Applying one reaction never moves the token or commits the rest.
      // A later step passes earlier exits. Re-evaluate simultaneous choices
      // against the new state, with fresh sight after any concentration loss.
      const step = context.choices[selection.option]!.option.step;
      if (context.choices.some(row => row.actor.id !== resolution.actor.id && row.option.step >= step)) {
        try {
          // Synchronizing the mover's HP may itself advance the tracker.
          // Trust only that exact write, never another turn or revision.
          if (undo.expectedCombatUpdatedAt) entry.request.expectedCombatUpdatedAt = undo.expectedCombatUpdatedAt;
          const next = opportunityContext({ ...checks, ...sightForRequest() }, author, entry.request, step, now);
          if (next.choices.length) return finish({ ...entry, firstStep: step, review: next.review, revision: next.revision, dice: [] }, "remaining", undo);
        } catch (error) {
          if (!(error instanceof OpportunityError)) throw error;
          // This move is no longer possible (for example, the mover fell).
        }
      }
      return finish(entry, "applied", undo);
    } catch (error) {
      if (!(error instanceof OpportunityError)) throw error;
      if (error.status === 403) return forbidden(reply, error.message);
      return error.status === 409 ? conflict(reply, error.message) : badRequest(reply, error.message);
    }
  });
}
