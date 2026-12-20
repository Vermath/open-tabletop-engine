import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { board, button, gm, openBoard, player } from "./map-drawing.js";
import { tableApi, tableRoute } from "./table-seats.js";

const mutation = () => ({ ...gm, "idempotency-key": randomUUID() });

test("copying a GM-only area requires audience review and rechecks its source before a single placement", async ({ page, request, activeTestScene: target }) => {
  test.setTimeout(145_000);
  await page.setViewportSize({ width: 1420, height: 940 });
  const campaign = tableApi + "/campaigns/camp_demo";
  const destination = tableApi + "/scenes/" + target.id;
  const response = await request.post(campaign + "/scenes", { headers: mutation(), data: {
    name: "Tower " + randomUUID().slice(0, 8), active: false, width: 1200, height: 900, gridType: "hex-flat", gridSize: 80,
    expectedUpdatedAt: (await (await request.get(campaign, { headers: gm })).json()).updatedAt,
  } });
  expect(response.ok(), await response.text()).toBe(true);
  const source = await response.json() as Scene;
  const url = tableApi + "/scenes/" + source.id;
  try {
    const created = await request.post(url + "/annotations", { headers: mutation(), data: {
      expectedUpdatedAt: source.updatedAt, kind: "template", visibility: "gm", color: "#ab4321", radius: 240, templateShape: "circle",
      label: "Private title", groupLabel: "Secret cavern", templateDamageFormula: "7d4", templateDamageType: "cold",
      templateSaveAbility: "wisdom", templateSaveDc: 15, points: [{ x: 140, y: 160 }, { x: 380, y: 160 }],
    } });
    expect(created.ok(), await created.text()).toBe(true);
    expect((await request.get(url, { headers: player })).status()).toBe(404);
    await openBoard(page, target, "gm");
    const tools = page.getByRole("region", { name: "Annotation layers and history" });
    const layers = tools.getByLabel("Annotation visibility", { exact: true });
    const scope = tools.getByLabel("Audience for this copy");
    const aim = button(tools, "Aim this copy");
    const calls: unknown[] = [];
    page.on("request", (req) => {
      if (req.method() === "POST" && (req.url().endsWith("/annotations") || req.url().endsWith("/dice/roll"))) calls.push(req.postDataJSON());
    });
    const sourceRoute = tableRoute(url);
    async function choose(audience: "gm" | "public") {
      await button(page, "Area template").click();
      await tools.locator("summary", { hasText: "Copy from another map" }).click();
      const entry = tools.getByLabel("Saved area", { exact: true });
      const chosen = entry.locator('optgroup[label="' + source.name + '"] option');
      await expect(chosen).toContainText("circle · 15 ft");
      await entry.selectOption((await chosen.getAttribute("value"))!);
      await expect(aim).toBeDisabled();
      await expect(tools).not.toContainText("Secret cavern");
      await expect(tools).not.toContainText("Private title");
      await scope.selectOption(audience);
      if (audience === "public") await expect(tools.locator(".template-copy").getByRole("note")).toContainText("GM-only source");
      const verified = page.waitForResponse((r) => r.request().method() === "GET" && sourceRoute(r.url()));
      await aim.click();
      expect((await verified).ok()).toBe(true);
      await expect(tools).toContainText("One placement");
      await expect(layers).toHaveValue(audience);
      await expect(layers).toBeDisabled();
      await expect(tools.getByLabel("Template distance")).toHaveValue("15");
      await expect(tools.getByLabel("Template damage formula")).toHaveValue("7d4");
      await expect(tools.getByLabel("Annotation group label")).toHaveValue("");
      await button(tools, "Close annotation settings").click();
    }
    await choose("gm");
    expect(calls).toEqual([]);
    const map = board(page);
    const saved = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/scenes/" + target.id + "/annotations"));
    await map.press("Enter");
    await map.press("Enter");
    const result = await saved;
    expect(result.ok(), await result.text()).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ radius: 150, templateShape: "circle", visibility: "gm", templateSaveDc: 15, templateDamageFormula: "7d4" });
    for (const hidden of [source.id, source.name, "Private title", "Secret cavern", "affectedTokenIds", "groupId"]) {
      expect(JSON.stringify(calls)).not.toContain(hidden);
    }
    expect(await (await request.get(destination, { headers: player })).text()).not.toContain("7d4");
    await expect(map.locator(".annotation-layer:not(.draft) .scene-annotation.template")).toHaveCount(1);
    await choose("public");
    const revision = (await created.json() as Scene).updatedAt;
    // Remove the disposable source between the placement gesture and the
    // permission check, before a socket refresh can close the picker.
    await page.route(sourceRoute, async (route) => {
      if (route.request().method() === "GET") {
        const removed = await request.delete(url, { headers: mutation(), params: { expectedUpdatedAt: revision } });
        expect(removed.ok(), await removed.text()).toBe(true);
      }
      await route.continue();
    });
    const revoked = page.waitForResponse((r) => sourceRoute(r.url()) && r.status() === 404);
    await map.press("Enter");
    await map.press("Enter");
    await revoked;
    await expect(button(page, "Area template")).toHaveAttribute("aria-pressed", "false");
    expect(calls).toHaveLength(1);
    expect((await (await request.get(destination, { headers: gm })).json()).annotations).toHaveLength(1);
  } finally {
    const current = await request.get(url, { headers: gm });
    if (current.ok()) await request.delete(url, { headers: mutation(), params: { expectedUpdatedAt: (await current.json()).updatedAt } });
  }
});
