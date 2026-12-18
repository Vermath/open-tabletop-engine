import { canCampaign, canReadDiceRoll } from "./campaign-record-access.js";
import { isRecord, normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import { badRequest, forbidden, notFound } from "./route-errors.js";
import { type ListPaginationQuery, normalizeListPagination, paginateList } from "./list-pagination.js";
import { saveCampaignRecord } from "./campaign-record-write.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { createEvent, createTimestamped, type ChatMessage, type DiceMacro } from "@open-tabletop/core";
import { prepareTableDiceRoll, validateMacroTemplate, type TableDiceRoll } from "./dice-macro-roll.js";
import type { FastifyInstance } from "fastify";
import { rollFormulaWithFairness, verifyDiceRollRecord as verifyFairDiceRollRecord } from "./fair-dice.js";
import type { CampaignRouteDependencies, CurrentUserId, RequireUser } from "./campaign-route-types.js";

interface DiceRoutes extends CampaignRouteDependencies {
  requireUser: RequireUser;
  currentUserId: CurrentUserId;
}

export function registerDiceRoutes(app: FastifyInstance, dependencies: DiceRoutes) {
  const { store, broadcast, requireCampaignPermission, requireUser, currentUserId } = dependencies;

  app.post<{ Body: TableDiceRoll }>("/api/v1/dice/roll", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.body.campaignId, "dice.roll");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Dice rolls require an Idempotency-Key header");
    const userId = currentUserId(store, request.headers)!;
    if (request.body.expectedUserId !== undefined && request.body.expectedUserId !== userId) return forbidden(reply, "The signed-in player changed. Reopen the table to roll.");
    const reviewed = prepareTableDiceRoll(store, reply, userId, request.body);
    if (!reviewed.ok) return reviewed.reply;
    let fairRoll: ReturnType<typeof rollFormulaWithFairness>;
    try {
      fairRoll = rollFormulaWithFairness(request.body.formula, { clientSeed: request.body.clientSeed });
    } catch (error) {
      return badRequest(reply, error instanceof Error ? error.message : "Invalid dice formula");
    }
    const { rolled, fairness } = fairRoll;
    const roll = createTimestamped("roll", { campaignId: request.body.campaignId, userId, formula: request.body.formula, label: reviewed.label, visibility: reviewed.visibility, terms: rolled.terms, total: rolled.total, fairness });
    store.state.rolls.push(roll);
    const message = createTimestamped("msg", { campaignId: request.body.campaignId, userId, type: "roll" as const, body: `${roll.label ? `${roll.label}: ` : ""}${roll.formula} = ${roll.total}`, visibility: roll.visibility, recipientUserIds: [], rollId: roll.id });
    store.state.chat.push(message);
    store.save();
    broadcast(createEvent({ campaignId: roll.campaignId, type: "dice.roll.created", actorUserId: userId, targetId: roll.id, payload: roll }));
    broadcast(createEvent({ campaignId: roll.campaignId, type: "chat.message.created", actorUserId: userId, targetId: message.id, payload: message }));
    return roll;
  });

  app.get<{ Params: { campaignId: string; rollId: string } }>("/api/v1/campaigns/:campaignId/rolls/:rollId/verify", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "chat.read");
    if (allowed !== true) return allowed;
    const roll = store.state.rolls.find((item) => item.id === request.params.rollId && item.campaignId === request.params.campaignId);
    if (!roll) return notFound(reply, "Dice roll not found");
    const linkedMessage = store.state.chat.find((message) => message.rollId === roll.id && message.campaignId === roll.campaignId);
    if (!canReadDiceRoll(store, userId, roll, linkedMessage)) return notFound(reply, "Dice roll not found");
    const sourceRollId = roll.heroicInspiration?.kind === "reroll" ? roll.heroicInspiration.originalRollId : undefined;
    const sourceRoll = sourceRollId
      ? store.state.rolls.find((candidate) => candidate.id === sourceRollId && candidate.campaignId === roll.campaignId)
      : undefined;
    const visibleSource = sourceRoll && canReadDiceRoll(store, userId, sourceRoll, store.state.chat.find((message) => message.rollId === sourceRoll.id && message.campaignId === sourceRoll.campaignId)) ? sourceRoll : undefined;
    return verifyFairDiceRollRecord(roll, visibleSource);
  });

  app.get<{ Params: { campaignId: string }; Querystring: ListPaginationQuery }>("/api/v1/campaigns/:campaignId/rolls", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "chat.read");
    if (allowed !== true) return allowed;
    const pagination = normalizeListPagination(request.query);
    if ("error" in pagination) return badRequest(reply, pagination.error);
    const linkedMessagesByRollId = new Map<string, ChatMessage>();
    for (const message of store.state.chat) {
      if (message.campaignId !== request.params.campaignId || !message.rollId || linkedMessagesByRollId.has(message.rollId)) continue;
      linkedMessagesByRollId.set(message.rollId, message);
    }
    const rolls = store.state.rolls.filter((roll) => {
      if (roll.campaignId !== request.params.campaignId) return false;
      const linkedMessage = linkedMessagesByRollId.get(roll.id);
      return canReadDiceRoll(store, userId, roll, linkedMessage);
    });
    return pagination.requested ? paginateList(rolls, pagination) : rolls;
  });
}

export function registerDiceMacroRoutes(app: FastifyInstance, dependencies: DiceRoutes) {
  const { store, requireCampaignPermission, requireUser, currentUserId } = dependencies;

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/dice-macros", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "dice.roll");
    if (allowed !== true) return allowed;
    const canManage = canCampaign(store, userId, request.params.campaignId, "campaign.update");
    return store.state.diceMacros.filter((macro) => macro.campaignId === request.params.campaignId && (macro.visibility === "public" || canManage));
  });

  app.post<{ Params: { campaignId: string }; Body: Partial<DiceMacro> }>("/api/v1/campaigns/:campaignId/dice-macros", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Dice macro creation requires an Idempotency-Key header");
    const userId = currentUserId(store, request.headers)!;
    const normalized = normalizeDiceMacro(request.body);
    if (!normalized.ok) return badRequest(reply, normalized.error);
    const macro = createTimestamped("mac", { campaignId: request.params.campaignId, createdBy: userId, ...normalized.value }) satisfies DiceMacro;
    store.state.diceMacros.push(macro);
    saveCampaignRecord(dependencies, userId, macro, {
      action: "diceMacro.create", targetType: "dice_macro", event: "dice.macro.created",
      after: diceMacroAuditSummary(macro)
    });
    return macro;
  });

  app.patch<{ Params: { macroId: string }; Body: Partial<DiceMacro> }>("/api/v1/dice-macros/:macroId", async (request, reply) => {
    const macro = store.state.diceMacros.find((item) => item.id === request.params.macroId);
    if (!macro) return notFound(reply, "Dice macro not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, macro.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const normalized = normalizeDiceMacro(request.body, macro);
    if (!normalized.ok) return badRequest(reply, normalized.error);
    const before = diceMacroAuditSummary(macro);
    const previousVisibility = macro.visibility;
    Object.assign(macro, normalized.value, { updatedAt: nextRevisionTimestamp(macro.updatedAt) });
    saveCampaignRecord(dependencies, userId, macro, {
      action: "diceMacro.update", targetType: "dice_macro", event: "dice.macro.updated",
      before, after: diceMacroAuditSummary(macro), payload: { ...macro, previousVisibility }
    });
    return macro;
  });

  app.delete<{ Params: { macroId: string } }>("/api/v1/dice-macros/:macroId", async (request, reply) => {
    const macro = store.state.diceMacros.find((item) => item.id === request.params.macroId);
    if (!macro) return notFound(reply, "Dice macro not found");
    const allowed = requireCampaignPermission(store, reply, request.headers, macro.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    store.state.diceMacros = store.state.diceMacros.filter((item) => item.id !== macro.id);
    saveCampaignRecord(dependencies, userId, macro, {
      action: "diceMacro.delete", targetType: "dice_macro", event: "dice.macro.deleted",
      before: diceMacroAuditSummary(macro), after: { deleted: true }
    });
    return macro;
  });
}

type MacroDefinition = Pick<DiceMacro, "name" | "formula" | "visibility">;

function normalizeDiceMacro(input: unknown, current?: DiceMacro): { ok: true; value: MacroDefinition } | { ok: false; error: string } {
  if (!isRecord(input)) return { ok: false, error: "Dice macro body must be a JSON object" };
  const checkTemplate = !current || "formula" in input || "visibility" in input;
  if (!checkTemplate && !("name" in input)) return { ok: false, error: "Dice macro update must include at least one field" };
  const name = current && !("name" in input) ? current.name : normalizeNonEmptyString(input.name);
  if (name === undefined) return { ok: false, error: "Dice macro name is required" };
  const formula = current && !("formula" in input) ? current.formula : normalizeNonEmptyString(input.formula);
  if (formula === undefined) return { ok: false, error: "Dice macro formula is required" };
  const visibility = !current ? (input.visibility === "gm_only" ? "gm_only" : "public")
    : "visibility" in input ? input.visibility : current.visibility;
  if (visibility !== "public" && visibility !== "gm_only") {
    return { ok: false, error: "Dice macro visibility must be public or gm_only" };
  }
  if (checkTemplate) {
    try {
      validateMacroTemplate(formula, visibility);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "Invalid dice macro formula" };
    }
  }
  return { ok: true, value: { name, formula, visibility } };
}

function diceMacroAuditSummary(macro: DiceMacro): Record<string, unknown> {
  return { id: macro.id, campaignId: macro.campaignId, createdBy: macro.createdBy, name: macro.name, formula: macro.formula, visibility: macro.visibility };
}
