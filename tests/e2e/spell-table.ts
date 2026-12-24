import { randomUUID } from "node:crypto";
import { expect, test as base, type APIResponse, type Page } from "@playwright/test";
import type { Actor, Campaign, Combat, Item, Scene, Token } from "../../packages/core/src/types.js";
import { dnd5eSrdCompendiumEntry } from "../../packages/system-sdk/src/index.js";
import { temporaryChat } from "./chat-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, tableApi } from "./table-seats.js";

export const spellDialog = (page: Page) => page.getByRole("dialog", { name: "Area spells", exact: true });
export const playerId = "usr_demo_player";
export const gmId = "usr_demo_gm";

export async function json<T>(response: Promise<APIResponse>): Promise<T> {
  const value = await response;
  await expect(value).toBeOK();
  return value.json();
}

export const test = base.extend<{ spellTable: Awaited<ReturnType<typeof game>> }>({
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
    if (sacred) await expect(spellDialog(seat).getByText("Cantrip · no slot", { exact: true })).toBeVisible();
    else await expect(spellDialog(seat).getByLabel("Cast with")).toHaveValue(use ?? (meteors ? "9" : "4"));
    return { caster, guard, hidden };
  }
  return { player, start, wizard, post, version, open, scene, sceneUrl, url: table.url, campaignId: table.id, title };
}
