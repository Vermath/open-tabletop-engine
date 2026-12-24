import type { CombatZoneCommand, CombatZoneReceipt, StoredCombatZone } from "@open-tabletop/api-contracts";
import { nowIso, spellZoneRule, type DndRulesMutation } from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import { AreaSpellError } from "./area-spell-actions.js";
import { commitAreaRoots } from "./area-spell-record.js";
import { canReadSceneRecord, canUpdateActorForUser } from "./campaign-record-access.js";
import type { CampaignRouteDependencies, CurrentUserId, MomentRouteDependencies } from "./campaign-route-types.js";
import { shiftBeam, watchHazard } from "./combat-zone-actions.js";
import { changedArea, resolveContact } from "./combat-zone-resolution.js";
import { activeZone, managesZones, observeZones, putZone, saveZoneUndo } from "./combat-zone-state.js";
import { zoneMoment } from "./map-moments.js";
import { dndRulesMutationUndoDescriptor } from "./recent-history.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { opaqueHeaderText } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";
import { dispatchAreaImpact } from "./table-rule-actions.js";
import { suspended } from "./table-rules.js";

interface Dependencies extends CampaignRouteDependencies, MomentRouteDependencies { currentUserId: CurrentUserId }

export function registerCombatZoneRoutes(app: FastifyInstance, runtime: Dependencies) {
  const { store, requireCampaignPermission, currentUserId } = runtime;
  observeZones(app, runtime);
  app.post<{ Params: { campaignId: string }; Body: CombatZoneCommand }>("/api/v1/campaigns/:campaignId/combat-zones", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const { campaignId } = request.params;
    const allowed = requireCampaignPermission(store, reply, request.headers, campaignId, "combat.manage");
    if (allowed !== true) return allowed;
    const userId = currentUserId(store, request.headers)!;
    const input = request.body;
    if (!managesZones(store, campaignId, userId) || input.expectedUserId !== userId) return forbidden(reply, "A GM must review combat areas.");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Combat areas require an Idempotency-Key.");
    if (suspended(store, campaignId)) return conflict(reply, "Resume the table before resolving an area.");
    const now = nowIso();
    const finish = (
      zone: StoredCombatZone, status: CombatZoneReceipt["status"], mutation?: DndRulesMutation,
      detail?: { result?: CombatZoneReceipt["result"]; rulings?: unknown; dice?: unknown },
    ): CombatZoneReceipt => {
      if (status === "disarmed") store.state.combatZones = store.state.combatZones.filter(row => row.id !== zone.id);
      else putZone(store, zone);
      appendServerAuditLog(store, userId, {
        campaignId, action: "system.combatZone." + status, targetType: "combat", targetId: zone.combatId,
        after: { id: zone.id, source: zone.source, sceneId: zone.sceneId, point: zone.point, rulesMutationId: mutation?.id,
          ...("triggerId" in input && { triggerId: input.triggerId }), ...detail },
      });
      store.save();
      return { id: zone.id, status, ...(detail?.result && { result: detail.result }),
        ...(mutation && { undo: dndRulesMutationUndoDescriptor(mutation) }) };
    };
    try {
      const current = input.action !== "arm" ? store.state.combatZones.find(row => row.campaignId === campaignId && row.id === input.id) : undefined;
      const frame = current && activeZone(store, current);
      if (input.action !== "arm" && !frame) return notFound(reply, "This area is no longer watched.");
      const scene = input.action === "arm"
        ? store.state.scenes.find(row => row.campaignId === campaignId && row.id === input.sceneId) : frame?.scene;
      const combat = input.action === "arm"
        ? store.state.combats.find(row => row.campaignId === campaignId && row.active && row.id === input.combatId) : frame?.combat;
      if (!scene || !combat || !canReadSceneRecord(store, userId, scene)) return notFound(reply, "Map or active combat unavailable.");
      if (scene.updatedAt !== input.expectedSceneUpdatedAt || combat.updatedAt !== input.expectedCombatUpdatedAt) throw changedArea();
      if (input.action === "arm") return finish(watchHazard(store, combat, scene, input), "armed");
      if (!frame || !current || current.updatedAt !== input.expectedUpdatedAt) throw changedArea();
      const zone = structuredClone(current);
      zone.updatedAt = nextRevisionTimestamp(zone.updatedAt);
      delete zone.undo;
      if (input.action === "disarm") {
        if (zone.source.kind === "moonbeam" || (zone.spell && spellZoneRule(zone.spell.id)?.concentration)) {
          return badRequest(reply, "End concentration on the caster's sheet to end " + zone.label + ".");
        }
        return finish(zone, "disarmed");
      }
      if (input.action === "share") {
        if (zone.source.kind === "hazard") return badRequest(reply, "Use the area's own visibility settings.");
        zone.source.shared = input.shared;
        return finish(zone, "updated");
      }
      if (input.action === "move") {
        const caster = frame.caster;
        if (zone.source.kind !== "moonbeam") return badRequest(reply, "This area can't be moved from here.");
        if (!caster || caster.updatedAt !== input.expectedActorUpdatedAt) throw changedArea();
        if (!canUpdateActorForUser(store, userId, caster)) return forbidden(reply, "The caster's permission has changed.");
        const moved = shiftBeam(store, combat, scene, zone, caster, input.point, now);
        const mutation = commitAreaRoots(runtime, userId, zone, { actors: new Map([[caster.id, caster]]), combat }, { actors: [moved], used: [] });
        saveZoneUndo(zone, combat, mutation, current);
        return finish(zone, "moved", mutation);
      }

      const event = zone.pending.find(row => row.id === input.triggerId);
      if (!event) throw changedArea();
      if (input.action === "skip") {
        zone.pending = zone.pending.filter(row => row !== event);
        return finish(zone, "skipped");
      }
      const applying = input.action === "apply";
      const rulings = input.action === "review" ? input.rulings : event.rulings;
      if (!rulings || (applying && !event.result)) return conflict(reply, "Review these saves before applying them.");
      let outcome;
      try { outcome = resolveContact(store, userId, zone, event, rulings, frame, now, applying); }
      catch (error) {
        if (error instanceof AreaSpellError) throw error;
        return badRequest(reply, error instanceof Error ? error.message : "Review damage and concentration.");
      }
      const { result, dice, used, revision, context } = outcome;
      if (!applying) {
        Object.assign(event, { result, rulings, revision, dice });
        return finish(zone, "reviewed", undefined, { result, rulings });
      }
      zone.pending = zone.pending.filter(row => row !== event);
      const mutation = commitAreaRoots(runtime, userId, { id: event.id, campaignId }, context, outcome);
      saveZoneUndo(zone, combat, mutation, current);
      runtime.showMoment(zoneMoment(zone, event.targets, result));
      if (zone.source.kind !== "hazard") dispatchAreaImpact(runtime, {
        campaignId, sourceActorId: zone.source.casterId, impacts: result.impacts, itemId: zone.source.itemId,
        rollId: "spell-" + zone.source.itemId + (zone.formula === "0" ? "-effect" : "-damage"), label: zone.label, eventId: mutation?.id ?? event.id,
      });
      return finish(zone, "applied", mutation, { result, rulings, dice: used.map(roll => ({ id: roll.id, label: roll.label, actorId: roll.actorId })) });
    } catch (error) {
      if (!(error instanceof AreaSpellError)) throw error;
      if (error.status === 403) return forbidden(reply, error.message);
      if (error.status === 409) return conflict(reply, error.message);
      return badRequest(reply, error.message);
    }
  });
}
