import type { FastifyInstance } from "fastify";
import { createEvent, createTimestamped, type EngineEvent } from "@open-tabletop/core";
import {
  validCharacterPlanChoices, type CharacterPlan, type CharacterPlanCommand, type StoredCharacterPlan
} from "@open-tabletop/api-contracts/character-plans";
import { DND_5E_SRD_SYSTEM_ID, dnd5eSrdCharacterTemplate, previewDnd5eSrdCharacterOrigins } from "@open-tabletop/system-sdk";
import type { AuthenticatedCampaignRoutes } from "./campaign-route-types.js";
import type { StateStore } from "./store.js";
import { activeCampaignSeat } from "./campaign-seat.js";
import { canCampaign } from "./campaign-record-access.js";
import { characterOriginOptions, recordedScoreIssue } from "./character-choices.js";
import { campaignCharacterOptions } from "./campaign-character-options.js";
import { badRequest, conflict, forbidden } from "./route-errors.js";
import { isRecord, normalizeBoundedText, opaqueHeaderText } from "./route-input.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";

export const changedPlanMessage = "This plan or its player changed. Reopen character plans to review the latest version.";

function planSeat(store: StateStore, campaignId: string, userId: string) {
  const seat = activeCampaignSeat(store.state, campaignId, userId);
  if (!seat || !canCampaign(store, userId, campaignId, "campaign.read") || !canCampaign(store, userId, campaignId, "actor.read")) return;
  const gm = ["owner", "gm", "assistant_gm"].includes(seat.member.role) &&
    canCampaign(store, userId, campaignId, "actor.create") && canCampaign(store, userId, campaignId, "actor.readPrivate");
  if (!gm && !(seat.member.role === "player" && canCampaign(store, userId, campaignId, "actor.updateOwned"))) return;
  return { gm, member: seat.member, systemId: seat.campaign.defaultSystemId };
}

function activeSender(store: StateStore, plan: StoredCharacterPlan) {
  const seat = planSeat(store, plan.campaignId, plan.userId);
  return seat && !seat.gm && seat.member.id === plan.memberId && seat.member.updatedAt === plan.memberUpdatedAt;
}

/** Only a plan visible immediately before a player seat refresh can follow
 * that refresh. Never restore a plan hidden by removal or lost access. */
export function activePlayerPlan(store: StateStore, campaignId: string, userId: string) {
  return store.state.characterPlans.find((plan) =>
    plan.campaignId === campaignId && plan.userId === userId && activeSender(store, plan));
}

export function characterPlansForReader(store: StateStore, campaignId: string, userId: string): CharacterPlan[] {
  const seat = planSeat(store, campaignId, userId);
  if (!seat) return [];
  return store.state.characterPlans.flatMap((plan) => {
    if (plan.campaignId !== campaignId || (!seat.gm && userId !== plan.userId) || !activeSender(store, plan)) return [];
    const { id, userId: author, updatedAt, choices, status, feedback } = plan;
    return [{ id, userId: author, updatedAt, choices, status, feedback }];
  });
}

/** Send only a private invalidation. Choices, names and feedback never enter the event stream. */
export function characterPlanEvent({ campaignId, memberId, memberUpdatedAt }: StoredCharacterPlan, action?: CharacterPlanCommand["action"]) {
  return createEvent({ campaignId, type: "character.plan.updated", payload: { memberId, memberUpdatedAt, action } });
}

export function characterPlanEventForReader(store: StateStore, event: EngineEvent, userId: string) {
  const seat = planSeat(store, event.campaignId, userId);
  const binding = event.payload;
  if (seat && isRecord(binding) && (seat.gm || (binding.memberId === seat.member.id && binding.memberUpdatedAt === seat.member.updatedAt))) {
    const notice = seat.gm && binding.action === "send" ? "plan" : !seat.gm && binding.action === "return" ? "feedback" : undefined;
    return { ...event, payload: { refreshRequired: true, ...(notice && { notice }) } };
  }
}

export function reviewableCharacterPlan(store: StateStore, campaignId: string, userId: string, id: string) {
  const seat = planSeat(store, campaignId, userId);
  if (!seat?.gm || seat.systemId !== DND_5E_SRD_SYSTEM_ID) return;
  return store.state.characterPlans.find((row) => row.campaignId === campaignId && row.id === id && row.status === "sent" && activeSender(store, row));
}

export function registerCharacterPlanRoutes(app: FastifyInstance, dependencies: AuthenticatedCampaignRoutes) {
  const { store, requireUser, requireCampaignPermission, broadcast } = dependencies;
  app.post<{ Params: { campaignId: string }; Body: CharacterPlanCommand }>("/api/v1/campaigns/:campaignId/character-plans", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const { campaignId } = request.params;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    const command = request.body;
    const seat = planSeat(store, campaignId, userId);
    if (!seat || seat.gm !== (command?.action === "return")) return forbidden(reply, "Use your own player seat to send or withdraw a plan. A GM can ask for changes.");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Character plans require an Idempotency-Key.");
    if (!isRecord(command)) return badRequest(reply, "Choose a character plan action.");
    let changed: StoredCharacterPlan;
    if (command.action === "send") {
      if (seat.systemId !== DND_5E_SRD_SYSTEM_ID || seat.member.id !== command.memberId || seat.member.updatedAt !== command.memberUpdatedAt)
        return conflict(reply, changedPlanMessage);
      const previous = store.state.characterPlans.find((row) => row.campaignId === campaignId && row.userId === userId);
      const current = previous && activeSender(store, previous) ? previous : undefined;
      if (current?.id !== command.replaces || (current?.updatedAt ?? null) !== command.expectedUpdatedAt) return conflict(reply, changedPlanMessage);
      if (Object.keys(command).length !== (current ? 6 : 5) || !validCharacterPlanChoices(command.choices))
        return badRequest(reply, "Send only a name and guided character choices. Keep names to 120 characters.");
      const campaign = campaignCharacterOptions(store, campaignId);
      const template = campaign?.templates.find((row) => row.id === command.choices.templateId) ?? dnd5eSrdCharacterTemplate(command.choices.templateId);
      if (!template) return badRequest(reply, "Choose a supported level-one character class.");
      const options = characterOriginOptions(command.choices);
      const issue = recordedScoreIssue(store, campaignId, userId, options);
      if (issue) return badRequest(reply, issue.message);
      const preview = previewDnd5eSrdCharacterOrigins(template, options, campaign);
      if (!preview.ok) return badRequest(reply, preview.issues[0]?.message ?? "Finish every choice before sending your plan.");
      changed = createTimestamped("plan", {
        campaignId, userId, memberId: seat.member.id, memberUpdatedAt: seat.member.updatedAt,
        choices: command.choices, status: "sent" as const,
      });
      if (previous) store.state.characterPlans.splice(store.state.characterPlans.indexOf(previous), 1);
      store.state.characterPlans.push(changed);
    } else if (command.action === "withdraw" || command.action === "return") {
      const row = store.state.characterPlans.find((row) => row.campaignId === campaignId && row.id === command.id);
      if (!row || (!seat.gm && row.userId !== userId) || !activeSender(store, row) || row.updatedAt !== command.expectedUpdatedAt)
        return conflict(reply, changedPlanMessage);
      changed = row;
      if (command.action === "return") {
        if (row.status !== "sent") return conflict(reply, changedPlanMessage);
        const feedback = normalizeBoundedText(command.feedback, 300);
        if (!feedback || Object.keys(command).length !== 4) return badRequest(reply, "Explain what to change in up to 300 characters.");
        row.status = "returned";
        row.feedback = feedback;
        row.updatedAt = nextRevisionTimestamp(row.updatedAt);
      } else {
        if (Object.keys(command).length !== 3) return badRequest(reply, "Choose a plan to withdraw.");
        store.state.characterPlans.splice(store.state.characterPlans.indexOf(row), 1);
      }
    } else return badRequest(reply, "Choose a character plan action.");
    store.save();
    broadcast(characterPlanEvent(changed, command.action));
    return { updated: true };
  });
}
