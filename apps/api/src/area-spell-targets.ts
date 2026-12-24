import type { AreaSpellAim, AreaSpellCover, AreaSpellReview, AreaSpellTarget } from "@open-tabletop/api-contracts";
import {
  directedSpellCount, tokenCenter, weaponCover, weaponDistance,
  type Actor, type AreaSpellProfile, type Combat, type Item, type Scene, type Token,
} from "@open-tabletop/core";
import {
  dnd5eInventoryMetadata, dnd5eSrdCharacterLevel, dnd5eSrdFormulaOverride, dnd5eSrdItemModifiersAreActive, dnd5eSrdShieldActive,
  dnd5eSrdShieldSpell, dnd5eSrdTargetArmorClass, resolveDnd5eSrdAction, withoutSpentDnd5eRiders, type QuickRoll,
} from "@open-tabletop/system-sdk";
import { calculationOverrideContextForActor } from "./actor-runtime.js";
import { spellReactionSeat, type InvitedSeat, type SpellVisibility } from "./area-spell-access.js";
import { AreaSpellError, fallen, shieldFor, spellResourceOptions } from "./area-spell-actions.js";
import type { CreatureSight } from "./creature-sight.js";
import type { StateStore } from "./store.js";
import { systemActionFormula } from "./system-catalog.js";
import { rangedAttackThreatened, weaponSight } from "./weapon-targeting.js";

interface Allocation {
  store: StateStore;
  scene: Scene;
  userId: string;
  aim: AreaSpellAim;
  tokens: Token[];
  actors: Map<string, Actor>;
  inventory: Map<string, Item[]>;
  caster: Actor;
  casterToken: Token;
  profile: AreaSpellProfile;
  level: number;
  empoweredBonus: number;
  roll: QuickRoll;
  combat?: Combat;
  visible: SpellVisibility;
  sight: CreatureSight;
  now: string;
}

export interface ShieldReaction {
  action: NonNullable<ReturnType<typeof shieldFor>>;
  participant?: InvitedSeat;
}

function shieldReaction(input: Allocation, actor: Actor, token: Token, items: Item[]): ShieldReaction | undefined {
  const { store, scene, visible, combat } = input;
  if (actor.id === input.caster.id || !items.some(dnd5eSrdShieldSpell)) return;
  const seat = spellReactionSeat(store, scene, actor, token, items, visible);
  if (!seat) return;
  const action = shieldFor(store, actor, items, combat);
  if (action) return { action, participant: seat.participant };
}

function missileImmunity(actor: Actor, items: Item[]) {
  return items.some(item => {
    if (item.data.immunityFromSpell !== "magic-missile" || item.data.equipped !== true) return false;
    const metadata = dnd5eInventoryMetadata(item);
    return metadata.quantity > 0 && !metadata.parentItemId && dnd5eSrdItemModifiersAreActive(actor, item);
  });
}

function damagePerHit(input: Allocation, count: number) {
  const { caster, inventory, aim, profile } = input;
  const items = inventory.get(caster.id) ?? [];
  const options = spellResourceOptions(aim.slot);
  const rollId = "spell-" + aim.spellItemId + "-damage";
  const context = calculationOverrideContextForActor(input.store, caster, items);
  const override = dnd5eSrdFormulaOverride(context, rollId);
  if (override && profile.unit !== "attack") throw new AreaSpellError("Review this spell's custom damage on the sheet.");
  let formula = systemActionFormula(caster, items, rollId, options, context);
  if (input.empoweredBonus) {
    const suffix = "+" + input.empoweredBonus;
    if (!formula?.endsWith(suffix)) throw new AreaSpellError("Check the Evocation bonus on this sheet.");
    formula = formula.slice(0, -suffix.length);
  }
  // The regular sheet sums every dart or beam into one damage expression.
  // Only split standard formulas. A customized total belongs to the GM.
  if (profile.unit === "dart") return "1d4+1";
  if (profile.unit === "beam" && formula === count + "d10") return "1d10";
  if (!formula || profile.unit === "beam") throw new AreaSpellError("Review this spell's custom damage on the sheet.");
  return formula;
}

/** Use the proposer's token permissions, even when the GM later applies.
 * A guessed private token is indistinguishable from a stale public one. */
function assigned(input: Allocation, assignment: NonNullable<AreaSpellAim["assignments"]>[number], previous: AreaSpellTarget[]) {
  const { actors, aim, casterToken, scene, sight, store, tokens, userId, visible } = input;
  const token = tokens.find(row => row.id === assignment.tokenId);
  const actor = token?.actorId && actors.get(token.actorId);
  if (!token || !actor || !visible(store, userId, scene.campaignId, token) || token.updatedAt !== assignment.expectedUpdatedAt ||
      fallen(actor) || previous.some(row => row.actorId === actor.id)) {
    throw new AreaSpellError("Choose one visible, current token per target.", 409);
  }
  const center = tokenCenter(token);
  if (!previous.length && (Math.abs(aim.point.x - center.x) > 1e-6 || Math.abs(aim.point.y - center.y) > 1e-6)) {
    throw new AreaSpellError("Aim at the first assigned token.");
  }
  const cover = weaponCover(scene, casterToken, token);
  const level: AreaSpellCover = cover.level === "three_quarters" ? "three-quarters" : cover.level;
  const distanceFt = weaponDistance(scene, casterToken, token);
  const views = weaponSight(scene, casterToken, token, sight, cover.lineOfSight);
  return { token, actor, cover, level, distanceFt, views };
}

export function singleSpellSaveTarget(input: Allocation) {
  const assignments = input.aim.assignments;
  if (assignments?.length !== 1 || assignments[0]?.count !== 1) throw new AreaSpellError("Choose one visible target for this spell.");
  const { token, cover, level, distanceFt, views } = assigned(input, assignments[0], []);
  const obscured = !views.sourceCanSeeTarget;
  return {
    targets: [{ token, clear: cover.clear, cover: level, visible: !obscured }], distance: distanceFt, obscured,
    blocked: cover.onWall || level === "total" || (input.profile.singleSave === "sight" && obscured),
  };
}

/** Resolve the target-aware d20 from the normal SDK action, without spending
 * again or granting any follow-up damage actions. */
export function directedSpellTargets(input: Allocation) {
  const { store, scene, userId, aim, inventory, caster, casterToken, profile, level, roll, combat, visible, sight, now } = input;
  const count = directedSpellCount(profile, level, dnd5eSrdCharacterLevel(caster));
  if (!profile.unit || !aim.assignments?.length || aim.assignments.reduce((n, row) => n + row.count, 0) !== count) {
    throw new AreaSpellError("Assign exactly " + count + " to targets on the map.");
  }
  const directed: NonNullable<AreaSpellReview["directed"]> = { unit: profile.unit, shields: [] };
  const defenders = new Map<string, ShieldReaction>();
  const targets: AreaSpellTarget[] = [];
  const casterItems = inventory.get(caster.id) ?? [];
  const darts = profile.unit === "dart";
  const threatened = !darts && !profile.melee && rangedAttackThreatened(store, userId, scene, casterToken, { sight, visible });
  let distance = 0, blocked = false, obscured = false;
  for (const assignment of aim.assignments) {
    const { token, actor, cover, level: protection, distanceFt, views } = assigned(input, assignment, targets);
    const items = inventory.get(actor.id) ?? [];
    const shielded = dnd5eSrdShieldActive(actor, combat);
    const immune = darts && missileImmunity(actor, items);
    const strike: NonNullable<AreaSpellTarget["strike"]> = {
      count: assignment.count, distance: distanceFt, ...(shielded && { shielded }), ...(immune && { immune }),
    };
    if (!darts) {
      const attack = (defender: Actor) => {
        const target = { actor: defender, items, weaponTargeting: { distanceFt, ...views, threatened, coverBonus: cover.bonus } };
        const preview = resolveDnd5eSrdAction({
          actor: caster, items: casterItems, combat, now, roll, targets: [target], options: { commit: false },
        });
        if (preview.blocked || !preview.rolls[0]) throw new AreaSpellError("Review the caster's attack on the sheet.");
        return preview.rolls[0].formula;
      };
      strike.formula = attack(actor);
      // The first ray uses up what Guiding Bolt left on the target.
      const spent = withoutSpentDnd5eRiders(actor.data);
      if (spent !== actor.data && assignment.count > 1) strike.laterFormula = attack({ ...actor, data: spent });
      strike.ac = dnd5eSrdTargetArmorClass({ actor, items }, actor, combat);
      if (threatened) strike.threatened = true;
    }
    const defender = !shielded && !immune && shieldReaction(input, actor, token, items);
    if (defender) {
      defenders.set(actor.id, defender);
      directed.shields.push({
        actorId: actor.id, slots: defender.action.slots, reaction: "shield", invited: false, player: !!defender.participant,
      });
    }
    distance = Math.max(distance, distanceFt);
    blocked ||= cover.onWall || (darts && !views.sourceCanSeeTarget);
    obscured ||= !views.sourceCanSeeTarget;
    targets.push({
      actorId: actor.id, tokenId: token.id, cover: protection,
      clear: cover.clear, visible: views.sourceCanSeeTarget, strike,
    });
  }
  return { directed, defenders, targets, distance, blocked, obscured, formula: damagePerHit(input, count) };
}
