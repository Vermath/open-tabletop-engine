import { calculationOverrideContextForActor, systemSheetForStore } from "./actor-runtime.js";
import { UnsupportedSystemCapabilityError, characterTemplatesForSystem, systemSheet } from "./system-catalog.js";
import { actorItems, canCampaign, canReadActorPrivateData, actorPayloadForUser, itemPayloadForUser } from "./campaign-record-access.js";
import { characterOriginOptions, recordedScoreIssue } from "./character-choices.js";
import { campaignCharacterOptions, usesCampaignOptions } from "./campaign-character-options.js";
import { reviewableCharacterPlan, characterPlanEvent, changedPlanMessage } from "./character-plan-routes.js";
import { activeCampaignSeat } from "./campaign-seat.js";
import type { PlayerCharacterCreation } from "@open-tabletop/api-contracts";
import { applyPlayerCharacter, preparePlayerCharacter } from "./player-character-creation.js";
import { stageRequestEventsUntilDurableSave } from "./request-durability.js";
import { creationIdentity } from "./creation-identity.js";
import { opaqueHeaderText } from "./route-input.js";
import { cloneRecord } from "./stable-json.js";
import { badRequest, forbidden, notFound, conflict } from "./route-errors.js";
import { createTemplateItems, exportCharacter, prepareCharacterImport } from "./character-portability.js";
import { supportsCharacterFiles, createEvent, createTimestamped, type Actor, type Item } from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID,
  dnd5eSrdApplyCharacterOrigins,
  dnd5eSrdCharacterOrigins,
  dndOriginsWithCampaign,
  type CharacterImportInput,
  DND_5E_SRD_LEVEL_ONE_CREATION_MODE,
  dnd5eSrdValidateLevelOneCharacterCreation,
  previewDnd5eSrdCharacterOrigins,
  type Dnd5eSrdCharacterOriginOptions,
} from "@open-tabletop/system-sdk";
import type { FastifyInstance } from "fastify";
import { findRegisteredSystem } from "./registries.js";
import { migrateDnd5eSrdStoredArmorClassIntent } from "./dnd-armor-class-intent.js";
import { findSystemActor, campaignActorOwnerUserId } from "./system-actor-access.js";
import type { AuthenticatedCampaignRoutes } from "./campaign-route-types.js";

type CharacterSystem = { campaignId: string; systemId: string };

function saveCharacter(
  { store, broadcast }: Pick<AuthenticatedCampaignRoutes, "store" | "broadcast">,
  userId: string,
  actor: Actor,
  items: Item[],
  publish: (emit: () => void) => void = emit => emit(),
) {
  store.state.actors.push(actor);
  store.state.items.push(...items);
  migrateDnd5eSrdStoredArmorClassIntent(store.state, { actorIds: [actor.id], initiatedByUserId: userId });
  store.save();
  publish(() => broadcast(createEvent({ campaignId: actor.campaignId, type: "actor.created", targetId: actor.id, payload: actor })));
  return characterForCreator(store, userId, actor, items);
}

function characterForCreator(store: AuthenticatedCampaignRoutes["store"], userId: string, actor: Actor, items: Item[]) {
  const privateDataVisible = canReadActorPrivateData(store, userId, actor.campaignId, actor);

  return {
    privateDataVisible,
    character: {
      actor: actorPayloadForUser(store, userId, actor),
      items: items.map((item) => itemPayloadForUser(store, userId, item)),
      ...(privateDataVisible ? { sheet: systemSheetForStore(store, actor, items) } : {}),
    },
  };
}

export function registerCharacterRoutes(app: FastifyInstance, dependencies: AuthenticatedCampaignRoutes) {
  const { store, requireCampaignPermission, requireUser } = dependencies;
  app.get<{ Params: CharacterSystem }>("/api/v1/campaigns/:campaignId/systems/:systemId/character-templates", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.read");
    if (allowed !== true) return allowed;
    const system = findRegisteredSystem(store.state, request.params.systemId);
    if (!system) return notFound(reply, "System not found");
    return characterTemplatesForSystem(system.id);
  });

  app.get<{ Params: CharacterSystem }>("/api/v1/campaigns/:campaignId/systems/:systemId/character-origins", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.read");
    if (allowed !== true) return allowed;
    const system = findRegisteredSystem(store.state, request.params.systemId);
    if (!system) return notFound(reply, "System not found");
    if (system.id !== DND_5E_SRD_SYSTEM_ID) throw new UnsupportedSystemCapabilityError(system.id, "character-origins");
    const { campaignId } = request.params;
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    // Watchers can't make or plan a character, so the GM's own content stays off their list.
    const chooses = canCampaign(store, userId, campaignId, "actor.create") || canCampaign(store, userId, campaignId, "actor.updateOwned");
    const campaign = chooses ? campaignCharacterOptions(store, campaignId) : undefined;
    return campaign ? { ...dndOriginsWithCampaign(campaign), campaignTemplates: campaign.templates, campaignGuides: campaign.guides } : dnd5eSrdCharacterOrigins();
  });

  app.post<{ Params: CharacterSystem; Body: Dnd5eSrdCharacterOriginOptions & { templateId?: string; sourcePlanId?: string } }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/characters/preview",
    async (request, reply) => {
      const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.read");
      if (allowed !== true) return allowed;
      if (request.params.systemId !== DND_5E_SRD_SYSTEM_ID)
        return badRequest(reply, "Guided character preview is only supported for the D&D SRD runtime");
      const campaign = campaignCharacterOptions(store, request.params.campaignId);
      const template = [...characterTemplatesForSystem(request.params.systemId), ...campaign?.templates ?? []].find((item) => item.id === request.body.templateId);
      if (!template) return notFound(reply, "Character template not found");
      const { templateId: _templateId, sourcePlanId, ...originOptions } = request.body;
      if (originOptions.scoreRoll !== undefined || sourcePlanId !== undefined) {
        const userId = requireUser(store, reply, request.headers);
        if (typeof userId !== "string") return userId;
        const plan = sourcePlanId !== undefined ? reviewableCharacterPlan(store, request.params.campaignId, userId, sourcePlanId) : undefined;
        if (sourcePlanId !== undefined && !plan) return conflict(reply, changedPlanMessage);
        const issue = recordedScoreIssue(store, request.params.campaignId, userId, originOptions, plan);
        if (issue) return { templateId: template.id, preview: { ok: false, issues: [issue] } };
      }
      return { templateId: template.id, preview: previewDnd5eSrdCharacterOrigins(template, originOptions, campaign) };
    },
  );

  app.post<{
    Params: CharacterSystem;
    Body: Dnd5eSrdCharacterOriginOptions & { creationMode?: string; templateId?: string; name?: string; ownerUserId?: string; sourcePlanId?: string; playerCreation?: PlayerCharacterCreation };
  }>("/api/v1/campaigns/:campaignId/systems/:systemId/characters", async (request, reply) => {
    const selfService = request.body?.playerCreation !== undefined;
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, selfService ? "actor.updateOwned" : "actor.create");
    if (allowed !== true) return allowed;
    const key = opaqueHeaderText(request.headers["idempotency-key"]);
    if (!key) return badRequest(reply, "Character creation requires an Idempotency-Key header");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const { campaignId, systemId } = request.params;
    const { prefix, id } = creationIdentity("act", campaignId, userId, key, [systemId, request.body]);
    const previous = store.state.actors.find((actor) => actor.campaignId === campaignId && actor.id.startsWith(prefix));
    if (selfService && previous && (previous.ownerUserId !== userId || previous.id !== id)) {
      return conflict(reply, "That request key belongs to a different character.");
    }
    const direct = selfService && !previous ? preparePlayerCharacter(store, campaignId, systemId, userId, request.body) : undefined;
    if (direct && "error" in direct) {
      return reply.code(direct.error === "conflict" ? 409 : direct.error === "forbidden" ? 403 : 400).send(direct);
    }
    const campaign = request.params.systemId === DND_5E_SRD_SYSTEM_ID ? campaignCharacterOptions(store, request.params.campaignId) : undefined;
    const template = [...characterTemplatesForSystem(request.params.systemId), ...campaign?.templates ?? []].find((item) => item.id === request.body.templateId);
    if (!template) return notFound(reply, "Character template not found");
    if (direct && (template.actorType !== "character" || template.systemId !== systemId)) return badRequest(reply, "Choose a player character class.");
    if (previous) {
      const readable = requireCampaignPermission(store, reply, request.headers, campaignId, "actor.read");
      if (readable !== true) return readable;
      if (previous.id !== id || previous.systemId !== systemId) return conflict(reply, "That request key belongs to a different character.");
      const { character } = characterForCreator(store, userId, previous, actorItems(store, previous));
      return reply.header("Idempotency-Replayed", "true").send({ template, ...character });
    }
    if (request.headers["x-otte-replay-only"] === "1") {
      return conflict(reply, "No matching character is available. Check your party before creating another.");
    }
    const { sourcePlanId } = request.body;
    const plan = sourcePlanId !== undefined ? reviewableCharacterPlan(store, campaignId, userId, sourcePlanId) : undefined;
    if (sourcePlanId !== undefined && (!plan || request.body.ownerUserId !== plan.userId ||
        request.body.creationMode !== DND_5E_SRD_LEVEL_ONE_CREATION_MODE || systemId !== DND_5E_SRD_SYSTEM_ID)) {
      return conflict(reply, changedPlanMessage);
    }
    const ownerUserId = campaignActorOwnerUserId(store, campaignId, request.body.ownerUserId, userId);
    if (!ownerUserId.ok) return badRequest(reply, ownerUserId.error);
    const originOptions = characterOriginOptions(request.body);
    const scoreIssue = recordedScoreIssue(store, campaignId, userId, originOptions, plan);
    if (scoreIssue) return reply.code(400).send({ error: "bad_request", message: scoreIssue.message, issues: [scoreIssue] });
    if (originOptions.abilityScores && request.body.creationMode !== DND_5E_SRD_LEVEL_ONE_CREATION_MODE) {
      return badRequest(reply, "Use guided level-one creation for point buy, rolled or manual scores.");
    }
    if (usesCampaignOptions(template.id, originOptions) && request.body.creationMode !== DND_5E_SRD_LEVEL_ONE_CREATION_MODE) {
      return badRequest(reply, "Use guided level-one creation for campaign classes, species, backgrounds and spells.");
    }
    if (request.body.creationMode && request.body.creationMode !== DND_5E_SRD_LEVEL_ONE_CREATION_MODE) {
      return badRequest(reply, "Unsupported character creation mode");
    }
    if (request.body.creationMode === DND_5E_SRD_LEVEL_ONE_CREATION_MODE) {
      if (request.params.systemId !== DND_5E_SRD_SYSTEM_ID)
        return badRequest(reply, "Guided level-one creation is only supported for the D&D SRD runtime");
      if (!ownerUserId.value || !activeCampaignSeat(store.state, campaignId, ownerUserId.value))
        return badRequest(reply, "Choose an active campaign member to play this character.");
      const issues = [
        ...(!request.body.name?.trim() ? [{ field: "name", code: "required", message: "Enter a character name" }] : []),
        ...dnd5eSrdValidateLevelOneCharacterCreation(template, originOptions, campaign).issues,
      ];
      if (issues.length > 0) {
        return reply
          .code(400)
          .send({
            error: "bad_request",
            message: `Complete the guided level-one character: ${issues.map((issue) => issue.message).join("; ")}`,
            issues,
          });
      }
    }
    let characterData = cloneRecord(template.data);
    let templateItems = template.items;
    let origins: ReturnType<typeof dnd5eSrdApplyCharacterOrigins> | undefined;
    if (request.params.systemId === DND_5E_SRD_SYSTEM_ID && Object.values(originOptions).some((value) => value !== undefined)) {
      try {
        origins = dnd5eSrdApplyCharacterOrigins(template, originOptions, campaign);
      } catch (error) {
        return badRequest(reply, error instanceof Error ? error.message : "Invalid D&D SRD character origin choices");
      }
      characterData = origins.data;
      templateItems = origins.items;
    }
    if (request.body.creationMode === DND_5E_SRD_LEVEL_ONE_CREATION_MODE && !usesCampaignOptions(template.id, originOptions)) {
      characterData.dnd5eCharacterCreation = {
        version: 1,
        mode: DND_5E_SRD_LEVEL_ONE_CREATION_MODE,
        templateId: template.id,
        options: cloneRecord({ ...originOptions }),
      };
    }
    const actor = createTimestamped("act", {
      id, campaignId,
      systemId: template.systemId,
      ownerUserId: ownerUserId.value,
      type: template.actorType,
      name: request.body.name?.trim() || template.name,
      data: cloneRecord(characterData),
      permissions: {},
    }) satisfies Actor;
    const items = createTemplateItems(request.params.campaignId, actor, { ...template, items: templateItems });
    items.push(...(origins?.granted ?? []).map((item) => createTimestamped("itm", {
      campaignId, systemId: template.systemId, actorId: actor.id, type: item.type, name: item.name, data: cloneRecord(item.data),
    }) satisfies Item));
    if (plan) store.state.characterPlans.splice(store.state.characterPlans.indexOf(plan), 1);
    const notifyPosition = direct && applyPlayerCharacter(dependencies, userId, actor, direct);
    const { character } = saveCharacter(dependencies, userId, actor, items,
      emit => stageRequestEventsUntilDurableSave(request, () => { emit(); notifyPosition?.(); if (plan) dependencies.broadcast(characterPlanEvent(plan)); }));
    return { template, origins, ...character };
  });
}

export function registerCharacterImportRoutes(app: FastifyInstance, dependencies: AuthenticatedCampaignRoutes) {
  const { store, requireCampaignPermission, requireUser } = dependencies;
  app.post<{ Params: CharacterSystem; Body: CharacterImportInput }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/characters/import/preview",
    async (request, reply) => {
      const { campaignId, systemId } = request.params;
      const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "actor.read");
      if (allowed !== true) return allowed;
      if (!findRegisteredSystem(store.state, systemId)) return notFound(reply, "System not found");
      if (!supportsCharacterFiles(systemId)) throw new UnsupportedSystemCapabilityError(systemId, "character-import");
      const result = prepareCharacterImport(campaignId, systemId, "preview", request.body, true);
      if ("error" in result) return badRequest(reply, result.error);
      reply.header("Cache-Control", "private, no-store");
      return result.preview;
    },
  );

  app.get<{ Params: { campaignId: string; systemId: string; actorId: string } }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/character-export",
    async (request, reply) => {
      const { campaignId, systemId, actorId } = request.params;
      const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "actor.read");
      if (allowed !== true) return allowed;
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      const actor = findSystemActor(store, campaignId, systemId, actorId);
      if (!actor) return notFound(reply, "System actor not found");
      if (!canReadActorPrivateData(store, userId, campaignId, actor)) return forbidden(reply, "Missing permission: actor.readPrivate");
      if (actor.type !== "character") return badRequest(reply, "Choose a player character to export.");
      if (!supportsCharacterFiles(systemId)) throw new UnsupportedSystemCapabilityError(systemId, "character-import");
      const items = actorItems(store, actor).filter((item) => item.systemId === systemId);
      const sheet = systemSheet(actor, items, calculationOverrideContextForActor(store, actor, items));
      reply.header("Cache-Control", "private, no-store");
      try {
        return exportCharacter(actor, items, sheet.data);
      } catch (error) {
        return badRequest(reply, error instanceof Error ? error.message : "Unable to prepare the character file.");
      }
    },
  );

  app.post<{ Params: CharacterSystem; Body: CharacterImportInput & { ownerUserId?: string; reviewHash?: string } }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/characters/import",
    async (request, reply) => {
      const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.create");
      if (allowed !== true) return allowed;
      if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Character imports require an Idempotency-Key header");
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      const system = findRegisteredSystem(store.state, request.params.systemId);
      if (!system) return notFound(reply, "System not found");
      const ownerUserId = campaignActorOwnerUserId(store, request.params.campaignId, request.body?.ownerUserId, userId);
      if (!ownerUserId.ok) return badRequest(reply, ownerUserId.error);
      const reviewed = request.body?.reviewHash !== undefined;
      const prepared = prepareCharacterImport(request.params.campaignId, system.id, ownerUserId.value, request.body ?? {}, reviewed);
      if ("error" in prepared) return badRequest(reply, prepared.error);
      if (reviewed && prepared.preview?.reviewHash !== request.body.reviewHash)
        return conflict(reply, "The character or rules changed. Review the import again.");
      const { actor, items, imported } = prepared;
      const { character, privateDataVisible } = saveCharacter(dependencies, userId, actor, items);
      return { import: privateDataVisible ? imported : { ...imported, data: {}, items: [] }, ...character };
    },
  );
}
