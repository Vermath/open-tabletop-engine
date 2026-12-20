import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { button, gm, openBoard, player } from "./map-drawing.js";
import { tableApi, tableRoute } from "./table-seats.js";

test("a keyboard group edit moves the reviewed audience in one write and one undo restores all members", async ({ page, request, activeTestScene }) => {
  test.setTimeout(130_000);
  await page.setViewportSize({ width: 1400, height: 900 });
  const url = tableApi + "/scenes/" + activeTestScene.id;
  let scene = activeTestScene;
  async function draw(groupLabel: string, x: number, secret = false) {
    const saved = await request.post(url + "/annotations", {
      headers: { ...gm, "idempotency-key": randomUUID() },
      data: { expectedUpdatedAt: scene.updatedAt, kind: "drawing", groupLabel, label: secret ? "Party ambush" : "Arrow",
        color: "#ef8030", visibility: secret ? "gm" : "public", points: [{ x, y: 40 }, { x: x + 50, y: 55 }] },
    });
    expect(saved.ok(), await saved.text()).toBe(true);
    scene = await saved.json() as Scene;
    return scene.annotations.at(-1)!;
  }
  for (let i = 0; i < 5; i++) await draw("Route " + i, 60 + 80 * i);
  const first = await draw("Crossing", 500);
  const hidden = await draw("Crossing", 580, true);
  const second = await draw("Crossing", 660);
  await openBoard(page, scene, "gm");
  const panel = page.getByRole("region", { name: "Annotation layers and history" });
  await button(page, "Drawing").click();
  await panel.locator("summary", { hasText: /^Groups$/ }).click();
  const list = panel.getByRole("region", { name: "Annotation group summary" });
  const nudge = button(list, "Nudge annotation group Crossing");
  const secret = button(list, "Delete annotation group Crossing · GM only");
  await expect(secret).toBeVisible();
  await panel.locator("summary", { hasText: /^Layer visibility$/ }).click();
  const layer = panel.getByLabel("Show Drawings annotations");
  await layer.uncheck();
  await expect(nudge).toHaveCount(0);
  await expect(list).toContainText("Show all layers");
  await layer.check();
  await list.getByLabel("Nudge direction").selectOption({ label: "Down" });

  const writes: unknown[] = [];
  const collection = tableRoute(url + "/annotations");
  page.on("request", (req) => {
    if ((req.method() === "PATCH" || req.method() === "DELETE") && req.url().includes("/scenes/" + scene.id + "/annotations")) {
      writes.push(req.postDataJSON());
    }
  });
  const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && collection(r.url()));
  await nudge.press("Enter");
  const reply = await saved;
  expect(reply.ok(), await reply.text()).toBe(true);
  expect(writes).toEqual([{ action: "move", annotationIds: [first.id, second.id], expectedUpdatedAt: scene.updatedAt, delta: { x: 0, y: 50 } }]);
  const after = (await reply.json() as Scene).annotations;
  expect(after.find(({ id }) => id === hidden.id)).toEqual(hidden);
  for (const mark of [first, second]) {
    expect(after.find(({ id }) => id === mark.id)?.points).toEqual(mark.points.map(({ x, y }) => ({ x, y: y + 50 })));
  }
  const seat = await request.get(url, { headers: player });
  expect(seat.ok()).toBe(true);
  expect(await seat.text()).not.toContain("Party ambush");
  expect(await seat.text()).not.toContain(hidden.id);
  const undo = button(list, "Undo group edit");
  const undoUrl = tableRoute(url + "/undo");
  const restored = page.waitForResponse((r) => r.request().method() === "POST" && undoUrl(r.url()));
  await undo.press("Enter");
  const receipt = await restored;
  expect(receipt.ok(), await receipt.text()).toBe(true);
  expect((await receipt.json() as Scene).annotations).toEqual(scene.annotations);
  await expect(undo).toHaveCount(0);
  expect(writes).toHaveLength(1);
});
