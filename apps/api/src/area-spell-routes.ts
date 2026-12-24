import {
  createEvent, createTimestamped, nowIso,
  type AreaSpellCommand, type AreaSpellReceipt, type StoredAreaSpell,
} from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import { areaSpellSeat, areaSpellsForUser, liveSpell, ownsSpell, type SpellVisibility } from "./area-spell-access.js";
import { AreaSpellError } from "./area-spell-actions.js";
import { commitAreaSpell } from "./area-spell-commit.js";
import { changedSpell, currentSpellContext, prepareAreaSpell } from "./area-spell-context.js";
import { resolveAreaSpell } from "./area-spell-resolution.js";
import { canReadActorPrivateData, canUpdateActorForUser } from "./campaign-record-access.js";
import type { CampaignRouteDependencies, CurrentUserId, MomentRouteDependencies } from "./campaign-route-types.js";
import type { CreatureSight } from "./creature-sight.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { holdWithdrawnDice, spendActorDice } from "./held-dice.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { opaqueHeaderText } from "./route-input.js";
import { suspended } from "./table-rules.js";

interface Dependencies extends CampaignRouteDependencies, MomentRouteDependencies {
  currentUserId: CurrentUserId;
  sightForRequest(): { sight: CreatureSight; visible: SpellVisibility };
}

export function registerAreaSpellRoutes(app: FastifyInstance, dependencies: Dependencies) {
  const { store, broadcast, requireCampaignPermission, currentUserId, sightForRequest } = dependencies;
  app.post<{ Params: { campaignId: string }; Body: AreaSpellCommand }>("/api/v1/campaigns/:campaignId/area-spells", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const { campaignId } = request.params;
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "dice.roll");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const seat = areaSpellSeat(store, campaignId, userId);
    const input = request.body;
    if (!seat || input.expectedUserId !== userId) return forbidden(reply, "Reopen this spell from the current seat.");
    const player = seat.role === "player";
    if (player && !["aim", "react", "cancel"].includes(input.action)) return forbidden(reply, "A GM must adjudicate this spell.");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Area spells require an Idempotency-Key.");
    if (input.action !== "cancel" && suspended(store, campaignId)) return conflict(reply, "Resume the table before continuing this spell.");

    const { sight, visible } = sightForRequest();
    const now = nowIso();
    const active = store.state.areaSpells.filter(row => liveSpell(row));
    const finish = (entry: StoredAreaSpell, receipt?: AreaSpellReceipt): AreaSpellReceipt => {
      const retained = active.filter(row => row.id !== entry.id);
      if (!receipt) retained.push(entry);
      store.state.areaSpells = retained;
      store.save();
      const participants = new Set([entry.authorId, ...entry.invitedSeats.map(seat => seat.userId)]);
      broadcast(createEvent({ campaignId, type: "areaSpell.updated", payload: {} }), { refreshFor: viewer => participants.has(viewer) });
      return receipt ?? { id: entry.id, status: entry.stage };
    };

    try {
      if (input.action === "aim") {
        const personal = areaSpellsForUser(store, campaignId, userId, visible);
        if (personal.some(row => row.mine)) return conflict(reply, "Finish or cancel your pending spell first.");
        if (active.filter(row => row.campaignId === campaignId).length >= 24) return conflict(reply, "Finish a pending spell first.");
        const context = prepareAreaSpell(store, seat, input.aim, visible, sight, now);
        const entry: StoredAreaSpell = createTimestamped("area", {
          campaignId, stage: "aimed" as const, authorId: userId, memberId: seat.id, memberRevision: seat.updatedAt,
          revision: context.revision, spellName: context.spell.name.slice(0, 512), review: context.review,
          invitedSeats: [], dice: [],
        });
        // Nobody saves against a step through the mist or a web going up, so
        // there is nothing for a GM to weigh unless someone could interrupt it.
        const { onCast } = context.profile;
        const settled = onCast === "none" && !context.review.counters.length && !context.review.blocked && context.review.distance <= context.review.range + 1e-7;
        if (!settled) return finish(entry);
        const resolution = resolveAreaSpell(store, userId, entry, context, {}, now);
        if (resolution.actors.some(actor => !canUpdateActorForUser(store, userId, actor))) return forbidden(reply, "Missing permission: actor.update");
        entry.updatedAt = nextRevisionTimestamp(entry.updatedAt);
        return finish(entry, commitAreaSpell(dependencies, userId, entry, context, resolution, visible));
      }

      const current = active.find(row => row.campaignId === campaignId && row.id === input.id);
      if (!current || (player && !areaSpellsForUser(store, campaignId, userId, visible).some(row => row.id === input.id))) {
        return notFound(reply, "Spell unavailable or expired. Aim again if needed.");
      }
      // Replies to different invitations can cross. Each reply consumes
      // exactly that character's invitation, never another player's version.
      const entry = structuredClone(current);
      const next = nextRevisionTimestamp(entry.updatedAt);
      if (input.action === "react") {
        const shield = input.reaction === "shield";
        const offers = shield ? entry.review.directed?.shields : entry.review.counters;
        const option = offers?.find(row => row.actorId === input.actorId);
        const invited = entry.invitedSeats.find(row => row.actorId === input.actorId && row.reaction === input.reaction &&
          row.memberId === seat.id && row.userId === userId);
        if (!player || !invited || !option?.invited) return forbidden(reply, "Only the invited player can answer.");
        if (option.choice !== undefined || option.invitedAt !== input.expectedUpdatedAt ||
            (shield ? !entry.review.result?.shieldTargets?.includes(input.actorId) || entry.stage !== "rolled"
              : entry.stage !== "invited")) throw changedSpell();
        currentSpellContext(store, entry, visible, sight, now);
        if (input.choice !== "pass" && !option.slots.includes(input.choice)) return badRequest(reply, "Choose an offered slot or feature.");
        option.choice = input.choice;
        entry.updatedAt = next;
        return finish(entry);
      }
      if (entry.updatedAt !== input.expectedUpdatedAt) return conflict(reply, "The review changed. Check the latest replies and try again.");
      if (input.action === "cancel") {
        if (player && !ownsSpell(seat, entry)) return forbidden(reply, "Only the caster or a GM can cancel.");
        const actor = store.state.actors.find(row => row.id === entry.review.casterId && row.campaignId === campaignId);
        if (actor) holdWithdrawnDice(store, { actor, purpose: "area-spell" }, entry.dice.map(row => row.roll), userId, entry.id, entry.spellName);
        return finish(entry, { id: entry.id, status: "cancelled" });
      }
      const context = currentSpellContext(store, entry, visible, sight, now);
      entry.updatedAt = next;
      if (input.action === "invite") {
        const shield = input.reaction === "shield";
        if (entry.stage !== (shield ? "rolled" : "aimed") || entry.review.manualReason) throw changedSpell();
        for (const id of input.actorIds) {
          const offer = (shield ? entry.review.directed?.shields : entry.review.counters)?.find(row => row.actorId === id);
          const participant = (shield ? context.defenders : context.reactors).get(id)?.participant;
          if (shield && !entry.review.result?.shieldTargets?.includes(id)) throw changedSpell();
          if (!offer || offer.invited || !participant) return badRequest(reply, "Invite only eligible players.");
          entry.invitedSeats.push(participant);
          offer.invited = true;
          offer.invitedAt = next;
        }
        if (!shield) entry.stage = "invited";
        return finish(entry);
      }
      if (input.action === "apply" && entry.stage !== "rolled") return conflict(reply, "Review the rolls first.");
      const rulings = input.action === "roll" ? input.rulings : entry.review.rulings;
      if (!rulings) throw changedSpell();
      let resolution;
      try {
        resolution = resolveAreaSpell(store, userId, entry, context, rulings, now, input.action === "apply");
      } catch (error) {
        if (error instanceof AreaSpellError) throw error;
        return badRequest(reply, error instanceof Error ? error.message : "Review damage and concentrations.");
      }
      for (const actor of resolution.actors) {
        if (!canUpdateActorForUser(store, userId, actor) || !canReadActorPrivateData(store, userId, campaignId, actor)) {
          return forbidden(reply, "A linked character requires GM access.");
        }
      }
      entry.review.rulings = rulings;
      const targets = resolution.result.shieldTargets ?? [];
      const pendingDefense = entry.review.directed?.shields.some(row => targets.includes(row.actorId) && row.player &&
        row.choice !== "pass" && !rulings.shields?.some(shield => shield.actorId === row.actorId));
      if (input.action === "apply" && pendingDefense && !rulings.note?.trim()) {
        return badRequest(reply, "Invite eligible players, check their Shield choices or record why you are skipping reactions.");
      }
      // Even fast casting stops on an actual hit with an available defense.
      if (input.action === "roll" && (!input.applyNow || targets.length)) {
        entry.stage = "rolled";
        entry.review.result = resolution.result;
        entry.dice = resolution.dice;
        return finish(entry);
      }
      spendActorDice(store, { actor: context.caster, purpose: "area-spell" }, userId);
      return finish(entry, commitAreaSpell(dependencies, userId, entry, context, resolution, visible));
    } catch (error) {
      if (!(error instanceof AreaSpellError)) throw error;
      if (error.status === 409) return conflict(reply, error.message);
      if (error.status === 403) return forbidden(reply, error.message);
      return badRequest(reply, error.message);
    }
  });
}
