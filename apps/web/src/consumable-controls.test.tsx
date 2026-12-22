import type { Actor, Combat, Item } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ActivePotions } from "./active-potions.js";
import { ConsumableControls } from "./consumable-controls.js";
import type { PreparedActorActionResponse } from "./actor-action-review.js";
import { checkPreparedConsumable, type ConsumableCheck } from "./consumable-review.js";

const updatedAt = "2026-12-20T11:00:00.000Z";
const common = { campaignId: "table", systemId: "dnd-5e-srd", updatedAt, createdAt: updatedAt };
const actor: Actor = {
  ...common, id: "hero", type: "character", name: "Echo", permissions: {}, data: { hp: { current: 2, max: 24 } },
};
const item: Item = {
  ...common, actorId: actor.id, id: "dose", name: "Remedy", type: "item",
  data: { quantity: 2, consumable: true, healingFormula: "2d4+2" },
};
const combat: Combat = {
  ...common, id: "battle", round: 3, active: true, turnIndex: 0,
  combatants: [actor.id, "ally"].map((id, index) => ({ id, actorId: id, tokenId: "token-" + id, name: id, initiative: 12 - index, defeated: false })),
};

function markup({ gear = {}, data = {}, active = true, disabled = false, turn = combat, metadata = {} }: {
  gear?: Item["data"]; data?: Actor["data"]; active?: boolean; disabled?: boolean; turn?: Combat; metadata?: Record<string, unknown>;
} = {}) {
  const healing = { ...item.data, ...gear }.healingFormula;
  const roll = {
    id: "item-dose-" + (healing ? "healing" : "effect"), formula: healing ? String(healing) : "0", label: "Use remedy",
    metadata: { sourceItemId: item.id, action: "bonus", ...metadata },
  };
  return renderToStaticMarkup(<ConsumableControls
    actor={{ ...actor, data: { ...actor.data, ...data } }} item={{ ...item, data: { ...item.data, ...gear } }}
    combat={turn} active={active} disabled={disabled}
    controls={{ rolls: new Map([[roll.id, roll]]), recipients: [{ id: "ally", name: "Jade" }], use() {} }} />);
}

it("shows what a drink costs and offers alternate recipients even at full HP", () => {
  expect(markup()).toContain("2d4+2 HP · 1 dose · Bonus Action");
  expect(markup()).toContain('aria-label="Drink now · Remedy"');
  expect(markup()).not.toMatch(/<button[^>]*disabled[^>]*Drink now · Remedy/);
  expect(markup()).toContain("Administer to another");
  const full = markup({ data: { hp: { current: 24, max: 24 } } });
  expect(full).toContain("Full HP");
  expect(full).toMatch(/<button[^>]*disabled[^>]*Drink now · Full HP · Remedy/);
  expect(full).toContain("Jade");
  expect(markup({ disabled: true })).toMatch(/<button[^>]*disabled[^>]*Drink now · Remedy/);
});

it("avoids treating missing, depleted, charged or unrelated gear as quick doses", () => {
  for (const gear of [
    { quantity: 0 }, { quantity: 2, dnd5eInventory: { quantity: 0 } }, { consumable: false }, { uses: 1 },
    { charges: { current: 2, max: 3 } }, { healingFormula: undefined }, { temporaryHitPoints: true },
  ]) expect(markup({ gear })).toBe("");
  expect(markup({ metadata: { sourceItemId: "other" } })).toBe("");
  expect(markup({ metadata: { action: "reaction" } })).toBe("");
});

it("blocks both delivery paths when the source cannot use the item", () => {
  const bonusUsed = (round: number) => ({ rulesEngine: { actionEconomy: { bonusActions: { battle: { rollId: "spent", round } } } } });
  for (const [html, reason] of [
    [markup({ data: bonusUsed(3) }), "Bonus Action already used"],
    [markup({ data: { hp: { current: 0, max: 24 } } }), "Another creature must administer"],
    [markup({ data: { conditions: ["stunned"] } }), "cannot use an item"],
    [markup({ active: false }), "Active attunement required"],
    [markup({ gear: { dnd5eInventory: { parentItemId: "bag" } } }), "Unpack this item"],
    [markup({ turn: { ...combat, turnIndex: 1 } }), "Wait for your turn"],
  ] as const) {
    expect(html).toContain(reason);
    expect(html).toMatch(/<button[^>]*disabled[^>]*Drink now · Remedy/);
    expect(html).not.toContain("Administer to another");
  }
  expect(markup({ data: bonusUsed(2) })).not.toContain("already used");
});

it("asks for a supported resistance instead of silently picking a type", () => {
  const gear = { healingFormula: undefined, magicItemCategory: "potion", compendiumId: "potion-of-resistance", duration: "1 hour" };
  const html = markup({ gear, metadata: { resistanceChoice: ["fire", "cold"], duration: "1 hour" } });
  expect(html).toContain("Resistance · 1 hour");
  expect(html).toContain("Choose damage type");
  expect(html).toContain('value="cold"');
  expect(html).toMatch(/<button[^>]*disabled[^>]*Drink now · Remedy/);
  expect(markup({ gear: { ...gear, compendiumId: "potion-of-invisibility" }, metadata: { condition: "Invisible" } })).toContain("Invisible · 1 dose");
  expect(markup({ gear: { ...gear, compendiumId: "potion-of-invulnerability", duration: "1 minute" },
    metadata: { resistance: ["all"] } })).toContain("Resistance to all damage types");
  expect(markup({ gear: { healingFormula: undefined, area: "10-foot Emanation" }, metadata: { condition: "Invisible" } })).toBe("");
});

it("shows only supported active drinks, their own combat's expiry and authorized controls", () => {
  const ward = {
    id: "ward", srdPotionId: "potion-of-resistance", rollId: "item-hollow-effect", duration: "1 hour",
    resistance: ["fire"], potionCombatId: "battle", expiresAtRound: 601,
  };
  const render = (activeEffects: unknown[], canUpdate = true, turn = combat) => renderToStaticMarkup(
    <ActivePotions actor={{ ...actor, data: { rulesEngine: { activeEffects } } }} userId="user"
      canUpdate={canUpdate} combat={turn} onUpdated={() => {}} />,
  );
  const html = render([ward, { ...ward, id: "fake", srdPotionId: "custom", label: "Custom ward" }]);
  expect(html).toContain("Resistance to fire · 1 hour · Until round 601");
  expect(html).toContain("End effect of Potion of Resistance");
  expect(html).not.toContain("Custom ward");
  const readonly = render([ward], false, { ...combat, id: "other" });
  expect(readonly).toContain("Resistance to fire");
  expect(readonly).not.toMatch(/<button|Until round/);
  expect(render([{ ...ward, concentration: true }, { ...ward, srdPotionId: undefined }])).toBe("");
});

it("lists spells on their recipient and leaves concentration to the caster", () => {
  const spell = (boostSpellId: string, name: string, concentration: boolean) => ({ id: boostSpellId, kind: "spellBoost", boostSpellId, name, concentration, duration: "8 hours" });
  const render = (activeEffects: unknown[]) => renderToStaticMarkup(
    <ActivePotions actor={{ ...actor, data: { rulesEngine: { activeEffects } } }} userId="user" canUpdate onUpdated={() => {}} />);
  const html = render([spell("mage-armor", "Mage Armor", false), spell("bless", "Bless", true)]);
  expect(html).toContain("Active spells");
  expect(html).toContain("+1d4 on attacks · +1d4 on saves · Concentration");
  expect(html).toContain("Ends when the caster stops concentrating.");
  expect(html.match(/End effect of/g)).toHaveLength(1);
  expect(html).toContain("End effect of Mage Armor");
});

it("checks the host's item, sheet, turn, price and effect before taking a dose", () => {
  const input: ConsumableCheck = {
    actorId: actor.id, targetActorId: actor.id, actorUpdatedAt: updatedAt, combatUpdatedAt: updatedAt,
    itemId: item.id, itemUpdatedAt: updatedAt, quantity: 2, kind: "bonusAction", formula: "2d4+2", effect: "healing",
  };
  const price = { type: "itemQuantity", key: item.id, label: item.name, amount: 1, remaining: 1 };
  const effect = { type: "healing" as const, targetActorId: actor.id, pool: "hp", before: 2, after: 10 };
  const prepared: PreparedActorActionResponse = {
    status: "ready", actor, rolls: [{ formula: "2d4+2", total: 8 }],
    preparation: { sourceActorId: actor.id, preparedPreviewKey: "ticket", request: {}, resolutionHash: "review",
      revisions: { itemUpdatedAt: { dose: updatedAt }, actorUpdatedAt: { hero: updatedAt }, combatUpdatedAt: updatedAt } },
    resolution: { commitMode: "preview", resourceConsumption: [price], effects: [effect], action: { kind: "bonusAction", label: "Heal" } },
  };
  expect(checkPreparedConsumable(prepared, input)).toBe(true);
  for (const field of ["actorUpdatedAt", "itemUpdatedAt", "combatUpdatedAt", "formula", "kind"]) {
    expect(() => checkPreparedConsumable(prepared, { ...input, [field]: "old" })).toThrow(/changed/);
  }
  expect(() => checkPreparedConsumable(prepared, { ...input, quantity: 1 })).toThrow(/cost/);
  expect(() => checkPreparedConsumable(prepared, { ...input, targetActorId: "ally" })).toThrow(/effect/);
  prepared.resolution.effects = [{ ...effect, after: effect.before }];
  expect(() => checkPreparedConsumable(prepared, input)).toThrow(/not regain/);
  prepared.resolution.effects = [{ ...effect, targetActorId: "ally" }];
  expect(checkPreparedConsumable(prepared, { ...input, targetActorId: "ally" })).toBe(false);
  prepared.resolution.effects = [effect];
  prepared.resolution.actorUpdates = [{ actorId: "other", reason: "new consequence" }];
  expect(checkPreparedConsumable(prepared, input)).toBe(false);
  prepared.resolution.actorUpdates = [];
  prepared.resolution.resourceConsumption = [price, { ...price, type: "resource", key: "slot" }];
  expect(checkPreparedConsumable(prepared, input)).toBe(false);
});
