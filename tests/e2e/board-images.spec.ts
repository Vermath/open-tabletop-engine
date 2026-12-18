import { expect, type Page } from "@playwright/test";
import type { BoardArtResult } from "../../packages/core/src/types.js";
import { test } from "./active-scene-fixture.js";
import { board, button, capture, gm, openBoard } from "./map-drawing.js";
import { tableApi } from "./table-seats.js";

const review = (page: Page) => page.getByRole("dialog", { name: "Add an image" });
const mapProps = (page: Page) => board(page).locator(".token.has-image.layer-map");
const calls = (page: Page) => {
  const writes: string[] = [];
  page.on("request", (event) => {
    const path = new URL(event.url()).pathname;
    if (event.method() === "POST" && /(\/assets\/upload|\/tokens(?:\/art)?)$/.test(path)) writes.push(path);
  });
  return writes;
};

/** Deliver a real PNG through the same FileList that a drop or clipboard paste exposes. */
async function image(page: Page, kind: "drop" | "paste") {
  const map = board(page);
  await map.focus();
  await map.evaluate(async (target, source) => {
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 90;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ca8b35";
    ctx.fillRect(14, 10, 132, 70);
    ctx.fillStyle = "#233a45";
    ctx.fillRect(20, 16, 120, 58);
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#ffd87f";
    ctx.beginPath();
    ctx.arc(80, 45, 19, 0, Math.PI * 2);
    ctx.stroke();
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((value) => resolve(value!), "image/png"));
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], "Chest.png", { type: "image/png" }));
    if (source === "paste") {
      target.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: transfer }));
    } else {
      const box = target.getBoundingClientRect();
      for (const name of ["dragenter", "dragover", "drop"]) {
        target.dispatchEvent(new DragEvent(name, {
          dataTransfer: transfer, clientX: box.left + box.width * 0.75, clientY: box.top + box.height * 0.29,
          bubbles: true, cancelable: true
        }));
      }
    }
  }, kind);
}

test("a GM reviews a dropped image once, places copies near the pointer and undoes them for another seat", async ({ page, browser, baseURL, request, activeTestScene: scene }, info) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 960 });
  const guest = await browser.newContext({ baseURL });
  const player = await guest.newPage();
  try {
    await Promise.all([openBoard(page, scene, "gm"), openBoard(player, scene, "player")]);
    const writes = calls(page), otherWrites = calls(player);
    await image(player, "drop");
    await image(player, "paste");
    await expect(review(player)).toHaveCount(0);
    expect(otherWrites).toEqual([]);
    await image(page, "drop");
    const panel = review(page);
    await expect(panel).toContainText("160 × 90 px");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    expect(writes).toEqual([]);
    await image(page, "drop");
    await panel.getByLabel("Copies").selectOption("2");
    await expect(button(panel, "Place on map")).toBeEnabled();
    await capture(page, info, "review-drop");
    expect(writes).toEqual([]);
    const placement = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/tokens/art"));
    await button(panel, "Place on map").click();
    const response = await placement;
    expect(response.ok(), await response.text()).toBe(true);
    const placed: BoardArtResult = await response.json();
    expect(placed.tokens).toHaveLength(2);
    expect(placed.tokens[0]!).toMatchObject({ x: 550, y: 150, layer: "map", visionEnabled: false });
    expect(placed.tokens[0]?.actorId).toBeUndefined();
    expect(placed.tokens[1]?.x).toBe(600);
    await expect(mapProps(page)).toHaveCount(2);
    await expect(mapProps(player)).toHaveCount(2);
    await expect(mapProps(player).first().locator("img")).toHaveCSS("object-fit", "contain");
    expect(writes).toEqual(["/api/v1/campaigns/camp_demo/assets/upload", "/api/v1/scenes/" + scene.id + "/tokens/art"]);
    await board(page).focus();
    await page.keyboard.press("Control+z");
    await expect(mapProps(page)).toHaveCount(0);
    await expect(mapProps(player)).toHaveCount(0);
    await expect.poll(async () => (await (await request.get(tableApi + "/scenes/" + scene.id + "/tokens", { headers: gm })).json()).length).toBe(0);
    await page.keyboard.press("Control+Shift+z");
    await expect(mapProps(player)).toHaveCount(2);
    await expect(mapProps(page)).toHaveCount(2);
  } finally { await guest.close(); }
});

test("a pasted image can become a local token or background on a narrow phone without uploading it", async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/");
  await button(page, "Try Blank Canvas").click();
  await expect(button(page, "Prep")).toHaveAttribute("aria-pressed", "true");
  const show = button(page, "Show scene");
  if (await show.isVisible()) await show.click();
  const writes = calls(page);
  await image(page, "paste");
  const panel = review(page);
  await button(panel, "Token").click();
  await panel.getByLabel("Size in cells").selectOption("2");
  await expect(button(panel, "Place token")).toBeEnabled();
  await expect.poll(() => panel.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await capture(page, info, "phone-paste");
  await button(panel, "Place token").click();
  const piece = board(page).locator(".token.has-image.layer-player");
  await expect(piece).toHaveCount(1);
  await expect(piece.locator("img")).toHaveAttribute("src", /^blob:/);
  await board(page).focus();
  await page.keyboard.press("Control+z");
  await expect(piece).toHaveCount(0);
  await image(page, "paste");
  await button(panel, "Background").click();
  await button(panel, "Use as background").click();
  await expect(board(page).locator(".scene-map")).toHaveAttribute("src", /^blob:/);
  expect(writes).toEqual([]);
});
