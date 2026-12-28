import { createTimestamped, type Actor, type Item } from "@open-tabletop/core";
import { parseFormula } from "@open-tabletop/dice-engine";
import { dnd5eSrdActionFormula, dnd5eSrdCompendium, dnd5eSrdCompendiumEntry, dnd5eSrdQuickRolls, resolveDnd5eSrdAction } from "@open-tabletop/system-sdk";
import { expect, it } from "vitest";
import { buildApp } from "./fixtures/legacy-build-app.js";
import { MemoryStateStore } from "./store.js";

const caster: Actor = createTimestamped("act", {
  campaignId: "camp_demo", ownerUserId: "usr_demo_gm", systemId: "dnd-5e-srd",
  type: "character", name: "Spell tester", permissions: {},
  data: {
    ruleset: "SRD 5.2.1", class: "Wizard", level: 17, hp: { current: 72, max: 72 },
    attributes: { strength: 10, dexterity: 10, constitution: 10, intelligence: 18, wisdom: 14, charisma: 10 },
    spellSlots: { level9: { current: 1, max: 1 } },
  },
});

function spell(id: string, data: Item["data"]): Item {
  return createTimestamped("itm", {
    id: "itm_" + id, campaignId: caster.campaignId, actorId: caster.id, systemId: caster.systemId,
    type: "spell", name: id, data: { ...data, prepared: true, compendiumId: id },
  });
}

it("parses every catalog damage, secondary damage and healing formula at every legal slot level", () => {
  let checked = 0;
  for (const entry of dnd5eSrdCompendium()) {
    const level = Number(entry.data.level);
    if (entry.type !== "spell" || !(level >= 1)) continue;
    const item = spell(entry.id, entry.data);
    for (const [key, suffix] of [["damageFormula", "damage"], ["secondaryDamageFormula", "secondary-damage"], ["healingFormula", "healing"]] as const) {
      if (!entry.data[key]) continue;
      for (let slot = level; slot <= 9; slot++) {
        const rollId = entry.id === "hunters-mark" ? "feature-hunters-mark-damage" : `spell-${item.id}-${suffix}`;
        const formula = dnd5eSrdActionFormula(caster, [item], rollId, { spellSlotLevel: slot });
        expect(formula, `${entry.id} ${suffix} level ${slot}`).toBeTruthy();
        expect(() => parseFormula(formula!), `${entry.id} level ${slot}: ${formula}`).not.toThrow();
        checked++;
      }
    }
  }
  expect(checked).toBeGreaterThan(590);
});

it("rejects an unbound sheet variable without recording a roll or spending a slot", async () => {
  const store = new MemoryStateStore();
  store.state.actors.push(structuredClone(caster));
  const item = spell("bad-formula", { level: 1, damageFormula: "1d6+@prof-1", damageType: "cold" });
  store.state.items.push(item);
  store.save();
  store.flush();
  const before = structuredClone(store.state.rolls);
  const app = await buildApp({ store });
  try {
    const response = await app.inject({
      method: "POST", url: `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${caster.id}/roll`,
      headers: { "x-user-id": "usr_demo_gm", "idempotency-key": "unbound-field" },
      payload: { rollId: "spell-" + item.id + "-damage", spellSlotLevel: 9, consumeResources: true, prepare: true, commit: false },
    });
    expect(response.statusCode, response.body).toBe(400);
    expect(response.json()).toMatchObject({ error: "missing_dice_binding", message: expect.stringContaining("@prof-1") });
    expect(store.state.rolls).toEqual(before);
    expect(store.state.actors.find((actor) => actor.id === caster.id)!.data.spellSlots).toEqual(caster.data.spellSlots);
  } finally {
    await app.close();
  }
});

it("rolls current and already-saved multi-part spells from the actor sheet with the selected slot", async () => {
  const store = new MemoryStateStore();
  store.state.actors.push(structuredClone(caster));
  const app = await buildApp({ store });
  try {
    for (const [id, old, formula, breakdown] of [
      ["flame-strike", "1d6 fire + 1d6 radiant", "5d6+5d6+8d6", { fire: "5d6+4d6", radiant: "5d6+4d6" }],
      ["ice-storm", "1d10 bludgeoning", "2d10+4d6+5d10", { bludgeoning: "2d10+5d10", cold: "4d6" }],
      ["wall-of-ice", "2d6 initial and 1d6 secondary", "10d6+6d6", undefined],
    ] as const) {
      for (const legacy of [false, true]) {
        const data = structuredClone(dnd5eSrdCompendiumEntry(id)!.data);
        if (legacy) {
          data.upcastFormula = old;
          delete data.upcastDamageBreakdown;
          delete data.secondaryUpcastFormula;
        }
        const item = spell(id, data);
        store.state.items = [item];
        const rollId = "spell-" + item.id + "-damage";
        const response = await app.inject({
          method: "POST", url: `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${caster.id}/roll`,
          headers: { "x-user-id": "usr_demo_gm", "idempotency-key": `upcast-${id}-${legacy}` },
          payload: { rollId, spellSlotLevel: 9 },
        });
        expect(response.statusCode, response.body).toBe(200);
        expect(response.json().roll.formula).toBe(formula);
        if (breakdown) {
          const roll = dnd5eSrdQuickRolls(caster, [item]).find((row) => row.id === rollId)!;
          const result = resolveDnd5eSrdAction({ actor: caster, roll, items: [item], options: { spellSlotLevel: 9 } });
          expect(result.action.metadata?.damageBreakdown).toEqual(breakdown);
        } else {
          expect(dnd5eSrdActionFormula(caster, [item], `spell-${item.id}-secondary-damage`, { spellSlotLevel: 9 })).toBe("5d6+3d6");
        }
      }
    }
  } finally {
    await app.close();
  }
});
