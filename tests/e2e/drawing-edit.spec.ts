import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { board, button, gm, openBoard, palette, player } from "./map-drawing.js";
import { tableApi, tableRoute } from "./table-seats.js";

const mutation = () => ({ ...gm, "idempotency-key": randomUUID() });

test("a GM can correct a private map label without redrawing, publishing, or overwriting a newer edit", async ({ page, request, activeTestScene: scene }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1400, height: 900 });
  const url = tableApi + "/scenes/" + scene.id;
  const created = await request.post(url + "/annotations", {
    headers: mutation(), data: { expectedUpdatedAt: scene.updatedAt, kind: "drawing", label: "Old cache", groupLabel: "Vault",
      visibility: "gm", color: "#ff9134", points: [{ x: 300, y: 150 }, { x: 300, y: 150 }] },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const before = await created.json() as Scene;
  const mark = before.annotations[0]!;
  const endpoint = url + "/annotations/" + mark.id;
  const matches = tableRoute(endpoint);
  const writes: unknown[] = [];
  page.on("request", (req) => { if (req.method() === "PATCH" && matches(req.url())) writes.push(req.postDataJSON()); });
  await openBoard(page, scene, "gm");
  const panel = await palette(page);
  await panel.locator("summary", { hasText: /^Edit a drawing$/ }).click();
  const editor = panel.locator(".drawing-edit");
  const label = editor.getByLabel("Saved drawing label");
  const group = editor.getByLabel("Saved drawing group");
  const save = button(editor, "Save drawing edits");
  await expect(label).toHaveValue("Old cache");
  await expect(editor.locator("small")).toContainText("GM only");
  await label.fill("");
  await expect(save).toBeDisabled();
  await label.fill("Discarded marker");
  await label.press("Escape");
  await expect(label).toHaveValue("Old cache");
  await label.fill("Hidden chest");
  await group.fill("  Lower   vault ");
  expect(writes).toEqual([]);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/Discarded marker|Hidden chest/);
  const response = page.waitForResponse((r) => r.request().method() === "PATCH" && matches(r.url()));
  await group.press("Enter");
  const saved = await response;
  expect(saved.ok(), await saved.text()).toBe(true);
  const after = await saved.json() as Scene;
  expect(writes).toEqual([{ expectedUpdatedAt: before.updatedAt, label: "Hidden chest", groupLabel: "Lower vault" }]);
  expect(after.annotations[0]).toMatchObject({ id: mark.id, visibility: mark.visibility, color: mark.color, layer: mark.layer, points: mark.points });
  await expect(board(page).locator(".annotation-layer:not(.draft,.party-sketches) .drawing text")).toHaveText("Hidden chest");
  await expect(group).toHaveValue("Lower vault");
  const seat = await request.get(url, { headers: player });
  expect(seat.ok()).toBe(true);
  expect(await seat.text()).not.toMatch(/Old cache|Hidden chest|Lower vault/);
  await label.fill("Late change");
  const remote = await request.patch(endpoint, { headers: mutation(), data: { expectedUpdatedAt: after.updatedAt, label: "Empty chest" } });
  expect(remote.ok(), await remote.text()).toBe(true);
  await expect(editor).toContainText("Drawing changed or hidden", { timeout: 15_000 });
  await expect(label).toHaveCount(0);
  await expect(save).toBeDisabled();
  await button(editor, "Cancel edits").click();
  await expect(label).toHaveValue("Empty chest");
  expect(writes).toHaveLength(1);
});
