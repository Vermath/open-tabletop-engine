import type { Actor, Item } from "@open-tabletop/api-contracts";
import { expect, it } from "vitest";
import { dnd5eSrdCalculationExplanation, dnd5eSrdSheet, dnd5eSrdSkillCheck } from "./index.js";

const now = "2026-12-20T21:00:00.000Z";
const base = { campaignId: "camp", systemId: "dnd-5e-srd", createdAt: now, updatedAt: now };
const actor: Actor = {
  ...base, id: "fighter", type: "character", name: "Sentinel", permissions: {},
  data: { class: "Fighter", level: 3, attributes: { dexterity: 18 }, skillProficiencies: ["stealth"] },
};
const mail: Item = {
  ...base, id: "plate", actorId: actor.id, type: "armor", name: "Etched mail",
  data: { equipped: true, armorBase: 14, dexBonus: false, stealthDisadvantage: true },
};

it("applies worn armor's Stealth disadvantage even when unarmored AC ties, naming its source only on the private sheet", () => {
  const roll = dnd5eSrdSkillCheck(actor, "stealth", [mail]);
  expect(roll).toMatchObject({ formula: "2d20kl1+6", metadata: { d20Mode: "disadvantage", disadvantageSources: ["Equipped armor"] } });
  expect(JSON.stringify(roll)).not.toContain(mail.name);
  expect(dnd5eSrdSheet(actor, [mail]).quickRolls).toContainEqual(roll);
  const explanation = dnd5eSrdCalculationExplanation(actor, [mail]).fields.find(field => field.id === "skill.stealth");
  expect(explanation).toMatchObject({ result: "2d20kl1+6", terms: expect.arrayContaining([
    expect.objectContaining({ source: expect.objectContaining({ name: mail.name }) }),
  ]) });
  expect(dnd5eSrdSkillCheck(actor, "acrobatics", [mail]).formula).toBe("1d20+4");
  for (const item of [
    { ...mail, actorId: "other" },
    { ...mail, data: { ...mail.data, quantity: 0 } },
    { ...mail, data: { ...mail.data, equipped: false } },
  ]) expect(dnd5eSrdSkillCheck(actor, "stealth", [item]).formula).toBe("1d20+6");
});
