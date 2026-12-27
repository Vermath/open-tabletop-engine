import { expect, test } from "@playwright/test";
import type { Actor, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { temporaryChat } from "./chat-fixture.js";
import { routeOnce } from "./route-once.js";
import { expectCurrentCampaign, tableApi, tableRoute } from "./table-seats.js";

test("a token controller can retry a shared read-only sheet and loses it even with a late response", async ({ page: gm, browser }) => {
  test.slow();
  const name = "Shared watch " + crypto.randomUUID().slice(0, 8);
  const campaign = await temporaryChat(gm, name);
  const player = await browser.newPage();
  const headers = () => ({ "idempotency-key": crypto.randomUUID() });
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  try {
    await campaign.invitePlayer(player);
    const ownName = "Ember of the Midnight Watch at Highwater Crossing";
    await expect(await gm.request.post(campaign.url + "/systems/dnd-5e-srd/characters", {
      headers: headers(), data: { templateId: "fighter", name: ownName, ownerUserId: "usr_demo_player" },
    })).toBeOK();
    const created = await gm.request.post(campaign.url + "/systems/dnd-5e-srd/characters", {
      headers: headers(), data: { templateId: "fighter", name: "Bridge keeper", ownerUserId: "usr_demo_gm" },
    });
    await expect(created).toBeOK();
    const { actor } = await created.json() as { actor: Actor };
    const scenes = await gm.request.get(campaign.url + "/scenes");
    await expect(scenes).toBeOK();
    const scene = (await scenes.json() as Scene[]).find(row => row.active)!;
    const token = await placeSceneToken(gm.request, scene.id, {
      name: actor.name, actorId: actor.id, ownerUserIds: ["usr_demo_player"], x: 200, y: 200,
    });
    const actorUrl = tableApi + "/actors/" + actor.id;
    const actorRoute = tableRoute(actorUrl);
    const sheet = tableRoute(campaign.url + "/systems/dnd-5e-srd/actors/" + actor.id + "/sheet");
    let reads = 0;
    player.on("request", request => {
      if (request.method() === "GET" && sheet(request.url())) reads++;
    });
    for (const seat of [gm, player]) {
      await seat.goto(campaign.live);
      await expectCurrentCampaign(seat, name);
      await expect(seat.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    }

    const piece = player.locator(`button[data-token-id="${token.id}"]`);
    await expect(piece).toHaveAttribute("aria-keyshortcuts", /ArrowRight/);
    await player.getByRole("region", { name: "Party", exact: true }).getByRole("button").filter({ hasText: actor.name }).click();
    const inspector = player.locator("#workspace-inspector");
    const locked = inspector.locator('[aria-label="Private character sheet"]');
    const shortcut = inspector.getByRole("button", { name: "My character " + ownName, exact: true });
    const retry = inspector.getByRole("button", { name: "Retry sheet" });
    const save = inspector.getByRole("button", { name: /^Roll Strength saving throw/ });
    await expect(inspector.getByRole("heading", { name: actor.name, exact: true })).toBeVisible();
    await expect(locked).toBeVisible();
    await expect(shortcut).toBeInViewport({ ratio: 1 });
    await expect(retry).toHaveCount(0);

    await gm.getByRole("button", { name: "Manage", exact: true }).click();
    const manage = gm.getByRole("region", { name: "Manage workspace panel" });
    await manage.getByRole("button", { name: /^People\b/ }).click();
    const character = manage.getByLabel("Character to share", { exact: true });
    await character.selectOption(actor.id);
    await manage.getByLabel("Character share recipient", { exact: true }).selectOption("usr_demo_player");
    async function changeAccess(label: string) {
      const receipt = gm.waitForResponse(response => response.request().method() === "PATCH" && actorRoute(response.url()));
      await manage.getByRole("button", { name: label, exact: true }).click();
      const response = await receipt;
      expect(response.status(), await response.text()).toBe(200);
      return await response.json() as Actor;
    }
    async function update(current: Actor, data: object) {
      const response = await gm.request.patch(actorUrl, {
        headers: headers(), data: { ...data, expectedUpdatedAt: current.updatedAt },
      });
      await expect(response).toBeOK();
      return await response.json() as Actor;
    }

    expect(reads).toBe(0);
    // Only the first authorized read fails. Retry and subsequent updates use the real sheet.
    await routeOnce(player, sheet, route => route.fulfill({ status: 503, json: { message: "Sheet temporarily unavailable" } }));
    const shared = await changeAccess("Share private sheet view");
    expect(shared.permissions.usr_demo_player).toContain("actor.readPrivate");
    await expect(inspector.getByRole("alert")).toContainText("Sheet temporarily unavailable");
    await retry.click();
    await expect(save).toBeDisabled();
    await expect(save).not.toContainText("1d4");
    await expect(inspector.getByLabel("Actor sheet target HP")).toBeDisabled();
    await expect(retry).toHaveCount(0);

    // Once the sheet is shared, the player can still return from its bottom.
    // Tabbing back into the sheet must reveal the control below the shortcut.
    const pane = inspector.locator("#inspector-panel-actors");
    await shortcut.focus();
    await pane.evaluate(node => { node.scrollTop = node.scrollHeight; });
    await expect.poll(() => pane.evaluate(node => node.scrollTop)).toBeGreaterThan(100);
    await expect(shortcut).toBeInViewport({ ratio: 1 });
    await player.keyboard.press("Tab");
    const openSheet = pane.getByRole("button", { name: "Sheet", exact: true });
    await expect(openSheet).toBeFocused();
    await expect(openSheet).toBeInViewport({ ratio: 1 });
    await expect.poll(() => openSheet.evaluate(node => {
      const bar = node.closest(".actor-sidebar-summary")!.querySelector(".my-character")!;
      return node.getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
    })).toBeGreaterThanOrEqual(4);

    const blessed = await update(shared, {
      data: { ...shared.data, conditions: ["blessed"] }, manualOverrideReason: "Bless the bridge keeper on watch",
    });
    await expect(save).toContainText("1d4");
    await expect(save).toBeDisabled();

    // The host has already returned private details when the GM revokes access.
    let heldRevision: string | undefined;
    await routeOnce(player, sheet, async route => {
      const response = await route.fetch();
      await expect(response).toBeOK();
      heldRevision = (await response.json()).actorUpdatedAt;
      await hold;
      await route.fulfill({ response });
    });
    const renamed = await update(blessed, { name: "Night watch" });
    await expect.poll(() => heldRevision).toBe(renamed.updatedAt);
    await expect(character.locator("option:checked")).toHaveText(renamed.name);
    const beforeRevoke = reads;
    const revoked = await changeAccess("Remove private view access");
    expect(revoked.permissions.usr_demo_player ?? []).not.toContain("actor.readPrivate");
    await expect(locked).toBeVisible();
    release();
    await player.unrouteAll({ behavior: "wait" });
    // A further public change proves the panel processed a later live update.
    const publicUpdate = await update(revoked, { name: "Day watch" });
    await expect(inspector.getByRole("heading", { name: publicUpdate.name, exact: true })).toBeVisible();
    await expect(locked).toBeVisible();
    await expect(inspector.getByRole("region", { name: "Actor stats sheet" })).toHaveCount(0);
    await expect(retry).toHaveCount(0);
    await expect(piece).toHaveAttribute("aria-keyshortcuts", /ArrowRight/);
    expect(reads).toBe(beforeRevoke);
  } finally {
    release();
    await player.close();
    await campaign.remove();
  }
});
