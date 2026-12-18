import type { DiceRoll, Token } from "@open-tabletop/core";

const encounters = [
  { title: "Open the south gate", dc: 12, door: "wall_ember_vault_lower-door", actions: ["Force", "Pick"] },
  { title: "Pass the sentry", dc: 14, door: "wall_ember_vault_upper-door", actions: ["Distract", "Sneak"] },
  { title: "Free the ember key", dc: 15, actions: ["Break the ward", "Disarm"] },
] as const;

export const vaultParty = [
  { name: "Valen", id: "tok_ember_vault_valen", check: "ability-strength" },
  { name: "Mira", id: "tok_ember_vault_mira", check: "ability-dexterity" }
] as const;
export type VaultHero = typeof vaultParty[number];
export type VaultCheck = { hero: VaultHero; action: string; label: string; dc: number };
type Receipt = VaultCheck & { total: number; hit: boolean };
type TrialRoll = Pick<DiceRoll, "label" | "total">;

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
      if (choice) next = { ...choice, total: roll.total, hit: roll.total >= choice.dc };
    }
    if (!next) return { receipts, misses, title: encounter.title, door: "door" in encounter ? encounter.door : undefined, choices };
    receipts.push(next);
    if (!next.hit && ++misses === 2) return { receipts, misses, title: "The vault sealed", choices: [] };
  }
  return { receipts, misses, title: "Ember key recovered", choices: [] };
}

export function vaultCrossing(count: number, token?: Pick<Token, "y">) {
  if (!token) return;
  if (count === 1 && token.y >= 1450) return { x: 1450, y: 1250 };
  if (count === 2 && token.y >= 472) return { x: 2250, y: 250 };
}
