import type { DiceRoll, Token } from "@open-tabletop/core";

const encounters = [
  { title: "Open the south gate", dc: 12, door: "wall_ember_vault_lower-door", actions: ["Force", "Pick"] },
  { title: "Pass the sentry", dc: 14, door: "wall_ember_vault_upper-door", actions: ["Distract", "Sneak"] },
  { title: "Free the ember key", dc: 15, actions: ["Break the ward", "Disarm"] },
] as const;

export const vaultStepCount = encounters.length;

export const vaultParty = [
  { name: "Valen", id: "tok_ember_vault_valen", check: "ability-strength" },
  { name: "Mira", id: "tok_ember_vault_mira", check: "ability-dexterity" }
] as const;
export type VaultHero = typeof vaultParty[number];
export type VaultCheck = { hero: VaultHero; action: string; label: string; dc: number };
type Receipt = VaultCheck & Pick<DiceRoll, "id" | "total"> & { hit: boolean };
type TrialRoll = Pick<DiceRoll, "id" | "label" | "total">;

/** Recover progress from this trial's own roll log when a player changes tabs
 * or inspects another scene. Ordinary chat rolls never advance the encounter. */
export function vaultProgress(rolls: readonly TrialRoll[]) {
  const receipts: Receipt[] = [];
  let misses = 0;
  let cursor = 0;
  for (const encounter of encounters) {
    const previous = receipts.at(-1);
    const choices = vaultParty.map((hero, index): VaultCheck => {
      const dc = encounter.dc - (previous && previous.hero !== hero ? 3 : 0);
      const action = encounter.actions[index]!;
      return { hero, action, dc, label: `Ember key · ${encounter.title} · ${hero.name} · DC ${dc}` };
    });
    let next: Receipt | undefined;
    while (!next && cursor < rolls.length) {
      const roll = rolls[cursor++]!;
      const choice = choices.find(option => option.label === roll.label);
      if (choice) next = { ...choice, id: roll.id, total: roll.total, hit: roll.total >= choice.dc };
    }
    if (!next) return { receipts, misses, title: encounter.title, door: "door" in encounter ? encounter.door : undefined, choices };
    receipts.push(next);
    if (!next.hit && ++misses === 2) return { receipts, misses, title: "The vault sealed", choices: [] };
  }
  return { receipts, misses, title: "Ember key recovered", choices: [] };
}

export function vaultCrossing(count: number, token?: Pick<Token, "y">) {
  if (!token) return;
  if (count === 1 && token.y >= 1450) return { x: 1400, y: 1200 };
  // Leave room for the key marker even on a landscape phone at overview zoom.
  if (count === 2 && token.y >= 472) return { x: 1800, y: 200 };
}

type Point = { x: number; y: number };
const ward = { x: 2380, y: 270 };

/** This route is an illustration. It never sends a movement order or changes a scene. */
export function vaultObjective(step: number, sealed: boolean, from?: Point, to?: Point) {
  if (sealed) return { icon: "sealed", at: ward } as const;
  if (from && to) {
    const target = { x: to.x + 50, y: to.y + 50 };
    const gates = [1450, 472].filter(y => from.y >= y && target.y < y).map(y => ({ x: 1450, y }));
    return { icon: "move", at: target, route: [from, ...gates, target] } as const;
  }
  if (step === 0) return { icon: "gate", at: { x: 1445, y: 1450 } } as const;
  if (step === 1) return { icon: "sentry", at: { x: 1350, y: 776 } } as const;
  return { icon: step === 2 ? "key" : "recovered", at: ward } as const;
}

/** Fit the full corridor in portrait, including the whole route on both
 * crossings. A wide viewport already has room for the complete floor. */
export function vaultFrame(goal: ReturnType<typeof vaultObjective>, sceneWidth: number) {
  const xs = (goal.route ?? [goal.at]).map(point => point.x);
  const first = Math.min(...xs);
  const last = Math.max(...xs);
  const width = Math.min(sceneWidth, Math.max(1260, last - first + 480));
  const left = Math.max(0, Math.min((first + last - width) / 2, sceneWidth - width));
  return { key: goal.icon, left: left / sceneWidth, top: 0, width: width / sceneWidth, height: 1 };
}
