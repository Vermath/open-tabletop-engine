import type { Actor } from "@open-tabletop/api-contracts";
import { expect, it } from "vitest";
import { applyDnd5eSrdRest } from "./index.js";
import { timestampedFixture } from "./test-fixtures.js";

function partyMember(classes: { className: string; level: number }[], resources: Record<string, unknown>): Actor {
  const level = classes.reduce((sum, entry) => sum + entry.level, 0);
  return timestampedFixture({
    id: "hero", campaignId: "table", type: "character", name: "Fielder", systemId: "dnd-5e-srd", permissions: {},
    data: {
      class: classes[0]!.className, level, classes, attributes: { charisma: 16, constitution: 14 },
      hp: { current: 17, max: 46 }, hitDice: { current: level, max: level, size: "d8" }, resources,
    },
  });
}

it("checks Font of Inspiration by Bard level before recovering legacy pools", () => {
  const rest = (level: number, recovery: string) => applyDnd5eSrdRest(
    partyMember([{ className: "Bard", level }, { className: "Fighter", level: 2 }], {
      bardicInspiration: { current: 0, max: 3, recovery },
      secondWind: { current: 0, max: 2, recovery: "long" },
      actionSurge: { current: 0, max: 1 },
      keepsake: { current: 0, max: 2, recovery: "long" },
    }), "short",
  );
  const novice = rest(4, "short");
  expect(novice.data.resources).toMatchObject({
    bardicInspiration: { current: 0, recovery: "long" }, secondWind: { current: 1 },
    actionSurge: { current: 1, recovery: "short" }, keepsake: { current: 0 },
  });
  expect(novice.recovered.resources).toEqual({ secondWind: 1, actionSurge: 1 });
  const veteran = rest(5, "long");
  expect(veteran.recovered.resources).toEqual({ bardicInspiration: 3, secondWind: 1, actionSurge: 1 });
  expect(veteran.data.hp).toEqual({ current: 17, max: 46 });
});

it("restores the current class maximum, preserves one-use limits and leaves optional spending to the owner", () => {
  const actor = partyMember([{ className: "Monk", level: 4 }, { className: "Sorcerer", level: 5 }], {
    focus: { current: 0, max: 2 },
    uncannyMetabolism: { current: 0, max: 1, recovery: "short" },
    sorceryPoints: { current: 2, max: 5, recovery: "short" },
    sorcerousRestoration: { current: 1, max: 1 },
  });
  const before = structuredClone(actor);
  const personal = applyDnd5eSrdRest(actor, "short", { sorcerousRestoration: true });
  expect(personal.data.resources).toMatchObject({
    sorceryPoints: { current: 4 }, sorcerousRestoration: { current: 0 },
  });
  const short = applyDnd5eSrdRest(actor, "short", { sorcerousRestoration: false });
  expect(short.data.resources).toMatchObject({
    focus: { current: 4, max: 4 }, uncannyMetabolism: { current: 0 },
    sorceryPoints: { current: 2 }, sorcerousRestoration: { current: 1 },
  });
  expect(short.recovered.resources).toEqual({ focus: 4 });
  const long = applyDnd5eSrdRest(actor, "long");
  expect(long.data.resources).toMatchObject({
    focus: { current: 4, max: 4 }, uncannyMetabolism: { current: 1 }, sorceryPoints: { current: 5 },
  });
  expect(actor).toEqual(before);
});
