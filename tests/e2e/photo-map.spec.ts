import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { Scene } from "../../packages/core/src/types.js";
import { button, capture, gm, player } from "./map-drawing.js";
import { tableApi, tableSeat } from "./table-seats.js";

const campaign = tableApi + "/campaigns/camp_demo";
const corners = [[160, 120], [640, 120], [720, 520], [80, 520]] as const;

// Original trapezoidal board with 48 identifiable tiles and a red private margin.
async function photo(page: Page) {
  const bytes = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 620;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#6b4430";
    ctx.fillRect(0, 0, 800, 620);
    ctx.fillStyle = "#ff0010";
    ctx.fillRect(220, 12, 360, 62);
    ctx.font = "30px serif";
    ctx.fillStyle = "white";
    ctx.fillText("GM key · hidden passage", 240, 54);
    const point = (i: number, j: number) => {
      const u = i / 8, v = j / 6;
      return [(160 + 480 * u - 100 * v) / (1 - v / 4), (120 + 270 * v) / (1 - v / 4)] as const;
    };
    for (let i = 0; i < 8; i++) for (let j = 0; j < 6; j++) {
      ctx.beginPath();
      ctx.moveTo(...point(i, j));
      ctx.lineTo(...point(i + 1, j));
      ctx.lineTo(...point(i + 1, j + 1));
      ctx.lineTo(...point(i, j + 1));
      ctx.closePath();
      ctx.fillStyle = `rgb(${30 + i * 23},${72 + j * 23},116)`;
      ctx.fill();
      ctx.strokeStyle = "#f8deac";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    return canvas.toDataURL().split(",")[1]!;
  });
  return { name: "SECRET SOURCE.png", mimeType: "image/png", buffer: Buffer.from(bytes, "base64") };
}

async function open(page: Page, camera = false) {
  await tableSeat(page, "gm");
  await button(page, "Prep").click();
  if (await button(page, "Show scene").isVisible()) await button(page, "Show scene").click();
  const launch = button(page, "Straighten photo");
  await launch.click();
  const dialog = page.getByRole("dialog", { name: "Straighten photo" });
  const source = await photo(page);
  await dialog.getByLabel(camera ? "Take a photo" : "Open PDF or photo").setInputFiles(source);
  const surface = dialog.locator(".photo-map-sheet");
  await expect(surface).toBeVisible({ timeout: 20_000 });
  const columns = dialog.getByLabel("Columns", { exact: true });
  const rows = dialog.getByLabel("Rows", { exact: true });
  await columns.fill("8");
  await rows.fill("6");
  await surface.scrollIntoViewIfNeeded();
  return { dialog, launch, surface, columns, rows, source };
}

async function checkFit(dialog: Locator) {
  expect(await dialog.evaluate((root) => {
    const rect = root.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth + 1 && rect.bottom <= innerHeight + 1 &&
      [root, ...root.querySelectorAll(".page-clip-work, .page-clip-tools, .page-clip-art, footer")]
        .every((item) => item.scrollWidth <= item.clientWidth + 1);
  })).toBe(true);
}

async function verifyTiles(image: Locator) {
  await expect(image).toBeVisible({ timeout: 15_000 });
  const checked = await image.evaluate(async (element) => {
    const img = element as HTMLImageElement;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const cell = canvas.width / 8;
    let matched = 0;
    for (let i = 0; i < 8; i++) for (let j = 0; j < 6; j++) {
      const at = (Math.floor((j + .5) * cell) * canvas.width + Math.floor((i + .5) * cell)) * 4;
      if (pixels[at] === 30 + 23 * i && pixels[at + 1] === 72 + 23 * j && pixels[at + 2] === 116) matched++;
    }
    const digest = await crypto.subtle.digest("SHA-256", await (await fetch(img.src)).arrayBuffer());
    return { cell, matched, height: canvas.height, secret: pixels.some((value, i) => i % 4 === 0 && value === 255 && pixels[i + 1] === 0),
      digest: [...new Uint8Array(digest)] };
  });
  expect(checked).toMatchObject({ matched: 48, secret: false, height: checked.cell * 6 });
  return checked;
}

test("a GM straightens a tilted scan with handles and keys then imports exactly the reviewed square map", async ({ page, request }, info) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 920 });
  const scenes = async () => await (await request.get(campaign + "/scenes", { headers: gm })).json() as Scene[];
  const active = (await scenes()).find((scene) => scene.active);
  const uploads: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && /\/(assets\/upload|page-clips)$/.test(r.url())) uploads.push(r.url());
  });
  const { dialog, surface, columns, rows, source } = await open(page);
  const area = (await surface.boundingBox())!;
  const locate = ([x, y]: readonly [number, number]) => [area.x + area.width * x / 800, area.y + area.height * y / 620] as const;
  const first = button(dialog, "Top left corner");
  await first.hover();
  await page.mouse.down();
  await page.mouse.move(...locate(corners[0]), { steps: 8 });
  await page.mouse.up();
  await button(dialog, "Choose top right").click();
  for (const corner of corners.slice(1)) await page.mouse.click(...locate(corner));
  const start = await first.boundingBox();
  await first.press("Shift+ArrowRight");
  await expect.poll(async () => (await first.boundingBox())!.x).toBeGreaterThan(start!.x + 1);
  await first.press("Shift+ArrowLeft");
  await columns.fill("16");
  await rows.fill("9");
  await button(dialog, "Count squares").click();
  await expect(columns).toHaveValue("8", { timeout: 15_000 });
  await expect(rows).toHaveValue("6");
  await button(dialog, "Turn result").click();
  await expect(columns).toHaveValue("6");
  await expect(rows).toHaveValue("8");
  for (let i = 0; i < 3; i++) await button(dialog, "Turn result").click();
  await columns.fill("201");
  await expect(button(dialog, "Preview")).toBeDisabled();
  await columns.fill("8");
  await checkFit(dialog);
  await capture(page, info, "photo-map-corners");
  await button(dialog, "Preview").click();
  const image = dialog.getByRole("img", { name: "Straightened map" });
  const checked = await verifyTiles(image);
  await button(dialog, "Check grid").click();
  await expect(dialog.locator(".photo-map-result")).toHaveAttribute("data-guides", "true");
  await checkFit(dialog);
  const title = "Bridge at dusk " + randomUUID().slice(0, 6);
  await dialog.getByLabel("Title", { exact: true }).fill(title);
  await capture(page, info, "photo-map-check");
  expect(uploads).toEqual([]);
  const posted = page.waitForResponse((r) => r.url().endsWith("/page-clips") && r.request().method() === "POST");
  await button(dialog, "Create map").click();
  const response = await posted;
  expect(response.status(), (await response.text()).slice(0, 180)).toBe(201);
  const { scene, asset } = await response.json() as { scene: Scene; asset: { id: string; url: string } };
  try {
    expect(uploads).toHaveLength(1);
    const sent = response.request().postDataJSON();
    expect(Object.keys(sent).sort()).toEqual(["destination", "expectedCampaignUpdatedAt", "height", "pngBase64", "squareGridSize", "title", "width"]);
    expect(sent.pngBase64).not.toEqual(source.buffer.toString("base64"));
    expect([...new Uint8Array(await crypto.subtle.digest("SHA-256", Buffer.from(sent.pngBase64, "base64")))]).toEqual(checked.digest);
    expect(scene).toMatchObject({
      active: false, name: title, gridType: "square", gridSize: checked.cell, width: checked.cell * 8, height: checked.height,
      backgroundAssetId: asset.id, metadata: { mapCalibrationComplete: true, gridOverlayVisible: false }
    });
    expect((await scenes()).find((item) => item.active)?.id).toBe(active?.id);
    const visible = await request.get(campaign + "/snapshot", { headers: player });
    expect(visible.ok()).toBe(true);
    expect(await visible.text()).not.toContain(scene.id);
    expect((await request.get(new URL(asset.url, tableApi).href, { headers: player })).status()).toBe(404);
    const board = page.getByRole("group", { name: title + " interactive battle map" });
    await expect(board.locator("img.scene-map")).toBeVisible({ timeout: 15_000 });
    await page.reload();
    await expect(board.locator("img.scene-map")).toBeVisible({ timeout: 20_000 });
  } finally {
    await request.delete(tableApi + "/scenes/" + scene.id, {
      headers: { ...gm, "idempotency-key": randomUUID() }, params: { expectedUpdatedAt: scene.updatedAt }
    });
  }
});

test.describe("touch", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("four camera taps, precise nudges and editing the review stay local until approved", async ({ page }, info) => {
    test.setTimeout(90_000);
    const uploads: string[] = [];
    page.on("request", (r) => { if (r.method() === "POST" && /\/(assets\/upload|page-clips)$/.test(r.url())) uploads.push(r.url()); });
    const { dialog, launch, surface, columns } = await open(page, true);
    const area = (await surface.boundingBox())!;
    const sequence = ["top right", "bottom right", "bottom left", "top left"];
    for (const [i, [x, y]] of corners.entries()) {
      await page.touchscreen.tap(area.x + area.width * x / 800, area.y + area.height * y / 620);
      await expect(button(dialog, "Choose " + sequence[i])).toHaveAttribute("aria-pressed", "true");
    }
    await button(dialog, "Nudge right").tap();
    await button(dialog, "Nudge left").tap();
    await checkFit(dialog);
    await surface.scrollIntoViewIfNeeded();
    await capture(page, info, "photo-map-phone");
    await button(dialog, "Preview").tap();
    await expect(dialog.getByText(/8 × 6 squares/)).toBeVisible({ timeout: 15_000 });
    await verifyTiles(dialog.getByRole("img", { name: "Straightened map" }));
    await button(dialog, "Check grid").tap();
    await checkFit(dialog);
    await capture(page, info, "photo-map-phone-check");
    await button(dialog, "Edit").tap();
    await expect(columns).toHaveValue("8");
    await button(dialog, "Cancel").tap();
    await expect(launch).toBeFocused();
    expect(uploads).toEqual([]);
  });
});
