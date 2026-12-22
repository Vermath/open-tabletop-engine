import type { DiceFairnessReport, FairnessOverride } from "@open-tabletop/api-contracts";
import type { AuditLog, DiceReview, StoredDiceReview } from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import type { AuthenticatedCampaignRoutes } from "./campaign-route-types.js";
import { releaseHeldDice } from "./held-dice.js";
import { badRequest, conflict, notFound } from "./route-errors.js";
import { isRecord, opaqueHeaderText } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";

const limit = 100;

function publicReview({ seeds: _seeds, usedKey: _used, olderReviews: _older, reviews, ...review }: StoredDiceReview): DiceReview {
  return { ...review, reviews: reviews.map(({ key: _key, ...row }) => row) };
}

function names(value: unknown): string | undefined {
  return Array.isArray(value) && value.length ? value.filter(row => typeof row === "string").join(", ").slice(0, 300) : undefined;
}

/** One audit entry can record several hand-made results, such as two saves in one action. */
export function auditOverrides(log: AuditLog, nameOf: (id: unknown) => string): FairnessOverride[] {
  const after = isRecord(log.after) ? log.after : {};
  const before = isRecord(log.before) ? log.before : {};
  function row(kind: FairnessOverride["kind"], subject: string, detail?: string): FairnessOverride {
    return { id: log.id + ":" + kind, at: log.createdAt, userId: log.actorUserId, kind, subject, ...(detail && { detail }) };
  }
  switch (log.action) {
    case "actor.dndManualOverride": return [row("sheet", nameOf(log.targetId), names(after.managedRoots ?? before.managedRoots))];
    case "item.dndManualOverride": return [row("item", nameOf(log.targetId), names(after.managedRoots ?? before.managedRoots))];
    case "calculation.override.create": case "calculation.override.clear": {
      const value = isRecord(log.after) && isRecord(log.after.override) ? log.after.override : { ...before, ...after };
      const target = isRecord(value.calculation) ? value.calculation.label : value.label ?? value.targetKey ?? value.kind;
      return [row("calculation", nameOf(value.actorId ?? log.targetId),
        (log.action.endsWith("clear") ? "Cleared" : "Set") + (typeof target === "string" ? " " + target : " a sheet value"))];
    }
    case "system.actor.combatVitalsAdjusted": {
      const change = isRecord(after.adjustment) ? after.adjustment : {};
      return [row("health", nameOf(log.targetId), change.kind === "temporaryHitPoints" ? "Temporary Hit Points" : "Healing")];
    }
    case "system.actor.roll": {
      const action = typeof after.label === "string" ? after.label : undefined;
      const saves = isRecord(after.manualSaves) ? Object.entries(after.manualSaves) : [];
      return [
        ...(saves.length ? [row("save", nameOf(log.targetId),
          [action, ...saves.slice(0, 20).map(([id, outcome]) => nameOf(id) + ": " + String(outcome))].filter(Boolean).join(" · "))] : []),
        ...(typeof after.manualRecharge === "number" ? [row("recharge", nameOf(log.targetId), [action, "d6 entered as " + after.manualRecharge].filter(Boolean).join(" · "))] : []),
      ];
    }
    case "scene.coverOverride.create": case "scene.coverOverride.update": case "scene.coverOverride.delete":
      return [row("cover", "Cover ruling", log.action.endsWith("delete") ? "Removed" : "Set by hand")];
    case "system.actor.areaSpell": {
      const rulings = isRecord(after.rulings) ? after.rulings : {};
      return typeof rulings.note === "string" && rulings.note.trim() ? [row("spell-ruling", nameOf(log.targetId), rulings.note.trim().slice(0, 300))] : [];
    }
    case "dnd.rulesMutationUndone":
      return [row("undo", names((Array.isArray(after.actorIds) ? after.actorIds : []).map(nameOf)) ?? "Action", "Undone")];
    case "combat.actionRejected":
      return [row("rejected", nameOf(after.actorId), typeof after.reason === "string" ? after.reason.slice(0, 300) : "Rejected by a GM")];
    default: return [];
  }
}

export function diceFairnessReport(store: Pick<StateStore, "state">, campaignId: string): DiceFairnessReport {
  const { state } = store;
  const actors = new Map(state.actors.filter(row => row.campaignId === campaignId).map(row => [row.id, row.name]));
  const items = new Map(state.items.filter(row => row.campaignId === campaignId).map(row => [row.id, row.name]));
  const nameOf = (id: unknown) => typeof id === "string" ? actors.get(id) ?? items.get(id) ?? "Removed record" : "Table";
  const newest = (left: { at: string }, right: { at: string }) => right.at.localeCompare(left.at);

  // A first review followed by its action is normal play and stays out.
  const reviews = state.diceReviews
    .filter(row => row.campaignId === campaignId && (row.status !== "used" || row.reviewCount > 1 || row.returned))
    .sort((left, right) => Number(right.status === "held") - Number(left.status === "held") || right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, limit).map(publicReview);
  const rolls = new Map(state.rolls.filter(row => row.campaignId === campaignId).map(row => [row.id, row]));
  const rerolls = [...rolls.values()].flatMap(roll => {
    const link = roll.heroicInspiration;
    if (link?.kind !== "reroll") return [];
    const source = rolls.get(link.originalRollId);
    return [{ id: roll.id, at: roll.createdAt, userId: roll.userId, actorName: nameOf(link.actorId), label: source?.label ?? roll.label ?? roll.formula,
      before: source?.total ?? link.originalResult, after: roll.total }];
  }).sort(newest).slice(0, limit);
  const overrides = state.auditLogs.filter(row => row.campaignId === campaignId)
    .flatMap(row => auditOverrides(row, nameOf)).sort(newest).slice(0, limit);
  const involved = new Set([...reviews.flatMap(row => [row.closedByUserId, ...row.reviews.map(review => review.userId)]),
    ...rerolls.map(row => row.userId), ...overrides.map(row => row.userId)]);
  return { reviews, rerolls, overrides,
    people: Object.fromEntries(state.users.filter(user => involved.has(user.id)).map(user => [user.id, user.displayName])) };
}

export function registerDiceFairnessRoutes(app: FastifyInstance, deps: AuthenticatedCampaignRoutes) {
  const { store, requireUser, requireCampaignPermission } = deps;
  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/dice-fairness", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const { campaignId } = request.params;
    for (const permission of ["combat.manage", "actor.readPrivate"] as const) {
      const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, permission);
      if (allowed !== true) return allowed;
    }
    return diceFairnessReport(store, campaignId);
  });

  app.post<{ Params: { campaignId: string; reviewId: string }; Body: { expectedUpdatedAt?: unknown } }>(
    "/api/v1/campaigns/:campaignId/dice-fairness/:reviewId/release", async (request, reply) => {
      const { campaignId, reviewId } = request.params;
      for (const permission of ["combat.manage", "actor.readPrivate"] as const) {
        const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, permission);
        if (allowed !== true) return allowed;
      }
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Releasing held dice requires an Idempotency-Key header");
      const row = store.state.diceReviews.find(entry => entry.id === reviewId && entry.campaignId === campaignId);
      if (!row) return notFound(reply, "These dice are no longer held.");
      if (row.status !== "held" || row.updatedAt !== request.body?.expectedUpdatedAt) return conflict(reply, "These dice changed. Check the latest reviews.");
      releaseHeldDice(store, row, userId);
      appendServerAuditLog(store, userId, {
        campaignId, action: "dice.reviewReleased", targetType: "actor", targetId: row.actorId, after: { reviewId, purpose: row.purpose, reviewCount: row.reviewCount },
      });
      store.save();
      return publicReview(row);
    });
}
