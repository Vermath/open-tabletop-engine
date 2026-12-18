import { randomUUID } from "node:crypto";
import { expect, type APIRequestContext, type Locator, type Page, type TestInfo } from "@playwright/test";
import type { Token } from "../../packages/core/src/types.js";
import { openTable, test } from "./active-scene-fixture.js";
import { tableApi } from "./table-seats.js";
import { selectInspectorPanel } from "./inspector-navigation.js";

const gm = { "x-user-id": "usr_demo_gm" };
const mutation = () => ({ ...gm, "idempotency-key": randomUUID() });
const button = (root: Page | Locator, name: string) => root.getByRole("button", { name, exact: true });
const tokenButton = (root: Locator, id: string) => root.locator('[data-token-id="' + id + '"]');

async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}

async function place(request: APIRequestContext, sceneId: string, value: Partial<Token>): Promise<Token> {
  const base = tableApi + "/scenes/" + sceneId;
  const scene = await request.get(base, { headers: gm });
  expect(scene.ok()).toBe(true);
  const placed = await request.post(base + "/tokens", { headers: mutation(), data: {
    x: 350, y: 250, width: 50, height: 50, ...value, expectedUpdatedAt: (await scene.json()).updatedAt,
  } });
  expect(placed.ok(), await placed.text()).toBe(true);
  return placed.json();
}

test("a GM marks a token, measures an aura and targets only visible neighbors as the source moves", async ({ page, request, browser, baseURL, activeTestScene }, info) => {
  test.setTimeout(120_000);
  const scene = activeTestScene;
  const source = await place(request, scene.id, { name: "Warden" });
  const nearby = await place(request, scene.id, { name: "Lantern bearer", x: 450 });
  await place(request, scene.id, { name: "Far away", x: 650 });
  await place(request, scene.id, { name: "PRIVATE_SENTINEL", y: 350, hidden: true,
    auras: [{ id: "secret", name: "PRIVATE_WARD", color: "#ff0000", radius: 10 }] });
  await place(request, scene.id, { name: "PRIVATE_SCOUT", y: 150, layer: "gm" });
  const playerContext = await browser.newContext({ baseURL, reducedMotion: "reduce", hasTouch: true });
  try {
    const player = await playerContext.newPage();
    const [board, viewer] = await Promise.all([openTable(page, scene.name), openTable(player, scene.name, true)]);
    await selectInspectorPanel(page, "Actors");
    const leader = tokenButton(board, source.id);
    await leader.click();
    const tools = page.locator(".inspector .token-status-editor");
    await expect(tools).toBeVisible();
    const marked = button(tools, "Marked");
    await marked.click();
    await expect(marked).toHaveAttribute("aria-pressed", "true");
    await tools.getByLabel("Custom map marker").fill("Watch");
    await tools.getByLabel("Custom map marker").press("Enter");
    await expect(button(tools, "Watch")).toHaveAttribute("aria-pressed", "true");
    await button(tools, "Add aura").click();
    await tools.getByLabel("Aura name").fill("Beacon");
    await button(tools, "Amber outline").click();
    await button(tools, "Set radius to 10 ft").click();
    await expect(tools).toContainText("Inside · 1 · Lantern bearer");
    await expect(tools).not.toContainText("PRIVATE_");
    await expect(tools).not.toContainText("Far away");
    await expect(viewer.locator(".board-auras")).toHaveCount(0);
    await capture(page, info, "aura-draft");
    await button(tools, "Save aura").click();

    const edge = viewer.locator(".board-auras .aura-edge");
    await expect(edge).toHaveCount(1);
    await expect(edge).toHaveAttribute("width", "250");
    await expect(edge).toHaveAttribute("x", "250");
    await expect(edge).toHaveAttribute("stroke-dasharray", "9 4");
    const projected = tokenButton(viewer, source.id);
    await expect(projected).toHaveAccessibleDescription(/Marked, Watch\. Aura Beacon, 10 ft/);
    await expect(viewer).not.toContainText("PRIVATE_");
    await selectInspectorPanel(player, "Actors");
    await projected.tap();
    const playerTools = player.locator(".inspector .token-status-editor");
    await expect(playerTools).toContainText("Inside · 1 · Lantern bearer");
    await expect(playerTools).not.toContainText("PRIVATE_");
    await expect(button(playerTools, "Add aura")).toHaveCount(0);
    await expect(button(playerTools, "Edit aura Beacon")).toHaveCount(0);
    await expect(board.locator(".board-auras .aura-edge")).toHaveCount(1);
    await button(tools, "Target 1").click();
    await expect(tokenButton(board, nearby.id)).toHaveClass(/targeted/);
    await expect(board.locator(".token.targeted")).toHaveCount(1);
    await capture(page, info, "aura-live");
    await button(tools, "Clear 1").click();
    await expect(board.locator(".token.targeted")).toHaveCount(0);

    await button(tools, "Edit aura Beacon").click();
    await button(tools, "Set radius to 5 ft").click();
    await expect(tools).toContainText("Inside · 0");
    await button(tools, "Save aura").click();
    await expect(edge).toHaveAttribute("width", "150");
    await leader.press("ArrowRight");
    await expect(edge).toHaveAttribute("x", "350");
    await expect(tools).toContainText("Inside · 1 · Lantern bearer");
    await player.setViewportSize({ width: 390, height: 844 });
    await expect(projected).toBeVisible();
    await capture(player, info, "aura-phone");
    await playerTools.scrollIntoViewIfNeeded();
    await expect(button(playerTools, "Target 1")).toBeVisible();
    await capture(player, info, "aura-phone-tools");
    await player.emulateMedia({ forcedColors: "active" });
    await expect(edge).toHaveCSS("pointer-events", "none");
    await capture(player, info, "aura-contrast");
    await player.reload();
    await expect(edge).toHaveAttribute("x", "350");
    await button(tools, "Remove aura Beacon").click();
    await button(tools, "Remove aura").click();
    await expect(viewer.locator(".board-auras")).toHaveCount(0);
    await expect(projected).toHaveAccessibleDescription(/Marked, Watch/);
  } finally {
    await playerContext.close();
  }
});

test("a system condition uses its actor command while bulk map labels remain visual", async ({ page, request, activeTestScene }, info) => {
  test.setTimeout(95_000);
  const created = await request.post(tableApi + "/campaigns/camp_demo/systems/dnd-5e-srd/characters", {
    headers: mutation(), data: { templateId: "fighter", name: "Gatekeeper", ownerUserId: "usr_demo_player" }
  });
  expect(created.ok(), await created.text()).toBe(true);
  const { actor } = await created.json();
  const actorUrl = tableApi + "/actors/" + actor.id;
  try {
    const source = await place(request, activeTestScene.id, { name: "Gatekeeper", actorId: actor.id });
    const board = await openTable(page, activeTestScene.name);
    await selectInspectorPanel(page, "Actors");
    await tokenButton(board, source.id).click();
    const picker = page.locator(".inspector .actor-condition-picker");
    await expect(button(picker, "Prone")).toBeVisible();
    await picker.locator("summary").click();
    const expanded = picker.getByRole("group", { name: "Additional system conditions" });
    const blind = button(expanded, "Blinded");
    const apply = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/actors/" + actor.id + "/conditions"));
    await blind.press("Enter");
    const result = await apply;
    expect(result.ok(), await result.text()).toBe(true);
    expect(result.request().postDataJSON().conditionId).toBe("blinded");
    await expect(blind).toHaveAttribute("aria-pressed", "true");
    await expect(button(picker, "Blinded")).toHaveCount(1);
    await expect(tokenButton(board, source.id)).toHaveAccessibleDescription(/blinded/i);
    await capture(page, info, "actor-conditions");
    const remove = page.waitForResponse((r) => r.request().method() === "DELETE" && r.url().includes("/actors/" + actor.id + "/conditions/blinded"));
    await blind.click();
    expect((await remove).ok()).toBe(true);
    await expect(blind).toHaveAttribute("aria-pressed", "false");
    const settings = page.locator(".inspector details.actor-token-editor");
    if (!await settings.evaluate((node) => (node as HTMLDetailsElement).open)) await settings.locator(":scope > summary").click();
    await settings.getByText("Paste marker lists", { exact: true }).click();
    const field = settings.getByLabel("Token conditions", { exact: true });
    await field.fill("Marked, Blessed");
    await field.blur();
    await expect(tokenButton(board, source.id)).toHaveAccessibleDescription(/Marked, Blessed/);
    const auras = settings.getByLabel("Token auras", { exact: true });
    await auras.fill("Guardian Aura:15:#38bdf8");
    await auras.blur();
    await expect(settings.locator(".metric-row").filter({ hasText: "Token State" })).toContainText("Guardian Aura 15");
    await expect(board.locator(".board-auras .aura-edge")).toHaveAttribute("width", "350");
    const current = await request.get(actorUrl, { headers: gm });
    expect((await current.json()).data.conditions ?? []).toEqual([]);
  } finally {
    const current = await request.get(actorUrl, { headers: gm });
    const removed = await request.delete(actorUrl, { headers: mutation(), params: { expectedUpdatedAt: (await current.json()).updatedAt } });
    expect(removed.ok(), await removed.text()).toBe(true);
  }
});
