import type { Actor, Combat, Item } from "@open-tabletop/api-contracts";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function dnd5eSrdShieldSpell(item: Item) {
  const data = item.data;
  return item.type === "spell" && data.level === 1 && data.action === "reaction" && data.effectArmorClassBonus === 5 &&
    Array.isArray(data.blocksDamageFrom) && data.blocksDamageFrom.includes("magic-missile");
}

/** The reaction interval is already cleared at the start of the caster's
 * turn. Keep the +5 with that expenditure so initiative reordering and
 * undo cannot leave two independent expiration clocks. */
export function dnd5eSrdWithShield(actor: Actor, item: Item, combat?: Combat): Actor {
  if (!combat?.active || !dnd5eSrdShieldSpell(item) || item.actorId !== actor.id || actor.campaignId !== combat.campaignId) return actor;
  const rules = record(actor.data.rulesEngine);
  const reactions = record(rules.reactions);
  const use = record(reactions[combat.id]);
  if (use.rollId !== "spell-" + item.id + "-effect" || use.actorId !== actor.id || use.shield) return actor;
  return { ...actor, data: { ...actor.data, rulesEngine: {
    ...rules, reactions: { ...reactions, [combat.id]: { ...use, shield: true } },
  } } };
}

export function dnd5eSrdShieldActive(actor: Actor, combat?: Combat): boolean {
  const reactions = record(record(actor.data.rulesEngine).reactions);
  const active = (value: unknown) => {
    const use = record(value);
    return use.actorId === actor.id && use.shield === true && typeof use.rollId === "string" &&
      use.rollId.startsWith("spell-") && use.rollId.endsWith("-effect");
  };
  return combat ? combat.active && actor.campaignId === combat.campaignId && active(reactions[combat.id]) :
    Object.values(reactions).some(active);
}

export function dnd5eSrdEndShield(actor: Actor, combat: Combat): Actor {
  const rules = record(actor.data.rulesEngine);
  const reactions = record(rules.reactions);
  const use = record(reactions[combat.id]);
  if (use.shield !== true || combat.active && combat.combatants.some((row) => row.actorId === actor.id)) return actor;
  const { shield: _, ...spent } = use;
  return { ...actor, data: { ...actor.data, rulesEngine: {
    ...rules, reactions: { ...reactions, [combat.id]: spent },
  } } };
}
