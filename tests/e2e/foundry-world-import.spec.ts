import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import type { ContentImportBatch, Scene } from "../../packages/core/src/types.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableApi, tableRoute, tableSeat } from "./table-seats.js";

const campaign = tableApi + "/campaigns/camp_demo";
const previewRoute = tableRoute(campaign + "/content-imports/preview");
const original = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQCKj4DwADhAHwaWoWWwAAAABJRU5ErkJggg==";

function expedition(suffix: string, picture: string) {
  const wall = (c: number[], door = 0) => ({ c, move: 20, sight: 20, door, ds: door ? 2 : 0 });
  return {
    scenes: [{
      name: "Quay " + suffix, width: 600, height: 400, grid: { type: 1, size: 50, distance: 5 }, tokenVision: true,
      padding: .1, background: { src: "maps/" + picture },
      walls: [
        wall([150, 100, 650, 100]), wall([150, 100, 150, 400]), wall([650, 100, 650, 400]), wall([150, 400, 650, 400]),
        wall([400, 100, 400, 225]), wall([400, 225, 400, 275], 1), wall([400, 275, 400, 400])
      ],
      lights: [{ x: 250, y: 200, config: { dim: 15, bright: 5, color: "#ffcf74" } }, { x: 525, y: 270, config: { dim: 10, color: "#79e3cf" } }],
      tiles: [{ x: 500, y: 120, width: 60, height: 80, texture: { src: "maps/" + picture }, hidden: true }],
      tokens: [{ name: "Mire guide", actorId: "guide", x: 200, y: 300, width: 1, height: 1, sight: { enabled: true, range: 20 } }]
    }],
    actors: [{
      _id: "guide", name: "Barrow guide " + suffix, type: "character", img: "https://never-fetch.invalid/portrait.png",
      system: {
        abilities: { str: { value: 13 }, dex: { value: 14, proficient: 1 }, int: { value: 17 } },
        attributes: { hp: { value: 11, max: 13 } }, details: { level: 2 }
      },
      items: [{ name: "Longsword", type: "weapon", system: { quantity: 1, equipped: true } }, { name: "Harbor feather", type: "loot", system: { quantity: 2 } }],
      ownership: { stranger: 3 }, flags: { module: { note: "Private omitted code" } }
    }],
    journal: [
      { name: "Quay notes " + suffix, pages: [{ type: "text", name: "Below the pier", text: { content: "<p>Take the <strong>blue</strong> rope.</p><script>forbiddenMacro()</script>" } }] },
      { name: "Quay notes " + suffix, content: "A separate entry" },
    ],
    tables: [{ name: "Weather " + suffix, results: [{ text: "Breeze", weight: 2 }, { text: "Gale", weight: 1 }] }],
    macros: [{ name: "Never import", command: "forbiddenMacro()" }]
  };
}

async function capture(page: Page, dialog: Locator, info: TestInfo, name: string) {
  expect(await dialog.evaluate((root) => {
    const bounds = root.getBoundingClientRect();
    return bounds.left >= 0 && bounds.right <= window.innerWidth && bounds.bottom <= window.innerHeight + 1 &&
      [root, ...root.querySelectorAll(".foundry-work, .foundry-list-pane, .foundry-inspector, .foundry-scroll")].every((node) => node.scrollWidth <= node.clientWidth + 1);
  })).toBe(true);
  if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}

test("convert local Foundry exports, review conflicts and media, apply a selection and roll back its linked records", async ({ page }, info) => {
  test.setTimeout(120_000);
  const suffix = randomUUID().slice(0, 6);
  const picture = "quay-" + suffix + ".png";
  const batchName = "Tide charts " + suffix;
  await page.setViewportSize({ width: 1366, height: 900 });
  await tableSeat(page, "gm");
  const uploaded = await page.request.post(campaign + "/assets/upload", {
    headers: { "content-type": "image/png", "x-asset-name": picture, "idempotency-key": randomUUID() },
    data: Buffer.from(original, "base64")
  });
  expect(uploaded.status(), await uploaded.text()).toBe(200);
  const asset = (await uploaded.json()).asset;
  await page.reload();
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await selectInspectorPanel(page, "Assets");
  const drawer = page.locator("details.content-import-drawer");
  if (!(await drawer.evaluate((element) => (element as HTMLDetailsElement).open))) await drawer.locator("summary").click();
  await drawer.getByRole("button", { name: "Import Foundry documents" }).click();
  const dialog = page.getByRole("dialog", { name: "Import Foundry documents" });
  const file = dialog.getByLabel("Foundry document files");
  const save = dialog.getByRole("button", { name: "Preview selected" });
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("never-fetch.invalid") || (previewRoute(request.url()) && request.method() === "POST")) requests.push(request.url());
  });

  await file.setInputFiles({ name: "bad.ndjson", mimeType: "application/json", buffer: Buffer.from("bad data") });
  await expect(dialog.getByRole("alert")).toContainText("invalid JSON");
  const documents = expedition(suffix, asset.name);
  await file.setInputFiles([
    { name: "Expedition.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(documents)) },
    { name: "items.ndjson", mimeType: "application/x-ndjson", buffer: Buffer.from(JSON.stringify({ name: "Skiff key " + suffix, type: "loot", data: { quantity: 2 } })) }
  ]);
  await expect(dialog.getByRole("img", { name: "Map preview from Quay " + suffix })).toBeVisible();
  await expect(dialog.locator(".universal-vtt-map image")).toHaveAttribute("href", /^blob:/);
  const compare = dialog.getByRole("button", { name: "Artwork only", exact: true });
  await compare.click();
  await expect(dialog.locator(".universal-vtt-map ellipse")).toHaveCount(0);
  await compare.click();
  await expect(dialog.locator(".universal-vtt-map ellipse")).toHaveCount(1);
  await expect(save).toBeDisabled();
  await expect(dialog.getByText(/Name already in use/)).toBeVisible();
  await dialog.getByLabel("Batch name").fill(batchName);
  await dialog.getByRole("button", { name: "Rename duplicates" }).click();
  await expect(save).toBeEnabled();
  await expect(dialog.getByText("Quay notes " + suffix + " (2)", { exact: true })).toBeVisible();
  await dialog.getByLabel("Lights", { exact: true }).uncheck();
  await expect(dialog.locator(".universal-vtt-map circle")).toHaveCount(0);
  await dialog.getByLabel("Lights", { exact: true }).check();
  await capture(page, dialog, info, "foundry-documents");
  await dialog.getByRole("navigation", { name: "Document review" }).getByRole("button", { name: /^Artwork / }).click();
  await expect(dialog.getByLabel("Campaign image for " + asset.name)).toHaveValue(asset.id);
  await expect(dialog.getByLabel("Campaign image for portrait.png")).toHaveValue("");
  await dialog.getByRole("button", { name: /^Notes / }).click();
  await expect(dialog.getByText(/Expedition.json.macros/)).toBeVisible();
  await expect(dialog).not.toContainText("Private omitted code");
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download report" }).click();
  expect((await download).suggestedFilename()).toBe("foundry-import-review.json");
  await dialog.getByRole("button", { name: /^Documents / }).click();
  await dialog.getByRole("button", { name: /Barrow guide/ }).click();
  await expect(dialog.getByText("11/13 HP", { exact: false })).not.toHaveCount(0);
  await dialog.getByRole("checkbox", { name: "Include Harbor feather" }).uncheck();
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, dialog, info, "foundry-phone");
  await page.setViewportSize({ width: 1366, height: 900 });
  await capture(page, dialog, info, "foundry-actor");
  expect(requests).toEqual([]);
  const saving = page.waitForResponse((r) => previewRoute(r.url()) && r.request().method() === "POST");
  await save.click();
  const response = await saving;
  expect(response.status(), (await response.text()).slice(0, 250)).toBe(200);
  expect(requests).toEqual([response.url()]);
  const sent = response.request().postData()!;
  for (const omitted of ["never-fetch.invalid", "forbiddenMacro", "Private omitted code", "ownership", "Harbor feather"]) expect(sent).not.toContain(omitted);
  const batch = await response.json() as ContentImportBatch;
  expect(batch.entities).toHaveLength(6);
  await expect(dialog).toHaveCount(0);
  const report = drawer.getByRole("article", { name: batchName + " validation report" });
  await expect(report).toContainText("Installed SRD rules for Longsword");
  const scenes = async () => (await (await page.request.get(campaign + "/scenes")).json()) as Scene[];
  const before = await scenes();
  expect(before.some((scene) => scene.name === documents.scenes[0]!.name)).toBe(false);
  await report.getByLabel("Select Quay notes " + suffix + " (2)", { exact: true }).uncheck();
  const applying = page.waitForResponse((r) => r.url().endsWith("/content-imports/" + batch.id + "/apply") && r.request().method() === "POST");
  await report.getByRole("button", { name: "Apply Selected" }).click();
  const applied = await applying;
  expect(applied.status(), (await applied.text()).slice(0, 250)).toBe(200);
  const records = (await applied.json() as ContentImportBatch).appliedRecords;
  expect(records).toHaveLength(7);
  const scene = (await scenes()).find((entry) => entry.name === documents.scenes[0]!.name)!;
  expect(scene).toMatchObject({ active: false, backgroundAssetId: asset.id, foregroundTiles: [{ audience: "gm" }] });
  expect(scene.walls[5]).toMatchObject({ kind: "door", locked: true, x1: 300, y1: 175 });
  expect(scene.lights[0]).toMatchObject({ radius: 150, x: 150, y: 150 });
  const tokens = await (await page.request.get(tableApi + "/scenes/" + scene.id + "/tokens")).json();
  expect(tokens).toMatchObject([{ name: "Mire guide", actorId: records.find((r) => r.collection === "actors")!.id }]);
  const undo = page.waitForResponse((r) => r.url().endsWith("/content-imports/" + batch.id + "/rollback") && r.request().method() === "POST");
  await report.getByRole("button", { name: "Rollback" }).click();
  const undone = await undo;
  expect(undone.status(), (await undone.text()).slice(0, 250)).toBe(200);
  expect((await scenes()).map((entry) => entry.id)).toEqual(before.map((entry) => entry.id));
  await report.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(report).toHaveCount(0);
});
