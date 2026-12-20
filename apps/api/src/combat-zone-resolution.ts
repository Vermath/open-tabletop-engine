import type { AreaSpellRulings, AreaSpellTarget, AreaSpellResult, StoredCombatZone, StoredZoneTrigger } from "@open-tabletop/api-contracts";
import type { Actor, Combat, Scene } from "@open-tabletop/core";
import { AreaSpellError, hasEvasion, spellSave } from "./area-spell-actions.js";
import { areaSheets, dependencyRevision } from "./area-spell-context.js";
import { castDice, resolveAreaDamage, validateRulings } from "./area-spell-resolution.js";
import { canReadActorPrivateData, canUpdateActorForUser } from "./campaign-record-access.js";
import { hashStableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";

export function changedArea() {
  return new AreaSpellError("The turn, map or affected sheets changed. Check the latest area and review the saves again.", 409);
}

/** An earlier crossing remains a valid reason to ask the GM for a decision
 * even when the token has left. Recompute against live, authorized sheets.
 * A changed actor, item, turn or roll may never slip into Apply. */
export function resolveContact(
  store: StateStore, userId: string, zone: StoredCombatZone, event: StoredZoneTrigger, rulings: AreaSpellRulings,
  frame: { scene: Scene; combat: Combat; caster?: Actor }, now: string, applying: boolean,
) {
  const { scene, combat, caster } = frame;
  const { campaignId, source } = zone;
  const sheets = areaSheets(store, campaignId);
  const targets: AreaSpellTarget[] = [];
  for (const hit of event.targets) {
    const actor = sheets.actors.get(hit.actorId);
    if (!actor) {
      if (rulings.targets?.find(target => target.actorId === hit.actorId)?.exclude) {
        targets.push({ ...hit, clear: 0, visible: false, saveFormula: "0" });
        continue;
      }
      throw new AreaSpellError("A character left the table. Exclude that character or skip this trigger.");
    }
    const save = spellSave(store, actor, sheets.inventory.get(actor.id) ?? [], zone.ability,
      source.kind === "moonbeam" ? "moonbeam" : undefined);
    targets.push({ ...hit, clear: 0, visible: false, saveFormula: save.formula,
      automaticFailure: !!save.metadata?.automaticFailure, evasion: hasEvasion(actor, zone) });
  }
  const review = { targets, formula: zone.formula, ability: zone.ability, dc: zone.dc, damageType: zone.damageType };
  validateRulings(review, rulings);
  const participants = new Set(targets.map(row => row.actorId));
  if (caster) participants.add(caster.id);
  const revision = dependencyRevision(sheets.actors, sheets.inventory, participants, {
    scene: scene.updatedAt, trigger: event.id, source, review, rulings,
  }, [], combat);
  if (applying && revision !== event.revision) throw changedArea();

  const { roll, used, dice } = castDice({ campaignId, dice: event.dice ?? [] }, userId, applying, true);
  const changed = new Map<string, Actor>();
  const context = { ...sheets, caster, review, combat };
  const outcome = resolveAreaDamage(store, { campaignId, spellName: zone.label }, context, rulings, changed, roll, now, zone.half);
  for (const sheet of changed.values()) {
    if (!canReadActorPrivateData(store, userId, campaignId, sheet) || !canUpdateActorForUser(store, userId, sheet)) {
      throw new AreaSpellError("A linked character requires GM access.", 403);
    }
  }
  const result: AreaSpellResult = { damage: outcome.damage, impacts: outcome.impacts, attempts: [], countered: false };
  if (applying && hashStableJson(result) !== hashStableJson(event.result)) throw changedArea();
  return { result, dice, used, actors: [...changed.values()], combat: outcome.combat, context, revision };
}
