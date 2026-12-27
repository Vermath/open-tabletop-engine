import { randomUUID } from "node:crypto";
import { expect, type BrowserContext, type Locator, type Page } from "@playwright/test";
import type { Actor, Combat, Item, Scene, Token } from "../../packages/core/src/types.js";
import { placeSceneToken, selectTestScene, test as base } from "./active-scene-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableApi, tableSeat } from "./table-seats.js";

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

/** One fighter and one ogre on an open floor, with the fighter up first. */
async function duel(gm: Page, scene: Scene, { threatId = "ogre", ...start }: { threatId?: string; monsterPilot?: string } = {}) {
  const campaignUrl = tableApi + "/campaigns/camp_demo";
  async function send<T>(method: "post" | "patch" | "delete", url: string, data?: object): Promise<T> {
    const response = await gm.request[method](url, { headers: { "idempotency-key": randomUUID() }, ...(data && { data }) });
    expect(response.ok(), url + " " + await response.text()).toBe(true);
    return response.json() as Promise<T>;
  }
  const read = async <T>(url: string) => (await gm.request.get(url)).json() as Promise<T>;
  const { actor: hero } = await send<{ actor: Actor }>("post", campaignUrl + "/systems/dnd-5e-srd/characters", { templateId: "fighter", name: "Rook", ownerUserId: "usr_demo_player" });
  const { actor: ogre } = await send<{ actor: Actor }>("post", campaignUrl + "/systems/dnd-5e-srd/monsters", { threatId, name: "Grub" });
  // Dice stay random, so make a hit as likely as the rules allow.
  await send("patch", tableApi + "/actors/" + ogre.id, { data: { ...ogre.data, armorClass: 1 }, manualOverrideReason: "An easy target", expectedUpdatedAt: ogre.updatedAt });
  const heroToken = await placeSceneToken(gm.request, scene.id, { name: "Rook", actorId: hero.id, ownerUserIds: ["usr_demo_player"], disposition: "friendly", x: 100, y: 250 });
  const ogreToken = await placeSceneToken(gm.request, scene.id, { name: "Grub", actorId: ogre.id, ownerUserIds: [], disposition: "hostile", x: 350, y: 250 });
  const campaign = await read<{ updatedAt: string }>(campaignUrl);
  const { combat } = await send<{ combat: Combat }>("post", campaignUrl + "/combats/start", {
    sceneId: scene.id, expectedUpdatedAt: campaign.updatedAt, ...start,
    participants: [{ tokenId: heroToken.id, initiativeMode: "manual", initiative: 20 }, { tokenId: ogreToken.id, initiativeMode: "manual", initiative: 5 }],
  });
  return {
    hero, ogre, heroToken, ogreToken, combat, items: await read<Item[]>(campaignUrl + "/items"),
    tokens: () => read<Token[]>(`${tableApi}/scenes/${scene.id}/tokens`),
    fight: async () => (await read<Combat[]>(campaignUrl + "/combats")).find((row) => row.id === combat.id)!,
    async end() {
      const row = await this.fight();
      if (row.active) await send("patch", `${tableApi}/combats/${combat.id}`, { active: false, expectedUpdatedAt: row.updatedAt });
      for (const id of [hero.id, ogre.id]) {
        const actor = await read<Actor>(tableApi + "/actors/" + id);
        await gm.request.delete(`${tableApi}/actors/${id}`, { headers: { "idempotency-key": randomUUID() }, params: { expectedUpdatedAt: actor.updatedAt } });
      }
    },
  };
}

// Playwright shares the browser between journeys. Close every phone, including
// seats whose login fails, so later games have no leftover sockets or boards.
const test = base.extend<{ seat: (who: "gm" | "player") => Promise<Page> }>({
  seat: async ({ browser }, use) => {
    const contexts: BrowserContext[] = [];
    try {
      await use(async (who) => {
        const context = await browser.newContext(phone);
        contexts.push(context);
        const page = await context.newPage();
        await tableSeat(page, who);
        return page;
      });
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  },
});

/** A natural 1 still misses. A miss changes nothing, so nobody has to confirm it. */
async function missed(page: Page, settled: Locator) {
  const miss = page.locator(".toast").getByText("Rook · Miss", { exact: true });
  await expect(miss.or(settled).first()).toBeVisible();
  return await miss.count() > 0;
}

const dock = (page: Page) => page.getByRole("region", { name: "Current turn", exact: true });

test("phone tracker hands keyboard focus to the selected piece and keeps Fit accessible", async ({ activeTestScene, seat }) => {
  const gm = await seat("gm");
  await selectTestScene(gm, activeTestScene);
  const table = await duel(gm, activeTestScene);
  try {
    const initiative = gm.getByRole("region", { name: "Turn order on the map" });
    const inspector = gm.locator("#workspace-inspector");
    const board = gm.locator(".scene-board");
    await expect(initiative).toBeVisible({ timeout: 20_000 });
    await expect(inspector).toBeHidden();
    await initiative.getByRole("button", { name: /^Round / }).press("Enter");
    await inspector.locator(".combatant-focus").filter({ hasText: "Grub" }).press("Enter");
    await expect(inspector).toBeHidden();
    await expect(board.locator(`[data-token-id="${table.ogreToken.id}"]`)).toBeFocused();

    const reset = gm.locator(".map-zoom-reset");
    const value = reset.locator(".map-zoom-value");
    await expect(reset.getByText("Fit", { exact: true })).toBeVisible();
    await expect(value).toHaveAttribute("aria-live", "polite");
    await expect(value).not.toHaveCSS("display", "none");
    const zoom = await value.textContent();
    await expect(reset).toHaveAccessibleName(`Fit · Reset battle map zoom from ${zoom}`);
    const layers = gm.locator(".map-layer-dock-toggle");
    await layers.press("Enter");
    await expect(reset).toHaveAccessibleName(`Reset battle map zoom from ${zoom}`);
    await layers.press("Enter");
    await reset.press("Enter");
    await expect(value).toHaveText("100%");
    await expect(layers).toBeFocused();

    const rook = initiative.getByRole("button", { name: /^Rook, initiative / });
    await rook.press("Enter");
    await expect(board.locator(`[data-token-id="${table.heroToken.id}"]`)).toHaveAttribute("aria-pressed", "true");
    await expect(reset).toBeVisible();
    await expect(rook).toBeFocused();
  } finally {
    await table.end();
  }
});

test("a phone keeps an explicit Live chat link open when combat starts during Prep", async ({ activeTestScene, seat }) => {
  const gm = await seat("gm");
  await selectTestScene(gm, activeTestScene);
  await gm.getByRole("button", { name: "Prep", exact: true }).tap();
  const prep = gm.locator(".workspace-prep");
  await expect(prep).toBeVisible();
  await expect(gm.locator('.session-pulse[data-connection-state="connected"]')).toHaveCount(1);
  const table = await duel(gm, activeTestScene);
  try {
    // Wait for Prep to receive the fight before following a same-document link.
    await expect(prep.locator(".initiative-strip")).toContainText("Rook", { timeout: 20_000 });
    const hash = `#/c/camp_demo/live/${activeTestScene.id}/panel/chat`;
    await gm.evaluate(target => { location.hash = target; }, hash);
    const message = gm.getByRole("textbox", { name: "Chat message", exact: true });
    await message.fill("Hold the gate");
    await expect(message).toHaveValue("Hold the gate");
    await expect(gm).toHaveURL(url => url.hash === hash);
  } finally {
    await table.end();
  }
});

test("an empty Play page leaves Combat pins reachable on your turn", async ({ activeTestScene, seat }) => {
  const gm = await seat("gm");
  const player = await seat("player");
  const hotbar = player.getByRole("group", { name: "Personal action hotbar" });
  const picker = hotbar.getByRole("combobox", { name: "Hotbar page" });
  const edit = hotbar.getByRole("button", { name: "Edit hotbar" });
  const shortcut = hotbar.getByRole("button", { name: /Slot 1: Message GMs/ });
  await hotbar.getByRole("button", { name: /^Actions for/ }).press("Shift+2");
  await edit.click();
  const dialog = player.getByRole("dialog", { name: "Edit hotbar" });
  await dialog.getByRole("combobox", { name: "Shortcut type" }).selectOption("chat");
  await dialog.getByRole("button", { name: "Pin to slot 1" }).click();
  await expect(picker).toHaveValue("Combat");
  await picker.selectOption("Play");
  await hotbar.getByRole("button", { name: "Show map tools" }).click();
  const table = await duel(gm, activeTestScene);
  try {
    await expect(dock(player)).toHaveAttribute("data-turn", "true", { timeout: 20_000 });
    await hotbar.getByRole("button", { name: "Show hotbar slots" }).tap();
    await expect(picker).toHaveValue("Play");
    await expect(hotbar.locator(".ready-actions")).toBeHidden();
    await picker.selectOption("Combat");
    await expect(shortcut).toBeInViewport({ ratio: 1 });
    await edit.press("Shift+1");
    await expect(picker).toHaveValue("Play");
    await edit.press("Shift+2");
    await expect(shortcut).toBeEnabled();
    await expect(dock(player).getByRole("button", { name: "End turn" })).toBeInViewport({ ratio: 1 });
  } finally {
    await table.end();
  }
});

test("a phone fights without leaving the map: walk in, strike, confirm, end the turn", async ({ activeTestScene, seat }) => {
  test.slow();
  const gm = await seat("gm");
  const table = await duel(gm, activeTestScene);
  try {
    await gm.getByRole("button", { name: activeTestScene.name }).first().click();
    const player = await seat("player");
    const bar = dock(player);
    await expect(bar).toBeVisible({ timeout: 20_000 });
    await expect(bar.getByRole("button", { name: "Grub, 25 feet away" })).toHaveAttribute("aria-pressed", "true");
    await expect(bar.getByRole("button", { name: "30 feet of movement left. Press to Dash." })).toBeVisible();

    // Nothing hides under the edge of the screen, and every control fits a thumb.
    const box = (await bar.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
    for (const button of await bar.locator("button:visible").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(40);

    const attack = bar.locator(".combat-dock-act").filter({ hasText: /Move \d+ ft and attack/ }).first();
    // The horizontal attack rail must still scroll into view in a short dock.
    await player.setViewportSize({ width: 410, height: 320 });
    await attack.tap({ trial: true });
    await player.setViewportSize(phone.viewport);
    await attack.click();
    const waiting = bar.getByText(/Waiting for the GM to confirm/);
    const miss = await missed(player, waiting);
    const moved = (await table.tokens()).find((row) => row.id === table.heroToken.id)!;
    expect(moved.x).toBeGreaterThan(table.heroToken.x);

    // The GM settles it from the map as well.
    const review = dock(gm);
    if (!miss) {
      await expect(review.getByText(/^Rook: /)).toBeVisible();
      await player.setViewportSize({ width: 320, height: 420 });
      await player.getByRole("button", { name: "Find token", exact: true }).tap({ trial: true });
      await player.getByRole("button", { name: "Plan move", exact: true }).tap({ trial: true });
      await player.setViewportSize(phone.viewport);
      // The approval and waiting rows share one scrollable dock. Neither
      // should push the map tools under initiative when the GM rotates.
      await gm.evaluate(() => { document.documentElement.dataset.textSize = "largest"; });
      for (const width of [520, 480, 410, 420]) {
        await gm.setViewportSize({ width, height: 320 });
        await gm.locator(".personal-hotbar .hotbar-switch").tap({ trial: true });
        await gm.locator(".toolbar .tool-more > summary").tap({ trial: true });
        await gm.getByRole("button", { name: "Board actions", exact: true }).tap({ trial: true });
      }
      await review.getByRole("button", { name: "Play this turn", exact: true }).tap({ trial: true });
      await review.getByRole("button", { name: "Reject", exact: true }).tap({ trial: true });
      await review.getByRole("button", { name: "Confirm", exact: true }).tap();
      // A trial tap retries until a toast disappears. Check the live hit
      // targets synchronously while the confirmation is still on screen.
      const receipt = gm.locator(".toast-success").filter({ hasText: / confirmed$/ });
      await expect(receipt).toBeVisible({ timeout: 15_000 });
      expect(await receipt.evaluate((message) => {
        const tools = document.querySelector(".toolbar .tool-more > summary")!;
        const { left, right, top, bottom } = tools.getBoundingClientRect();
        const y = (top + bottom) / 2;
        return !message.querySelector("button")?.getClientRects().length &&
          [left + 4, (left + right) / 2, right - 4].every(x => tools.contains(document.elementFromPoint(x, y)));
      })).toBe(true);
      await expect(waiting).toHaveCount(0, { timeout: 15_000 });
      await expect(bar.getByRole("button", { name: "End turn", exact: true })).toBeEnabled();
      await gm.setViewportSize(phone.viewport);
      await gm.evaluate(() => { document.documentElement.dataset.textSize = "system"; });
    }
    await expect(attack).toHaveCount(0);
    await expect(bar.getByText("Action used", { exact: true }).first()).toBeVisible();

    await expect(bar.getByRole("button", { name: /feet of movement left/ })).not.toHaveAccessibleName(/^30 /);
    await bar.getByRole("button", { name: "End turn", exact: true }).click();
    await expect.poll(async () => (await table.fight()).turnIndex).toBe(1);
    await expect(bar).toHaveCount(0);

    // Then it is the GM's turn with the ogre, on the same screen.
    await expect(review.getByRole("button", { name: /^Rook, / })).toBeVisible();
    await review.getByRole("button", { name: "End turn", exact: true }).click();
    await expect(bar.getByRole("button", { name: "30 feet of movement left. Press to Dash." })).toBeVisible();
  } finally {
    await table.end();
  }
});

test("the AI takes the monsters' turns and settles players' attacks", async ({ activeTestScene, seat }) => {
  test.slow();
  const gm = await seat("gm");
  const table = await duel(gm, activeTestScene, { monsterPilot: "fair", threatId: "giant-rat" });
  try {
    await gm.getByRole("button", { name: activeTestScene.name }).first().click();
    const player = await seat("player");
    const bar = dock(player);
    await expect(bar).toBeVisible({ timeout: 20_000 });
    await bar.getByRole("button", { name: "End turn", exact: true }).click();
    await expect(dock(gm).getByText("The AI is playing Grub.")).toBeVisible();
    // It comes over, swings and gives the turn back by itself.
    await expect.poll(async () => (await table.fight()).round, { timeout: 30_000 }).toBe(2);
    expect((await table.tokens()).find((row) => row.id === table.ogreToken.id)!.x).toBeLessThan(table.ogreToken.x);
    await expect(bar.getByRole("button", { name: /^Grub, \d+ feet away/ })).toBeVisible();
    await bar.locator(".combat-dock-act:enabled").first().click();
    if (await missed(player, player.locator(".toast").getByText(/^Rook · (Hit|Critical hit)/))) return;
    // Nobody at the table had to press Confirm.
    await expect.poll(async () => (await table.fight()).actions?.some((row) => row.actorId === table.hero.id && row.status === "confirmed")).toBe(true);
  } finally {
    await table.end();
  }
});

test("a GM hands the monsters to the AI while starting a fight, and takes them back", async ({ activeTestScene, seat }) => {
  test.slow();
  const gm = await seat("gm");
  // Only for its creatures. The fight itself starts from the dialog.
  const table = await duel(gm, activeTestScene, { threatId: "giant-rat" });
  try {
    await gm.request.patch(`${tableApi}/combats/${table.combat.id}`, { headers: { "idempotency-key": randomUUID() }, data: { active: false, expectedUpdatedAt: (await table.fight()).updatedAt } });
    await gm.getByRole("button", { name: activeTestScene.name }).first().click();
    await gm.getByRole("button", { name: "Show inspector", exact: true }).click();
    await selectInspectorPanel(gm, "Combat");
    await gm.getByRole("button", { name: "Review combatants" }).click();
    const dialog = gm.getByRole("dialog", { name: /^Review / });
    await dialog.getByRole("checkbox", { name: "Let the AI play the monsters" }).check();
    await expect(dialog.getByRole("radio", { name: "Fair", exact: true })).toBeChecked();
    await dialog.getByRole("radio", { name: "Gentle", exact: true }).click();
    await dialog.getByRole("checkbox", { name: "Roll for characters without totals" }).check();
    const started = gm.waitForRequest((request) => request.url().endsWith("/combats/start"));
    await dialog.getByRole("button", { name: /^Start combat \(\d+\)$/ }).click();
    expect((await started).postDataJSON()).toMatchObject({ monsterPilot: "gentle" });
    await expect(dialog).toBeHidden();
    // The map stays in view on a phone. The tracker has the same switch.
    await expect(gm.locator(".combat-dock")).toBeVisible();
    await gm.getByRole("button", { name: "Show inspector", exact: true }).click();
    await selectInspectorPanel(gm, "Combat");
    const pilot = gm.getByRole("checkbox", { name: "Let the AI play the monsters" });
    await expect(pilot).toBeChecked();
    // The box follows the table, so it clears once the host has answered.
    await pilot.click();
    await expect(pilot).not.toBeChecked();
    await expect.poll(async () => (await (await gm.request.get(tableApi + "/campaigns/camp_demo/combats")).json() as Combat[]).find((row) => row.active)?.monsterPilot).toBeUndefined();
  } finally {
    const fights = await (await gm.request.get(tableApi + "/campaigns/camp_demo/combats")).json() as Combat[];
    for (const row of fights.filter((entry) => entry.active)) await gm.request.patch(`${tableApi}/combats/${row.id}`, { headers: { "idempotency-key": randomUUID() }, data: { active: false, expectedUpdatedAt: row.updatedAt } });
    await table.end();
  }
});

test("another game's attack and damage are two presses, since its rules don't link them", async ({ activeTestScene, seat }) => {
  const gm = await seat("gm");
  const campaignUrl = tableApi + "/campaigns/camp_demo";
  async function post<T>(url: string, data: object): Promise<T> {
    const response = await gm.request.post(url, { headers: { "idempotency-key": randomUUID() }, data });
    expect(response.ok(), url + " " + await response.text()).toBe(true);
    return response.json() as Promise<T>;
  }
  const revision = async () => (await (await gm.request.get(campaignUrl)).json() as { updatedAt: string }).updatedAt;
  const crew = async (name: string, vitality: number) => post<Actor>(campaignUrl + "/actors", {
    expectedUpdatedAt: await revision(), systemId: "stellar-frontiers", type: "character", name,
    data: { aptitudes: { combat: 20, tech: 1, pilot: 1, science: 0, charm: 0 }, hp: { current: vitality, max: vitality }, strain: { current: 0, max: 6 }, resources: {}, conditions: [] },
  });
  const nova = await crew("Nova", 20), raider = await crew("Raider", 30);
  let combat: Combat | undefined;
  try {
    await post(`${campaignUrl}/systems/stellar-frontiers/actors/${nova.id}/compendium`, { entryId: "laser-carbine", expectedUpdatedAt: nova.updatedAt });
    const at = { ownerUserIds: [], y: 250 };
    const mine = await placeSceneToken(gm.request, activeTestScene.id, { ...at, name: "Nova", actorId: nova.id, disposition: "friendly", x: 100 });
    const theirs = await placeSceneToken(gm.request, activeTestScene.id, { ...at, name: "Raider", actorId: raider.id, disposition: "hostile", x: 200 });
    combat = await post<Combat>(campaignUrl + "/combats", { expectedUpdatedAt: await revision(), combatants: [mine, theirs].map((token, index) => ({ id: "turn-" + token.id, tokenId: token.id, actorId: token.actorId, name: token.name, initiative: 20 - index, defeated: false })) });
    await gm.getByRole("button", { name: activeTestScene.name }).first().click();
    const bar = dock(gm);
    await expect(bar).toBeVisible({ timeout: 20_000 });
    await bar.getByRole("button", { name: "Play this turn", exact: true }).click();
    const rolled = (kind: string) => gm.waitForResponse((response) => response.url().endsWith(`/actors/${nova.id}/roll`) && String(response.request().postDataJSON().rollId).endsWith(kind));
    const attack = rolled("-attack");
    await bar.getByRole("button", { name: /^Laser Carbine/ }).click();
    expect((await attack).status()).toBe(200);
    const damage = rolled("-damage");
    await bar.getByRole("button", { name: /^Roll damage/ }).click();
    expect((await damage).status()).toBe(200);
    await expect.poll(async () => ((await (await gm.request.get(tableApi + "/actors/" + raider.id)).json() as Actor).data.hp as { current: number }).current).toBeLessThan(30);
  } finally {
    const fight = (await (await gm.request.get(campaignUrl + "/combats")).json() as Combat[]).find((row) => row.id === combat?.id);
    if (fight?.active) await gm.request.patch(`${tableApi}/combats/${fight.id}`, { headers: { "idempotency-key": randomUUID() }, data: { active: false, expectedUpdatedAt: fight.updatedAt } });
    for (const { id } of [nova, raider]) {
      const now = await (await gm.request.get(tableApi + "/actors/" + id)).json() as Actor;
      await gm.request.delete(`${tableApi}/actors/${id}`, { headers: { "idempotency-key": randomUUID() }, params: { expectedUpdatedAt: now.updatedAt } });
    }
  }
});

test("map tools leave the full turn controls clickable before and after taking over", async ({ activeTestScene, seat }) => {
  test.slow();
  const gm = await seat("gm");
  const table = await duel(gm, activeTestScene);
  try {
    await gm.locator(".scene-tab").filter({ hasText: activeTestScene.name }).first().click();
    const turn = dock(gm);
    const play = turn.getByRole("button", { name: "Play this turn", exact: true });
    const end = turn.getByRole("button", { name: "End turn", exact: true });
    const zoom = gm.locator(".map-zoom-value");
    await expect(play).toBeVisible({ timeout: 20_000 });
    const originalZoom = await zoom.textContent();
    for (const phase of ["waiting", "playing"]) {
      for (const [width, height] of [[390, 844], [568, 320], [844, 390], [900, 600], [901, 600], [915, 412], [1024, 768],
        [1280, 720], [1920, 1080], [1440, 900]] as const) {
        await gm.setViewportSize({ width, height });
        if (width <= 900 && height <= 520) {
          const scene = gm.getByRole("button", { name: "Show scene", exact: true });
          if (await scene.isVisible()) await scene.tap();
        }
        await expect(end).toBeInViewport({ ratio: 1 });
        if (phase === "waiting") {
          await expect(play).toBeInViewport({ ratio: 1 });
          if (width <= 900 && height <= 520) {
            // On short screens the Actions switch shares the map's grid cell.
            await gm.locator(".personal-hotbar .hotbar-switch").tap({ trial: true });
          }
        }
        await expect.poll(() => turn.evaluate((bar) => {
          const layer = document.querySelector(".map-layer-dock")!.getBoundingClientRect();
          const row = bar.getBoundingClientRect();
          if (layer.bottom > row.top + 1) return ["layers"];
          return Array.from(bar.querySelectorAll("button")).flatMap(button => {
            if (button.disabled || button.closest(".combat-dock-targets, .combat-dock-acts")) return [];
            const r = button.getBoundingClientRect();
            if (!r.width || !r.height) return [];
            const x = r.left + r.width / 2;
            const y = r.top + r.height / 2;
            const clear = [[x, y], [r.left + 4, y], [r.right - 4, y], [x, r.top + 4], [x, r.bottom - 4]]
              .every(([a, b]) => button.contains(document.elementFromPoint(a!, b!)));
            return clear ? [] : [button.textContent];
          });
        }), { message: phase + " at " + width }).toEqual([]);
      }
      if (phase === "waiting") {
        await play.tap();
        await expect(turn).toHaveAttribute("data-turn", "true");
      }
    }
    await turn.getByRole("button", { name: "Grub, 25 feet away" }).tap();
    await expect(zoom).toHaveText(originalZoom!);
    await end.tap();
    await expect.poll(async () => (await table.fight()).turnIndex).toBe(1);
    await expect(zoom).toHaveText(originalZoom!);
  } finally {
    await table.end();
  }
});

test("zoom and group selection keep the current turn and minimized banner usable on phones", async ({ activeTestScene, seat }) => {
  test.slow(); // Establish combat, select on desktop and rotate into a short landscape window.
  const gm = await seat("gm");
  await gm.setViewportSize({ width: 1280, height: 720 });
  await selectTestScene(gm, activeTestScene);
  const table = await duel(gm, activeTestScene);
  try {
    const button = (name: string) => gm.getByRole("button", { name, exact: true });
    const strip = gm.getByRole("region", { name: "Turn order on the map" });
    await expect(strip).toBeVisible({ timeout: 20_000 });
    const expectTurnControls = async () => {
      await expect.poll(() => strip.getByRole("list").evaluate(list => list.clientWidth)).toBeGreaterThanOrEqual(44);
      await strip.getByRole("button", { name: /^Round / }).tap({ trial: true });
      await strip.getByRole("button", { name: /^Rook,/ }).tap({ trial: true });
      await button("Next turn").tap({ trial: true });
      await button("Clear token selection").tap({ trial: true });
      await gm.locator(".map-zoom-reset").tap({ trial: true });
    };
    const rook = gm.locator(`.scene-board [data-token-id="${table.heroToken.id}"]`);
    const grub = gm.locator(`.scene-board [data-token-id="${table.ogreToken.id}"]`);
    await rook.click();
    await grub.click({ modifiers: ["Shift"] });
    await button("Zoom battle map in").tap();
    const hide = button("Hide inspector");
    if (await hide.isVisible()) await hide.tap();
    await button("Hide banner").tap();
    await gm.evaluate(() => { document.documentElement.dataset.textSize = "largest"; });
    for (const [width, height] of [[320, 568], [390, 844], [481, 740], [480, 320], [568, 320]] as const) {
      await gm.setViewportSize({ width, height });
      const show = button("Show scene");
      if (await show.isVisible()) await show.tap();
      await expectTurnControls();
      await button("Table tools").tap({ trial: true });
      await button("Show banner").tap({ trial: true });
    }
    await gm.locator(".map-zoom-reset").tap();
    await expect.poll(() => gm.locator(".scene-board .token").evaluateAll(nodes => nodes.map(node => {
      const box = node.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return node.contains(hit) && !hit?.closest(".token-resize-corner");
    }))).toEqual([true, true]);
    await button("Clear token selection").tap();
    await expect(gm.locator(".map-selection-status")).toHaveCount(0);

    // Prep retains the zoomed map but has different margins and no hotbar.
    await gm.setViewportSize({ width: 1280, height: 720 });
    await button("Show banner").tap();
    await button("Zoom battle map in").tap();
    await button("Prep").tap();
    await expect(gm.locator(".workspace-prep")).toBeVisible();
    await rook.click();
    await grub.click({ modifiers: ["Shift"] });
    await expect(gm.locator(".scene-board .token.selected")).toHaveCount(2);
    await gm.setViewportSize({ width: 320, height: 568 });
    await expect(strip.or(button("Show scene")).first()).toBeVisible();
    if (await button("Show scene").isVisible()) await button("Show scene").tap();
    await button("Next turn").tap({ trial: true });
    await gm.locator(".map-zoom-control[data-zoomed] .map-zoom-reset").tap({ trial: true });
    // The turn portrait and Next must remain distinct tap targets even when
    // zoom, group actions and the inspector share the same short pane.
    for (const width of [901, 568, 480]) {
      await gm.setViewportSize({ width, height: 320 });
      await expectTurnControls();
    }
    await gm.locator(".toolbar").getByRole("button", { name: "Ruler", exact: true }).tap({ trial: true });
    await expect(strip).toBeVisible();
    await expect(gm.locator("html")).toHaveAttribute("data-text-size", "largest");
    await expect(gm.locator(".map-zoom-value")).toHaveText("125%");
    await expect.poll(() => gm.locator(".scene-board").evaluate(board => {
      const map = board.getBoundingClientRect();
      const view = board.closest(".scene-viewport")!.getBoundingClientRect();
      const labels = Array.from(board.querySelectorAll(".token.selected .token-nameplate"));
      const obstacles = [...labels, ...document.querySelectorAll(
        ".initiative-strip, .map-layer-dock, .toolbar, .scene-canvas-tools, .map-selection-status",
      )];
      return labels.filter(label => {
        const box = label.getBoundingClientRect();
        const style = getComputedStyle(label);
        return box.width > 0 && box.height > 0 && style.visibility === "visible" && Number(style.opacity) > 0.9
          && box.left >= Math.max(map.left, view.left) - 1 && box.right <= Math.min(map.right, view.right) + 1
          && box.top >= Math.max(map.top, view.top) - 1 && box.bottom <= Math.min(map.bottom, view.bottom) + 1
          && !obstacles.some(other => {
            const rect = other.getBoundingClientRect();
            return other !== label && Math.min(rect.right, box.right) - Math.max(rect.left, box.left) > 0.75
              && Math.min(rect.bottom, box.bottom) - Math.max(rect.top, box.top) > 0.75;
          });
      }).map(label => label.textContent).sort();
    })).toEqual(["Grub", "Rook"]);

    // Removing the secondary piece keeps Grub active but must release Rook's group placement.
    await rook.press("Shift+Enter");
    await expect(rook).toHaveAttribute("aria-pressed", "false");
    await expect(grub).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => rook.locator(".token-nameplate").evaluate(label => {
      const { style } = label as HTMLElement;
      return [style.translate, style.getPropertyValue("--phone-name-width")];
    })).toEqual(["", ""]);
    await gm.setViewportSize({ width: 820, height: 1180 });
    await gm.locator(".toolbar").getByRole("button", { name: "Select", exact: true }).tap({ trial: true });
    await gm.locator(".map-zoom-control[data-zoomed] .map-zoom-reset").tap();
    await expect(gm.locator(".map-zoom-control")).not.toHaveAttribute("data-zoomed", "true");
  } finally {
    await table.end();
  }
});

test("narrow Prep keeps the full turn portrait clear of Next and zoom at largest text", async ({ activeTestScene, page: gm }) => {
  // This ungrouped dock must still leave a complete target for the current turn.
  await gm.setViewportSize({ width: 1440, height: 900 });
  await tableSeat(gm, "gm");
  await selectTestScene(gm, activeTestScene);
  const table = await duel(gm, activeTestScene);
  try {
    const button = (name: string) => gm.getByRole("button", { name, exact: true });
    const strip = gm.getByRole("region", { name: "Turn order on the map" });
    const current = strip.getByRole("button", { name: /^Rook,/ });
    await expect(strip).toBeVisible({ timeout: 20_000 });
    await button("Zoom battle map in").click();
    await button("Prep").click();
    await expect(gm.locator(".workspace-prep")).toBeVisible();
    await gm.evaluate(() => { document.documentElement.dataset.textSize = "largest"; });
    for (const height of [568, 480]) {
      await gm.setViewportSize({ width: 320, height });
      await expect(gm.locator(".table-grid")).toHaveAttribute("data-short-phone", "true");
      const show = button("Show scene");
      if (await show.isVisible()) await show.click();
      await expect(current).toBeVisible();
      await expect(gm.locator(".map-selection-status")).toHaveCount(0);
      await expect(gm.locator(".map-zoom-value")).toHaveText("125%");
      await expect(current).toHaveAttribute("aria-current", "step");
      // Check the visible target before Playwright can scroll the turn order.
      await expect.poll(() => current.evaluate(entry => {
        const portrait = entry.getBoundingClientRect();
        const list = entry.closest("ol")!.getBoundingClientRect();
        return Math.min(portrait.right, list.right) - Math.max(portrait.left, list.left);
      })).toBeGreaterThanOrEqual(44);
      await expect(current.locator(".party-avatar")).toBeInViewport({ ratio: 1 });
      await expect.poll(() => strip.evaluate(row => {
        const next = row.querySelector(".initiative-strip-next")!.getBoundingClientRect();
        const zoom = document.querySelector(".map-zoom-control")!.getBoundingClientRect();
        const current = row.querySelector('[aria-current="step"]')!.getBoundingClientRect();
        return current.right <= next.left && (next.right <= zoom.left || next.bottom <= zoom.top || next.top >= zoom.bottom);
      })).toBe(true);
      await current.click({ trial: true });
      await button("Next turn").click({ trial: true });
      await gm.locator(".map-zoom-reset").click({ trial: true });
    }
    await gm.locator(".map-zoom-reset").press("Enter");
    await expect(gm.locator(".map-zoom-reset")).toBeHidden();
    await expect(button("Expand layer panel")).toBeFocused();
  } finally {
    await table.end();
  }
});

test("the second portrait, Spanish turn controls and Fit stay usable as a split board shrinks", async ({ activeTestScene, page: gm }) => {
  test.slow();
  await gm.setViewportSize({ width: 1440, height: 900 });
  await tableSeat(gm, "gm");
  await selectTestScene(gm, activeTestScene);
  const table = await duel(gm, activeTestScene);
  try {
    await gm.evaluate(() => localStorage.setItem("otte.locale", "es"));
    await gm.reload();
    const button = (name: string) => gm.getByRole("button", { name, exact: true });
    const active = gm.locator('.initiative-strip [aria-current="step"]');
    await expect(active).toContainText("Rook", { timeout: 20_000 });
    await button("Acercar el mapa").click();
    await button("Siguiente turno").click();
    await expect(active).toContainText("Grub");
    await gm.evaluate(() => { document.documentElement.dataset.textSize = "largest"; });
    const resize = async (width: number, height: number) => {
      await gm.setViewportSize({ width, height });
      if (height <= 520 || width === 320) {
        await expect(gm.locator(".table-grid")).toHaveAttribute("data-short-phone", "true");
        const show = button("Mostrar la escena");
        if (await show.isVisible()) await show.click();
      }
      await expect(active).toBeVisible();
      // No action on the portrait before this check. It must follow the turn
      // even if it was visible without scrolling at the previous width.
      await expect.poll(() => active.evaluate(entry => {
        const r = entry.getBoundingClientRect();
        const list = entry.closest("ol")!.getBoundingClientRect();
        return r.width >= 44 && r.left >= list.left - 1 && r.right <= list.right + 1
          && entry.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      }), { message: "Active portrait at " + width }).toBe(true);
    };
    await button("Preparar").click();
    await expect(gm.locator(".workspace-prep")).toBeVisible();
    await resize(1041, 600);
    await resize(641, 521);
    await gm.setViewportSize({ width: 1440, height: 900 });
    await button("En vivo").click();
    await expect(gm.locator(".workspace-live")).toBeVisible();
    await resize(320, 568);
    const fit = gm.locator(".map-fit-label");
    await expect(fit).toHaveText("Ajustar");
    await expect(fit).toBeInViewport({ ratio: 1 });
    await active.press("Shift+Tab");
    await expect(gm.locator(".initiative-strip-entry").first()).toBeFocused();
    await gm.keyboard.press("Shift+Tab");
    await expect(gm.locator(".initiative-strip-round")).toBeFocused();
    await expect(active).toBeInViewport({ ratio: 0.99 });
    const walk = gm.locator(".combat-dock-walk");
    await walk.click();
    await expect(walk).toContainText("Corriendo");
    for (const [width, height] of [[320, 420], [320, 480], [420, 350], [480, 320], [568, 320], [390, 844]] as const) {
      await resize(width, height);
      // A translated button can extend over the first attack, or leave the
      // target inside a zero-width scroller. Check both ends before clicking.
      await expect.poll(() => gm.locator(".combat-dock-who").evaluate(row => {
        const board = document.querySelector(".scene-board")!.getBoundingClientRect();
        const buttons = [...row.querySelectorAll(".action-bar-actor, .combat-dock-walk, .combat-dock-targets > button, .combat-dock-end")];
        const blocked = buttons.flatMap(button => {
          const box = button.getBoundingClientRect();
          const y = box.top + box.height / 2;
          const edges = [box.left + 4, box.right - 4].map(x => document.elementFromPoint(x, y));
          if (box.width >= 44 && box.height >= 44 && edges.every(hit => button.contains(hit))) return [];
          return [{ control: button.className, box: box.toJSON(), edges: edges.map(hit => hit?.getAttribute("class")) }];
        });
        return { shortBoard: board.height < 48 ? board.height : null, controls: buttons.length, blocked };
      }), { message: "Spanish turn at " + width }).toEqual({ shortBoard: null, controls: 4, blocked: [] });
      await expect(gm.locator(".combat-dock-targets > button")).toBeInViewport({ ratio: 1 });
      await button("Terminar turno").click({ trial: true });
    }
    await fit.click();
    await expect(gm.locator(".map-zoom-value")).toHaveText("100%");
  } finally {
    await table.end();
  }
});

test("a minimized banner leaves the turn order and focus controls reachable after rotation", async ({ activeTestScene, seat }) => {
  test.slow();
  const gm = await seat("gm");
  await selectTestScene(gm, activeTestScene);
  const table = await duel(gm, activeTestScene);
  try {
    const strip = gm.getByRole("region", { name: "Turn order on the map" });
    await expect(strip).toBeVisible({ timeout: 20_000 });
    const button = (name: string) => gm.getByRole("button", { name, exact: true });
    await button("Hide banner").tap();
    for (const [width, height] of [[320, 568], [915, 412], [1024, 540], [1280, 720]] as const) {
      await gm.setViewportSize({ width, height });
      await button("Show banner").tap({ trial: true });
      await button("Expand layer panel").tap({ trial: true });
      await strip.getByRole("button", { name: /^Round / }).tap({ trial: true });
      await strip.getByRole("button", { name: /^Rook,/ }).tap({ trial: true });
      if (width === 915) {
        await button("Enter map focus mode").tap();
        await expect(gm.locator("#scene-workspace > .toolbar")).toBeHidden();
        await expect(gm.locator(".scene-canvas-tools.board-actions")).toBeHidden();
        await button("Exit map focus mode").tap();
        await expect(gm.locator("#scene-workspace > .toolbar")).toBeVisible();
      }
    }
    await button("Show banner").tap();
    await dock(gm).getByRole("button", { name: "Play this turn", exact: true }).tap();
    await gm.setViewportSize({ width: 360, height: 720 });
    // Hosts use the inspector tabs. Only player seats have the full-screen shortcuts.
    const inspect = button("Show inspector");
    if (await inspect.isVisible()) await inspect.tap();
    await selectInspectorPanel(gm, "Chat");
    await expect.poll(() => gm.locator(".scene-board").evaluate(board => board.getBoundingClientRect().height)).toBeGreaterThan(60);
    await dock(gm).getByRole("button", { name: "End turn", exact: true }).tap({ trial: true });
    await expect(gm.getByRole("textbox", { name: "Chat message" })).toBeInViewport({ ratio: 0.99 });
    await expect(gm.getByRole("region", { name: "Chat messages" })).toBeInViewport({ ratio: 0.99 });
  } finally {
    await table.end();
  }
});
