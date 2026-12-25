import type { Actor, Item } from "@open-tabletop/core";
import { stellarFrontiersCharacterTemplates, stellarFrontiersCompendiumEntry, stellarFrontiersSheet } from "../../../packages/system-sdk/src/index.js";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { CoreStatisticsSection } from "./actor-panel.js";
import { actorActionOptions } from "./actor-sheet-data.js";
import { actorActionSupportsEffect, actorCoreStatistics } from "./actor-sheet-model.js";

const at = "2026-07-01T12:00:00.000Z";
const base = { campaignId: "camp", systemId: "stellar-frontiers", createdAt: at, updatedAt: at };
const template = stellarFrontiersCharacterTemplates().find((entry) => entry.id === "breach-marine")!;
const actor = { ...base, id: "marine", name: "Vex", type: "character", permissions: {}, data: template.data } as Actor;
const items = template.items.map(({ entryId }) => {
  const { type, name, data } = stellarFrontiersCompendiumEntry(entryId)!;
  return { ...base, id: entryId, actorId: actor.id, type, name, data } as Item;
});

it("shows Defense, initiative and aptitude checks from the sheet", () => {
  const stats = actorCoreStatistics(stellarFrontiersSheet(actor, items));
  expect(stats.armorClass).toEqual({ value: 14, name: "Defense", label: "Base 10 · Pilot 1 · Boarding Armor 3" });
  expect(stats.abilities.map(({ label, modifier, save }) => [label, modifier, save])).toContainEqual(["Combat", 3, undefined]);
  const html = renderToStaticMarkup(<CoreStatisticsSection stats={stats} canRoll onRoll={() => {}} />);
  expect(html).toContain("Checks");
  expect(html).not.toContain("saves");
  expect(html).toContain("Combat check");
});

it("offers the same attack, contest and damage actions before and after the sheet loads", () => {
  const local = actorActionOptions(actor, items);
  const loaded = actorActionOptions(actor, items, stellarFrontiersSheet(actor, items).quickRolls);
  expect(loaded.map((action) => action.rollId).sort()).toEqual(local.map((action) => action.rollId).sort());
  for (const actions of [local, loaded]) {
    expect(actions).toContainEqual(expect.objectContaining({ rollId: "gear-rail-rifle-attack", description: "Rail Rifle Attack: 1d20+3 vs Defense" }));
    expect(actions.filter(actorActionSupportsEffect).map((action) => action.rollId)).toEqual(expect.arrayContaining(["gear-rail-rifle-damage", "talent-suppressing-fire-effect"]));
  }
});
