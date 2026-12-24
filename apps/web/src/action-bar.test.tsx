import type { Actor, Item } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ActorVitals, ReadyActions, readyActions } from "./action-bar.js";

const actor = {
  id: "act_valen", campaignId: "camp", systemId: "dnd-5e-srd", type: "character", name: "Valen Ash", updatedAt: "now",
  data: { class: "Fighter", species: "Human", level: 1, hp: { current: 3, max: 12 }, armorClass: 16, attributes: { strength: 16, dexterity: 12, constitution: 14 } },
} as unknown as Actor;
const sword = { id: "itm_sword", campaignId: "camp", actorId: actor.id, systemId: actor.systemId, type: "item", name: "Longsword",
  data: { category: "weapon", weaponKind: "melee", ability: "strength", damage: "1d8", equipped: true, quantity: 1 } } as unknown as Item;
const sheet = { actorId: actor.id, systemId: actor.systemId, actorUpdatedAt: "now", quickRolls: [
  { id: "species-human-resourceful", label: "Resourceful", formula: "0" },
  { id: "feature-second-wind-healing", label: "Second Wind Healing", formula: "1d10+1" },
  { id: "item-itm_sword-attack", label: "Longsword Attack", formula: "1d20+5", metadata: { weaponKind: "melee" } },
  { id: "item-itm_sword-damage", label: "Longsword Damage", formula: "1d8+3" },
] };

describe("the action bar", () => {
  it("puts attacks first with their damage beside them, and leaves out traits that are always on", () => {
    const actions = readyActions(actor, [sword], sheet, true);
    expect(actions[0]).toEqual({ rollId: "item-itm_sword-attack", label: "Longsword", look: "melee", roll: "+5", bonus: false, main: true,
      damage: { rollId: "item-itm_sword-damage", formula: "1d8+3" } });
    expect(actions.find((action) => action.look === "heal")).toMatchObject({ label: "Second Wind", roll: "1d10+1", bonus: true });
    expect(actions.map((action) => action.label)).not.toContain("Resourceful");
  });

  it("shows a spell once, after weapons", () => {
    const missile = { ...sword, id: "itm_missile", type: "spell", name: "Scorching Ray",
      data: { level: 2, prepared: true, damageFormula: "2d6", secondaryDamageFormula: "1d6" } } as unknown as Item;
    const spellSheet = { ...sheet, quickRolls: [
      { id: "spell-itm_missile-damage", label: "Scorching Ray Damage", formula: "2d6" },
      { id: "spell-itm_missile-secondary-damage", label: "Scorching Ray Secondary Damage", formula: "1d6" }, ...sheet.quickRolls] };
    const actions = readyActions(actor, [missile, sword], spellSheet, true);
    expect(actions.filter((action) => action.look === "spell")).toEqual([expect.objectContaining({ label: "Scorching Ray", roll: "2d6" })]);
    expect(actions.slice(0, 2).map((action) => action.label)).toEqual(["Longsword", "Scorching Ray"]);
  });

  it("puts up the web itself, not what happens if it burns", () => {
    const web = { ...sword, id: "itm_web", type: "spell", name: "Web",
      data: { level: 2, prepared: true, concentration: true, secondaryDamageFormula: "2d4" } } as unknown as Item;
    const webSheet = { ...sheet, quickRolls: [{ id: "spell-itm_web-secondary-damage", label: "Web Secondary Damage", formula: "2d4" },
      { id: "spell-itm_web-effect", label: "Web Effect", formula: "0" }, ...sheet.quickRolls] };
    expect(readyActions(actor, [web], webSheet, true).filter((action) => action.look === "spell"))
      .toEqual([expect.objectContaining({ rollId: "spell-itm_web-effect", label: "Web", roll: undefined })]);
  });

  it("offers nothing from a sheet that is out of date", () => {
    expect(readyActions(actor, [sword], { ...sheet, actorUpdatedAt: "earlier" }, true)).toEqual([]);
    expect(readyActions(actor, [sword], undefined, true)).toEqual([]);
  });

  it("shows an attack and its damage as separate rolls, and sends the rest to the sheet", () => {
    const first = readyActions(actor, [sword], sheet, true)[0]!;
    const actions = Array.from({ length: 8 }, (_, index) => ({ ...first, rollId: `attack-${index}`, label: `Weapon ${index}` }));
    const html = renderToStaticMarkup(<ReadyActions actions={actions} disabled={false} onRun={vi.fn()} onMore={vi.fn()} />);
    expect(html).toContain('aria-label="Weapon 0, +5"');
    expect(html).toContain('aria-label="Weapon 0 damage, 1d8+3"');
    expect(html).toContain("+3 more");
    expect(html).not.toContain("Weapon 5");
  });

  it("names the character, health and armor, and warns when health is low", () => {
    const html = renderToStaticMarkup(<ActorVitals actor={actor} items={[]} assets={[]} onOpen={vi.fn()} />);
    expect(html).toContain('aria-label="Open sheet for Valen Ash, 3 of 12 hit points, Armor class 16"');
    expect(html).toContain('data-low="true"');
  });
});
