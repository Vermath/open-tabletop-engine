import type { DndControlledCreatureActionHandoff, DndControlledCreatureCreateRequest } from "@open-tabletop/core";
import type { Item } from "@open-tabletop/api-contracts";
import { createTimestamped } from "@open-tabletop/core";
import { buildDndCustomContent, dnd5eSrdQuickRolls, missingHomebrewAbilities } from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import { campaign, campaignId, gm } from "./fixtures/area-spells.js";
import { fight, headers } from "./fixtures/spell-fight.js";

type Fight = Awaited<ReturnType<typeof fight>>;
const system = campaign + "/systems/dnd-5e-srd";
const demon = (hitPoints: number, damageFormula = "1d8+3") => ({
  size: "medium", creatureType: "Fiend", armorClass: 13, hitPoints, hitDice: "4d8", challengeRating: "1", proficiencyBonus: 2, speed: { walk: 40 },
  abilities: { strength: 16, dexterity: 12, constitution: 14, intelligence: 8, wisdom: 10, charisma: 10 },
  actions: [
    { name: "Cleave", description: "A heavy blow.", attackBonus: 3, range: "reach 5 ft.", damageFormula, damageType: "slashing" },
    { name: "Fel Breath", description: "A burst of flame.", damageFormula: "2d6", damageType: "fire", save: { ability: "dexterity", dc: 10, success: "half" } },
  ],
});
const build = (name: string, abilities: Array<{ name: string; ability: object }>) => buildDndCustomContent({
  id: "campaign-item:" + name.toLowerCase(), kind: "feat", name, summary: "From a book.", sourceName: "Test book", sourceVersion: "1", contentVersion: "1",
  license: { usage: "private_home_game", name: "Private" }, data: { description: "Text", category: "origin", benefits: abilities.map((row) => ({ ...row, description: "Text" })) },
});

function give(t: Fight, abilities: Parameters<typeof build>[1]): Item[] {
  const draft = build("Fel Pact", abilities);
  if (!draft.ok) throw new Error(JSON.stringify(draft.errors));
  t.caster.data.dnd5eHomebrew = [draft.entry];
  t.caster.data.feats = ["Fel Pact"];
  const items = missingHomebrewAbilities(t.caster, t.state.items).map((row): Item => createTimestamped("item", {
    campaignId, systemId: t.caster.systemId, actorId: t.caster.id, ...row }));
  t.state.items.push(...items);
  return items;
}
async function use(t: Fight, item: Item, key: string) {
  const response = await t.app.inject({ method: "POST", url: system + "/actors/" + t.caster.id + "/roll", headers: { ...headers(gm), "idempotency-key": "creature-" + key },
    payload: { rollId: "spell-" + item.id + "-effect", prepare: true, consumeResources: true,
      controlledCreature: { sceneId: t.state.tokens.find((row) => row.actorId === t.caster.id)!.sceneId, token: { x: 0, y: 0, width: 50, height: 50, disposition: "friendly" } } } });
  expect(response.statusCode, response.body.slice(0, 500)).toBe(200);
  return response.json().controlledCreatureHandoff as DndControlledCreatureActionHandoff;
}
async function place(t: Fight, request: DndControlledCreatureCreateRequest, key: string) {
  const preview = await t.app.inject({ method: "POST", url: system + "/controlled-creatures/preview", headers: headers(gm), payload: request });
  if (preview.statusCode !== 200 || !preview.json().ready) return preview;
  return t.app.inject({ method: "POST", url: system + "/controlled-creatures", headers: { ...headers(gm), "idempotency-key": "creature-" + key },
    payload: { request, previewToken: preview.json().previewToken, expectedUpdatedAt: preview.json().requiredRevisions } });
}

describe("creatures from a book", () => {
  it("keeps forms apart when their names look alike", async () => {
    const t = await fight();
    const names = ["Fire Wolf", "Fire-Wolf", "火狼", "水狼"];
    const [summon] = give(t, [{ name: "Call Pack", ability: { timing: "action", range: "30 ft", creature: {
      kind: "companion", forms: names.map((name, index) => ({ name, statBlock: demon(10 + index) })) } } }]);
    const { forms } = await use(t, summon!, "pack");
    expect(forms!.map((row) => row.name)).toEqual(names);
    expect(new Set(forms!.map((row) => row.id)).size).toBe(4);
    const last = forms!.at(-1)!;
    const handoff = await use(t, summon!, "pack-again");
    const request = { ...handoff.prefill, actor: { ...(handoff.prefill as DndControlledCreatureCreateRequest).actor, name: last.name, data: last.data } } as DndControlledCreatureCreateRequest;
    const placed = await place(t, request, "pack-place");
    expect(placed.statusCode, placed.body.slice(0, 500)).toBe(200);
  });

  it("summons a demon that grows with its owner, one at a time, and rejects changed numbers", async () => {
    const t = await fight();
    const [summon] = give(t, [{ name: "Summon Demon", ability: { timing: "action", range: "30 ft", creature: {
      kind: "companion", usesCallerBonus: true, perLevel: { above: 3, hitPoints: 5, armorClass: 1, damage: 1 },
      forms: [{ name: "Felguard", statBlock: demon(30) }, { name: "Imp", statBlock: demon(12) }] } } }]);
    const level = Number(t.caster.data.level);
    const handoff = await use(t, summon!, "demon");
    expect(handoff).toMatchObject({ status: "supported", prefill: { kind: "persistent_companion", duration: { mode: "persistent" }, initiative: { mode: "shared" }, command: { required: false } } });
    expect(handoff.forms!.map((row) => row.name)).toEqual(["Felguard", "Imp"]);
    const guard = handoff.forms![0]!;
    expect(guard.data).toMatchObject({ armorClass: 13 + level - 3, hp: { max: 30 + 5 * (level - 3) }, speed: 40 });
    const [cleave, breath] = (guard.data.monster as { statBlock: { actions: Array<{ attackBonus: number; damageFormula: string; save: { dc: number } }> } }).statBlock.actions;
    expect(cleave!.damageFormula).toBe("1d8+" + (level));
    expect(breath!.save.dc).toBe(cleave!.attackBonus + 8);
    expect(cleave!.attackBonus).toBeGreaterThan(3);
    const request = { ...handoff.prefill } as DndControlledCreatureCreateRequest;
    const forged = structuredClone(request);
    forged.actor.data.armorClass = 30;
    expect((await place(t, forged, "forged")).statusCode).toBe(409);
    const placed = await place(t, request, "place");
    expect(placed.statusCode, placed.body.slice(0, 500)).toBe(200);
    const creature = t.store.state.actors.find((row) => row.id === placed.json().records[0].linkedActorId)!;
    expect(dnd5eSrdQuickRolls(creature, []).map((row) => row.id)).toContain("monster-cleave-attack");
    for (const row of t.store.state.combats) row.active = false;
    const again = await place(t, (await use(t, summon!, "second")).prefill as DndControlledCreatureCreateRequest, "second-place");
    expect(again.body).toContain("Dismiss the caster’s existing companion");
  });

  it("changes its user's shape, keeps Hit Points when told to, and changes back", async () => {
    const t = await fight();
    const [shape] = give(t, [{ name: "Metamorphosis", ability: { timing: "bonus", range: "Self", duration: "1 minute", creature: {
      kind: "transformation", keepsHitPoints: true, forms: [{ name: "Demon Form", statBlock: demon(60) }] } } }]);
    const before = structuredClone(t.caster);
    const handoff = await use(t, shape!, "shape");
    expect(handoff).toMatchObject({ status: "supported", manualChoices: [], prefill: { kind: "transformation", transformation: { hpCarryover: "preserve", equipmentCarryover: "suppress" } } });
    const placed = await place(t, handoff.prefill as DndControlledCreatureCreateRequest, "shape-place");
    expect(placed.statusCode, placed.body.slice(0, 500)).toBe(200);
    const live = () => t.store.state.actors.find((row) => row.id === t.caster.id)!;
    expect(live()).toMatchObject({ name: "Demon Form", data: { armorClass: 13, hp: before.data.hp, speed: 40 } });
    const record = placed.json().records[0];
    const list = await t.app.inject({ method: "GET", url: system + "/controlled-creatures", headers: headers(gm) });
    const entry = list.json().records.find((row: { record: { id: string } }) => row.record.id === record.id);
    const ended = await t.app.inject({ method: "POST", url: system + "/controlled-creatures/" + t.caster.id + "/end", headers: { ...headers(gm), "idempotency-key": "creature-back" },
      payload: { reason: "dismissed", expectedUpdatedAt: entry.requiredRevisions } });
    expect(ended.statusCode, ended.body.slice(0, 500)).toBe(200);
    expect(live()).toMatchObject({ name: before.name, data: { feats: ["Fel Pact"], attributes: before.data.attributes } });
  });

  it("explains what is missing from a creature", () => {
    const wrong = build("Broken", [{ name: "Call", ability: { timing: "action", range: "Self", damageFormula: "1d6", damageType: "fire", creature: {
      kind: "transformation", forms: [{ name: "A", statBlock: { ...demon(5), armorClass: 99 } }, { name: "B", statBlock: demon(5) }] } } }]);
    expect(wrong.ok).toBe(false);
    expect(wrong.ok ? [] : wrong.errors.map((row) => row.path)).toEqual(expect.arrayContaining([
      "data.benefits.0.ability.creature.forms", "data.benefits.0.ability.creature", "data.benefits.0.ability.creature.forms.0.statBlock.armorClass"]));
  });
});
