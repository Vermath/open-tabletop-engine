import {
  checkFire, FEET_PER_CELL, gridPathLength, sceneGridSize, tokenCenter, tokenElevation,
  type Actor, type Item, type Scene, type Token, type VisionPoint,
} from "@open-tabletop/core";
import {
  DND_5E_SRD_DAMAGE_TYPE_IDS, dnd5eInventoryMetadata, dnd5eSrdOpportunityAttackAvailable,
  dnd5eSrdUnarmedOpportunity, type QuickRoll,
} from "@open-tabletop/system-sdk";
import { calculationOverrideContextForActor } from "./actor-runtime.js";
import type { CreatureSight } from "./creature-sight.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";
import { systemQuickRolls } from "./system-catalog.js";

export interface Strike {
  attack: QuickRoll;
  reach: number;
  weapon: string;
  damage: string;
  damageType: string;
  extra?: boolean;
}

/** Use the same owned rolls as the sheet. An option is one melee strike,
 * never a multiattack, a ranged attack or an arbitrary client formula. */
export function meleeStrikes(store: StateStore, actor: Actor, items: Item[]): Strike[] {
  const choices: Strike[] = [];
  const rolls = new Map<string, QuickRoll | undefined>();
  for (const row of systemQuickRolls(actor, items, calculationOverrideContextForActor(store, actor, items))) {
    // A custom stat block can have two actions with the same slug.
    rolls.set(row.id, rolls.has(row.id) ? undefined : row);
  }
  function add(prefix: string, weapon: string, reach: number, type: unknown, extra = false) {
    const attack = rolls.get(prefix + "-attack");
    const damage = rolls.get(prefix + "-damage");
    if (!attack || !damage || !/^(?:1d20|2d20k[hl]1)\b/i.test(attack.formula) ||
        attack.formula.length > 512 || damage.formula.length > 256 || typeof type !== "string" ||
        !DND_5E_SRD_DAMAGE_TYPE_IDS.some(value => value === type.toLowerCase())) return;
    choices.push({ attack, weapon, reach, damage: damage.formula, damageType: type.toLowerCase(), ...(extra && { extra }) });
  }

  for (const item of items) {
    const data = item.data;
    if (item.type !== "item" || data.weaponKind !== "melee" || data.equipped !== true || data.consumable ||
        dnd5eInventoryMetadata(item).parentItemId) continue;
    const reach = Array.isArray(data.properties) && data.properties.some(p => typeof p === "string" && /^reach$/i.test(p));
    add("item-" + item.id, item.name, reach ? 10 : 5, data.damageType,
      Boolean(data.mastery || data.secondaryDamageFormula || data.extraDamage));
  }
  const block = isRecord(actor.data.monster) ? actor.data.monster.statBlock : undefined;
  if (isRecord(block) && Array.isArray(block.actions)) {
    for (const action of block.actions) {
      if (!isRecord(action) || action.kind !== "action" || action.recharge || typeof action.name !== "string" ||
          typeof action.range !== "string") continue;
      const feet = /^reach\s+(\d+)\s*ft\b/i.exec(action.range);
      if (!feet || Number(feet[1]) <= 0 || Number(feet[1]) > 60) continue;
      const roll = [...rolls.values()].find(row => row?.metadata?.attackType === "monster" && row.label === action.name + " Attack");
      if (!roll) continue;
      add(roll.id.slice(0, -"-attack".length), action.name, Number(feet[1]), action.damageType,
        Boolean(action.condition || action.effects || action.save || action.summary));
    }
  } else {
    choices.push({ ...dnd5eSrdUnarmedOpportunity(actor, items), weapon: "Unarmed Strike", reach: 5, damageType: "bludgeoning" });
  }
  return choices;
}

/** Count from the nearest occupied square. Side and diagonal squares both
 * count as one. Hex and diamond grids use their calibrated cell metric. */
function reachDistance(scene: Scene, mover: Token, observer: Token, point: VisionPoint) {
  const cell = sceneGridSize(scene);
  const center = tokenCenter(observer);
  const offset = (a: number, b: number) => (Math.max(cell, a) + Math.max(cell, b)) / 2 - cell;
  const horizontal = scene.gridType === "square"
    ? Math.max(Math.abs(center.x - point.x) - offset(observer.width, mover.width),
      Math.abs(center.y - point.y) - offset(observer.height, mover.height))
    : gridPathLength(scene, center, point);
  return Math.max(horizontal * FEET_PER_CELL / cell, Math.abs(tokenElevation(mover) - tokenElevation(observer)));
}

/** The subject is still inside reach at the instant of the reaction.
 * Only this observer's eyes count, not party sight or the GM's view. */
export function firstOpportunity(
  scene: Scene, mover: Token, observer: Token, route: VisionPoint[], firstStep: number, reach: number, sight: CreatureSight,
) {
  let before = reachDistance(scene, mover, observer, route[firstStep - 1]!);
  for (let i = firstStep; i < route.length; i++) {
    const after = reachDistance(scene, mover, observer, route[i]!);
    if (before <= reach && after > reach) {
      const point = route[i - 1]!;
      const subject = { ...mover, x: point.x - mover.width / 2, y: point.y - mover.height / 2 };
      const fire = checkFire(scene, tokenCenter(observer), [subject]);
      const clear = !fire.onWall && fire.lines.get(subject.id)?.rays.some(ray => !ray.physical && !ray.sight);
      const result = dnd5eSrdOpportunityAttackAvailable({
        moverActorId: mover.actorId!, observerActorId: observer.actorId!, distanceBeforeFt: before, distanceAfterFt: after,
        observerReachFt: reach, observerCanSeeMover: Boolean(clear && sight(scene, observer, subject).visible),
        observerHasReaction: true, // The combat ledger is checked once per observer before scanning the path.
      });
      if (result.available) return i;
    }
    before = after;
  }
}
