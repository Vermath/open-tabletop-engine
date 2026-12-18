import { validMacroInvitation, type Actor, type DiceMacro, type DiceMacroReview, type DiceRoll } from "@open-tabletop/core";
import { parseDiceMacro, resolveDiceMacro } from "@open-tabletop/dice-engine";
import type { FastifyReply } from "fastify";
import { canCampaign, canReadActorPrivateData, canUpdateActorForUser } from "./campaign-record-access.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import type { StateStore } from "./store.js";

export interface TableDiceRoll {
  campaignId: string;
  expectedUserId?: string;
  formula: string;
  visibility?: DiceRoll["visibility"];
  label?: string;
  clientSeed?: string;
  macro?: DiceMacroReview;
}

type Preparation =
  | { ok: true; label?: string; visibility: DiceRoll["visibility"] }
  | { ok: false; reply: FastifyReply };

/** Recompute from the current records before generating the seed. Only the
 * reviewed numeric expression and public-facing label reach the roll and chat. */
export function prepareTableDiceRoll(store: StateStore, reply: FastifyReply, userId: string, body: TableDiceRoll): Preparation {
  const { campaignId, macro: review, formula } = body;
  const visibility = body.visibility ?? "public";
  const invalid = (message: string): Preparation => ({ ok: false, reply: badRequest(reply, message) });
  const changed = (message: string): Preparation => ({ ok: false, reply: conflict(reply, message) });
  if (typeof formula !== "string") return invalid("Enter a dice formula.");
  if (formula.includes("@")) return invalid("Review the character fields and prompts in Macros before rolling.");
  if (review === undefined) {
    return { ok: true, label: body.label, visibility: /^\/gmroll\s/i.test(formula.trim()) ? "gm_only" : visibility };
  }
  if (!review || !Array.isArray(review.inputs) || visibility === "whisper" || review.visibility !== visibility || body.label !== undefined) {
    return invalid("Review the macro and its audience before rolling.");
  }
  let template: string;
  let label = "Table roll";
  if (review.inviteMessageId !== undefined) {
    if (!body.expectedUserId || !review.macroId) return invalid("Confirm the account and campaign macro before answering.");
    if (!canCampaign(store, userId, campaignId, "chat.read")) return { ok: false, reply: forbidden(reply, "Missing permission: chat.read") };
    const invite = store.state.chat.find((entry) => entry.campaignId === campaignId && entry.id === review.inviteMessageId);
    if (!invite || !validMacroInvitation(invite) || invite.macroInvite?.macroId !== review.macroId ||
      invite.macroInvite.expectedMacroUpdatedAt !== review.expectedMacroUpdatedAt) {
      return { ok: false, reply: notFound(reply, "Macro invitation unavailable.") };
    }
  }
  if (review.macroId !== undefined) {
    if (review.template !== undefined || !review.expectedMacroUpdatedAt) return invalid("Choose one saved macro revision.");
    const macro = store.state.diceMacros.find((item) => item.id === review.macroId && item.campaignId === campaignId);
    if (!macro || (macro.visibility !== "public" && (review.inviteMessageId || !canCampaign(store, userId, campaignId, "campaign.update")))) {
      return { ok: false, reply: notFound(reply, "Dice macro unavailable.") };
    }
    if (macro.updatedAt !== review.expectedMacroUpdatedAt) return changed("The macro changed. Review the new version before rolling.");
    if (macro.visibility !== "public" && visibility !== "gm_only") return invalid("This macro requires a GM roll.");
    template = macro.formula;
    label = macro.name;
  } else {
    if (review.expectedMacroUpdatedAt !== undefined || !review.template) return invalid("Choose a macro or supply a personal formula.");
    template = review.template;
  }

  try {
    const plan = parseDiceMacro(template);
    if (review.inviteMessageId && plan.gmOnly) return invalid("This invitation is no longer public.");
    if (plan.gmOnly && visibility !== "gm_only") return invalid("This macro requires a GM roll.");
    let actor: Actor | undefined;
    if (plan.fields.length) {
      if (!review.actorId || !review.expectedActorUpdatedAt) return invalid("Select a character and review its current sheet.");
      actor = store.state.actors.find((row) => row.id === review.actorId && row.campaignId === campaignId);
      if (!actor || !canCampaign(store, userId, campaignId, "actor.read")
          || !canReadActorPrivateData(store, userId, campaignId, actor) || !canUpdateActorForUser(store, userId, actor)) {
        return { ok: false, reply: notFound(reply, "Choose a character you control.") };
      }
      if (actor.updatedAt !== review.expectedActorUpdatedAt) return changed("The character changed. Review the current values before rolling.");
    } else if (review.actorId !== undefined || review.expectedActorUpdatedAt !== undefined) {
      return invalid("This macro does not use a character.");
    }
    const resolved = resolveDiceMacro(plan, { inputs: review.inputs, d20: review.d20, data: actor?.data });
    if (formula !== resolved.formula) return changed("The dice formula changed. Review the result before rolling.");
    return { ok: true, label, visibility };
  } catch (error) {
    return invalid(error instanceof Error ? error.message : "Check the macro and its inputs.");
  }
}

export function validateMacroTemplate(formula: string, visibility: DiceMacro["visibility"]) {
  const plan = parseDiceMacro(formula);
  if (plan.gmOnly && visibility !== "gm_only") throw new Error("Save a /gmroll formula as a GM-only macro.");
}
