import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableApi, tableSeat } from "./table-seats.js";

const clipPath = "/api/v1/campaigns/camp_demo/page-clips";
const clipRoute = (url: URL) => url.pathname === clipPath;

// Two original pages, including a deliberately inert link and a hidden note.
// No fixtures, PDF generators or external content are required.
function harborPdf() {
  const page = (id: number) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 576 360] /Resources << /Font << /F1 7 0 R >> >> /Contents ${id} 0 R /Annots [8 0 R] >>`;
  const stream = (body: string) => `<< /Length ${Buffer.byteLength(body)} >>\nstream\n${body}\nendstream`;
  const second = [
    "0.96 0.89 0.70 rg 0 0 576 360 re f",
    "0.26 0.18 0.13 RG 2 w 24 18 528 324 re S 28 22 520 316 re S",
    "0.65 0.41 0.20 RG 0.5 w",
    ...Array.from({ length: 10 }, (_, i) => `48 ${42 + i * 27} m 528 ${42 + i * 27} l S`),
    "0.16 0.28 0.28 rg 48 38 480 208 re f",
    "0.88 0.80 0.58 rg 48 38 m 253 38 l 167 106 l 191 141 l 122 213 l 48 230 l h f",
    "357 246 m 528 246 l 528 78 l 450 105 l 400 167 l 417 195 l h f",
    "0.96 0.83 0.55 RG 2 w [6 6] 0 d 91 90 m 288 205 295 93 431 194 c S [] 0 d",
    "0.19 0.16 0.09 rg BT /F1 27 Tf 58 280 Td (Soundings  /  South Quay) Tj ET",
    "0.66 0.25 0.11 RG 5 w 421 184 m 441 204 l S 421 204 m 441 184 l S",
    "0.19 0.16 0.09 rg BT /F1 14 Tf 61 171 Td (Light) Tj ET",
    "0.98 0.91 0.73 rg 232 151 104 48 re f 0.30 0.22 0.14 rg BT /F1 12 Tf 245 170 Td (GM ANSWER) Tj ET",
  ].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>",
    page(5), page(6), stream("BT /F1 20 Tf 60 250 Td (PRIVATE FIRST PAGE) Tj ET"), stream(second),
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Annot /Subtype /Link /Rect [0 0 82 82] /A << /S /URI /URI (https://never-fetch.invalid/visit) >> >>"
  ];
  let text = "%PDF-1.7\n";
  const offsets = objects.map((object, index) => {
    const offset = Buffer.byteLength(text);
    text += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return String(offset).padStart(10, "0") + " 00000 n \n";
  });
  const start = Buffer.byteLength(text);
  const count = objects.length + 1;
  return Buffer.from(text + `xref\n0 ${count}\n0000000000 65535 f \n${offsets.join("")}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
}

async function open(page: Page) {
  await selectInspectorPanel(page, "Handouts");
  await page.getByRole("button", { name: "Clip a page", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Clip a page" });
  await expect(dialog).toBeVisible();
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  const editor = dialog.getByRole("application", { name: "Edit page image" });
  return { dialog, button, editor };
}

async function evidence(page: Page, dialog: Locator, info: TestInfo, name: string) {
  expect(await dialog.evaluate((root) => {
    const rect = root.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight + 1 &&
      [root, ...root.querySelectorAll(".page-clip-work, .page-clip-tools, .page-clip-art, footer")]
        .every((node) => node.scrollWidth <= node.clientWidth + 1);
  })).toBe(true);
  if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}

async function draw(page: Page, editor: Locator, start: number[], end: number[]) {
  const area = (await editor.boundingBox())!;
  await page.mouse.move(area.x + area.width * start[0]!, area.y + area.height * start[1]!);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width * end[0]!, area.y + area.height * end[1]!, { steps: 10 });
  await page.mouse.up();
}

test("edit one PDF page locally and share only the flattened private clipping with a connected player", async ({ page, browser }, info) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await tableSeat(page, "gm");
  const { dialog, button, editor } = await open(page);
  const uploaded: string[] = [];
  page.on("request", (request) => {
    if (clipRoute(new URL(request.url())) && request.method() === "POST" || request.url().includes("never-fetch.invalid") || request.url().includes("/pdf/ai")) {
      uploaded.push(request.url());
    }
  });
  await dialog.getByLabel("Open PDF or photo").setInputFiles({ name: "PRIVATE SOURCE.pdf", mimeType: "application/pdf", buffer: harborPdf() });
  await expect(editor).toBeVisible({ timeout: 30_000 });
  await button("Next page").click();
  await expect(dialog.getByLabel("Page number")).toHaveValue("2");
  for (const [field, value] of [["left", "100"], ["top", "75"], ["width", "1200"], ["height", "730"]] as const) {
    const input = dialog.getByLabel("Crop " + field);
    await input.fill(value);
    await input.blur();
  }
  await button("Highlight").click();
  await draw(page, editor, [.095, .16], [.646, .235]);
  await button("Draw").click();
  await draw(page, editor, [.128, .56], [.275, .61]);
  await button("Label").click();
  await dialog.getByLabel("Label text").fill("Exit at low tide");
  const size = (await editor.boundingBox())!;
  await editor.click({ position: { x: size.width * .55, y: size.height * .71 } });
  await button("Cover").click();
  await draw(page, editor, [.39, .42], [.604, .61]);
  await expect(dialog.getByText("4 marks · 1 covered")).toBeVisible();
  await button("Undo edit").click();
  await expect(dialog.getByText("3 marks · 0 covered")).toBeVisible();
  await button("Redo edit").click();
  await expect(dialog.getByText("4 marks · 1 covered")).toBeVisible();
  await evidence(page, dialog, info, "page-edit");
  await button("Preview").click();
  const image = dialog.getByRole("img", { name: "Flattened clipping" });
  await expect(image).toBeVisible();
  const reviewed = await image.evaluate(async (element) => {
    const source = element as HTMLImageElement;
    await source.decode();
    const canvas = document.createElement("canvas");
    canvas.width = source.naturalWidth;
    canvas.height = source.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(source, 0, 0);
    return [canvas.width, canvas.height, ...ctx.getImageData(620, 375, 1, 1).data];
  });
  expect(reviewed).toEqual([1200, 730, 20, 25, 34, 255]);
  const title = "South Quay " + randomUUID().slice(0, 7);
  await dialog.getByLabel("Title", { exact: true }).fill(title);
  await dialog.getByLabel("Caption (optional)").fill("Walk from the light to the red cross.");
  await evidence(page, dialog, info, "page-preview");
  const downloading = page.waitForEvent("download");
  await dialog.getByRole("link", { name: "Download PNG" }).click();
  const file = await downloading;
  expect(file.suggestedFilename()).toBe(title + ".png");
  const png = await readFile(await file.path());
  expect(uploaded).toEqual([]);
  const response = page.waitForResponse((r) => clipRoute(new URL(r.url())) && r.request().method() === "POST");
  await button("Save handout").click();
  const result = await response;
  expect(result.status(), (await result.text()).slice(0, 200)).toBe(201);
  expect(result.request().postDataJSON()).toEqual({
    destination: "handout", title, width: 1200, height: 730, caption: "Walk from the light to the red cross.",
    expectedCampaignUpdatedAt: expect.any(String), pngBase64: png.toString("base64")
  });
  expect(uploaded).toEqual([result.url()]);
  expect([new URL(page.url()).origin, new URL(tableApi).origin]).toContain(new URL(result.url()).origin);
  const { asset, handout } = await result.json();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel("Handout title")).toHaveValue(title);
  const origin = new URL(page.url()).origin;
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: { Origin: origin } });
  try {
    const player = await context.newPage();
    await tableSeat(player, "player");
    expect((await player.request.get(tableApi + "/handouts/" + handout.id)).status()).toBe(404);
    await page.getByText("Show to players", { exact: true }).click();
    await page.getByRole("checkbox", { name: "Demo Player" }).check();
    await page.getByRole("button", { name: "Show selected players" }).click();
    const modal = player.getByRole("dialog", { name: "Shared by the GM" });
    await expect(modal).toContainText("Walk from the light to the red cross.");
    const shown = modal.getByRole("img", { name: asset.name });
    await expect.poll(() => shown.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    if (process.env.OTTE_E2E_EVIDENCE === "true") await player.screenshot({ path: info.outputPath("page-player.png") });
    await modal.getByRole("button", { name: "Dismiss" }).click();
    const local = await open(player);
    await local.dialog.getByLabel("Open PDF or photo").setInputFiles({ name: "local.png", mimeType: "image/png", buffer: png });
    await local.button("Preview").click();
    await expect(local.dialog.getByRole("link", { name: "Download PNG" })).toBeVisible();
    await expect(local.button("Save handout")).toHaveCount(0);
    await expect(local.button("Create map")).toHaveCount(0);
  } finally { await context.close(); }
});

test("crop a camera photo on a phone, rotate with the keyboard and recover a lost map confirmation", async ({ page }, info) => {
  test.setTimeout(110_000);
  await tableSeat(page, "gm");
  const { dialog, button, editor } = await open(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const camera = dialog.getByLabel("Take a photo");
  await expect(camera).toHaveAttribute("capture", "environment");
  await camera.setInputFiles({ name: "bad.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg />") });
  await expect(dialog.getByRole("alert")).toContainText("Choose a PDF");
  const photo = await page.evaluate(() => {
    const board = document.createElement("canvas");
    board.width = 360;
    board.height = 640;
    const ctx = board.getContext("2d")!;
    ctx.fillStyle = "#294761"; ctx.fillRect(0, 0, 360, 640);
    ctx.fillStyle = "#8ea898"; ctx.fillRect(30, 30, 300, 580);
    ctx.fillStyle = "#f6e2b1"; ctx.fillRect(80, 80, 200, 480);
    ctx.strokeStyle = "#996534"; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(110, 110); ctx.lineTo(240, 375); ctx.lineTo(130, 510); ctx.stroke();
    return board.toDataURL("image/jpeg").split(",")[1]!;
  });
  await camera.setInputFiles({ name: "Camera.jpg", mimeType: "image/jpeg", buffer: Buffer.from(photo, "base64") });
  await expect(editor).toBeVisible();
  await button("Rotate right").press("Enter");
  await expect(dialog.getByText("640 × 360 px")).toBeVisible();
  await button("Zoom in").click();
  await button("Pan page").click();
  await editor.focus();
  await editor.press("Shift+ArrowRight");
  await expect.poll(() => dialog.locator(".page-clip-stage").evaluate((stage) => stage.scrollLeft)).toBeGreaterThan(0);
  await editor.press("Escape");
  await expect(button("Pan page")).toHaveAttribute("aria-pressed", "false");
  await button("Fit page").click();
  await expect(dialog.getByText("0 marks · 0 covered")).toBeVisible();
  await button("Cover").click();
  await editor.focus();
  await editor.press("Enter");
  for (const key of ["Shift+ArrowRight", "Shift+ArrowRight", "Shift+ArrowDown", "Shift+ArrowDown", "Enter"]) await editor.press(key);
  await expect(dialog.getByText("1 mark · 1 covered")).toBeVisible();
  await evidence(page, dialog, info, "page-phone");
  await button("Preview").click();
  await button("Map").click();
  const title = "Salt path " + randomUUID().slice(0, 6);
  await dialog.getByLabel("Title", { exact: true }).fill(title);
  await evidence(page, dialog, info, "page-phone-preview");
  let lostKey = "";
  await page.route(clipRoute, async (intercept) => {
    if (intercept.request().method() !== "POST" || lostKey) return intercept.continue();
    const response = await intercept.fetch();
    expect(response.status(), (await response.text()).slice(0, 160)).toBe(201);
    lostKey = intercept.request().headers()["idempotency-key"]!;
    return intercept.abort("failed");
  });
  await button("Create map").click();
  await expect(dialog.getByRole("alert")).toContainText("Retry this exact clipping");
  const replaying = page.waitForResponse((r) => clipRoute(new URL(r.url())) && r.request().method() === "POST");
  await button("Retry save").click();
  const replay = await replaying;
  expect(replay.status()).toBe(201);
  expect(replay.request().headers()["idempotency-key"]).toBe(lostKey);
  expect((await replay.json()).scene).toMatchObject({ active: false, name: title, width: 640, height: 360, gridType: "gridless" });
  const scenes = await (await page.request.get(tableApi + "/campaigns/camp_demo/scenes")).json();
  expect(scenes.filter((scene: { name: string }) => scene.name === title)).toHaveLength(1);
});
