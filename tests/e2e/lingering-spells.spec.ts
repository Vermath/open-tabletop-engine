import { expect, type Locator, type Page } from "@playwright/test";
import type { Combat } from "../../packages/core/src/types.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { gmId, playerId, spellDialog, test } from "./spell-table.js";

type Table = Parameters<Parameters<typeof test>[2]>[0]["spellTable"];

/** The player's caster acts first, on a map with one enemy a few squares away. */
async function fight(gm: Page, table: Table, spellId: string, className = "Wizard") {
  const caster = await table.wizard("Starling", playerId, 100, { class: className, level: 9, spellSlots: Object.fromEntries(
    [1, 2, 3, 4, 5].map(level => ["level" + level, { current: 2, max: 2, recovery: "long" }])) });
  const guard = await table.wizard("Gatekeeper", gmId, 400);
  const spell = await caster.learn(spellId);
  await table.post<Combat>(table.url + "/combats", { expectedUpdatedAt: await table.version(), combatants: [caster, guard].map(({ token }, i) => ({
    id: "circle-" + i, actorId: token.actorId, tokenId: token.id, name: token.name, initiative: 18 - i, defeated: false,
  })) });
  await Promise.all([table.open(gm), table.open(table.player)]);
  const open = async (seat: Page, kind: "effect" | "damage" | "attack") => {
    await selectInspectorPanel(seat, "Actors");
    await seat.locator('[data-token-id="' + caster.token.id + '"]').click();
    const inspector = seat.locator(".inspector");
    await expect(inspector.getByRole("heading", { name: "Starling", exact: true })).toBeVisible();
    await inspector.getByRole("tab", { name: "Actions", exact: true }).click();
    // A sheet with a single action opens on it and has nothing to choose from.
    const actions = inspector.getByLabel("Choose an action");
    await expect(inspector.getByRole("button", { name: "Cast on map" }).or(actions).first()).toBeVisible();
    if (await actions.count()) await actions.selectOption("spell-" + spell.id + "-" + kind);
    await inspector.getByRole("region", { name: "Action resolution preview" }).getByRole("button", { name: "Cast on map" }).click();
    return spellDialog(seat);
  };
  const next = async () => {
    await selectInspectorPanel(gm, "Combat");
    await gm.getByRole("group", { name: "Turn controls" }).getByRole("button", { name: "Next turn" }).click();
  };
  return { caster, guard, spell, open, next };
}

/** Tap a place given in map pixels on a 1200 by 800 map. */
async function tap(map: Locator, x: number, y: number) {
  await expect(map).toBeInViewport({ ratio: 1 });
  const box = (await map.boundingBox())!;
  await map.click({ position: { x: box.width * x / 1200, y: box.height * y / 800 } });
}
const art = (page: Page, id: string) => page.locator('.beam-marks [data-spell-zone="' + id + '"]');

test("a player's Web goes up at once, catches a creature at the start of its turn and stays drawn for everyone", async ({ page: gm, spellTable }, info) => {
  const { player } = spellTable;
  const { guard, open, next } = await fight(gm, spellTable, "web");
  const aim = await open(player, "effect");
  await expect(aim).toContainText("dexterity save or restrained");
  await expect(aim).toContainText("Concentration, up to 1 hour");
  await tap(aim.getByRole("group", { name: /^Aim spell on map/ }), 420, 370);
  await expect(aim.locator('[data-spell-target="' + guard.token.id + '"]')).toHaveCount(1);
  if (process.env.OTTE_E2E_EVIDENCE) await player.screenshot({ path: info.outputPath("web-aim.png") });
  await aim.getByRole("button", { name: "Cast Web" }).click();
  await expect(aim).toHaveCount(0);
  await expect(art(player, "web")).toHaveCount(1);
  await expect(art(gm, "web")).toHaveCount(1);
  const sway = () => art(gm, "web").locator(".zone-breathe").first().evaluate(strands => getComputedStyle(strands).animationName);
  expect(await sway()).not.toBe("none");
  await gm.emulateMedia({ reducedMotion: "reduce" });
  expect(await sway()).toBe("none");
  await gm.emulateMedia({ reducedMotion: "no-preference" });

  await next();
  await gm.getByRole("button", { name: "Area saves · 1" }).click();
  const saves = gm.getByRole("dialog", { name: "Watched areas" });
  await expect(saves).toContainText("Turn started in area · Round 1");
  await expect(saves.getByLabel(/^Shared/)).toHaveCount(0);
  await saves.getByLabel("Save for Gatekeeper").selectOption("failure");
  await saves.getByLabel("GM note").fill("Rolled a 3.");
  await saves.getByRole("button", { name: "Review saves" }).click();
  await expect(saves).toContainText("1 caught · 0 got away");
  await saves.getByRole("button", { name: "Apply saves" }).click();
  await expect(saves.getByRole("region", { name: "Applied spell" })).toContainText("Strength (Athletics) check breaks free");
  if (process.env.OTTE_E2E_EVIDENCE) await gm.screenshot({ path: info.outputPath("web-applied.png") });
  await saves.getByRole("button", { name: "Back to table" }).click();
  await expect(gm.locator('[data-token-id="' + guard.token.id + '"] .token-conditions')).toHaveAttribute("title", "Restrained");
  expect((await guard.read()).data.hp).toMatchObject({ current: 40 });
  if (process.env.OTTE_E2E_EVIDENCE) await player.screenshot({ path: info.outputPath("web-table.png") });
});

test("Misty Step moves the player's own piece to a free square, and undo brings it and the slot back", async ({ page: gm, spellTable }) => {
  const { player } = spellTable;
  const { caster, open } = await fight(gm, spellTable, "misty-step");
  const aim = await open(player, "effect");
  const map = aim.getByRole("group", { name: /^Aim spell on map/ });
  const cast = aim.getByRole("button", { name: "Cast Misty Step" });
  await tap(map, 425, 375);
  await expect(aim.locator('[data-spell-landing="blocked"]')).toHaveCount(1);
  await expect(aim).toContainText("Choose an empty square.");
  await expect(cast).toBeDisabled();
  await tap(map, 232, 468);
  await expect(aim.locator('[data-spell-landing="clear"]')).toHaveCount(1);
  await cast.click();
  await expect(aim).toHaveCount(0);
  const left = (page: Page) => page.locator('[data-token-id="' + caster.token.id + '"]').evaluate(piece => Math.round(parseFloat((piece as HTMLElement).style.left) * 12));
  await expect.poll(() => left(gm)).toBe(202);
  expect((await caster.read()).data.spellSlots).toMatchObject({ level2: { current: 1 } });
  await player.getByRole("button", { name: /^Undo/ }).first().click();
  await expect.poll(() => left(gm)).toBe(102);
  expect((await caster.read()).data.spellSlots).toMatchObject({ level2: { current: 2 } });
});

test("a GM draws a Wall of Fire between two taps and burns whoever ends a turn on its hot side", async ({ page: gm, spellTable }, info) => {
  const { guard, open, next } = await fight(gm, spellTable, "wall-of-fire");
  const aim = await open(gm, "damage");
  const map = aim.getByRole("group", { name: /^Place spell areas/ });
  await expect(aim).toContainText("Tap where the wall starts.");
  await tap(map, 300, 350);
  await expect(aim).toContainText("Tap where the wall ends.");
  await tap(map, 600, 350);
  await expect(aim.locator('[data-spell-zone="wall-of-fire"]')).toHaveCount(1);
  if (process.env.OTTE_E2E_EVIDENCE) await gm.screenshot({ path: info.outputPath("wall-aim.png") });
  await aim.getByRole("button", { name: "Review cast" }).click();
  await expect(aim).toContainText("0 in the area");
  await aim.getByLabel("Resolution on this device").selectOption("fast");
  await aim.getByRole("button", { name: "Roll and apply now" }).click();
  await aim.getByRole("button", { name: "Back to table" }).click();
  await expect(art(spellTable.player, "wall-of-fire")).toHaveCount(1);
  await next();
  await next();
  await gm.getByRole("button", { name: "Area saves · 1" }).click();
  const zone = gm.getByRole("dialog", { name: "Watched areas" });
  await expect(zone).toContainText("5d8 fire · No save");
  await expect(zone.getByLabel("Save for Gatekeeper")).toHaveCount(0);
  await zone.getByLabel("Shared fire damage").fill("20");
  await zone.getByLabel("GM note").fill("Physical dice.");
  await zone.getByRole("button", { name: "Review damage" }).click();
  await zone.getByRole("button", { name: "Apply damage" }).click();
  await expect(zone.getByRole("region", { name: "Applied spell" })).toContainText("40 → 20 HP");
  expect((await guard.read()).data.hp).toMatchObject({ current: 20 });
});

test("a summoned pack belongs to its caster's player, carries its danger along and leaves with the spell", async ({ page: gm, spellTable }, info) => {
  const { player } = spellTable;
  const { caster, open } = await fight(gm, spellTable, "conjure-animals", "Druid");
  const aim = await open(player, "damage");
  await tap(aim.getByRole("group", { name: /^Aim spell on map/ }), 255, 505);
  await expect(aim.locator('[data-spell-landing="clear"]')).toHaveCount(1);
  await aim.getByRole("button", { name: "Cast Conjure Animals" }).click();
  const pack = player.getByRole("button", { name: /token Spectral pack/ });
  await expect(pack.locator(".token-label svg")).toHaveCount(1);
  await expect(art(player, "conjure-animals")).toHaveCount(1);
  await expect(gm.getByRole("button", { name: "Watched areas · 1" })).toBeVisible();
  await pack.click();
  // The map takes the next step once the last one is saved.
  await pack.press("ArrowRight");
  await expect(player.getByRole("status").filter({ hasText: "Spectral pack moved" })).toHaveCount(1);
  await pack.press("ArrowRight");
  await expect(gm.getByRole("button", { name: "Area saves · 1" })).toBeVisible();
  if (process.env.OTTE_E2E_EVIDENCE) await player.screenshot({ path: info.outputPath("pack.png") });

  await selectInspectorPanel(player, "Actors");
  await player.locator('[data-token-id="' + caster.token.id + '"]').click();
  await player.locator(".inspector").getByRole("button", { name: "Review ending concentration" }).click();
  const confirm = player.getByRole("dialog", { name: "End concentration for Starling?" });
  await confirm.getByRole("button", { name: "End concentration" }).click();
  await expect(pack).toHaveCount(0);
  await expect(art(gm, "conjure-animals")).toHaveCount(0);
});
