/** Rules validation, previews, damage and inspiration for sheets. */
import {
  type Actor, type ChatMessage, type Combat, createEvent, createId, createTimestamped, type DiceRoll,
  type Dnd5eSrdCombatVitalsMutationResult, type Dnd5eSrdCombatVitalsRequest, type Dnd5eSrdPendingAdvancement, type EngineEvent,
  type Item, nowIso,
} from "@open-tabletop/core";
import { rollFormula } from "@open-tabletop/dice-engine";
import {
  applyDnd5eSrdCombatVitals, assessDnd5eSrdActorRepairs, assessDnd5eSrdItemRepairs, DND_5E_SRD_SYSTEM_ID,
  type Dnd5eSrdAdvancementPreviewRequest, dnd5eSrdClassHitDieSize, type Dnd5eSrdRestPreviewRequest,
  grantDnd5eSrdHeroicInspiration, previewDnd5eSrdRules, spendDnd5eSrdHeroicInspiration,
} from "@open-tabletop/system-sdk";
import type { FastifyInstance } from "fastify";
import {
  advancementSpellContext, dnd5eSrdAdvancementPath, dnd5eSrdServerRestHitDice, pendingAdvancementForActor,
} from "./actor-advancement.js";
import { dndUndoPayloadForUser } from "./actor-review-access.js";
import { systemSheetForStore } from "./actor-runtime.js";
import {
  actorItems, actorPayloadForUser, canReadActorPrivateData, canReadDiceRoll, canUpdateActorForUser, inconsistentRollLinks,
  itemPayloadForUser, linkedRollMessages,
} from "./campaign-record-access.js";
import { broadcastActorUpdated, broadcastItemsUpdated } from "./campaign-record-write.js";
import { syncCombatDefeatedFromActorIds, syncDnd5eSrdEffectLifecycleToCombat } from "./combat-actor-sync.js";
import { combatPayloadForUser } from "./combat-payloads.js";
import { managesZones, zoneInverse } from "./combat-zone-state.js";
import { activeCombatForTypedDamage, dndTypedDamageCombatantChanges } from "./dnd-typed-damage-combat.js";
import {
  isTypedDamageRequest, previewTypedDamageTarget, typedDamageBodyError, type TypedDamageRequest,
} from "./dnd-typed-damage-preview.js";
import { rollFormulaWithFairness } from "./fair-dice.js";
import { heldDice, heldDiceConflict, restoreHeldDice, spendHeldDice } from "./held-dice.js";
import { applyHeroicInspirationReroll, heroicInspirationDieChoices } from "./heroic-inspiration.js";
import { partyRollChangedEvent, replacePartyRollResult } from "./party-roll-routes.js";
import { potionTrackerRevision } from "./potion-tracker.js";
import { combatBeforeMutation, dndRulesMutationUndoDescriptor, rememberAdvancement, rememberRulesMutation } from "./recent-history.js";
import { requireCampaignPermission, requireCampaignPermissionForUser, requireUser } from "./request-access.js";
import { type EngineEventDispatchOptions, readPreparedPreview, stageRequestEventsUntilDurableSave } from "./request-durability.js";
import { ownedItemRevisionMismatch, requireExpectedRevision, staleWriteConflict } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { withFeatureEffectsUndone } from "./feature-triggers.js";
import { isRecord, isStringRecord, normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";
import { hashStableJson } from "./stable-json.js";
import { restoreSpentRiders } from "./spell-aftermath.js";
import { tokenMoveInverse } from "./spell-tokens.js";
import type { StateStore } from "./store.js";
import { findSystemActor } from "./system-actor-access.js";

export interface ActorRulesRouteDependencies {
  store: StateStore;
  broadcast: (event: EngineEvent, options?: EngineEventDispatchOptions) => void;
}

type Dnd5eSrdRulesPreviewApiBody = (Omit<Dnd5eSrdAdvancementPreviewRequest, "actor" | "serverAlwaysPreparedSpellIds"> | Omit<Dnd5eSrdRestPreviewRequest, "actor"> | TypedDamageRequest) & { prepare?: boolean };

export function registerActorRulesRoutes(
  app: FastifyInstance,
  { store, broadcast }: ActorRulesRouteDependencies,
): void {
  app.get<{ Params: { campaignId: string; systemId: string; actorId: string } }>("/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/rules-validation", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.read");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const actor = findSystemActor(store, request.params.campaignId, request.params.systemId, request.params.actorId);
    if (!actor) return notFound(reply, "System actor not found");
    if (!canReadActorPrivateData(store, userId, actor.campaignId, actor)) return forbidden(reply, "Missing permission: actor.readPrivate");
    if (actor.systemId !== DND_5E_SRD_SYSTEM_ID) return badRequest(reply, "Rules validation is currently available only for the D&D 5.5e SRD system");
    const result = assessDnd5eSrdActorRepairs(actor);
    const items = actorItems(store, actor).map(assessDnd5eSrdItemRepairs);
    return {
      actor: result.validation,
      items: items.map((item) => item.validation),
      repairPreview: { actor: result.repairPreview, items: items.map((item) => item.repairPreview) }
    };
  });

  const dnd5eSrdRulesPreviewBodyError = (body: Record<string, unknown>): string | undefined => {
    if (body.prepare !== undefined && typeof body.prepare !== "boolean") return "Rules preview prepare must be true or false";
    if (body.targetActorIds !== undefined && body.operation !== "typed-damage") return "targetActorIds is supported only for typed damage";
    if (body.targetDamages !== undefined && body.operation !== "typed-damage") return "targetDamages is supported only for typed damage";
    if (body.successfulConcentrationSaves !== undefined && body.operation !== "typed-damage") return "Concentration saves are supported only for typed damage";
    if (body.prepare === true && body.operation !== "advancement" && body.operation !== "rest" && body.operation !== "typed-damage") return "Prepared rules previews support advancement, rest, and typed damage only";
    if (body.operation === "advancement") {
      if (body.optionId !== undefined && typeof body.optionId !== "string") return "Advancement optionId must be a string";
      if (body.className !== undefined && typeof body.className !== "string") return "Advancement className must be a string";
      if (body.featId !== undefined && typeof body.featId !== "string") return "Advancement featId must be a string";
      for (const field of ["skillExpertiseChoices", "bonusSkillChoices"]) {
        const ids = body[field];
        if (ids !== undefined && (!Array.isArray(ids) || ids.some((id) => typeof id !== "string" || !id.trim()))) return "Advancement " + field + " must contain non-empty skill IDs";
      }
      if (body.weaponMasteryChoices !== undefined && (!Array.isArray(body.weaponMasteryChoices) || body.weaponMasteryChoices.some((weaponId) => typeof weaponId !== "string" || !weaponId.trim()))) return "Advancement weaponMasteryChoices must contain non-empty weapon IDs";
      if (body.classCantripChoices !== undefined && (!Array.isArray(body.classCantripChoices) || body.classCantripChoices.some((id) => typeof id !== "string" || !id.trim()))) return "Advancement classCantripChoices must contain non-empty spell IDs";
      if (body.wizardSpellbookRecovery !== undefined && (!Array.isArray(body.wizardSpellbookRecovery) || body.wizardSpellbookRecovery.some((id) => typeof id !== "string" || !id.trim()))) return "Advancement wizardSpellbookRecovery must contain non-empty spell IDs";
      if (body.wizardSpellbookAdditions !== undefined && (!Array.isArray(body.wizardSpellbookAdditions) || body.wizardSpellbookAdditions.some((spellId) => typeof spellId !== "string" || !spellId.trim()))) return "Advancement wizardSpellbookAdditions must contain non-empty spell IDs";
      if (body.classPreparedSpellChoices !== undefined && (!Array.isArray(body.classPreparedSpellChoices) || body.classPreparedSpellChoices.some((spellId) => typeof spellId !== "string" || !spellId.trim()))) return "Advancement classPreparedSpellChoices must contain non-empty spell IDs";
      if (body.serverAlwaysPreparedSpellIds !== undefined) return "Advancement always-prepared spell state is server-owned";
      if (body.hitPointMode !== undefined && body.hitPointMode !== "fixed" && body.hitPointMode !== "roll") return "Advancement hitPointMode must be fixed or roll";
      if (body.hitPointRoll !== undefined && (typeof body.hitPointRoll !== "number" || !Number.isFinite(body.hitPointRoll))) return "Advancement hitPointRoll must be a finite number";
      if (body.abilityChoices !== undefined && (!isRecord(body.abilityChoices) || Object.values(body.abilityChoices).some((value) => typeof value !== "number" || !Number.isFinite(value)))) return "Advancement abilityChoices must map ability names to finite numbers";
      return undefined;
    }
    if (body.operation === "rest") {
      if (body.restType !== "short" && body.restType !== "long") return "Rest restType must be short or long";
      if (body.hitDice !== undefined && !Array.isArray(body.hitDice)) return "Rest hitDice must be an array";
      if (Array.isArray(body.hitDice)) {
        for (const selection of body.hitDice) {
          if (!isRecord(selection)) return "Each Rest hitDice selection must be an object";
          if (selection.className !== undefined && typeof selection.className !== "string") return "Rest Hit Die className must be a string";
          if (selection.roll !== undefined && (typeof selection.roll !== "number" || !Number.isFinite(selection.roll))) return "Rest Hit Die roll must be a finite number";
        }
      }
      if (body.arcaneRecovery !== undefined && (!isRecord(body.arcaneRecovery) || Object.values(body.arcaneRecovery).some((value) => typeof value !== "number" || !Number.isFinite(value)))) return "Rest arcaneRecovery must map slot levels to finite numbers";
      return undefined;
    }
    if (body.operation === "typed-damage") return typedDamageBodyError(body);
    return "Rules preview operation must be advancement, rest, or typed-damage";
  };

  app.post<{ Params: { campaignId: string; systemId: string; actorId: string }; Body: Dnd5eSrdRulesPreviewApiBody }>("/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/rules-preview", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.read");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const actor = findSystemActor(store, request.params.campaignId, request.params.systemId, request.params.actorId);
    if (!actor) return notFound(reply, "System actor not found");
    if (!canReadActorPrivateData(store, userId, actor.campaignId, actor)) return forbidden(reply, "Missing permission: actor.readPrivate");
    if (actor.systemId !== DND_5E_SRD_SYSTEM_ID) return badRequest(reply, "Rules preview is currently available only for the D&D 5.5e SRD system");
    const body = request.body;
    if (!body || !isRecord(body)) return badRequest(reply, "Rules preview request body is required");
    const bodyError = dnd5eSrdRulesPreviewBodyError(body);
    if (bodyError) return badRequest(reply, bodyError);
    if (body.prepare === true) {
      if (!canUpdateActorForUser(store, userId, actor)) return forbidden(reply, "Missing permission: actor.update");
      const campaign = store.state.campaigns.find((candidate) => candidate.id === actor.campaignId);
      if (campaign?.archivedAt) return conflict(reply, "Archived campaigns cannot create prepared rules mutations");
    }
    const { prepare: _prepare, ...previewBody } = body;
    if (body.operation === "advancement") {
      let advancementRoll: ReturnType<typeof rollFormula> | undefined;
      const dice = heldDice(store, { actor, purpose: "advancement" });
      const preparedBody: Omit<Dnd5eSrdAdvancementPreviewRequest, "actor" | "serverAlwaysPreparedSpellIds"> = { ...previewBody } as Omit<Dnd5eSrdAdvancementPreviewRequest, "actor" | "serverAlwaysPreparedSpellIds">;
      const spellChoicesRequested = preparedBody.wizardSpellbookRecovery !== undefined || preparedBody.classCantripChoices !== undefined || preparedBody.wizardSpellbookAdditions !== undefined || preparedBody.classPreparedSpellChoices !== undefined;
      const spells = spellChoicesRequested ? advancementSpellContext(store, actor, preparedBody.className) : undefined;
      const previewAdvancement = () => previewDnd5eSrdRules({
        ...preparedBody, actor, ...(spells ? { serverAlwaysPreparedSpellIds: spells.alwaysPreparedSpellIds } : {}),
      }, spells);
      if (body.prepare === true) {
        const idempotencyKey = opaqueHeaderText(request.headers["idempotency-key"]);
        if (!idempotencyKey) return badRequest(reply, "Prepared advancement preview requires an Idempotency-Key header");
        // Only the server roll belongs in a committable preview. The
        // idempotency key binds retries to this roll and its proposed HP.
        if (preparedBody.hitPointMode === "roll") {
          const path = dnd5eSrdAdvancementPath(actor, preparedBody.className);
          advancementRoll = dice.roll(`1${dnd5eSrdClassHitDieSize(path.className, actor)}`).rolled;
          preparedBody.hitPointRoll = advancementRoll.total;
        }
        const preview = previewAdvancement();
        const durableIncompleteChoice = preview.status === "blocked" && preview.blockers.length > 0 && preview.blockers.every((blocker) => blocker.code === "rules.choice_required");
        if (dice.keep(userId, idempotencyKey, "Level up Hit Points")) store.save();
        const previous = pendingAdvancementForActor(store, actor);
        const pendingAdvancement: Dnd5eSrdPendingAdvancement | undefined = preview.status === "ready" || durableIncompleteChoice ? { id: createId("padv"), campaignId: actor.campaignId, actorId: actor.id, systemId: DND_5E_SRD_SYSTEM_ID, status: preview.status === "ready" ? "ready" : "draft", request: structuredClone(preparedBody) as unknown as Record<string, unknown>, ...(preview.status === "ready" ? { preparedPreviewKey: idempotencyKey } : {}), actorUpdatedAt: actor.updatedAt, createdByUserId: userId, createdAt: previous?.createdAt ?? nowIso(), updatedAt: previous ? nextRevisionTimestamp(previous.updatedAt) : nowIso() } : undefined;
        if (pendingAdvancement) {
          rememberAdvancement(store.state, pendingAdvancement);
          appendServerAuditLog(store, userId, { campaignId: actor.campaignId, action: preview.status === "ready" ? "actor.advancementPrepared" : "actor.advancementDrafted", targetType: "actor", targetId: actor.id, before: previous ? { pendingAdvancementId: previous.id, preparedPreviewKey: previous.preparedPreviewKey } : undefined, after: { pendingAdvancementId: pendingAdvancement.id, status: pendingAdvancement.status, preparedPreviewKey: pendingAdvancement.preparedPreviewKey, actorUpdatedAt: actor.updatedAt } });
          store.save();
        }
        const spellItemUpdatedAt = spells && isRecord(preview.details) && isRecord(preview.details.spellAdvancement)
          ? Object.fromEntries(spells.spellItems.map((item) => [item.id, item.updatedAt]))
          : undefined;
        return preview.status === "ready" ? { ...preview, preparation: { preparedPreviewKey: idempotencyKey, idempotencyKey, actorUpdatedAt: actor.updatedAt, ...(spellItemUpdatedAt ? { itemUpdatedAt: spellItemUpdatedAt } : {}), request: structuredClone(preparedBody), ...(pendingAdvancement ? { pendingAdvancement } : {}), ...(advancementRoll ? { advancementRoll } : {}) } } : { ...preview, ...(pendingAdvancement ? { draft: { pendingAdvancement } } : {}) };
      }
      return previewAdvancement();
    }
    if (body.operation === "rest") {
      const preparedBody: Omit<Dnd5eSrdRestPreviewRequest, "actor"> = { ...previewBody } as Omit<Dnd5eSrdRestPreviewRequest, "actor">;
      if (body.prepare === true) {
        const idempotencyKey = opaqueHeaderText(request.headers["idempotency-key"]);
        if (!idempotencyKey) return badRequest(reply, "Prepared rest preview requires an Idempotency-Key header");
        if (preparedBody.restType === "short") {
          // Prepared rests never trust a client-provided Hit Die result. The
          // durable preview owns every roll that the later commit can apply.
          const dice = heldDice(store, { actor, purpose: "rest" });
          try {
            preparedBody.hitDice = dnd5eSrdServerRestHitDice(
              actor,
              (preparedBody.hitDice ?? []).map((selection) => (selection.className ? { className: selection.className } : {})),
              (formula) => dice.roll(formula).rolled.total,
            );
            if (dice.keep(userId, idempotencyKey, "Short rest Hit Dice")) store.save();
          } catch (error) {
            return badRequest(reply, error instanceof Error ? error.message : "Prepared rest Hit Dice selection is invalid");
          }
        }
        const preview = previewDnd5eSrdRules({ ...preparedBody, actor });
        const combatUpdatedAt = potionTrackerRevision(store, actor);
        return { ...preview, preparation: { preparedPreviewKey: idempotencyKey, idempotencyKey, actorUpdatedAt: actor.updatedAt, ...(combatUpdatedAt && { combatUpdatedAt }), request: structuredClone(preparedBody) } };
      }
      return previewDnd5eSrdRules({ ...preparedBody, actor });
    }
    if (body.operation === "typed-damage") {
      const requestedTargetIds = Array.isArray(body.targetActorIds) ? body.targetActorIds.map((value) => value.trim()) : [];
      const targetDamageEntries = Array.isArray(body.targetDamages) ? body.targetDamages.map((entry) => ({ ...entry, actorId: entry.actorId.trim() })) : [];
      const targetIds = [...new Set([actor.id, ...requestedTargetIds, ...targetDamageEntries.map((entry) => entry.actorId)])];
      if (targetIds.length > 50) return badRequest(reply, "Typed damage supports at most 50 unique targets");
      if (body.successfulConcentrationSaves?.some((save) => !targetIds.includes(save.actorId))) {
        return badRequest(reply, "A concentration save must belong to a recipient of this hit");
      }
      const targetActors: Actor[] = [];
      for (const targetId of targetIds) {
        const target = store.state.actors.find((candidate) => candidate.id === targetId && candidate.campaignId === actor.campaignId && candidate.systemId === DND_5E_SRD_SYSTEM_ID);
        if (!target) return notFound(reply, "Every typed-damage target must be a D&D actor in this campaign");
        if (!canReadActorPrivateData(store, userId, target.campaignId, target)) return forbidden(reply, "Missing permission: actor.readPrivate");
        if (body.prepare === true && !canUpdateActorForUser(store, userId, target)) return forbidden(reply, "Missing permission: actor.update");
        targetActors.push(target);
      }
      const activeCombat = activeCombatForTypedDamage(store.state.combats, actor.campaignId, targetIds);
      const { prepare: _prepareDamage, targetActorIds: _targetIds, targetDamages: _targetDamages, ...typedPreviewBody } = body;
      const preparedBody = {
        ...typedPreviewBody,
        ...(targetIds.length > 1 ? { targetActorIds: targetIds.filter((targetId) => targetId !== actor.id) } : {}),
        ...(targetDamageEntries.length > 0 ? { targetDamages: targetDamageEntries } : {})
      } as TypedDamageRequest;
      const idempotencyKey = body.prepare === true ? opaqueHeaderText(request.headers["idempotency-key"]) : undefined;
      let damageRoll: ReturnType<typeof rollFormula> | undefined;
      if (body.prepare === true) {
        if (!idempotencyKey) return badRequest(reply, "Prepared typed-damage preview requires an Idempotency-Key header");
        if (preparedBody.amount === undefined && typeof preparedBody.formula === "string" && preparedBody.formula.trim()) {
          try {
            const dice = heldDice(store, { actor, purpose: "damage" });
            damageRoll = dice.roll(preparedBody.formula.trim()).rolled;
            if (dice.keep(userId, idempotencyKey, preparedBody.formula.trim() + " damage")) store.save();
            preparedBody.amount = damageRoll.total;
          } catch (error) {
            return badRequest(reply, error instanceof Error ? error.message : "Typed-damage formula is invalid");
          }
        }
      }
      const previews = targetActors.map((target) => previewTypedDamageTarget(
        store.state, target, actorItems(store, target), preparedBody, syncDnd5eSrdEffectLifecycleToCombat
      ));
      const allReady = previews.every(({ preview }) => preview.status === "ready");
      const batch = { targets: previews.map(({ actor: target, preview }) => ({ actorId: target.id, actorName: target.name, preview })) };
      const blockers = previews.flatMap(({ actor: target, preview }) => preview.blockers.map((blocker) => ({
        ...blocker, path: `/targets/${target.id}${blocker.path}`
      })));
      const preparation = idempotencyKey && allReady ? {
        preparedPreviewKey: idempotencyKey, idempotencyKey,
        actorUpdatedAt: Object.fromEntries(targetActors.map((target) => [target.id, target.updatedAt])),
        itemUpdatedAt: Object.fromEntries(targetActors.flatMap((target) => actorItems(store, target)).map((item) => [item.id, item.updatedAt])),
        ...(activeCombat ? { combatId: activeCombat.id, combatUpdatedAt: activeCombat.updatedAt } : {}),
        request: structuredClone(preparedBody), resolutionHash: hashStableJson(batch),
        ...(damageRoll ? { damageRoll } : {})
      } : undefined;
      return { ...previews[0]!.preview, status: allReady ? "ready" : "blocked", blockers, batch, ...(preparation ? { preparation } : {}) };
    }
    return badRequest(reply, "Rules preview operation must be advancement, rest, or typed-damage");
  });

  app.post<{ Params: { campaignId: string; systemId: string; actorId: string }; Body: Dnd5eSrdCombatVitalsRequest }>("/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/combat-vitals", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const actor = findSystemActor(store, request.params.campaignId, request.params.systemId, request.params.actorId);
    if (!actor || actor.systemId !== DND_5E_SRD_SYSTEM_ID) return notFound(reply, "D&D actor not found");
    if (!canUpdateActorForUser(store, userId, actor)) return forbidden(reply, "Missing permission: actor.update");
    if (!canReadActorPrivateData(store, userId, actor.campaignId, actor)) return forbidden(reply, "Missing permission: actor.readPrivate");
    const idempotencyKey = opaqueHeaderText(request.headers["idempotency-key"]);
    if (!idempotencyKey) return badRequest(reply, "Combat-vitals adjustments require an Idempotency-Key header");
    const body = request.body;
    if (!body || (body.kind !== "healing" && body.kind !== "temporaryHitPoints")) {
      return badRequest(reply, "kind must be healing or temporaryHitPoints");
    }
    if (body.revivesDead !== undefined && typeof body.revivesDead !== "boolean") return badRequest(reply, "revivesDead must be true or false when provided");
    if (body.kind !== "healing" && body.revivesDead !== undefined) return badRequest(reply, "revivesDead is only valid for healing");
    if (!Number.isInteger(body.amount) || body.amount < 0 || body.amount > 1_000_000) {
      return badRequest(reply, "amount must be an integer from 0 to 1000000");
    }
    if (typeof body.expectedActorUpdatedAt !== "string" || !Number.isFinite(Date.parse(body.expectedActorUpdatedAt))) {
      return badRequest(reply, "expectedActorUpdatedAt must be a valid date-time");
    }
    if (body.expectedCombatUpdatedAt !== undefined && (typeof body.expectedCombatUpdatedAt !== "string" || !Number.isFinite(Date.parse(body.expectedCombatUpdatedAt)))) {
      return badRequest(reply, "expectedCombatUpdatedAt must be a valid date-time when provided");
    }
    if (actor.updatedAt !== body.expectedActorUpdatedAt) {
      return staleWriteConflict(reply, { resourceType: "actor", resourceId: actor.id, expectedUpdatedAt: body.expectedActorUpdatedAt, currentUpdatedAt: actor.updatedAt, current: actorPayloadForUser(store, userId, actor) });
    }

    const activeCombats = store.state.combats.filter((combat) => combat.campaignId === actor.campaignId && combat.active && combat.combatants.some((combatant) => combatant.actorId === actor.id));
    if (activeCombats.length > 1) return conflict(reply, "Actor participates in multiple active combats; resolve the duplicate combat state before adjusting vitals");
    const activeCombat = activeCombats[0];
    if (activeCombat || body.revivesDead === true) {
      const canManageCombat = requireCampaignPermissionForUser(store, reply, request.headers, userId, actor.campaignId, "combat.manage");
      if (canManageCombat !== true) return canManageCombat;
    }
    if (activeCombat && body.expectedCombatUpdatedAt === undefined) {
      return badRequest(reply, "expectedCombatUpdatedAt is required while the actor participates in active combat");
    }
    if (!activeCombat && body.expectedCombatUpdatedAt !== undefined) {
      return conflict(reply, "The actor's active-combat state changed after this adjustment was prepared");
    }
    if (activeCombat && activeCombat.updatedAt !== body.expectedCombatUpdatedAt) {
      return staleWriteConflict(reply, { resourceType: "combat", resourceId: activeCombat.id, expectedUpdatedAt: body.expectedCombatUpdatedAt!, currentUpdatedAt: activeCombat.updatedAt, current: combatPayloadForUser(store, userId, activeCombat) });
    }

    let applied: ReturnType<typeof applyDnd5eSrdCombatVitals>;
    try {
      applied = applyDnd5eSrdCombatVitals(actor, body.kind === "healing"
        ? { kind: body.kind, amount: body.amount, ...(body.revivesDead === true ? { revivesDead: true } : {}) }
        : { kind: body.kind, amount: body.amount });
    } catch (error) {
      return badRequest(reply, error instanceof Error ? error.message : "Combat-vitals adjustment is invalid");
    }

    const actorBefore = structuredClone(actor);
    const combatBefore = activeCombat ? structuredClone(activeCombat) : undefined;
    const latestRootRevision = [actor.updatedAt, activeCombat?.updatedAt].filter((revision): revision is string => typeof revision === "string").sort().at(-1)!;
    const committedAt = nextRevisionTimestamp(latestRootRevision);
    actor.data = structuredClone(applied.data);
    actor.updatedAt = committedAt;
    const combatChanged = activeCombat ? syncCombatDefeatedFromActorIds(activeCombat, store.state.actors, [actor.id]) : false;
    if (activeCombat && combatChanged) activeCombat.updatedAt = committedAt;

    const rulesMutation = rememberRulesMutation(store.state, {
      campaignId: actor.campaignId,
      kind: "vitals",
      preparedPreviewKey: idempotencyKey,
      committedByUserId: userId,
      roots: {
        actors: [{ actorId: actor.id, before: { data: actorBefore.data, revision: actorBefore.updatedAt }, afterRevision: actor.updatedAt }],
        items: [],
        ...(activeCombat && combatBefore && combatChanged ? { combat: { combatId: activeCombat.id, before: combatBefore, afterRevision: activeCombat.updatedAt } } : {}),
      },
    }, committedAt);
    const { data: _data, ...adjustment } = applied;
    const combatantBefore = combatBefore?.combatants.find((combatant) => combatant.actorId === actor.id);
    const combatantAfter = activeCombat?.combatants.find((combatant) => combatant.actorId === actor.id);
    appendServerAuditLog(store, userId, {
      campaignId: actor.campaignId,
      action: "system.actor.combatVitalsAdjusted",
      targetType: "actor",
      targetId: actor.id,
      before: { actor: { id: actorBefore.id, updatedAt: actorBefore.updatedAt, data: actorBefore.data }, ...(combatBefore ? { combat: { id: combatBefore.id, updatedAt: combatBefore.updatedAt, combatant: combatantBefore } } : {}) },
      after: { actor: { id: actor.id, updatedAt: actor.updatedAt, data: actor.data }, adjustment, rulesMutationId: rulesMutation.id, ...(activeCombat ? { combat: { id: activeCombat.id, updatedAt: activeCombat.updatedAt, combatant: combatantAfter, changed: combatChanged } } : {}) },
    });
    store.save();
    stageRequestEventsUntilDurableSave(request, () => {
      broadcastActorUpdated(broadcast, actor);
      if (activeCombat && combatChanged) broadcast(createEvent({ campaignId: activeCombat.campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: activeCombat.id, payload: activeCombat }));
    });
    return {
      actor: actorPayloadForUser(store, userId, actor),
      ...(activeCombat ? { combat: combatPayloadForUser(store, userId, activeCombat) } : {}),
      adjustment,
      rulesMutationId: rulesMutation.id,
      undo: dndRulesMutationUndoDescriptor(rulesMutation),
    } satisfies Dnd5eSrdCombatVitalsMutationResult;
  });

  app.post<{ Params: { campaignId: string; systemId: string; actorId: string }; Body: { preparedPreviewKey?: string; expectedActorUpdatedAt?: Record<string, string>; expectedItemUpdatedAt?: Record<string, string>; expectedCombatUpdatedAt?: string } }>("/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/typed-damage/apply", async (request, reply) => {
    const actor = findSystemActor(store, request.params.campaignId, request.params.systemId, request.params.actorId);
    if (!actor || actor.systemId !== DND_5E_SRD_SYSTEM_ID) return notFound(reply, "D&D actor not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Applying reviewed typed damage requires an Idempotency-Key header");
    const preparedPreviewKey = normalizeNonEmptyString(request.body?.preparedPreviewKey);
    if (!preparedPreviewKey) return badRequest(reply, "preparedPreviewKey must identify reviewed typed damage");
    if (!isStringRecord(request.body?.expectedActorUpdatedAt) || !isStringRecord(request.body.expectedItemUpdatedAt)) {
      return badRequest(reply, "Exact actor and item revisions are required");
    }
    const previewPath = `/api/v1/campaigns/${request.params.campaignId}/systems/${request.params.systemId}/actors/${request.params.actorId}/rules-preview`;
    const reviewed = readPreparedPreview(store, request.headers, { userId, key: preparedPreviewKey, path: previewPath });
    if ("reason" in reviewed) return conflict(reply, `Prepared typed-damage preview is ${reviewed.reason}; preview the damage again`);
    const storedPreview = reviewed.value;
    if (!isRecord(storedPreview) || storedPreview.operation !== "typed-damage" || storedPreview.status !== "ready" || storedPreview.actorId !== actor.id || !isRecord(storedPreview.batch) || !Array.isArray(storedPreview.batch.targets) || !isRecord(storedPreview.preparation)) {
      return conflict(reply, "Prepared typed damage is not ready to apply");
    }
    const preparation = storedPreview.preparation;
    if ((preparation.preparedPreviewKey ?? preparation.idempotencyKey) !== preparedPreviewKey || !isStringRecord(preparation.actorUpdatedAt) || !isStringRecord(preparation.itemUpdatedAt) || !isRecord(preparation.request) || preparation.request.operation !== "typed-damage" || typeof preparation.resolutionHash !== "string") {
      return conflict(reply, "Prepared typed-damage preview is invalid; preview the damage again");
    }
    const hasPreparedCombat = preparation.combatId !== undefined || preparation.combatUpdatedAt !== undefined;
    const preparedCombatId = normalizeNonEmptyString(preparation.combatId);
    const preparedCombatUpdatedAt = normalizeNonEmptyString(preparation.combatUpdatedAt);
    if (hasPreparedCombat && (!preparedCombatId || !preparedCombatUpdatedAt)) {
      return conflict(reply, "Prepared typed-damage combat revision is invalid; preview the damage again");
    }
    if (hashStableJson(request.body.expectedActorUpdatedAt) !== hashStableJson(preparation.actorUpdatedAt)) return conflict(reply, "Typed-damage actor revisions do not match the reviewed preview");
    if (hashStableJson(request.body.expectedItemUpdatedAt) !== hashStableJson(preparation.itemUpdatedAt)) {
      return conflict(reply, "Typed-damage item revisions do not match the reviewed preview");
    }
    if (request.body.expectedCombatUpdatedAt !== preparedCombatUpdatedAt) {
      return conflict(reply, "Typed-damage combat revision does not match the reviewed preview");
    }
    const spentDice = heldDiceConflict(store, actor.campaignId, userId, preparedPreviewKey);
    if (spentDice) return conflict(reply, spentDice);
    const targetIds = Object.keys(preparation.actorUpdatedAt);
    const targets: Actor[] = [];
    for (const targetId of targetIds) {
      const target = store.state.actors.find((candidate) => candidate.id === targetId && candidate.campaignId === actor.campaignId && candidate.systemId === DND_5E_SRD_SYSTEM_ID);
      if (!target) return conflict(reply, "A reviewed typed-damage target no longer exists; resolve damage manually");
      if (!canReadActorPrivateData(store, userId, target.campaignId, target)) return forbidden(reply, "Missing permission: actor.readPrivate");
      if (!canUpdateActorForUser(store, userId, target)) return forbidden(reply, "Missing permission: actor.update");
      if (target.updatedAt !== preparation.actorUpdatedAt[target.id]) return conflict(reply, `${target.name} changed after typed damage was reviewed; preview again`);
      targets.push(target);
    }
    if (!targets.some((target) => target.id === actor.id)) return conflict(reply, "Prepared typed-damage targets are invalid");
    const activeCombat = activeCombatForTypedDamage(
      store.state.combats,
      actor.campaignId,
      targets.map((target) => target.id),
    );
    if (preparedCombatId) {
      if (!activeCombat || activeCombat.id !== preparedCombatId || activeCombat.updatedAt !== preparedCombatUpdatedAt) {
        return conflict(reply, "Active combat changed after typed damage was reviewed; preview the damage again");
      }
    } else if (activeCombat) {
      return conflict(reply, "An active combat now includes a typed-damage target; preview the damage again");
    }
    const items = targets.flatMap((target) => actorItems(store, target));
    const itemMismatch = ownedItemRevisionMismatch(items, preparation.itemUpdatedAt);
    if (itemMismatch) return conflict(reply, `${itemMismatch.name} changed after typed damage was reviewed; preview again`);
    const preparedRequest = preparation.request;
    if (!isTypedDamageRequest(preparedRequest) || preparedRequest.successfulConcentrationSaves?.some((save) => !targetIds.includes(save.actorId))) {
      return conflict(reply, "Prepared typed-damage request is invalid. Review the damage again.");
    }
    const recomputedTargets = targets.map((target) => previewTypedDamageTarget(
      store.state, target, actorItems(store, target), preparedRequest, syncDnd5eSrdEffectLifecycleToCombat
    ));
    const recomputedBatch = { targets: recomputedTargets.map(({ actor: target, preview }) => ({ actorId: target.id, actorName: target.name, preview })) };
    if (recomputedTargets.some(({ preview }) => preview.status !== "ready" || !preview.proposedData) || preparation.resolutionHash !== hashStableJson(recomputedBatch) || hashStableJson(storedPreview.batch) !== hashStableJson(recomputedBatch)) {
      return conflict(reply, "Typed-damage rules changed after review; preview the damage again");
    }
    const actorRoots = recomputedTargets.map(({ actor: target }) => ({ actorId: target.id, before: { data: structuredClone(target.data), revision: target.updatedAt }, afterRevision: "" }));
    for (const { actor: target, preview } of recomputedTargets) {
      target.data = structuredClone(preview.proposedData!);
      target.updatedAt = nextRevisionTimestamp(target.updatedAt);
      actorRoots.find((root) => root.actorId === target.id)!.afterRevision = target.updatedAt;
    }
    const combatantChanges = activeCombat ? dndTypedDamageCombatantChanges(activeCombat, targets) : [];
    const combatBefore = activeCombat && combatantChanges.length > 0 ? structuredClone(activeCombat) : undefined;
    if (activeCombat && combatantChanges.length > 0) {
      const replacements = new Map(combatantChanges.map((change) => [change.combatantId, change.after]));
      activeCombat.combatants = activeCombat.combatants.map((combatant) => structuredClone(replacements.get(combatant.id) ?? combatant));
      activeCombat.updatedAt = nextRevisionTimestamp(activeCombat.updatedAt);
    }
    const rulesMutation = rememberRulesMutation(store.state, {
      campaignId: actor.campaignId, kind: "typed_damage", preparedPreviewKey, committedByUserId: userId,
      roots: { actors: actorRoots, items: [], ...(activeCombat && combatBefore ? { combat: { combatId: activeCombat.id, before: combatBefore, afterRevision: activeCombat.updatedAt } } : {}) },
    });
    const mutationId = rulesMutation.id;
    spendHeldDice(store, actor.campaignId, userId, preparedPreviewKey);
    appendServerAuditLog(store, userId, {
      campaignId: actor.campaignId,
      action: "system.actor.typedDamageApplied",
      targetType: "actor",
      targetId: actor.id,
      before: { actorIds: actorRoots.map((root) => root.actorId), hp: Object.fromEntries(actorRoots.map((root) => [root.actorId, root.before.data.hp])), ...(combatBefore ? { combat: { combatId: combatBefore.id, updatedAt: combatBefore.updatedAt, combatants: combatantChanges.map((change) => change.before) } } : {}) },
      after: { actorIds: targets.map((target) => target.id), hp: Object.fromEntries(targets.map((target) => [target.id, target.data.hp])), preparedPreviewKey, rulesMutationId: mutationId, details: recomputedTargets.map(({ actor: target, preview }) => ({ actorId: target.id, details: preview.details })), ...(activeCombat && combatBefore ? { combat: { combatId: activeCombat.id, updatedAt: activeCombat.updatedAt, combatants: combatantChanges.map((change) => activeCombat.combatants.find((combatant) => combatant.id === change.combatantId)) } } : {}) },
    });
    store.save();
    stageRequestEventsUntilDurableSave(request, () => {
      for (const target of targets) broadcastActorUpdated(broadcast, target);
      if (activeCombat && combatBefore) broadcast(createEvent({ campaignId: activeCombat.campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: activeCombat.id, payload: activeCombat }));
    });
    return {
      applied: true,
      actor: actorPayloadForUser(
        store,
        userId,
        targets.find((target) => target.id === actor.id)!,
      ),
      actors: targets.map((target) => actorPayloadForUser(store, userId, target)),
      ...(activeCombat && combatBefore ? { combat: combatPayloadForUser(store, userId, activeCombat) } : {}),
      previews: recomputedBatch.targets,
      rulesMutationId: mutationId,
      undo: dndRulesMutationUndoDescriptor(rulesMutation),
    };
  });

  app.post<{ Params: { campaignId: string; mutationId: string }; Body: { expectedActorUpdatedAt?: Record<string, string>; expectedItemUpdatedAt?: Record<string, string>; expectedCombatUpdatedAt?: string } }>("/api/v1/campaigns/:campaignId/dnd/rules-mutations/:mutationId/undo", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Undoing a D&D rules mutation requires an Idempotency-Key header");
    const mutation = store.state.dndRulesMutations.find((candidate) => candidate.id === request.params.mutationId && candidate.campaignId === request.params.campaignId);
    if (!mutation) return notFound(reply, "D&D rules mutation not found");
    if (mutation.status !== "applied") return conflict(reply, "D&D rules mutation is no longer current and cannot be undone again");
    return withFeatureEffectsUndone({ store, broadcast }, mutation, () => {
      if (mutation.tableEffects?.outstanding) return conflict(reply, "A related effect is still applied. Ask a GM to undo the effects in Table tools before undoing the action.");
      if (!isStringRecord(request.body?.expectedActorUpdatedAt) || !isStringRecord(request.body?.expectedItemUpdatedAt)) {
        return badRequest(reply, "Exact actor and item revisions are required for undo");
      }
      const expectedActorUpdatedAt = Object.fromEntries(mutation.roots.actors.map((root) => [root.actorId, root.afterRevision]));
      const expectedItemUpdatedAt = Object.fromEntries(mutation.roots.items.map((root) => [root.itemId, root.afterRevision]));
      if (hashStableJson(request.body.expectedActorUpdatedAt) !== hashStableJson(expectedActorUpdatedAt) || hashStableJson(request.body.expectedItemUpdatedAt) !== hashStableJson(expectedItemUpdatedAt)) {
        return conflict(reply, "Undo revisions do not match the committed D&D rules mutation");
      }
      if (mutation.roots.combat && request.body.expectedCombatUpdatedAt !== mutation.roots.combat.afterRevision) {
        return conflict(reply, "Undo combat revision does not match the committed D&D rules mutation");
      }
      const actors: Actor[] = [];
      for (const root of mutation.roots.actors) {
        const actor = store.state.actors.find((candidate) => candidate.id === root.actorId && candidate.campaignId === mutation.campaignId);
        if (!actor) return conflict(reply, "An actor from the committed mutation no longer exists; undo requires manual resolution");
        if (!canUpdateActorForUser(store, userId, actor)) return forbidden(reply, "Missing permission: actor.update");
        const restored = mutation.tableEffects?.actors.find((row) => row.actorId === root.actorId);
        if (actor.updatedAt !== (restored?.updatedAt ?? root.afterRevision)) return conflict(reply, `${actor.name} changed after the committed mutation; undo requires manual resolution`);
        actors.push(actor);
      }
      const items: Item[] = [];
      for (const root of mutation.roots.items) {
        const item = store.state.items.find((candidate) => candidate.id === root.itemId && candidate.campaignId === mutation.campaignId);
        if (!item) return conflict(reply, "An item from the committed mutation no longer exists; undo requires manual resolution");
        const owner = item.actorId ? store.state.actors.find((candidate) => candidate.id === item.actorId && candidate.campaignId === mutation.campaignId) : undefined;
        if (!owner || !canUpdateActorForUser(store, userId, owner)) return forbidden(reply, "Missing permission: actor.update");
        if (item.updatedAt !== root.afterRevision) {
          const visible = itemPayloadForUser(store, userId, item);
          return conflict(reply, `${visible.redacted ? "An item" : visible.name} changed after the committed mutation; undo requires manual resolution`);
        }
        items.push(item);
      }
      let combat: Combat | undefined;
      if (mutation.roots.combat) {
        const allowed = requireCampaignPermission(store, reply, request.headers, mutation.campaignId, "combat.manage");
        if (allowed !== true) return allowed;
        combat = store.state.combats.find((candidate) => candidate.id === mutation.roots.combat!.combatId && candidate.campaignId === mutation.campaignId);
        if (!combat || combat.updatedAt !== (mutation.tableEffects?.combatUpdatedAt ?? mutation.roots.combat.afterRevision)) return conflict(reply, "Combat changed after the committed mutation; undo requires manual resolution");
      }
      if (mutation.combatZoneChange && !managesZones(store, mutation.campaignId, userId)) return forbidden(reply, "A GM must undo changes to a combat area.");
      const undoZone = mutation.combatZoneChange && zoneInverse(store, mutation);
      if (mutation.combatZoneChange && !undoZone) return conflict(reply, "The area changed or ended. Check the latest saves before adjusting these sheets.");
      const pieces = tokenMoveInverse(store, userId, mutation);
      if ("problem" in pieces) {
        return pieces.problem === "forbidden" ? forbidden(reply, "A GM must undo a move of someone else's piece.")
          : conflict(reply, "A piece has moved since. Undo requires manual resolution.");
      }
      const actorRoots = new Map(mutation.roots.actors.map((root) => [root.actorId, root]));
      for (const actor of actors) {
        const root = actorRoots.get(actor.id)!;
        actor.data = structuredClone(root.before.data);
        actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
      }
      const itemRoots = new Map(mutation.roots.items.map((root) => [root.itemId, root]));
      for (const item of items) {
        const root = itemRoots.get(item.id)!;
        item.data = structuredClone(root.before.data);
        item.updatedAt = nextRevisionTimestamp(item.updatedAt);
      }
      if (combat && mutation.roots.combat) {
        const restored = combatBeforeMutation(mutation.roots.combat, combat);
        restored.updatedAt = nextRevisionTimestamp(combat.updatedAt);
        const index = store.state.combats.findIndex((candidate) => candidate.id === combat!.id);
        store.state.combats[index] = restored;
        combat = restored;
      }
      if (undoZone) undoZone();
      const restoredTokens = pieces.restore();
      const lit = restoreSpentRiders(store, mutation).filter((actor) => !actors.includes(actor));
      const undoneAt = nowIso();
      mutation.status = "undone";
      mutation.undoneAt = undoneAt;
      mutation.undoneByUserId = userId;
      delete mutation.tableEffects;
      mutation.updatedAt = undoneAt;
      restoreHeldDice(store, mutation.campaignId, mutation.preparedPreviewKey);
      appendServerAuditLog(store, userId, { campaignId: mutation.campaignId, action: "dnd.rulesMutationUndone", targetType: "dndRulesMutation", targetId: mutation.id, before: { kind: mutation.kind, status: "applied", preparedPreviewKey: mutation.preparedPreviewKey }, after: { kind: mutation.kind, status: "undone", actorIds: actors.map((actor) => actor.id), itemIds: items.map((item) => item.id), combatId: combat?.id } });
      store.save();
      stageRequestEventsUntilDurableSave(request, () => {
        broadcastItemsUpdated(broadcast, userId, items);
        for (const actor of [...actors, ...lit]) broadcastActorUpdated(broadcast, actor);
        for (const token of restoredTokens) broadcast(createEvent({ campaignId: mutation.campaignId, type: "token.moved", actorUserId: userId, targetId: token.id, payload: token }));
        if (combat) broadcast(createEvent({ campaignId: combat.campaignId, type: "combat.turnChanged", actorUserId: userId, targetId: combat.id, payload: combat }));
      });
      return dndUndoPayloadForUser(store, userId, { undone: true, mutation, actors, items, ...(combat ? { combat } : {}) }, combatPayloadForUser);
    });
  });

  app.post<{
    Params: { campaignId: string; systemId: string; actorId: string };
    Body: { expectedActorUpdatedAt?: unknown; recipientActorId?: unknown; expectedRecipientUpdatedAt?: unknown };
  }>("/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/heroic-inspiration/grant", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (request.params.systemId !== DND_5E_SRD_SYSTEM_ID) return badRequest(reply, "Heroic Inspiration is only available for the D&D 5e SRD system");
    const allowed = requireCampaignPermissionForUser(store, reply, request.headers, userId, request.params.campaignId, "actor.update");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Heroic Inspiration grants require an Idempotency-Key header");
    const actor = findSystemActor(store, request.params.campaignId, request.params.systemId, request.params.actorId);
    if (!actor) return notFound(reply, "System actor not found");
    const actorRevision = requireExpectedRevision(reply, { resourceType: "actor", resourceId: actor.id, currentUpdatedAt: actor.updatedAt, expectedUpdatedAt: request.body?.expectedActorUpdatedAt, current: actorPayloadForUser(store, userId, actor), label: "Actor" });
    if (actorRevision !== true) return actorRevision;

    const recipientActorId = normalizeNonEmptyString(request.body?.recipientActorId);
    if (request.body?.recipientActorId !== undefined && !recipientActorId) return badRequest(reply, "recipientActorId must be a non-empty string");
    if (recipientActorId && actor.data.heroicInspiration !== true) return badRequest(reply, "A transfer recipient is only used when the gaining actor already has Heroic Inspiration");
    if (!recipientActorId && actor.data.heroicInspiration === true) return conflict(reply, "Actor already has Heroic Inspiration; choose an eligible recipient for this grant");
    const recipient = recipientActorId
      ? store.state.actors.find((candidate) => candidate.id === recipientActorId && candidate.campaignId === actor.campaignId && candidate.systemId === DND_5E_SRD_SYSTEM_ID)
      : undefined;
    if (recipientActorId && !recipient) return notFound(reply, "Heroic Inspiration recipient not found");
    if (recipient?.id === actor.id) return badRequest(reply, "Heroic Inspiration recipient must be a different actor");
    if (recipient) {
      const recipientRevision = requireExpectedRevision(reply, { resourceType: "actor", resourceId: recipient.id, currentUpdatedAt: recipient.updatedAt, expectedUpdatedAt: request.body?.expectedRecipientUpdatedAt, current: actorPayloadForUser(store, userId, recipient), label: "Recipient actor" });
      if (recipientRevision !== true) return recipientRevision;
      if (recipient.data.heroicInspiration === true) return conflict(reply, `${recipient.name} already has Heroic Inspiration`);
    }

    const grant = grantDnd5eSrdHeroicInspiration(actor, recipient);
    if (grant.awardedTo === "none") return conflict(reply, "No actor is eligible to receive Heroic Inspiration");
    const before = { actor: actor.data.heroicInspiration === true, ...(recipient ? { recipient: recipient.data.heroicInspiration === true } : {}) };
    const changedAt = nextRevisionTimestamp([actor.updatedAt, recipient?.updatedAt ?? ""].sort().at(-1)!);
    actor.data = grant.actorData;
    actor.updatedAt = changedAt;
    if (recipient && grant.recipientData) {
      recipient.data = grant.recipientData;
      recipient.updatedAt = changedAt;
    }
    const awardedActor = grant.awardedTo === "recipient" ? recipient! : actor;
    appendServerAuditLog(store, userId, { campaignId: actor.campaignId, action: "system.actor.heroicInspiration.grant", targetType: "actor", targetId: awardedActor.id, before, after: { sourceActorId: actor.id, awardedActorId: awardedActor.id, transferred: grant.awardedTo === "recipient" } });
    store.save();
    broadcastActorUpdated(broadcast, actor);
    if (recipient) broadcastActorUpdated(broadcast, recipient);
    return { awardedTo: grant.awardedTo, actor: actorPayloadForUser(store, userId, actor), ...(recipient ? { recipient: actorPayloadForUser(store, userId, recipient) } : {}) };
  });

  app.post<{
    Params: { campaignId: string; systemId: string; actorId: string };
    Body: { originalRollId?: unknown; selectedTermIndex?: unknown; selectedResultIndex?: unknown; expectedActorUpdatedAt?: unknown };
  }>("/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/heroic-inspiration/reroll", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (request.params.systemId !== DND_5E_SRD_SYSTEM_ID) return badRequest(reply, "Heroic Inspiration is only available for the D&D 5e SRD system");
    const canRoll = requireCampaignPermissionForUser(store, reply, request.headers, userId, request.params.campaignId, "dice.roll");
    if (canRoll !== true) return canRoll;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Heroic Inspiration rerolls require an Idempotency-Key header");
    const actor = findSystemActor(store, request.params.campaignId, request.params.systemId, request.params.actorId);
    if (!actor) return notFound(reply, "System actor not found");
    if (!canUpdateActorForUser(store, userId, actor)) return forbidden(reply, "Missing permission: actor.update");
    if (!canReadActorPrivateData(store, userId, actor.campaignId, actor)) return forbidden(reply, "Missing permission: actor.readPrivate");
    const actorRevision = requireExpectedRevision(reply, { resourceType: "actor", resourceId: actor.id, currentUpdatedAt: actor.updatedAt, expectedUpdatedAt: request.body?.expectedActorUpdatedAt, current: actorPayloadForUser(store, userId, actor), label: "Actor" });
    if (actorRevision !== true) return actorRevision;
    if (actor.data.heroicInspiration !== true) return conflict(reply, `${actor.name} has no Heroic Inspiration to spend`);

    const originalRollId = normalizeNonEmptyString(request.body?.originalRollId);
    if (!originalRollId) return badRequest(reply, "originalRollId must be a non-empty string");
    const selectedTermIndex = Number(request.body?.selectedTermIndex);
    const selectedResultIndex = Number(request.body?.selectedResultIndex);
    if (!Number.isInteger(selectedTermIndex) || selectedTermIndex < 0 || !Number.isInteger(selectedResultIndex) || selectedResultIndex < 0) return badRequest(reply, "A selected d20 term and result index are required");
    const originalIndex = store.state.rolls.findIndex((candidate) => candidate.id === originalRollId && candidate.campaignId === actor.campaignId);
    const original = originalIndex >= 0 ? store.state.rolls[originalIndex] : undefined;
    if (!original || original.actorId !== actor.id) return notFound(reply, "Eligible actor roll not found");
    const links = linkedRollMessages(store, original);
    const originalMessage = links[0];
    // A reroll repeats the original result in chat. Never copy an ambiguous
    // or conflicting imported audience onto a fresh message.
    if (inconsistentRollLinks(original, links) || !canReadDiceRoll(store, userId, original, originalMessage)) {
      return notFound(reply, "Eligible actor roll not found");
    }
    if (original.settledHaggle) return conflict(reply, "The shopkeeper has already set this price.");
    if (original.heroicInspiration) return conflict(reply, "This roll is already part of a Heroic Inspiration reroll");
    if (store.state.rolls.slice(originalIndex + 1).some((candidate) => candidate.campaignId === actor.campaignId && candidate.actorId === actor.id)) {
      return conflict(reply, "Heroic Inspiration must be used immediately after the roll, before another action roll");
    }
    const selected = heroicInspirationDieChoices(original).find((choice) => choice.termIndex === selectedTermIndex && choice.resultIndex === selectedResultIndex);
    if (!selected) return badRequest(reply, "Selected die is not an eligible normal, Advantage, or Disadvantage d20 result");

    const fairReplacement = rollFormulaWithFairness("1d20");
    const replacementResult = fairReplacement.rolled.terms[0]?.results?.[0];
    if (replacementResult === undefined) return conflict(reply, "Heroic Inspiration replacement roll did not produce a d20 result");
    const transformed = applyHeroicInspirationReroll(original, { termIndex: selectedTermIndex, resultIndex: selectedResultIndex }, replacementResult);
    const reroll = createTimestamped("roll", {
      campaignId: actor.campaignId,
      userId,
      actorId: actor.id,
      formula: original.formula,
      label: `${original.label ?? actor.name} — Heroic Inspiration reroll`,
      visibility: original.visibility,
      terms: transformed.terms,
      total: transformed.total,
      fairness: fairReplacement.fairness,
      heroicInspiration: { kind: "reroll" as const, actorId: actor.id, originalRollId: original.id, selectedTermIndex, selectedResultIndex, originalResult: transformed.originalResult, replacementResult },
    }) satisfies DiceRoll;
    original.heroicInspiration = { kind: "original", actorId: actor.id, rerollRollId: reroll.id };
    original.updatedAt = nextRevisionTimestamp(original.updatedAt);
    const message = createTimestamped("msg", { campaignId: actor.campaignId, userId, type: "roll" as const, body: `${actor.name} used Heroic Inspiration: ${transformed.originalResult} → ${replacementResult}; new required result ${reroll.formula} = ${reroll.total}`, visibility: reroll.visibility, recipientUserIds: originalMessage?.recipientUserIds ?? [], rollId: reroll.id }) satisfies ChatMessage;
    const actorBefore = structuredClone(actor.data);
    actor.data = spendDnd5eSrdHeroicInspiration(actor);
    actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
    store.state.rolls.push(reroll);
    store.state.chat.push(message);
    const changedRequest = replacePartyRollResult(store, original, reroll, nextRevisionTimestamp);
    appendServerAuditLog(store, userId, { campaignId: actor.campaignId, action: "system.actor.heroicInspiration.reroll", targetType: "actor", targetId: actor.id, before: { actorData: actorBefore, originalRollId: original.id, originalTotal: original.total }, after: { rerollRollId: reroll.id, rerollTotal: reroll.total, selectedTermIndex, selectedResultIndex, originalResult: transformed.originalResult, replacementResult, requiredResult: true } });
    store.save();
    broadcastActorUpdated(broadcast, actor);
    if (changedRequest) broadcast(partyRollChangedEvent(changedRequest));
    broadcast(createEvent({ campaignId: reroll.campaignId, type: "dice.roll.created", actorUserId: userId, targetId: reroll.id, payload: reroll }));
    broadcast(createEvent({ campaignId: message.campaignId, type: "chat.message.created", actorUserId: userId, targetId: message.id, payload: message }));
    return { actor: actorPayloadForUser(store, userId, actor), originalRoll: original, reroll, chat: message, mustUseNewRoll: true };
  });

  app.get<{ Params: { campaignId: string; systemId: string; actorId: string } }>("/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/sheet", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.read");
    if (allowed !== true) return allowed;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const actor = findSystemActor(store, request.params.campaignId, request.params.systemId, request.params.actorId);
    if (!actor) return notFound(reply, "System actor not found");
    if (!canReadActorPrivateData(store, userId, actor.campaignId, actor)) return forbidden(reply, "Missing permission: actor.readPrivate");
    const sheet = systemSheetForStore(store, actor, actorItems(store, actor));
    return "kind" in sheet && sheet.kind === "declarative-v1" ? sheet : { systemId: request.params.systemId, ...sheet, actorUpdatedAt: actor.updatedAt };
  });
}
