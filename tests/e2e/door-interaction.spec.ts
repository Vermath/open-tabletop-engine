import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Scene, Token } from "../../packages/core/src/types.js";
import { openTable, test } from "./active-scene-fixture.js";
import { tableApi } from "./table-seats.js";

const origin = "http://127.0.0.1:" + (process.env.OTTE_E2E_WEB_PORT ?? 5174);

test("a player asks to unlock a door, sees the guard beyond, then closes it by phone when allowed", async ({ page, request, browser, activeTestScene }, info) => {
  test.setTimeout(150_000);
  const url = tableApi + "/scenes/" + activeTestScene.id;
  const headers = () => ({ "x-user-id": "usr_demo_gm", "idempotency-key": randomUUID() });
  const read = async () => (await (await request.get(url, { headers: headers() })).json()) as Scene;
  const change = await request.patch(url, { headers: headers(), data: {
    expectedUpdatedAt: activeTestScene.updatedAt, visibilityMode: "dynamic",
    walls: [{ id: "oak", kind: "door", x1: 350, y1: 200, x2: 350, y2: 350, blocksVision: true, blocksMovement: true, open: false }],
  } });
  expect(change.ok(), await change.text()).toBe(true);
  async function add(name: string, x: number, own = false) {
    const response = await request.post(url + "/tokens", { headers: headers(), data: {
      name, x, y: 250, width: 50, height: 50, ownerUserIds: own ? ["usr_demo_player"] : [],
      visionEnabled: own, visionRadius: own ? 300 : 0, expectedUpdatedAt: (await read()).updatedAt,
      ...(own ? { lamp: { lit: true, brightRadius: 180, dimRadius: 200, angle: 360, facing: 0,
        color: "#ffee88", animation: "none", ownerControl: true } } : {}),
    } });
    expect(response.ok(), await response.text()).toBe(true);
    return 'button[data-token-id="' + (await response.json() as Token).id + '"]';
  }
  const token = await add("Locksmith", 300, true);
  const guard = await add("Courtyard sentry", 450);
  await openTable(page, activeTestScene.name);
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await page.locator(".scene-tab").filter({ hasText: activeTestScene.name }).click();
  const show = page.getByRole("button", { name: "Show scene", exact: true });
  if (await show.isVisible()) await show.click();
  const configure = async (access: "ask" | "operate") => {
    await page.getByRole("button", { name: "Walls & lights", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Walls and lights" });
    await editor.getByRole("combobox", { name: "Selected feature" }).selectOption("0");
    const field = editor.getByRole("combobox", { name: "Player access" });
    await expect(field).toHaveValue(access === "ask" ? "gm" : "ask");
    if (access === "ask") await editor.getByRole("checkbox", { name: "Lock door" }).check();
    await field.selectOption(access);
    await editor.getByRole("button", { name: "Save map edits" }).click();
    await expect(editor).toBeHidden();
    expect((await read()).walls[0]).toMatchObject({ playerAccess: access, locked: access === "ask" });
  };
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: { Origin: origin }, reducedMotion: "reduce" });
  try {
    const player = await context.newPage();
    const board = await openTable(player, activeTestScene.name, true);
    const bearer = board.locator(token);
    const beyond = board.locator(guard);
    const action = (name: string) => player.getByRole("button", { name, exact: true });
    const requests = page.getByRole("button", { name: "Door requests (1)" });
    const prompt = page.getByRole("dialog", { name: "Door requests" });
    await expect(bearer).toBeVisible();
    await expect(beyond).toHaveCount(0);
    await expect(board.locator(".door-marker")).toHaveCount(0);
    await configure("ask");
    await expect(board.locator(".door-marker")).toHaveCount(1);
    await action("Ask to unlock door").press("Enter");
    await expect(action("Withdraw request")).toBeVisible();
    await requests.click();
    await expect(prompt).toContainText("Locksmith");
    await expect(prompt).toContainText(activeTestScene.name);
    await expect(beyond).toHaveCount(0);
    await prompt.getByRole("button", { name: "Unlock & open door" }).click();
    await expect(prompt).toBeHidden();
    await expect(beyond).toBeVisible();
    await action("Ask to close door").click();
    await requests.click();
    await prompt.getByRole("button", { name: "Decline" }).click();
    await expect(player.getByText("GM declined", { exact: true })).toBeVisible();
    await action("Ask to close door").click();
    await expect(requests).toBeVisible();
    await action("Withdraw request").click();
    await expect(requests).toHaveCount(0);

    await configure("operate");
    await expect(action("Close door")).toBeVisible();
    await player.setViewportSize({ width: 390, height: 844 });
    await expect(action("Close door")).toBeInViewport();
    if (process.env.OTTE_E2E_EVIDENCE === "true") await player.screenshot({ path: info.outputPath("nearby-door.png"), animations: "disabled" });
    await action("Close door").click();
    await expect(beyond).toHaveCount(0);
    await expect(action("Open door")).toBeVisible();
    await player.setViewportSize({ width: 1600, height: 1000 });
    await bearer.press("ArrowLeft");
    await expect(action("Open door")).toHaveCount(0);
    await expect(board.locator(".door-marker")).toHaveCount(0);
    await bearer.press("ArrowRight");
    await action("Open door").press("Enter");
    await expect(beyond).toBeVisible();
    expect((await read()).walls[0]).toMatchObject({ open: true, locked: false, playerAccess: "operate" });
  } finally { await context.close(); }
});
