import { calculationOverrideContextForActor, systemSheetForStore } from "./actor-runtime.js";
import { UnsupportedSystemCapabilityError, characterTemplatesForSystem, systemSheet } from "./system-catalog.js";
import { actorItems, canReadActorPrivateData, canReadStoredDiceRoll, actorPayloadForUser, itemPayloadForUser } from "./campaign-record-access.js";
import { abilityRollFormula, characterScoreIssue } from "@open-tabletop/api-contracts/character-scores";
import { verifyDiceRollRecord } from "./fair-dice.js";
import { activeCampaignSeat } from "./campaign-seat.js";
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

/** Keep creation metadata limited to the choices the rules engine accepts. */
function characterOriginOptions(body: Dnd5eSrdCharacterOriginOptions) {
  return {
    backgroundId: body.backgroundId,
    speciesId: body.speciesId,
    abilityScoreMethod: body.abilityScoreMethod,
    standardArrayAssignment: body.standardArrayAssignment,
    abilityScores: body.abilityScores,
    scoreRoll: body.scoreRoll,
    abilityScoreIncreases: body.abilityScoreIncreases,
    classSkillProficiencies: body.classSkillProficiencies,
    originLanguageChoices: body.originLanguageChoices,
    classLanguageChoices: body.classLanguageChoices,
    draconicAncestry: body.draconicAncestry,
    giantAncestry: body.giantAncestry,
    skillProficiency: body.skillProficiency,
    originFeat: body.originFeat,
    elfLineage: body.elfLineage,
    elfCantrip: body.elfCantrip,
    gnomeLineage: body.gnomeLineage,
    tieflingLegacy: body.tieflingLegacy,
    speciesSpellcastingAbility: body.speciesSpellcastingAbility,
    classEquipmentPackageId: body.classEquipmentPackageId,
    backgroundEquipmentPackageId: body.backgroundEquipmentPackageId,
    classEquipmentChoices: body.classEquipmentChoices,
    backgroundEquipmentChoices: body.backgroundEquipmentChoices,
    classToolProficiencyChoices: body.classToolProficiencyChoices,
    backgroundToolProficiencyChoice: body.backgroundToolProficiencyChoice,
    weaponMasteryChoices: body.weaponMasteryChoices,
    classCantripChoices: body.classCantripChoices,
    classPreparedSpellChoices: body.classPreparedSpellChoices,
    wizardSpellbookChoices: body.wizardSpellbookChoices,
    backgroundMagicInitiateCantrips: body.backgroundMagicInitiateCantrips,
    backgroundMagicInitiateSpell: body.backgroundMagicInitiateSpell,
    backgroundMagicInitiateAbility: body.backgroundMagicInitiateAbility,
    originFeatMagicInitiateCantrips: body.originFeatMagicInitiateCantrips,
    originFeatMagicInitiateSpell: body.originFeatMagicInitiateSpell,
    originFeatMagicInitiateAbility: body.originFeatMagicInitiateAbility,
    skilledProficiencyChoices: body.skilledProficiencyChoices,
    fightingStyle: body.fightingStyle,
    divineOrder: body.divineOrder,
    primalOrder: body.primalOrder,
    rogueExpertiseChoices: body.rogueExpertiseChoices,
    eldritchInvocation: body.eldritchInvocation,
    pactTomeCantripChoices: body.pactTomeCantripChoices,
    pactTomeRitualChoices: body.pactTomeRitualChoices,
  } satisfies Record<keyof Dnd5eSrdCharacterOriginOptions, unknown>;
}

/** Check ownership and the exact face order, including dropped dice. The
 * SDK also checks the assignment against these groups on later reviews. */
function recordedScoreIssue(
  store: AuthenticatedCampaignRoutes["store"], campaignId: string, userId: string, options: Dnd5eSrdCharacterOriginOptions,
) {
  const issue = characterScoreIssue(options);
  if (issue || !options.scoreRoll) return issue;
  const { rollId, dice } = options.scoreRoll;
  const roll = store.state.rolls.find((entry) => entry.id === rollId && entry.campaignId === campaignId && entry.userId === userId);
  if (!roll || roll.formula !== abilityRollFormula || roll.heroicInspiration ||
      !canReadStoredDiceRoll(store, userId, roll) || !verifyDiceRollRecord(roll).verified ||
      dice.some((group, index) => group.some((face, offset) => roll.terms[index]?.results?.[offset] !== face))) {
    return { field: "scoreRoll", code: "roll_unavailable", message: "These dice could not be verified for your seat. Roll again or choose another score method." };
  }
}

function saveCharacter(
  { store, broadcast }: Pick<AuthenticatedCampaignRoutes, "store" | "broadcast">,
  userId: string,
  actor: Actor,
  items: Item[],
) {
  store.state.actors.push(actor);
  store.state.items.push(...items);
  migrateDnd5eSrdStoredArmorClassIntent(store.state, { actorIds: [actor.id], initiatedByUserId: userId });
  store.save();
  broadcast(createEvent({ campaignId: actor.campaignId, type: "actor.created", targetId: actor.id, payload: actor }));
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
    return dnd5eSrdCharacterOrigins();
  });

  app.post<{ Params: CharacterSystem; Body: Dnd5eSrdCharacterOriginOptions & { templateId?: string } }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/characters/preview",
    async (request, reply) => {
      const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.read");
      if (allowed !== true) return allowed;
      if (request.params.systemId !== DND_5E_SRD_SYSTEM_ID)
        return badRequest(reply, "Guided character preview is only supported for the D&D SRD runtime");
      const template = characterTemplatesForSystem(request.params.systemId).find((item) => item.id === request.body.templateId);
      if (!template) return notFound(reply, "Character template not found");
      const { templateId: _templateId, ...originOptions } = request.body;
      if (originOptions.scoreRoll !== undefined) {
        const userId = requireUser(store, reply, request.headers);
        if (typeof userId !== "string") return userId;
        const issue = recordedScoreIssue(store, request.params.campaignId, userId, originOptions);
        if (issue) return { templateId: template.id, preview: { ok: false, issues: [issue] } };
      }
      return { templateId: template.id, preview: previewDnd5eSrdCharacterOrigins(template, originOptions) };
    },
  );

  app.post<{
    Params: CharacterSystem;
    Body: Dnd5eSrdCharacterOriginOptions & { creationMode?: string; templateId?: string; name?: string; ownerUserId?: string };
  }>("/api/v1/campaigns/:campaignId/systems/:systemId/characters", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "actor.create");
    if (allowed !== true) return allowed;
    const key = opaqueHeaderText(request.headers["idempotency-key"]);
    if (!key) return badRequest(reply, "Character creation requires an Idempotency-Key header");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const template = characterTemplatesForSystem(request.params.systemId).find((item) => item.id === request.body.templateId);
    if (!template) return notFound(reply, "Character template not found");
    const { campaignId, systemId } = request.params;
    const { prefix, id } = creationIdentity("act", campaignId, userId, key, [systemId, request.body]);
    const previous = store.state.actors.find((actor) => actor.campaignId === campaignId && actor.id.startsWith(prefix));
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
    const ownerUserId = campaignActorOwnerUserId(store, campaignId, request.body.ownerUserId, userId);
    if (!ownerUserId.ok) return badRequest(reply, ownerUserId.error);
    const originOptions = characterOriginOptions(request.body);
    const scoreIssue = recordedScoreIssue(store, campaignId, userId, originOptions);
    if (scoreIssue) return reply.code(400).send({ error: "bad_request", message: scoreIssue.message, issues: [scoreIssue] });
    if (originOptions.abilityScores && request.body.creationMode !== DND_5E_SRD_LEVEL_ONE_CREATION_MODE) {
      return badRequest(reply, "Use guided level-one creation for point buy, rolled or manual scores.");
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
        ...dnd5eSrdValidateLevelOneCharacterCreation(template, originOptions).issues,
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
        origins = dnd5eSrdApplyCharacterOrigins(template, originOptions);
      } catch (error) {
        return badRequest(reply, error instanceof Error ? error.message : "Invalid D&D SRD character origin choices");
      }
      characterData = origins.data;
      templateItems = origins.items;
    }
    if (request.body.creationMode === DND_5E_SRD_LEVEL_ONE_CREATION_MODE) {
      characterData.dnd5eCharacterCreation = {
        version: 1,
        mode: DND_5E_SRD_LEVEL_ONE_CREATION_MODE,
        templateId: template.id,
        options: cloneRecord(originOptions),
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
    const { character } = saveCharacter(dependencies, userId, actor, items);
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
