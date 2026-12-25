import type { AreaSpellAim, AreaSpellReview, AreaSpellSlot } from "@open-tabletop/api-contracts";
import type { QuickRoll } from "@open-tabletop/system-sdk";
import {
  areaSpellComponents, areaSpellMap, areaSpellProfile, checkFire, measureTokenRange, spellMapProblem, spellPatternProblem,
  type Actor, type CampaignMember, type Combat, type Item, type Scene, type StoredAreaSpell, type Token,
} from "@open-tabletop/core";
import { DND_5E_SRD_EVOKER_POTENT_CANTRIP_ROLL_ID, DND_5E_SRD_EVOKER_SCULPT_SPELLS_ROLL_ID, dnd5eSrdEmpoweredEvocationBonusForSpell } from "@open-tabletop/system-sdk";
import { spellCompendiumId } from "./actor-spells.js";
import { areaSpellSeat, mayProposeSpell, ownsSpell, spellReactionSeat, type InvitedSeat, type SpellVisibility } from "./area-spell-access.js";
import { AreaSpellError, fallen, hasEvasion, spellAction, spellSave, validateSpellSheet } from "./area-spell-actions.js";
import { directedSpellTargets, singleSpellSaveTarget, type ShieldReaction } from "./area-spell-targets.js";
import type { CreatureSight } from "./creature-sight.js";
import { concentrationOn, roomForZone } from "./combat-zone-state.js";
import { canMoveToken } from "./scene-sight.js";
import { placeSpell } from "./spell-tokens.js";
import { canReadSceneRecord } from "./campaign-record-access.js";
import type { Footprint } from "./map-moments.js";
import { dndCharacterIsApproved } from "./dnd-character-review.js";
import { isRecord } from "./route-input.js";
import { hashStableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";

export const changedSpell = () => new AreaSpellError("This spell, map, seat or sheet has changed. Cancel the pending spell and aim again.", 409);

interface Reactor {
  action: ReturnType<typeof spellAction>;
  slots: AreaSpellSlot[];
  participant?: InvitedSeat;
}

function counterspell(
  store: StateStore, scene: Scene, caster: Actor, casterToken: Token, actor: Actor, token: Token, items: Item[],
  visible: SpellVisibility, sight: CreatureSight, now: string, combat?: Combat,
): Reactor | undefined {
  const spells = items.filter(item => item.type === "spell" && item.data.action === "reaction" && item.data.level === 3 && item.data.prepared !== false &&
    item.data.interruptsSpell === true && item.data.concentration !== true && spellCompendiumId(item) === "counterspell");
  if (!spells.length || fallen(actor) || actor.id === caster.id ||
      (measureTokenRange(scene, token, casterToken).direct ?? Infinity) > 60 + 1e-7) return;
  if (combat && !combat.combatants.some(row => row.actorId === actor.id && !row.defeated)) return;
  const center = { x: token.x + token.width / 2, y: token.y + token.height / 2 };
  const line = checkFire(scene, center, [casterToken]).lines.get(casterToken.id);
  if (!line?.rays.some(ray => !ray.sight && !ray.physical) || !sight(scene, token, casterToken).visible) return;

  const seat = spellReactionSeat(store, scene, actor, token, items, visible, casterToken);
  if (!seat) return;
  const { participant } = seat;
  try { validateSpellSheet(actor, items); }
  catch (error) { if (error instanceof AreaSpellError) return; throw error; }
  // A multiclass caster can have separate entries with different DCs.
  let best: Reactor | undefined;
  for (const counter of spells) {
    try {
      const action = spellAction(store, actor, items, counter, combat);
      if (best && best.action.dc >= action.dc) continue;
      const slots = action.availableSlots(now);
      if (slots.length) best = { action, slots, participant };
    } catch (error) {
      if (!(error instanceof AreaSpellError)) throw error;
    }
  }
  return best;
}

export function dependencyRevision(
  actors: Map<string, Actor>, inventory: Map<string, Item[]>, participants: Set<string>,
  review: unknown, options: InvitedSeat[], combat?: Combat,
) {
  // Include off-map recipients of a concentrating target's effects in the
  // guard, even though those characters will never make an area save.
  for (const actorId of [...participants]) {
    const rules = actors.get(actorId)?.data.rulesEngine;
    const concentration = isRecord(rules) ? rules.concentration : undefined;
    if (isRecord(concentration) && Array.isArray(concentration.targetActorIds)) {
      for (const id of concentration.targetActorIds) if (typeof id === "string") participants.add(id);
    }
  }
  const sheets = [...participants].sort().map(id => [
    id, actors.get(id)?.updatedAt, actors.get(id)?.ownerUserId,
    (inventory.get(id) ?? []).map(item => [item.id, item.updatedAt]).sort(),
  ]);
  return hashStableJson({ sheets, combat: combat && [combat.id, combat.updatedAt], review, options });
}

export function areaSheets({ state }: StateStore, campaignId: string) {
  const actors = new Map(state.actors.filter(row => row.campaignId === campaignId && row.systemId === "dnd-5e-srd").map(row => [row.id, row]));
  const inventory = new Map<string, Item[]>();
  for (const item of state.items) {
    if (item.campaignId !== campaignId || !item.actorId || !actors.has(item.actorId)) continue;
    const items = inventory.get(item.actorId) ?? [];
    items.push(item);
    inventory.set(item.actorId, items);
  }
  return { actors, inventory };
}

export type AreaSpellContext = ReturnType<typeof prepareAreaSpell>;

/** Rebuilt on the server both before rolling and before spending anything.
 * All actor, token and item IDs come from this campaign and this scene. */
export function prepareAreaSpell(store: StateStore, seat: CampaignMember, aim: AreaSpellAim, visible: SpellVisibility, sight: CreatureSight, now: string) {
  const { state } = store;
  const { campaignId, userId } = seat;
  const scene = state.scenes.find(row => row.campaignId === campaignId && row.id === aim.sceneId);
  if (!scene || !canReadSceneRecord(store, userId, scene)) throw new AreaSpellError("This map is unavailable.", 403);
  const tokens = state.tokens.filter(row => row.sceneId === scene.id && row.actorId && row.layer !== "map");
  const casterToken = tokens.find(row => row.id === aim.casterTokenId);
  const { actors, inventory } = areaSheets(store, campaignId);
  const caster = casterToken?.actorId && actors.get(casterToken.actorId);
  if (!caster || !casterToken || !mayProposeSpell(store, seat, caster) || !visible(store, userId, campaignId, casterToken)) {
    throw new AreaSpellError("Select a caster you control on this map.", 403);
  }
  const items = inventory.get(caster.id) ?? [];
  const spell = items.find(row => row.id === aim.spellItemId);
  if (!spell || scene.updatedAt !== aim.expectedSceneUpdatedAt || casterToken.updatedAt !== aim.expectedTokenUpdatedAt ||
      caster.updatedAt !== aim.expectedActorUpdatedAt || spell.updatedAt !== aim.expectedItemUpdatedAt) throw changedSpell();
  const campaign = state.campaigns.find(row => row.id === campaignId)!;
  if (!dndCharacterIsApproved(campaign, caster, items)) throw new AreaSpellError("The caster needs current DM approval.", 409);
  const profile = areaSpellProfile(spell);
  if (!profile) throw new AreaSpellError("Choose a supported area spell from the caster's sheet.");
  // A teleport is still a move. It needs the same rights as dragging the piece.
  if (profile.piece === "caster" && !canMoveToken(store, userId, campaignId, casterToken)) {
    throw new AreaSpellError("Ask the GM to move this piece. It is locked, or you can't move pieces here.", 403);
  }
  const active = state.combats.filter(row => row.campaignId === campaignId && row.active);
  if (active.length > 1) throw new AreaSpellError("Resolve duplicate active combats first.", 409);
  const combat = active[0];
  // Grease and Ice Storm still do their first work outside initiative. The
  // others only exist as something that stays, so they need turns to count.
  const focus = profile.id === "moonbeam" || !!profile.zone?.concentration;
  const lasting = focus || (!!profile.zone && profile.onCast === "none");
  if (lasting) {
    const rules = caster.data.rulesEngine;
    if (!combat) throw new AreaSpellError("Start initiative to keep " + spell.name + " on the map.");
    const turn = combat.combatants[combat.turnIndex];
    if (!turn || turn.defeated || turn.actorId !== caster.id) throw new AreaSpellError("Place " + spell.name + " on the caster's turn.");
    if (!roomForZone(store, combat)) throw new AreaSpellError("Finish a watched area before starting another.");
    if (focus && isRecord(rules) && isRecord(rules.concentration) && Object.keys(rules.concentration).length) {
      throw new AreaSpellError("End the caster's current concentration before placing " + spell.name + ".");
    }
  }
  validateSpellSheet(caster, items);
  const points = [aim.point, ...(aim.morePoints ?? [])];
  const problem = spellMapProblem(scene, profile) ?? spellPatternProblem(scene, profile, points);
  if (problem) throw new AreaSpellError(problem);
  if (profile.shape === "wall" ? points.length !== (aim.ring ? 1 : 2) : !!(aim.ring || aim.flip)) {
    throw new AreaSpellError(profile.shape === "wall" ? "Mark both ends of the wall, or one point for a ring." : "Only a wall has a hot side.");
  }
  if (profile.shape !== "targets" && aim.assignments) throw new AreaSpellError("Only directed spells take assigned targets.");
  const mode = profile.unit === "dart" ? "darts" : profile.unit ? "attack" : profile.id === "spiritual-weapon" ? "weapon"
    : profile.harmless ? "effect" : profile.homebrew && profile.ability === "automatic" ? "automatic" : "save";
  const action = spellAction(store, caster, items, spell, combat, mode);
  const use = action.use(aim.slot, now);
  const second = profile.homebrew && use.secondary ? { damageType: String(spell.data.secondaryDamageType), formula: use.secondary } : undefined;
  const components = second ? [{ damageType: profile.damageType, formula: use.formula }, second] : areaSpellComponents(profile, use.level);
  // One spell damage roll can benefit. Ordinary single rolls already include
  // it via the SDK. Splitting the formula must never duplicate that modifier.
  const empoweredBonus = !second && (components || (profile.unit && profile.unit !== "attack"))
    ? dnd5eSrdEmpoweredEvocationBonusForSpell(caster, spell.data) : 0;
  if (components?.[0] && empoweredBonus) components[0].formula += "+" + empoweredBonus;
  if (components && action.roll.metadata?.calculationOverride) {
    throw new AreaSpellError("Review the custom damage calculation on this sheet before splitting the spell.");
  }
  if (focus && (!use.actor || !concentrationOn(use.actor, spell.id))) {
    throw new AreaSpellError("This spell must start concentration before it can stay on the map.");
  }
  const allocation = {
    store, scene, userId, aim, tokens, actors, inventory, caster, casterToken, profile, level: use.level, roll: action.roll, empoweredBonus,
    combat, visible, sight, now,
  };
  const directed = profile.unit && directedSpellTargets(allocation);
  const placed = profile.shape === "place"
    ? placeSpell(store, scene, casterToken, profile, aim.point, token => visible(store, userId, campaignId, token)) : undefined;
  if (placed && (placed.problem || !sight(scene, casterToken, placed.center).visible)) {
    throw new AreaSpellError(placed.problem ?? "Choose a square the caster can see.");
  }
  const map = placed ? { targets: [], distance: placed.distance, blocked: false, obscured: false } : directed ? { ...directed, targets: [] } : profile.singleSave ? singleSpellSaveTarget(allocation)
    : areaSpellMap(scene, casterToken, profile, aim.point, tokens, aim.morePoints, aim);
  if (!map) throw new AreaSpellError("Aim away from the caster to set a direction.");
  const footprints: Footprint[] = "footprints" in map && Array.isArray(map.footprints) ? map.footprints : [];
  const obscured = map.obscured || (profile.shape !== "targets" && profile.range > 0 && points.some(center => !sight(scene, casterToken, center).visible));
  const review: AreaSpellReview = {
    aim, casterId: caster.id, level: use.level,
    // The guardians of an evil caster are fiendish.
    damageType: profile.id === "spirit-guardians" && /\bevil\b/i.test(String(caster.data.alignment)) ? "necrotic" : profile.damageType,
    formula: components?.map(row => row.formula).join("+") ?? directed?.formula ?? use.formula, ...(components && { components }),
    ability: profile.ability, dc: action.dc, distance: map.distance, range: profile.range,
    blocked: map.blocked || (profile.id === "meteor-swarm" && obscured), obscured,
    inCombat: !!combat, ignored: 0, targets: directed?.targets ?? [], counters: [], ...(directed && { directed: directed.directed }),
  };
  const sculpt = profile.evocation && action.features.has(DND_5E_SRD_EVOKER_SCULPT_SPELLS_ROLL_ID);
  const potent = !profile.level && profile.homebrew !== "ability" && action.features.has(DND_5E_SRD_EVOKER_POTENT_CANTRIP_ROLL_ID);
  if (potent) review.potent = true;
  if (empoweredBonus) review.empoweredBonus = empoweredBonus;
  const hit = new Set(review.targets.map(target => target.actorId));
  // The area is there, but nobody saves until it reaches them on a turn.
  if (profile.onCast === "none") map.targets = [];
  // If two tokens share a sheet, use the clearest line and hit the sheet once.
  for (const row of map.targets.sort((a, b) => b.clear - a.clear || a.token.id.localeCompare(b.token.id))) {
    const { token, cover, clear } = row;
    const actor = actors.get(token.actorId!);
    if (!actor || fallen(actor) || hit.has(actor.id)) { review.ignored++; continue; }
    if (hit.size >= 48) { review.manualReason = "More than 48 characters are affected. Resolve this area manually."; break; }
    hit.add(actor.id);
    const save: QuickRoll = profile.ability === "automatic" ? { id: "automatic", label: "", formula: "0" }
      : spellSave(store, actor, inventory.get(actor.id) ?? [], profile.ability, profile.homebrew === "ability" ? undefined : profile.id);
    const seen = row.visible && visible(store, userId, campaignId, token) && sight(scene, casterToken, token).visible;
    review.targets.push({
      actorId: actor.id, tokenId: token.id, cover, clear, visible: seen, saveFormula: save.formula,
      ...(save.metadata?.automaticFailure === true && { automaticFailure: true }),
      ...(profile.id === "sacred-flame" && { ignoresPartialCover: true }),
      ...(hasEvasion(actor, profile) && { evasion: true }),
      ...(sculpt && seen && caster.id !== actor.id && { sculpt: true }),
    });
  }
  const reactors = new Map<string, Reactor>();
  const defenders = directed?.defenders ?? new Map<string, ShieldReaction>();
  const options: InvitedSeat[] = [];
  for (const { participant } of defenders.values()) if (participant) options.push(participant);
  // Counterspell answers spells, not a warrior's shout.
  for (const token of profile.homebrew === "ability" ? [] : tokens) {
    const actor = actors.get(token.actorId!);
    if (!actor || reactors.has(actor.id)) continue;
    const reactor = counterspell(store, scene, caster, casterToken, actor, token, inventory.get(actor.id) ?? [], visible, sight, now, combat);
    if (!reactor) continue;
    if (reactors.size >= 16) { review.manualReason = "More than 16 Counterspell reactions are available. Resolve this area manually."; break; }
    reactors.set(actor.id, reactor);
    if (reactor.participant) options.push(reactor.participant);
    review.counters.push({ actorId: actor.id, slots: reactor.slots, dc: reactor.action.dc, player: !!reactor.participant, invited: false });
  }
  const revision = dependencyRevision(actors, inventory, new Set([caster.id, ...hit, ...reactors.keys()]), review, options, combat);
  return { actors, inventory, caster, spell, profile, action, use, potent, combat, reactors, defenders, options, revision, review, footprints, scene, casterToken, placed };
}

export function currentSpellContext(store: StateStore, pending: StoredAreaSpell, visible: SpellVisibility, sight: CreatureSight, now: string) {
  const author = areaSpellSeat(store, pending.campaignId, pending.authorId);
  if (!author || !ownsSpell(author, pending)) throw changedSpell();
  try {
    const context = prepareAreaSpell(store, author, pending.review.aim, visible, sight, now);
    if (context.revision !== pending.revision) throw changedSpell();
    return context;
  } catch (error) {
    if (error instanceof AreaSpellError) throw changedSpell();
    throw error;
  }
}
