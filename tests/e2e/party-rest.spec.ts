import { expect, test, type Page } from "@playwright/test";
import type { Actor } from "../../packages/core/src/types.js";
import { temporaryChat } from "./chat-fixture.js";
import { expectCurrentCampaign } from "./table-seats.js";

function controls(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Table tools", exact: true });
  const launcher = page.getByRole("button", { name: "Table tools", exact: true });
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  const rest = dialog.getByRole("tab", { name: "Rest", exact: true });
  const panel = dialog.getByRole("tabpanel");
  return { dialog, launcher, button, rest, panel };
}

test("a player picks a personal Hit Die and the GM reviews the party's saved recovery before resting", async ({ page, browser }, info) => {
  test.slow();
  const title = "Night watch " + crypto.randomUUID().slice(0, 8);
  const table = await temporaryChat(page, title);
  const peer = await browser.newPage();
  const open = async (seat: Page) => {
    await seat.goto(table.live);
    await expectCurrentCampaign(seat, title);
    await expect(seat.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
  };
  const screenshot = async (seat: Page, file: string) => {
    if (process.env.OTTE_E2E_EVIDENCE === "true") await seat.screenshot({ path: info.outputPath(file), animations: "disabled" });
  };
  const create = async (name: string, ownerUserId: string) => {
    const version = await page.request.get(table.url);
    await expect(version).toBeOK();
    const response = await page.request.post(table.url + "/actors", {
      headers: { "idempotency-key": crypto.randomUUID() },
      data: {
        name, type: "character", systemId: "dnd-5e-srd", ownerUserId, expectedUpdatedAt: (await version.json()).updatedAt,
        data: {
          class: "Fighter", level: 2, hp: { current: 3, max: 20 }, hitDice: { current: 2, max: 2, size: "d10" },
          attributes: { strength: 16, dexterity: 14, constitution: 14, wisdom: 12, intelligence: 10, charisma: 8 },
        },
      },
    });
    await expect(response).toBeOK();
    return response.json() as Promise<Actor>;
  };
  const sheets = async () => {
    const response = await page.request.get(table.url + "/actors");
    await expect(response).toBeOK();
    return response.json() as Promise<Actor[]>;
  };
  try {
    await table.invitePlayer(peer);
    const hero = await create("Tide", "usr_demo_player");
    const ally = await create("Lantern keeper", "usr_demo_gm");
    await Promise.all([open(page), open(peer)]);
    const gm = controls(page);
    const player = controls(peer);
    await gm.launcher.click();
    await gm.rest.click();
    await gm.button("Select eligible").click();
    await expect(gm.panel).toContainText("2 selected");
    await page.reload();
    await expectCurrentCampaign(page, title);
    await gm.launcher.click();
    await gm.rest.click();
    await expect(gm.panel).toContainText("2 selected");
    await peer.setViewportSize({ width: 390, height: 844 });
    await gm.button("Invite owners").click();
    await expect(player.launcher).toHaveText("Rest?");
    await player.launcher.click();
    await player.button("Add Fighter Hit Die d10").click();
    await expect(player.panel).toContainText(hero.name);
    await expect(player.panel).not.toContainText(ally.name);
    await screenshot(peer, "rest-personal.png");
    await player.button("Send choices").click();
    await expect(player.button("Choices sent")).toBeDisabled();
    await expect(gm.panel.getByRole("listitem").filter({ hasText: hero.name })).toContainText("1 Hit Die");
    await gm.button("Add Fighter Hit Die d10").click();
    await expect(gm.button("Review short rest (2)")).toBeDisabled();
    await gm.button("Undo unsent choices").click();
    await gm.button("Review short rest (2)").click();
    const results = gm.panel.getByRole("list", { name: "Recovery by character" });
    await expect(results).toContainText("rolled");
    const rolled = await results.innerText();
    await expect(player.rest).toHaveCount(0);
    expect((await sheets()).every(row => (row.data.hp as { current: number }).current === 3)).toBe(true);
    await page.reload();
    await expectCurrentCampaign(page, title);
    await expect(gm.launcher).toHaveText("Review rest");
    await gm.launcher.click();
    await expect(results).toHaveText(rolled, { useInnerText: true });
    await screenshot(page, "rest-review.png");
    await gm.button("Complete short rest for 2 characters").click();
    await expect(gm.panel).toContainText("Completed a short rest for 2 characters");
    const awake = await sheets();
    expect(awake.find(row => row.id === hero.id)?.data.hitDice).toMatchObject({ current: 1 });
    expect(awake.find(row => row.id === ally.id)?.data).toMatchObject({ hp: { current: 3 }, hitDice: { current: 2 } });
    await gm.button("Long rest").click();
    await gm.button("Select eligible").click();
    await gm.button("Review long rest").click();
    await gm.button("Complete long rest for 2 characters").click();
    await expect(gm.panel).toContainText("Completed a long rest for 2 characters");
    const recovered = await sheets();
    expect(recovered).toHaveLength(2);
    for (const row of recovered) expect(row.data).toMatchObject({ hp: { current: 20 }, hitDice: { current: 2 } });
  } finally {
    await peer.close();
    await table.remove();
  }
});
