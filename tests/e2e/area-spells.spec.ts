import { randomUUID } from "node:crypto";
import { expect, test as base, type APIResponse, type Locator, type Page } from "@playwright/test";
import type { Actor, Campaign, Combat, CombatZone, Item, Scene, Token } from "../../packages/core/src/types.js";
import { dnd5eSrdCompendiumEntry } from "../../packages/system-sdk/src/index.js";
import { temporaryChat } from "./chat-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, tableApi } from "./table-seats.js";

const dialog = (page: Page) => page.getByRole("dialog", { name: "Area spells", exact: true });
const playerId = "usr_demo_player";
const gmId = "usr_demo_gm";

async function clickGatekeeper(map: Locator) {
  // The map is sized again when the dialog opens. A click waits for a
  // stable target, but its local offset would still use the earlier size.
  await expect(map).toBeInViewport({ ratio: 1 });
  const box = await map.boundingBox();
  await map.click({ position: { x: box!.width * 625 / 1200, y: box!.height * 375 / 800 } });
}

async function json<T>(response: Promise<APIResponse>): Promise<T> {
  const value = await response;
  await expect(value).toBeOK();
  return value.json();
}

const test = base.extend<{ spellTable: Awaited<ReturnType<typeof game>> }>({
  spellTable: async ({ page, browser, baseURL }, use) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1450, height: 940 });
    const context = await browser.newContext({ baseURL, viewport: { width: 1400, height: 910 } });
    const player = await context.newPage();
    const errors: string[] = [];
    for (const seat of [page, player]) {
      seat.on("pageerror", error => errors.push(error.message));
      seat.on("console", message => {
        if (message.type() === "error" && message.text().includes("Cannot update a component")) errors.push(message.text());
      });
    }
    const title = "Cinder court " + randomUUID().slice(0, 8);
    const table = await temporaryChat(page, title);
    try {
      await table.invitePlayer(player);
      await use(await game(page, player, title, table));
      // Let both seats leave before deleting the campaign. Force-closing a
      // Firefox context can interrupt a render while the last updates arrive.
      await Promise.all([page.goto("about:blank"), player.goto("about:blank")]);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
      await table.remove();
    }
  },
});

async function game(gm: Page, player: Page, title: string, table: Awaited<ReturnType<typeof temporaryChat>>) {
  const post = <T>(path: string, data: object) =>
    json<T>(gm.request.post(path, { headers: { "idempotency-key": randomUUID() }, data }));
  const version = async () => (await json<Campaign>(gm.request.get(table.url))).updatedAt;
  const scene = (await json<Scene[]>(gm.request.get(table.url + "/scenes"))).find(scene => scene.active)!;
  const sceneUrl = tableApi + "/scenes/" + scene.id;
  async function wizard(name: string, ownerUserId: string, x: number, data: object = {}, hidden = false, publicName = name) {
    const actor = await post<Actor>(table.url + "/actors", {
      name: publicName, type: "character", systemId: "dnd-5e-srd", ownerUserId, expectedUpdatedAt: await version(),
      data: {
        class: "Wizard", level: 7, hp: { current: 40, max: 40 }, proficiencyBonus: 3,
        attributes: { strength: 10, dexterity: 12, constitution: 14, intelligence: 18, wisdom: 10, charisma: 10 },
        spellSlots: { level3: { current: 2, max: 3, recovery: "long" }, level4: { current: 1, max: 1, recovery: "long" } },
        ...data,
      },
    });
    const token = await post<Token>(sceneUrl + "/tokens", {
      name, actorId: actor.id, x, y: 350, width: 50, height: 50, hidden,
      expectedUpdatedAt: (await json<Scene>(gm.request.get(sceneUrl))).updatedAt,
    });
    return {
      token,
      read: () => json<Actor>(gm.request.get(tableApi + "/actors/" + actor.id)),
      async learn(id: string, grant: object = {}) {
        const entry = dnd5eSrdCompendiumEntry(id)!;
        return post<Item>(table.url + "/items", {
          type: "spell", systemId: actor.systemId, actorId: actor.id, name: entry.name,
          data: { ...entry.data, compendiumId: id, prepared: true, ...grant }, expectedUpdatedAt: await version(),
        });
      },
    };
  }
  async function open(page: Page) {
    await page.goto(table.live);
    await expectCurrentCampaign(page, title);
    await expect(page.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    await expect(page.locator("#table-battle-map")).toBeVisible();
  }
  async function start(
    playerCasts: boolean,
    spellId: "moonbeam" | "fireball" | "magic-missile" | "scorching-ray" | "meteor-swarm" | "sacred-flame" = "fireball",
    use?: "feature",
  ) {
    const beam = spellId === "moonbeam";
    const missiles = spellId === "magic-missile";
    const meteors = spellId === "meteor-swarm";
    const sacred = spellId === "sacred-flame";
    const caster = await wizard("Starling", playerCasts ? playerId : gmId, 100, sacred ? { class: "Cleric" } : beam ? { class: "Druid" } : meteors ? {
      level: 17, proficiencyBonus: 6, spellSlots: { level9: { current: 1, max: 1, recovery: "long" } },
    } : use ? { resources: { backgroundMagicInitiate: { current: 1, max: 1, recovery: "long" } } } : {});
    const guard = await wizard("Gatekeeper", playerCasts ? gmId : playerId, 600, { resistance: ["fire"], temporaryHitPoints: 2 });
    // The actor's roster name is public. Give the hidden token its own private label.
    const hidden = await wizard("Secret shadow", gmId, 700, { vulnerability: ["fire"] }, true, beam || missiles ? "Visitor" : undefined);
    if (!playerCasts && !beam) await guard.learn(missiles ? "shield" : "counterspell");
    if (!beam && !sacred) await caster.learn("burning-hands");
    const spell = await caster.learn(spellId, use ? {
      originFeatSpell: true, alwaysPrepared: true, spellcastingAbility: "intelligence",
      freeCastResource: "backgroundMagicInitiate", freeCastResourceLabel: "Magic Initiate",
    } : {});
    if (beam || missiles) {
      const combatants = [caster, guard].map(({ token }, i) => ({
        id: "circle-" + i, actorId: token.actorId, tokenId: token.id, name: token.name, initiative: 18 - i, defeated: false,
      }));
      await post<Combat>(table.url + "/combats", { expectedUpdatedAt: await version(), combatants });
    }
    await Promise.all([open(gm), open(player)]);
    const seat = playerCasts ? player : gm;
    await selectInspectorPanel(seat, "Actors");
    await seat.locator('[data-token-id="' + caster.token.id + '"]').click();
    const inspector = seat.locator(".inspector");
    await expect(inspector.getByRole("heading", { name: "Starling", exact: true })).toBeVisible();
    await inspector.getByRole("tab", { name: "Actions", exact: true }).click();
    await inspector.getByLabel("Choose an action").selectOption("spell-" + spell.id + (spellId === "scorching-ray" ? "-attack" : "-damage"));
    const preview = inspector.getByRole("region", { name: "Action resolution preview" });
    if (!meteors && !sacred) await preview.getByLabel("Spell slot or feature").selectOption(use ?? "4");
    await preview.getByRole("button", { name: "Cast on map" }).click();
    if (sacred) await expect(dialog(seat).getByText("Cantrip · no slot", { exact: true })).toBeVisible();
    else await expect(dialog(seat).getByLabel("Cast with")).toHaveValue(use ?? (meteors ? "9" : "4"));
    return { caster, guard, hidden };
  }
  return { player, start, campaignId: table.id, title };
}

test("a player upcasts Fireball on the map and a GM reviews hidden targets, adjusts, applies and undoes it", async ({ page: gm, spellTable }) => {
  const { player, start } = spellTable;
  const { caster, guard, hidden } = await start(true);
  const aim = dialog(player);
  const burst = aim.getByRole("group", { name: /^Aim spell on map/ });
  await clickGatekeeper(burst);
  await expect(aim.locator('[data-spell-target="' + guard.token.id + '"]')).toHaveCount(1);
  await aim.getByLabel("Center on").selectOption(guard.token.id);
  await burst.press("ArrowRight");
  await expect(aim).toContainText("55 / 150 ft");
  await burst.press("ArrowLeft");
  await expect(aim.locator("[data-spell-target]")).toHaveCount(1);
  await expect(aim).not.toContainText("Secret shadow");
  await aim.getByRole("button", { name: "Ask GM to resolve" }).click();
  await expect(aim).toContainText("Sent to the GM");
  await gm.getByRole("button", { name: "Area spells · 1" }).click();
  const review = dialog(gm);
  await expect(review).toContainText("8d6+1d6 fire");
  await expect(review.locator("[data-spell-target]")).toHaveCount(2);
  await review.getByRole("button", { name: "Roll and review" }).click();
  const preview = review.getByRole("region", { name: "Spell preview" });
  await expect(preview).toContainText("preview only", { ignoreCase: true });
  const rolled = await preview.innerText();
  await gm.reload();
  await expectCurrentCampaign(gm, spellTable.title);
  await gm.getByRole("button", { name: "Area spells · 1" }).click();
  await expect(preview).toHaveText(rolled, { useInnerText: true });
  await review.getByRole("button", { name: "Adjust rulings" }).click();
  await review.getByLabel("Shared fire damage").fill("24");
  await review.getByLabel("Save for Gatekeeper").selectOption("success");
  await review.getByLabel("Save for Secret shadow").selectOption("failure");
  const update = review.getByRole("button", { name: "Update review" });
  await expect(update).toBeDisabled();
  await review.getByLabel("GM note").fill("The party used physical dice.");
  await update.click();
  await expect(preview).toContainText("40 → 36 HP");
  await expect(preview).toContainText("40 → 0 HP");
  await expect(aim).not.toContainText("Secret shadow");
  expect((await caster.read()).data.spellSlots).toMatchObject({ level4: { current: 1 } });
  expect((await guard.read()).data.hp).toMatchObject({ current: 40 });
  await review.getByRole("button", { name: "Apply results" }).click();
  await expect(review.getByRole("region", { name: "Applied spell" })).toContainText("vulnerability");
  await expect(aim).toContainText(/check chat.*receipt/i);
  await expect(aim.getByRole("button", { name: "Withdraw spell" })).toHaveCount(0);
  expect((await caster.read()).data.spellSlots).toMatchObject({ level4: { current: 0 }, level3: { current: 2 } });
  expect((await guard.read()).data.hp).toMatchObject({ current: 36 });
  expect((await hidden.read()).data.hp).toMatchObject({ current: 0 });
  const log = await json<Array<{ body: string }>>(player.request.get(tableApi + "/chat/messages", { params: { campaignId: spellTable.campaignId } }));
  expect(log.at(-1)?.body).toMatch(/Fireball.*24 fire.*spent.*0 left.*Gatekeeper/);
  expect(log.at(-1)?.body).not.toMatch(/shadow|physical dice|HP|vulnerability/i);
  await review.getByRole("button", { name: "Back to table" }).click();
  await aim.getByRole("button", { name: "Close area spells" }).click();
  const target = gm.locator('#table-battle-map [data-token-id="' + guard.token.id + '"]');
  const slot = player.getByLabel("Spell slot or feature").locator('option[value="4"]');
  await expect(target).toHaveAccessibleDescription(/Health 90%/);
  await expect(slot).toContainText("0/1 left");
  await gm.getByRole("button", { name: "Undo last D&D rules change" }).click();
  await expect(target).toHaveAccessibleDescription(/Health 100%/);
  await expect(slot).toContainText("1/1 left");
  await expect.poll(async () => (await guard.read()).data.hp).toMatchObject({ current: 40 });
  expect((await caster.read()).data.spellSlots).toMatchObject({ level4: { current: 1 } });
  expect((await hidden.read()).data.hp).toMatchObject({ current: 40 });
});

test("Sacred Flame scales a player cantrip and asks for a save only on the assigned creature", async ({ page: gm, spellTable }) => {
  const { player, start } = spellTable;
  const { caster, guard, hidden } = await start(true, "sacred-flame");
  const aim = dialog(player);
  const choices = aim.getByRole("combobox", { name: "Assign target", exact: true });
  await expect(choices.locator("option").filter({ hasText: "Secret shadow" })).toHaveCount(0);
  await choices.selectOption(guard.token.id);
  await expect(aim).toContainText("1 of 1 target assigned");
  await aim.getByRole("button", { name: "Ask GM to resolve" }).click();
  await gm.getByRole("button", { name: "Area spells · 1" }).click();
  const review = dialog(gm);
  await expect(review).toContainText("2d8 radiant");
  await expect(review.getByLabel(/^Save for /)).toHaveCount(1);
  await review.getByLabel("Save for Gatekeeper").selectOption("failure");
  await review.getByLabel("Shared radiant damage").fill("11");
  await review.getByLabel("GM note").fill("Rolled at the table.");
  await review.getByRole("button", { name: "Roll and review" }).click();
  await expect(review.getByRole("region", { name: "Spell preview" })).toContainText("40 → 31 HP");
  await review.getByRole("button", { name: "Apply results" }).click();
  await expect(aim).toContainText(/check chat.*receipt/i);
  const log = await json<Array<{ body: string }>>(player.request.get(tableApi + "/chat/messages", { params: { campaignId: spellTable.campaignId } }));
  expect(log.at(-1)?.body).toMatch(/Sacred Flame.*11 radiant.*No spell slot spent.*Gatekeeper/);
  expect((await caster.read()).data.spellSlots).toMatchObject({ level4: { current: 1 }, level3: { current: 2 } });
  expect((await guard.read()).data.hp).toMatchObject({ current: 31 });
  expect((await hidden.read()).data.hp).toMatchObject({ current: 40 });
});

test("four Meteor Swarm centers share one save and typed hit per creature across overlapping spheres", async ({ page: gm, spellTable }) => {
  const { player, start } = spellTable;
  const { caster, guard, hidden } = await start(true, "meteor-swarm");
  const aim = dialog(player);
  const place = aim.getByRole("group", { name: /^Place spell areas/ });
  const submit = aim.getByRole("button", { name: "Ask GM to resolve" });
  await aim.getByLabel("Center on").selectOption(guard.token.id);
  await expect(aim.locator("[data-spell-footprint]")).toHaveCount(1);
  for (const key of ["ArrowRight", "ArrowDown", "ArrowLeft"]) {
    await expect(submit).toBeDisabled();
    await place.press(key);
    await place.press("Enter");
  }
  await expect(aim.locator("[data-spell-footprint]")).toHaveCount(4);
  await aim.getByRole("button", { name: "Undo last" }).click();
  await expect(submit).toBeDisabled();
  await place.press("ArrowLeft");
  await place.press("Enter");
  await expect(aim.locator("[data-spell-target]")).toHaveCount(1);
  await expect(aim).not.toContainText("Secret shadow");
  await submit.click();
  await gm.getByRole("button", { name: "Area spells · 1" }).click();
  const review = dialog(gm);
  await expect(review.locator("[data-spell-footprint]")).toHaveCount(4);
  await expect(review.locator("[data-spell-target]")).toHaveCount(2);
  await expect(review).toContainText("20d6 fire + 20d6 bludgeoning");
  await review.getByLabel("Resolution on this device").selectOption("manual");
  await review.getByLabel("Shared fire damage").fill("24");
  await review.getByLabel("Save for Gatekeeper").selectOption("success");
  await review.getByLabel("Save for Secret shadow").selectOption("success");
  await review.getByLabel("GM note").fill("Physical dice for both types.");
  const results = review.getByRole("button", { name: "Review results" });
  await expect(results).toBeDisabled();
  await review.getByLabel("Shared bludgeoning damage").fill("28");
  await results.click();
  const preview = review.getByRole("region", { name: "Spell preview" });
  await expect(preview).toContainText("12 fire · resistance → 6");
  await expect(preview).toContainText("12 fire · vulnerability → 24");
  await expect(preview).toContainText("40 → 22 HP");
  await expect(preview).toContainText("40 → 2 HP");
  expect((await caster.read()).data.spellSlots).toMatchObject({ level9: { current: 1 } });
  await review.getByRole("button", { name: "Apply results" }).click();
  await expect(review.getByRole("region", { name: "Applied spell" })).toContainText("2 affected");
  expect((await caster.read()).data.spellSlots).toMatchObject({ level9: { current: 0 } });
  expect((await guard.read()).data.hp).toMatchObject({ current: 22 });
  expect((await hidden.read()).data.hp).toMatchObject({ current: 2 });
  await expect(aim).toContainText(/check chat.*receipt/i);
  const log = await json<Array<{ body: string }>>(player.request.get(tableApi + "/chat/messages", { params: { campaignId: spellTable.campaignId } }));
  expect(log.at(-1)?.body).toMatch(/Meteor Swarm.*24 fire.*28 bludgeoning.*spent.*Gatekeeper/);
  expect(log.at(-1)?.body).not.toMatch(/shadow|physical dice|HP|vulnerability/i);
});

test("a phone seat answers a private Counterspell reaction and only its slot is spent on interruption", async ({ page: gm, spellTable }) => {
  const { player, start } = spellTable;
  await player.setViewportSize({ width: 390, height: 844 });
  const { caster, guard } = await start(false);
  const review = dialog(gm);
  await review.getByLabel("Center on").selectOption(guard.token.id);
  await review.getByRole("button", { name: "Review cast" }).click();
  await review.getByRole("button", { name: "Ask players to react · 1" }).click();
  const react = player.getByRole("button", { name: "React to spell · 1" });
  await expect(react).toBeInViewport();
  await react.click();
  const reply = dialog(player);
  await expect(reply).toContainText("Counterspell");
  await expect(reply).not.toContainText(/Fireball|Secret shadow/);
  expect(await reply.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await reply.getByRole("button", { name: "Use Counterspell" }).click();
  await expect(reply).toContainText("Offered Level 3 slot");
  await expect(review.getByLabel("Reaction from Gatekeeper")).toHaveValue("3");
  await review.getByLabel("Caster save against Gatekeeper").selectOption("failure");
  await review.getByLabel("GM note").fill("Rolled the Constitution save at the table.");
  await review.getByLabel("Resolution on this device").selectOption("fast");
  await review.getByRole("button", { name: "Roll and apply now" }).click();
  await expect(review).toContainText("Spell interrupted");
  await expect(review).toContainText("No spell slot spent");
  expect((await caster.read()).data.spellSlots).toMatchObject({ level4: { current: 1 } });
  expect((await guard.read()).data.spellSlots).toMatchObject({ level3: { current: 1 } });
  expect((await guard.read()).data.hp).toMatchObject({ current: 40 });
});

test("Moonbeam stays private until shared and prompts once on turn end and again when swept across a hidden creature", async ({ page: gm, spellTable }) => {
  const { player, start } = spellTable;
  const { caster, guard, hidden } = await start(false, "moonbeam");
  const cast = dialog(gm);
  await cast.getByLabel("Center on").selectOption(guard.token.id);
  await cast.getByRole("button", { name: "Review cast" }).click();
  await cast.getByLabel("Shared radiant damage").fill("10");
  await cast.getByLabel("Save for Gatekeeper").selectOption("failure");
  await cast.getByLabel("GM note").fill("Physical dice.");
  await cast.getByLabel("Resolution on this device").selectOption("fast");
  await cast.getByRole("button", { name: "Roll and apply now" }).click();
  await expect(cast.getByRole("region", { name: "Applied spell" })).toContainText("40 → 32 HP");
  await cast.getByRole("button", { name: "Back to table" }).click();
  const beam = (page: Page) => page.locator(".beam-marks [data-beam] > g > circle").first();
  const zones = gm.getByRole("dialog", { name: "Watched areas" });
  await expect(beam(gm)).toHaveAttribute("cx", "625");
  await expect(beam(player)).toHaveCount(0);
  await gm.getByRole("button", { name: "Watched areas · 1" }).click();
  await zones.getByRole("button", { name: "Show beam on map" }).click();
  await expect(beam(player)).toHaveAttribute("cx", "625");
  await expect(zones).toContainText("Beam visibility updated");
  await zones.getByRole("button", { name: "Close watched areas" }).click();

  await selectInspectorPanel(gm, "Combat");
  const next = gm.getByRole("group", { name: "Turn controls" }).getByRole("button", { name: "Next turn" });
  await next.click();
  await expect(gm.getByText("Gatekeeper is up", { exact: true })).toBeVisible();
  await next.click();
  const saves = gm.getByRole("button", { name: "Area saves · 1" });
  await saves.click();
  await expect(zones).toContainText("Turn ended in area · Round 1");
  await zones.getByLabel("Shared radiant damage").fill("10");
  await zones.getByLabel("Save for Gatekeeper").selectOption("success");
  await zones.getByLabel("GM note").fill("Rolled a successful Constitution save.");
  await zones.getByRole("button", { name: "Review saves" }).click();
  await expect(zones).toContainText("32 → 27 HP");
  await gm.reload();
  await expectCurrentCampaign(gm, spellTable.title);
  await saves.click();
  await expect(zones).toContainText("32 → 27 HP");
  await zones.getByRole("button", { name: "Apply saves" }).click();
  await expect(zones).toContainText("Results applied");
  await zones.getByRole("button", { name: "Back to table" }).click();
  expect((await guard.read()).data.hp).toMatchObject({ current: 27 });

  await gm.getByRole("button", { name: "Watched areas · 1" }).click();
  const aim = zones.getByRole("group", { name: /Aim spell on map/ });
  for (let i = 0; i < 4; i++) await aim.press("ArrowRight");
  await expect(zones).toContainText("20 / 60 ft");
  await expect(zones).toContainText("Secret shadow");
  await zones.getByRole("button", { name: "Move beam · Magic action" }).click();
  await expect(zones).toContainText("Beam moved. One Magic action spent");
  await expect(zones.getByLabel("Save for Visitor")).toBeVisible();
  await expect(beam(player)).toHaveAttribute("cx", "825");
  await expect(player.getByRole("button", { name: /Area saves/ })).toHaveCount(0);
  await expect(player.getByText(/Secret shadow/)).toHaveCount(0);
  const view = await json<{ combatZones: CombatZone[]; tokens: Token[]; combats: Combat[] }>(
    player.request.get(tableApi + "/campaigns/" + spellTable.campaignId + "/snapshot"));
  expect(view.combatZones).toEqual([{ id: expect.any(String), sceneId: caster.token.sceneId, point: { x: 825, y: 375 } }]);
  expect(view.tokens.some(row => row.id === hidden.token.id)).toBe(false);
  expect(JSON.stringify(view.combats)).not.toContain(hidden.token.id);
  await zones.getByRole("button", { name: "Skip this contact" }).click();
  await expect(zones).toContainText("Contact skipped");
  expect((await hidden.read()).data.hp).toMatchObject({ current: 40 });
  expect((await caster.read()).data.spellSlots).toMatchObject({ level4: { current: 0 }, level3: { current: 2 } });
});

test("a Magic Initiate use carries from Actions to three map darts and waits for GM approval", async ({ page: gm, spellTable }) => {
  const { player, start } = spellTable;
  const { caster, guard } = await start(true, "magic-missile", "feature");
  const aim = dialog(player);
  await expect(aim).toContainText("The feature use is spent even if the spell is interrupted.");
  await aim.getByRole("combobox", { name: "Assign target", exact: true }).selectOption(guard.token.id);
  await aim.getByRole("button", { name: "Add remaining 2" }).click();
  await expect(aim).toContainText("3 of 3 darts assigned");
  await aim.getByRole("button", { name: "Ask GM to resolve" }).click();
  await gm.getByRole("button", { name: "Area spells · 1" }).click();
  const review = dialog(gm);
  await expect(review).toContainText("Feature use · no slot");
  expect((await caster.read()).data.resources).toMatchObject({ backgroundMagicInitiate: { current: 1 } });
  await review.getByRole("button", { name: "Roll and review" }).click();
  await review.getByRole("button", { name: "Apply results" }).click();
  await expect(aim).toContainText(/check chat.*receipt/i);
  expect((await caster.read()).data).toMatchObject({
    resources: { backgroundMagicInitiate: { current: 0 } }, spellSlots: { level4: { current: 1 }, level3: { current: 2 } },
  });
  await expect(review.getByRole("region", { name: "Applied spell" })).toContainText("3d4+3 force");
});

test("split darts pause for a private Shield on a phone and spend each chosen slot once", async ({ page: gm, spellTable }) => {
  const { player, start } = spellTable;
  await player.setViewportSize({ width: 390, height: 844 });
  const { caster, guard, hidden } = await start(false, "magic-missile");
  const cast = dialog(gm);
  const map = cast.getByRole("group", { name: /^Assign spell targets/ });
  await clickGatekeeper(map);
  await expect(cast).toContainText("1 of 6 darts assigned");
  await expect(cast.getByText("Gatekeeper · 1 dart", { exact: true })).toBeVisible();
  await map.press("Enter");
  await expect(cast).toContainText("2 of 6 darts assigned");
  const submit = cast.getByRole("button", { name: "Review cast" });
  await expect(submit).toBeDisabled();
  await cast.getByRole("combobox", { name: "Assign target", exact: true }).selectOption(hidden.token.id);
  await cast.getByRole("button", { name: "Add one to Secret shadow" }).click();
  await cast.getByRole("button", { name: "Add remaining 2" }).first().click();
  await expect(cast).toContainText("6 of 6 darts assigned");
  await expect(cast).toContainText(/Gatekeeper · 4 darts\s+50 \/ 120 ft/, { useInnerText: true });
  await expect(cast).toContainText(/Secret shadow · 2 darts\s+60 \/ 120 ft/, { useInnerText: true });
  await submit.click();
  await cast.getByLabel("Resolution on this device").selectOption("fast");
  await cast.getByRole("button", { name: "Roll and apply now" }).click();
  await expect(cast.getByRole("button", { name: "Apply results" })).toBeDisabled();
  expect((await caster.read()).data.spellSlots).toMatchObject({ level4: { current: 1 } });
  await cast.getByRole("button", { name: "Ask players about Shield · 1" }).click();
  await player.getByRole("button", { name: "React to spell · 1" }).click();
  const reply = dialog(player);
  await expect(reply).not.toContainText(/Starling|Secret shadow|2 darts|4 darts|force damage/);
  await reply.getByRole("button", { name: "Use Shield" }).click();
  await expect(reply).toContainText("Offered Level 3 slot");
  await cast.getByRole("button", { name: "Preview Shield · Gatekeeper" }).click();
  await expect(cast.getByRole("region", { name: "Spell preview" })).toContainText("4 darts · shielded");
  expect((await guard.read()).data.spellSlots).toMatchObject({ level3: { current: 2 } });
  await cast.getByRole("button", { name: "Apply results" }).click();
  await expect(cast.getByRole("region", { name: "Applied spell" })).toContainText("2d4+2 force");
  await expect(reply).toContainText(/check chat.*receipt/i);
  expect((await caster.read()).data.spellSlots).toMatchObject({ level4: { current: 0 } });
  const protectedTarget = (await guard.read()).data;
  expect(protectedTarget.spellSlots).toMatchObject({ level3: { current: 1 } });
  expect(protectedTarget.hp).toMatchObject({ current: 40 });
  expect((await hidden.read()).data.hp).not.toMatchObject({ current: 40 });
});

test("a player upcasts Scorching Ray and the GM resolves a critical, misses and a hit from table dice", async ({ page: gm, spellTable }) => {
  const { player, start } = spellTable;
  const { caster, guard } = await start(true, "scorching-ray");
  const cast = dialog(player), review = dialog(gm);
  const select = cast.getByRole("combobox", { name: "Assign target", exact: true });
  await expect(select).toContainText("Gatekeeper");
  await expect(select).not.toContainText("Secret shadow");
  await select.selectOption(guard.token.id);
  await cast.getByRole("button", { name: "Add remaining 4" }).click();
  await cast.getByRole("button", { name: "Ask GM to resolve" }).click();
  await gm.getByRole("button", { name: "Area spells · 1" }).click();
  await review.getByLabel("Resolution on this device").selectOption("manual");
  for (let ray = 1; ray <= 5; ray++) {
    const suffix = " for Gatekeeper · ray " + ray;
    const natural = ray === 1 ? 20 : ray === 2 ? 16 : 1;
    await review.getByLabel("Natural d20" + suffix).fill(String(natural));
    await review.getByLabel("Attack total" + suffix).fill(String(natural + 7));
    if (natural !== 1) await review.getByLabel("Damage" + suffix).fill(ray === 1 ? "18" : "10");
  }
  await review.getByLabel("GM note").fill("Table dice");
  await review.getByRole("button", { name: "Review results" }).click();
  const preview = review.getByRole("region", { name: "Spell preview" });
  await expect(preview).toContainText("#1 · critical-hit");
  await expect(preview).toContainText("#5 · miss");
  await expect(preview).toContainText("33 → 28 HP");
  await review.getByRole("button", { name: "Apply results" }).click();
  await expect(cast).toContainText(/check chat.*receipt/i);
  expect((await caster.read()).data.spellSlots).toMatchObject({ level4: { current: 0 } });
  expect((await guard.read()).data.hp).toMatchObject({ current: 28 });
});
