import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import type { LibraryCopyReceipt } from "../../packages/api-contracts/src/library-copy.js";
import { tableApi, tableRoute, tableSeat } from "./table-seats.js";

const route = tableApi + "/campaigns/camp_demo/library-copy";
const copyRequest = tableRoute(route);

async function post(page: Page, path: string, data: object) {
  const response = await page.request.post(tableApi + path, {
    headers: { origin: new URL(page.url()).origin, authorization: "Bearer otte-cookie-session", "idempotency-key": randomUUID() },
    data,
  });
  expect(response.ok(), (await response.text()).slice(0, 270)).toBe(true);
  return response.json();
}

async function openLibrary(page: Page) {
  await tableSeat(page, "gm");
  const name = "Quayside " + randomUUID().slice(0, 7);
  const source = await post(page, "/campaigns", { name, starterContent: true, defaultSystemId: "dnd-5e-srd" });
  const path = "/campaigns/" + source.id;
  const pngBase64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 360;
    canvas.height = 122;
    const ctx = canvas.getContext("2d", { alpha: false })!;
    ctx.fillStyle = "#172d39";
    ctx.fillRect(0, 0, 360, 122);
    ctx.strokeStyle = "#d5b574";
    ctx.strokeRect(8, 8, 344, 106);
    for (const x of [110, 180, 250]) {
      ctx.fillStyle = x === 180 ? "#a14b35" : "#eac686";
      ctx.beginPath(); ctx.arc(x, 61, 21, 0, Math.PI * 2); ctx.fill();
    }
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  const art = await post(page, path + "/page-clips", {
    destination: "handout", title: "Lantern code", caption: "Two gold lights flank one red.", pngBase64,
    width: 360, height: 122, expectedCampaignUpdatedAt: source.updatedAt,
  });
  const [{ id: sceneId }] = await (await page.request.get(tableApi + path + "/scenes")).json();
  const log = await post(page, path + "/journal", {
    title: "Harbormaster’s log", body: "Pull the chain at low tide.", visibility: "gm_only",
    links: [{ targetType: "handout", targetId: art.handout.id }, { targetType: "scene", targetId: sceneId }],
  });
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const manage = page.getByRole("region", { name: "Manage workspace panel" });
  await manage.locator(".manage-category-button", { hasText: "Campaign" }).click();
  await manage.getByRole("button", { name: "Copy from another campaign" }).click();
  const dialog = page.getByRole("dialog", { name: "Copy from another campaign" });
  const button = (label: string) => dialog.getByRole("button", { name: label, exact: true });
  const check = (label: string) => dialog.getByRole("checkbox", { name: label, exact: true });
  await button("Open library " + name).click();
  await expect(dialog.getByLabel("Source campaign")).toHaveValue(source.id);
  return { button, check, dialog, name, path, log, source, art, pngBase64 };
}

async function evidence(page: Page, dialog: Locator, info: TestInfo, name: string) {
  expect(await dialog.evaluate((root) => {
    const bounds = root.getBoundingClientRect();
    return bounds.left >= 0 && bounds.right <= innerWidth + 1 && bounds.bottom <= innerHeight + 1 &&
      [root, ...root.querySelectorAll(".library-columns, .library-cart, .library-scroll, footer")]
        .every((node) => node.scrollWidth <= node.clientWidth + 1);
  })).toBe(true);
  if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}

test("review private journal links and independent art before copying between campaigns while another seat is connected", async ({ page, browser }, info) => {
  test.setTimeout(110_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  const { dialog, button, check, art, log, source } = await openLibrary(page);
  const origin = new URL(page.url()).origin;
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: { Origin: origin } });
  try {
    const player = await context.newPage();
    const messages: string[] = [];
    player.on("websocket", (socket) => socket.on("framereceived", ({ payload }) => messages.push(payload.toString())));
    await tableSeat(player, "player");
    expect((await player.request.get(route + "?sourceCampaignId=" + source.id)).status()).toBe(403);
    await dialog.getByLabel("Item type").selectOption("journal");
    await dialog.getByLabel("Search library").fill("harbor");
    await check("Journal · Harbormaster’s log").check();
    await expect(check("Linked Handout · Lantern code")).not.toBeChecked();
    await check("Linked Handout · Lantern code").check();
    await check("Linked Image · Lantern code.png").check();
    await expect(check("Linked Scene · First Session")).not.toBeChecked();
    await dialog.getByLabel("Search library").clear();
    await dialog.getByLabel("Item type").selectOption("");
    const newTitle = "Dock signals " + randomUUID().slice(0, 6);
    await dialog.getByLabel("Copy name for Lantern code", { exact: true }).fill(newTitle);
    await expect(button("Review copies")).toBeDisabled();
    await dialog.getByLabel("Source credit").fill("Original maps and notes by the Dock Society");
    await evidence(page, dialog, info, "library-choose");
    await button("Review copies").click();
    await expect(dialog.getByText("1 unchecked link omitted", { exact: true })).toBeVisible();
    await expect(dialog).toContainText("Pull the chain at low tide.");
    await expect(dialog).not.toContainText("Keep session prep, secrets");
    await button("Preview image").click();
    await expect.poll(() => dialog.getByRole("img", { name: "Lantern code.png" }).evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBe(360);
    await expect(button("Copy selected items")).toBeDisabled();
    await dialog.getByRole("checkbox", { name: /I reviewed the copies/ }).check();
    await evidence(page, dialog, info, "library-review");
    const result = page.waitForResponse((response) => response.request().method() === "POST" && copyRequest(response.url()));
    await button("Copy selected items").click();
    const response = await result;
    expect(response.status(), (await response.text()).slice(0, 190)).toBe(201);
    const receipt: LibraryCopyReceipt = await response.json();
    expect(receipt.created.map((row) => row.kind)).toEqual(["journal", "handout", "image"]);
    const [journal, handout, image] = receipt.created;
    expect(journal!.id).not.toBe(log.id);
    expect(handout!.id).not.toBe(art.handout.id);
    expect(image!.id).not.toBe(art.asset.id);
    await expect(dialog.getByText("Copied to The Ember Vault")).toBeVisible();
    const saved = await (await page.request.get(tableApi + "/journal/" + journal!.id)).json();
    expect(saved.links).toMatchObject([{ targetType: "handout", targetId: handout!.id }]);
    expect((await page.request.get(tableApi + "/handouts/" + handout!.id)).ok()).toBe(true);
    await expect.poll(() => messages.some((packet) => packet.includes("campaign.updated"))).toBe(true);
    const snapshot = await player.request.get(tableApi + "/campaigns/camp_demo/snapshot");
    expect(snapshot.ok()).toBe(true);
    const view = (await snapshot.text()) + messages.join("");
    for (const secret of [newTitle, journal!.id, handout!.id, image!.id, receipt.creditsJournalId, "Pull the chain at low tide."]) expect(view).not.toContain(secret);
    for (const path of ["/journal/" + journal!.id, "/handouts/" + handout!.id, "/assets/" + image!.id + "/blob", "/journal/" + receipt.creditsJournalId]) {
      expect((await player.request.get(tableApi + path)).status()).toBe(404);
    }
    await button("Done").click();
    await expect(dialog).toHaveCount(0);
  } finally { await context.close(); }
});

test("phone selection survives a stale source and an exact retry recovers one inactive map", async ({ page }, info) => {
  test.setTimeout(110_000);
  const { dialog, button, check, path, pngBase64 } = await openLibrary(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await check("Scene · First Session").check();
  await dialog.getByRole("group", { name: "Choose or manage items" }).getByRole("button", { name: "Selection (1)" }).click();
  const title = "Ferry hall " + randomUUID().slice(0, 6);
  await dialog.getByLabel("Copy name for First Session").fill(title);
  await dialog.getByLabel("Source credit").fill("Original map by our table");
  await evidence(page, dialog, info, "library-phone");
  await button("Review copies").click();
  await dialog.getByRole("checkbox", { name: /I reviewed the copies/ }).check();
  const current = await (await page.request.get(tableApi + path)).json();
  await post(page, path + "/page-clips", {
    destination: "scene", title: "Fresh tide chart", width: 360, height: 122, pngBase64, expectedCampaignUpdatedAt: current.updatedAt,
  });
  await button("Copy selected items").click();
  await button("Reload library").click();
  await expect(dialog.getByLabel("Copy name for First Session")).toHaveValue(title);
  await button("Review copies").click();
  await expect(dialog.getByRole("checkbox", { name: /I reviewed the copies/ })).not.toBeChecked();
  await dialog.getByRole("checkbox", { name: /I reviewed the copies/ }).check();
  await evidence(page, dialog, info, "library-phone-review");
  let lost = "";
  await page.route(copyRequest, async (intercept) => {
    if (intercept.request().method() !== "POST" || lost) return intercept.continue();
    const response = await intercept.fetch();
    expect(response.status(), (await response.text()).slice(0, 180)).toBe(201);
    lost = intercept.request().headers()["idempotency-key"]!;
    return intercept.abort("failed");
  });
  await button("Copy selected items").click();
  await expect(dialog.getByRole("alert")).toContainText("Retry this same selection");
  const replay = page.waitForResponse((response) => copyRequest(response.url()) && response.request().method() === "POST");
  await button("Retry copy").click();
  expect((await replay).request().headers()["idempotency-key"]).toBe(lost);
  await expect(dialog.getByText("Copied to The Ember Vault")).toBeVisible();
  const scenes = await (await page.request.get(tableApi + "/campaigns/camp_demo/scenes")).json();
  expect(scenes.filter((scene: { name: string }) => scene.name === title)).toMatchObject([{ active: false, fog: [{ mode: "hide" }] }]);
});
