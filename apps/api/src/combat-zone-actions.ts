import type { CombatZoneCommand, StoredCombatZone } from "@open-tabletop/api-contracts";
import { createTimestamped, sweepMoonbeam, type Actor, type Combat, type Scene, type VisionPoint } from "@open-tabletop/core";
import { parseFormula } from "@open-tabletop/dice-engine";
import { DND_5E_SRD_DAMAGE_TYPE_IDS, resolveDnd5eSrdAction } from "@open-tabletop/system-sdk";
import { AreaSpellError } from "./area-spell-actions.js";
import { enqueueZone } from "./combat-zone-observation.js";
import { roomForZone, zoneMapStamp } from "./combat-zone-state.js";
import type { StateStore } from "./store.js";

export function watchHazard(
  store: StateStore, combat: Combat, scene: Scene, command: Extract<CombatZoneCommand, { action: "arm" }>,
): StoredCombatZone {
  const { annotationId, timing, half } = command;
  const area = scene.annotations.find(row => row.id === annotationId && row.kind === "template");
  if (!area || area.sceneId !== scene.id || !area.radius || !area.points[0] ||
      (area.expiresAt && Date.parse(area.expiresAt) <= Date.now())) {
    throw new AreaSpellError("Choose a current area template.", 409);
  }
  const { templateSaveAbility: ability, templateSaveDc: dc, templateDamageFormula: formula, templateDamageType: damageType } = area;
  if (!ability || !["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"].includes(ability) ||
      !dc || dc < 1 || dc > 40 || !formula || !damageType || !DND_5E_SRD_DAMAGE_TYPE_IDS.some(value => value === damageType)) {
    throw new AreaSpellError("Set a D&D save, DC, damage formula and one damage type on the template first.");
  }
  try {
    if (parseFormula(formula).some(term => term.type === "binding")) throw new Error();
  } catch { throw new AreaSpellError("Set a valid dice formula on the template, such as 3d6."); }
  if (!roomForZone(store, combat)) throw new AreaSpellError("Finish a watched area before starting another.");
  if (store.state.combatZones.some(row =>
    row.combatId === combat.id && row.sceneId === scene.id && row.source.kind === "hazard" &&
    row.source.annotationId === annotationId && row.sourceStamp === area.updatedAt && row.mapStamp === zoneMapStamp(scene))) {
    throw new AreaSpellError("This area is already being watched.", 409);
  }
  return createTimestamped("zone", {
    campaignId: combat.campaignId, sceneId: scene.id, combatId: combat.id, label: area.label?.trim().slice(0, 512) || "Hazard",
    ability, dc, formula, damageType, half, source: { kind: "hazard" as const, annotationId, timing },
    mapStamp: zoneMapStamp(scene), sourceStamp: area.updatedAt, pending: [], seen: [],
  });
}

/** Move the existing spell. Casting it again would spend another slot
 * and reset its duration, as well as creating a second reaction window. */
export function shiftBeam(
  store: StateStore, combat: Combat, scene: Scene, zone: StoredCombatZone, caster: Actor, point: VisionPoint, now: string,
) {
  const turn = combat.combatants[combat.turnIndex];
  if (zone.source.kind !== "moonbeam" || !zone.point || combat.round <= zone.source.castRound ||
      !turn || turn.actorId !== caster.id || turn.defeated) {
    throw new AreaSpellError("Move Moonbeam on a later turn of its caster.");
  }
  if (point.x < 0 || point.y < 0 || point.x > scene.width || point.y > scene.height) throw new AreaSpellError("Aim inside the map.");
  const sweep = sweepMoonbeam(scene, zone.point, point, store.state.tokens);
  if (sweep.blocked || sweep.outOfRange || !sweep.feet) {
    throw new AreaSpellError("Choose another point within 60 feet on a clear path.");
  }
  if (sweep.targets.length > 48 || zone.pending.length >= 24) {
    throw new AreaSpellError("Too many contacts. Clear pending saves or resolve the move manually.");
  }
  const items = store.state.items.filter(row => row.actorId === caster.id && row.campaignId === scene.campaignId);
  const spend = resolveDnd5eSrdAction({
    actor: caster, items, combat, now, options: { commit: true, consumeResources: false, applyEffect: false },
    roll: { id: "area-moonbeam-move", label: "Move Moonbeam", formula: "0", metadata: { action: "Magic", magicAction: true } },
  });
  if (spend.blocked) throw new AreaSpellError(spend.blocked.reason);
  const update = spend.actorUpdates.find(row => row.actorId === caster.id);
  if (spend.action.kind !== "action" || !update || spend.actorUpdates.length !== 1 ||
      spend.itemUpdates.length || spend.resourceConsumption.length || spend.concentrationCleanups?.length) {
    throw new AreaSpellError("Could not charge exactly one Magic action. Review the caster's turn.");
  }
  zone.point = point;
  const contact = enqueueZone(store, zone, { turn: turn.id, round: combat.round }, "beam",
    sweep.targets.map(({ token, cover }) => ({ actorId: token.actorId!, tokenId: token.id, cover })));
  if (contact === "full") throw new AreaSpellError("Resolve outstanding contacts before moving the beam.");
  return { ...caster, data: update.after };
}
