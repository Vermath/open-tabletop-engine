import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import type { Scene, UniversalVttImportResult } from "../../packages/core/src/types.js";
import { tableApi, tableSeat } from "./table-seats.js";

const campaign = tableApi + "/campaigns/camp_demo";
const endpoint = campaign + "/scenes/import-universal-vtt";
const headers = () => ({ "idempotency-key": randomUUID() });

// Draw an original, asymmetric fixture with two doorways and a cropped origin.
async function moonwell(page: Page) {
  const walls = [
    [[1, 4], [1, 1], [11, 1], [11, 17], [1, 17], [1, 6]],
    [[1, 9], [5, 9]], [[7, 9], [11, 9]],
    [[2, 12], [2, 15], [4, 15]], [[8, 15], [10, 15], [10, 12]]
  ];
  const image = await page.evaluate((segments) => {
    const canvas = document.createElement("canvas");
    const unit = 40;
    canvas.width = 12 * unit;
    canvas.height = 18 * unit;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(unit, unit);
    ctx.fillStyle = "#17202b";
    ctx.fillRect(0, 0, 12, 18);
    const colors = ["#555260", "#696163", "#5e5862", "#665e5f"];
    for (let x = 1; x < 11; x++) for (let y = 1; y < 17; y++) {
      ctx.fillStyle = colors[(x * y + y + x * x) % colors.length]!;
      ctx.fillRect(x + .01, y + .01, .98, .98);
    }
    for (const thickness of [.45, .32]) {
      ctx.lineWidth = thickness;
      ctx.strokeStyle = thickness > .4 ? "#17171b" : "#937856";
      for (const segment of segments) {
        ctx.beginPath();
        for (const [x, y] of segment) ctx.lineTo(x!, y!);
        ctx.stroke();
      }
    }
    const disc = (x: number, y: number, r: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
      ctx.fill();
    };
    for (const x of [2.5, 9.5]) for (const y of [2.5, 7.5, 10.5, 16]) {
      disc(x, y, .58, "#352e2c");
      disc(x, y, .47, "#bd935d");
      disc(x, y, .32, "#807575");
    }
    ctx.fillStyle = "#793039";
    ctx.fillRect(4.5, 9, 3, 7);
    ctx.strokeStyle = "#e9b762";
    ctx.lineWidth = .065;
    ctx.strokeRect(4.7, 9.15, 2.6, 6.6);
    for (const [r, color] of [[2.7, "#272b37"], [2.52, "#c79f68"], [2.3, "#274859"], [2, "#197480"], [1.55, "#37949e"]] as const) disc(6, 5, r, color);
    for (let i = 0; i < 12; i++) disc(6 + 2.4 * Math.cos(i * Math.PI / 6), 5 + 2.4 * Math.sin(i * Math.PI / 6), .1, "#fbe5ac");
    disc(6, 5, .95, "#b6eae2");
    disc(6.32, 4.77, .86, "#37949e");
    for (const [y, color] of [[5, "#93e6ea"], [13, "#fad48a"]] as const) {
      const light = ctx.createRadialGradient(6, y, .1, 6, y, 3.8);
      light.addColorStop(0, color + "99");
      light.addColorStop(1, color + "00");
      ctx.fillStyle = light;
      ctx.fillRect(2, y - 4, 8, 8);
    }
    return canvas.toDataURL("image/png").split(",")[1]!;
  }, walls);
  const point = (x: number, y: number) => ({ x: x + .25, y: y + .5 });
  return JSON.stringify({
    format: .3,
    resolution: { map_size: { x: 12, y: 18 }, map_origin: point(0, 0), pixels_per_grid: 40 },
    line_of_sight: walls.map((line) => line.map(([x, y]) => point(x!, y!))),
    portals: [
      { closed: false, bounds: [point(1, 4), point(1, 6)] },
      { closed: true, bounds: [point(5, 9), point(7, 9)] }
    ],
    lights: [
      { position: point(6, 5), range: 3, color: "ff93e6ea" },
      { position: point(6, 13), range: 4, color: "fffad48a" }
    ],
    environment: { baked_lighting: true }, image
  });
}

async function capture(page: Page, dialog: Locator, info: TestInfo, name: string) {
  expect(await dialog.evaluate((root) => {
    const rect = root.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= window.innerWidth && rect.bottom <= window.innerHeight &&
      [root, ...root.querySelectorAll(".universal-vtt-body, .universal-vtt-settings, .universal-vtt-preview")].every((node) => node.scrollWidth <= node.clientWidth + 1);
  })).toBe(true);
  if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}

test("review a local Universal VTT map, adjust the grid and layers and recover a lost confirmation", async ({ page }, info) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await tableSeat(page, "gm");
  const scenes = async () => (await (await page.request.get(campaign + "/scenes")).json()) as Scene[];
  const active = (await scenes()).find((scene) => scene.active);
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  const show = page.getByRole("button", { name: "Show scene", exact: true });
  if (await show.isVisible()) await show.click();
  await page.locator(".prep-primary-actions").getByRole("button", { name: "Import map", exact: true }).click();

  const dialog = page.locator(".universal-vtt-import");
  const file = dialog.getByLabel("Universal VTT map file");
  const load = (name: string, content: string) => file.setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(content) });
  const submit = dialog.getByRole("button", { name: "Import as new scene" });
  const map = dialog.getByRole("img", { name: "Map preview from Moonwell Archive.df2vtt" });
  const name = "Moonwell " + randomUUID().slice(0, 6);
  const attempts: { key: string; body: string }[] = [];
  let committed: UniversalVttImportResult | undefined;
  await page.route(endpoint, async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    attempts.push({ key: request.headers()["idempotency-key"]!, body: request.postData()! });
    if (attempts.length === 1) {
      // Another editor saves between local review and the import reaching the server.
      const patch = await page.request.patch(campaign, { headers: headers(), data: {
        name: "The Ember Vault", expectedUpdatedAt: request.postDataJSON().expectedCampaignUpdatedAt
      } });
      expect(patch.ok(), await patch.text()).toBe(true);
    } else if (attempts.length === 2) {
      const response = await route.fetch();
      expect(response.status(), await response.text()).toBe(201);
      committed = await response.json() as UniversalVttImportResult;
      return route.abort("failed");
    }
    return route.continue();
  });

  try {
    await expect(submit).toBeDisabled();
    await load("invalid.dd2vtt", "invalid");
    await expect(dialog.getByRole("alert")).toContainText("valid Universal VTT JSON");
    await expect(submit).toBeDisabled();
    await load("Moonwell Archive.df2vtt", await moonwell(page));
    await expect(map).toBeVisible();
    await expect(dialog.getByLabel("Imported scene name")).toHaveValue("Moonwell Archive");
    await dialog.getByLabel("Imported scene name").fill(name);
    await expect(dialog.getByText(/Lighting is baked/)).toBeVisible();
    await dialog.getByLabel("Lights (2)").uncheck();
    await expect(dialog.getByText(/Lighting is baked/)).toHaveCount(0);
    await dialog.getByLabel("Walls (11)").uncheck();
    await expect(map.locator('[data-segments="wall"]')).toHaveCount(0);
    await dialog.getByLabel("Grid type").selectOption("hex-pointy");
    await expect(map.locator(".grid-swatch")).toHaveAttribute("data-grid", "hex-pointy");
    await dialog.getByLabel("Show grid").uncheck();
    await expect(map.locator(".grid-swatch")).toHaveCount(0);
    await dialog.getByLabel("Player visibility").selectOption("fog");
    await expect(dialog.getByText(/Hide secret areas/)).toBeVisible();
    const scale = dialog.getByLabel("Pixels per cell");
    await scale.fill("4096");
    await expect(submit).toBeDisabled();
    await expect(dialog.getByRole("alert")).toContainText("dimensions", { ignoreCase: true });
    await dialog.getByRole("button", { name: "Reset settings" }).click();
    await expect(scale).toHaveValue("40");
    await expect(dialog.getByLabel("Lights (2)")).toBeChecked();
    await dialog.getByLabel("Rotate clockwise").selectOption("90");
    await scale.fill("32");
    await dialog.getByLabel("Portals (2)").selectOption("open_as_windows");
    await expect(map).toHaveAttribute("viewBox", "0 0 576 384");
    await expect(map.locator("image")).toHaveAttribute("transform", "translate(576 0) rotate(90)");
    await expect(map.locator('[data-segments="window"]')).toHaveCount(1);
    await dialog.getByRole("button", { name: "Artwork only" }).click();
    await expect(map.locator("[data-segments]")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Artwork only" }).click();
    await dialog.getByRole("button", { name: "Zoom in on map preview" }).click();
    await map.press("ArrowRight");
    await expect(map).toHaveAttribute("viewBox", "216 96 288 192");
    await dialog.getByRole("button", { name: "Fit map preview" }).click();
    await capture(page, dialog, info, "uvtt-review");
    await page.setViewportSize({ width: 390, height: 844 });
    await capture(page, dialog, info, "uvtt-phone");
    await page.setViewportSize({ width: 1366, height: 900 });
    expect(attempts).toHaveLength(0);
    await submit.click();
    await expect(dialog.getByRole("alert")).toContainText("campaign changed");
    await expect(submit).toBeDisabled();
    await dialog.getByRole("button", { name: "Use latest revision" }).click();
    await expect(scale).toHaveValue("32");
    await submit.click();
    await expect(dialog.getByRole("alert")).toContainText("avoid duplicates");
    await expect(scale).toBeDisabled();
    await expect(file).toBeDisabled();
    await dialog.getByRole("button", { name: "Retry import" }).click();
    await expect(dialog).toHaveCount(0);
    expect(attempts).toHaveLength(3);
    expect(attempts[0]!.key).not.toEqual(attempts[1]!.key);
    expect(attempts[1]).toEqual(attempts[2]);
    const after = await scenes();
    expect(after.find((scene) => scene.active)?.id).toEqual(active?.id);
    const imported = after.filter((scene) => scene.name === name);
    expect(imported).toHaveLength(1);
    expect(imported[0]).toMatchObject({
      active: false, backgroundAssetId: committed!.asset.id, width: 576, height: 384, gridSize: 32,
      gridOrigin: { x: 16, y: 24 }, visibilityMode: "dynamic",
      metadata: { gridOverlayVisible: true }
    });
    expect(imported[0]!.walls).toContainEqual(expect.objectContaining({ kind: "window", x1: 448, y1: 32, x2: 384, y2: 32 }));
    expect(imported[0]!.lights[0]).toMatchObject({ x: 416, y: 192, radius: 96 });
    expect(committed!.asset.image).toMatchObject({ width: 576, height: 384 });
    await expect(page.getByRole("button", { name: "Prep", exact: true })).toHaveAttribute("aria-pressed", "true");
  } finally {
    if (committed) {
      const { id, updatedAt } = committed.scene;
      const cleanup = await page.request.delete(tableApi + "/scenes/" + id + "?expectedUpdatedAt=" + encodeURIComponent(updatedAt), { headers: headers() });
      expect(cleanup.ok(), await cleanup.text()).toBe(true);
    }
  }
});

test("a player cannot import a map directly", async ({ page }) => {
  await tableSeat(page, "player");
  await expect(page.getByRole("button", { name: "Import map", exact: true })).toHaveCount(0);
  const current = await (await page.request.get(campaign)).json();
  const denied = await page.request.post(endpoint, { headers: headers(), data: {
    name: "Player map", sourceFileName: "Player.uvtt", expectedCampaignUpdatedAt: current.updatedAt, document: await moonwell(page)
  } });
  expect(denied.status()).toBe(403);
});
