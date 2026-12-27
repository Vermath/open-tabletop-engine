import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { gmId, json, test } from "./spell-table.js";
import { tableApi } from "./table-seats.js";

const key = () => ({ "idempotency-key": randomUUID() });
const evidence = (page: Page, path: string) => process.env.OTTE_E2E_EVIDENCE ? page.screenshot({ path }) : undefined;

test("moving the table to another map opens it under its name for every seat, and only then", async ({ page: gm, spellTable }, info) => {
  const { player, post, url, version, open } = spellTable;
  const cave = await post<Scene>(url + "/scenes", { name: "The Sunken Cave", folder: "Chapter two", width: 1200, height: 800, gridType: "square", gridSize: 50, expectedUpdatedAt: await version() });
  await Promise.all([open(gm), open(player)]);
  const title = (page: Page) => page.locator(".scene-curtain");
  await expect(title(player)).toHaveCount(0);
  await expect(title(gm)).toHaveCount(0);
  await json<Scene>(gm.request.patch(tableApi + "/scenes/" + cave.id, { headers: key(), data: { active: true, expectedUpdatedAt: cave.updatedAt } }));
  await expect(title(player)).toHaveText("Chapter twoThe Sunken Cave");
  await evidence(player, info.outputPath("scene-early.png"));
  await player.waitForTimeout(700);
  await evidence(player, info.outputPath("scene-late.png"));
  // The map underneath is usable straight away, and the title leaves by itself.
  expect(await title(player).evaluate(curtain => getComputedStyle(curtain.parentElement!).pointerEvents)).toBe("none");
  await expect(title(player)).toHaveCount(0);
  await player.reload();
  await expect(player.locator("#table-battle-map")).toBeVisible();
  await expect(title(player)).toHaveCount(0);
});

test("a condition changes the piece itself, at full size and across a phone", async ({ page: gm, spellTable }, info) => {
  const { wizard, open } = spellTable;
  const rows: Array<[string, string[], string]> = [
    ["Ash", ["poisoned"], "poisoned"], ["Bree", ["invisible"], "invisible"], ["Cole", ["prone", "restrained"], "restrained"],
    ["Dara", ["unconscious"], "unconscious"], ["Edda", ["charmed", "frightened", "blinded", "stunned"], "stunned"], ["Finn", [], ""],
  ];
  const pieces = [];
  for (const [index, [name, conditions]] of rows.entries()) {
    pieces.push(await wizard(name, gmId, 150 + index * 150, { conditions: conditions.map(id => ({ id })) }));
  }
  await open(gm);
  for (const [index, [, conditions, worst]] of rows.entries()) {
    const piece = gm.locator('[data-token-id="' + pieces[index]!.token.id + '"]');
    if (!worst) { await expect(piece).not.toHaveAttribute("data-affliction"); continue; }
    await expect(piece).toHaveAttribute("data-affliction", worst);
    await expect(piece.locator(".token-condition-chip svg")).toHaveCount(Math.min(3, conditions.length));
    await expect(piece.locator(".token-condition-chip").first()).toHaveAttribute("title", new RegExp(worst, "i"));
  }
  const board = gm.locator(".scene-board").first();
  if (process.env.OTTE_E2E_EVIDENCE) await board.screenshot({ path: info.outputPath("conditions.png") });
  await gm.setViewportSize({ width: 390, height: 780 });
  const poisoned = gm.locator('[data-token-id="' + pieces[0]!.token.id + '"] .token-condition-chip');
  await expect(poisoned).toBeVisible();
  const selected = gm.locator('[data-token-id="' + pieces[2]!.token.id + '"]');
  await selected.click();
  const corners = selected.locator(".token-resize-corner");
  await expect(corners).toHaveCount(4);
  const conditions = selected.locator(".token-conditions");
  await expect(conditions).toHaveAttribute("data-count", "2");
  await expect(conditions).toBeInViewport({ ratio: 0.99 });
  await expect.poll(() => selected.evaluate(piece => {
    const badges = piece.querySelector(".token-conditions")!.getBoundingClientRect();
    return Array.from(piece.querySelectorAll(".token-resize-corner")).every(corner =>
      corner.getBoundingClientRect().bottom <= badges.top);
  })).toBe(true);
  await evidence(gm, info.outputPath("conditions-phone.png"));
});

test("the invite box says who sends the link, and the scene tools fit a phone", async ({ page: gm, spellTable }, info) => {
  const { post, url, version, open } = spellTable;
  for (const name of ["Old Mill", "River Ford"]) {
    await post<Scene>(url + "/scenes", { name, width: 800, height: 600, gridType: "square", gridSize: 50, expectedUpdatedAt: await version() });
  }
  await gm.setViewportSize({ width: 390, height: 780 });
  await open(gm);
  await gm.getByRole("button", { name: "Manage", exact: true }).click();
  await gm.getByRole("tab", { name: /^People/ }).or(gm.getByRole("button", { name: /^People/ })).first().click();
  await expect(gm.getByText("OpenTabletop doesn’t email it.", { exact: false })).toBeVisible();
  await gm.getByRole("button", { name: "Create invite link" }).click();
  await expect(gm.getByText(/Send this to one person\. It works once\. It expires/)).toBeVisible();
  await expect(gm.getByText("This link only opens on this computer.", { exact: false })).toBeVisible();
  await evidence(gm, info.outputPath("invite-phone.png"));

  await gm.getByRole("tab", { name: /^Scenes/ }).or(gm.getByRole("button", { name: /^Scenes/ })).first().click();
  await gm.getByRole("button", { name: "Select visible scenes" }).click();
  const bar = gm.locator(".scene-gallery-picks");
  await bar.scrollIntoViewIfNeeded();
  await evidence(gm, info.outputPath("scenes-phone.png"));
  const boxes = await bar.locator(":scope > :is(button, input)").evaluateAll(parts => parts.map(part => part.getBoundingClientRect().toJSON()));
  for (const box of boxes) {
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(390);
  }
});
