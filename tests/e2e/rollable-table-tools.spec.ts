import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { expectReadablePrimaryHover, selectInspectorPanel } from "./inspector-navigation.js";
import { tableApi, tableSeat } from "./table-seats.js";

async function tables(page: Page, seat: "gm" | "player") {
  await tableSeat(page, seat);
  await selectInspectorPanel(page, "Chat");
  const root = page.locator("details.rollable-tables");
  await root.locator("summary").click();
  await expect(page.getByRole("button", { name: "Show dice", exact: true })).toBeVisible();
  const button = (name: string) => root.getByRole("button", { name, exact: true });
  const results = page.getByLabel("Chat messages").locator(".rollable-chat-result");
  const active = root.getByRole("combobox", { name: "Campaign table" });
  const dialog = root.getByRole("dialog");
  return { root, active, button, results, dialog };
}

async function evidence(page: Page, dialog: Locator, info: TestInfo, name: string) {
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((node) => {
    const r = node.getBoundingClientRect();
    return r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 &&
      [node, ...node.querySelectorAll("fieldset, .rollable-columns, .rollable-scroll, footer")].every((part) => part.scrollWidth <= part.clientWidth + 1);
  })).toBe(true);
  if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}

test("review CSV odds, draw distinct results and mix in a GM-only encounter without leaking it to the player", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(110_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  const gm = await tables(page, "gm");
  const name = "Brass lockbox " + randomUUID().slice(0, 6);
  const secret = "Watch secret " + randomUUID().slice(0, 6);
  await gm.button("New table").click();
  await gm.dialog.getByLabel("Table name").fill(name);
  await gm.dialog.getByLabel("Table visibility").selectOption("public");
  await gm.button("Paste or import").click();
  await gm.dialog.getByLabel("File up to 256 KiB").setInputFiles({
    name: "cargo.csv", mimeType: "text/csv",
    buffer: Buffer.from('result,weight\n"Salt, silver",3\nCopper,2\n=Beacon,1\nCopper,2\n'),
  });
  const preview = gm.dialog.getByRole("region", { name: "First draw odds" });
  await expect(gm.dialog.getByText("Loaded cargo.csv")).toBeVisible();
  await expect(preview).toContainText("3 distinct · 8 total weight");
  await expect(preview.getByRole("button", { name: /Copper/ })).toContainText("50%");
  await expect(preview).toContainText("Matching results share one probability.");
  await evidence(page, gm.dialog, info, "tables-csv");
  await gm.button("Add to draft").click();
  await expect(gm.dialog.getByLabel("Result 3", { exact: true })).toHaveValue("=Beacon");
  const downloading = page.waitForEvent("download");
  await gm.button("Export CSV").click();
  const download = await downloading;
  expect(download.suggestedFilename()).toContain("Brass-lockbox");
  expect(await readFile(await download.path(), "utf8")).toContain("\"'=Beacon\",\"1\"");
  await evidence(page, gm.dialog, info, "tables-editor");
  await gm.button("Save table").click();
  await gm.active.selectOption({ label: name + " · loot" });
  const id = await gm.active.inputValue();
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  try {
    const player = await context.newPage();
    const packets: string[] = [];
    player.on("websocket", (socket) => socket.on("framereceived", ({ payload }) => packets.push(payload.toString())));
    const peer = await tables(player, "player");
    await peer.active.selectOption(id);
    await expect(peer.button("New table")).toHaveCount(0);
    await peer.button("Odds").click();
    await expect(peer.dialog).toContainText("37.5%");
    await expect(peer.button("Export CSV")).toHaveCount(0);
    await peer.button("Close table").click();
    await expect(peer.button("Odds")).toBeFocused();
    await peer.button("Unique").click();
    await peer.root.getByLabel("Different results").selectOption("3");
    await peer.button("Draw to chat").click();
    const publicResult = gm.results.filter({ hasText: name });
    await expect(publicResult).toHaveCount(1);
    await expect(peer.results.filter({ hasText: name })).toHaveCount(1);
    const [title, ...lines] = (await publicResult.locator("p").innerText()).split("\n");
    expect(title).toBe(name);
    expect(lines.map((line, i) => line.slice((i + 1 + ". ").length)).sort()).toEqual(["=Beacon", "Copper", "Salt, silver"]);

    await gm.button("New table").click();
    await gm.dialog.getByLabel("Table name").fill(secret);
    await gm.button("Presets").click();
    await gm.dialog.getByRole("button", { name: /On the night watch/ }).click();
    await expect(preview).toContainText("6 distinct · 20 total weight");
    await evidence(page, gm.dialog, info, "tables-presets");
    await gm.button("Add to draft").click();
    await expect(gm.dialog.getByLabel("Category")).toHaveValue("encounter");
    await expect(gm.dialog.getByLabel("Table visibility")).toHaveValue("gm_only");
    await gm.button("Save table").click();
    await gm.active.selectOption({ label: secret + " · encounter" });
    const companion = await gm.active.inputValue();
    await gm.active.selectOption(id);
    await gm.button("Mix").click();
    await gm.root.getByLabel("Second table").selectOption(companion);
    await expect(gm.button("Draw to chat")).toHaveCount(0);
    await gm.button("Draw GM only").click();
    const mixed = gm.results.filter({ hasText: secret });
    await expect(mixed).toHaveCount(1);
    await expect(mixed).toContainText(name);
    await expect(mixed).toBeInViewport({ ratio: .75 });
    expect(await page.getByLabel("Chat messages").evaluate((node) => node.clientHeight)).toBeGreaterThan(120);
    await expect(peer.root).not.toContainText(secret);
    await expect(peer.results.filter({ hasText: secret })).toHaveCount(0);
    const snapshot = await player.request.get(tableApi + "/campaigns/camp_demo/snapshot");
    expect(snapshot.ok()).toBe(true);
    expect((await snapshot.text()) + packets.join("")).not.toContain(secret);
    if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath("tables-mix.png"), animations: "disabled" });
    await gm.root.locator("summary").click();
    const hideDice = page.getByRole("button", { name: "Hide dice", exact: true });
    const showDice = page.getByRole("button", { name: "Show dice", exact: true });
    await hideDice.click();
    await gm.root.locator("summary").click();
    await gm.root.locator("summary").click();
    await expect(showDice).toBeVisible();
    await gm.root.locator("summary").click();
    await showDice.click();
    await expect(gm.root).not.toHaveAttribute("open", "");
    await expect(hideDice).toBeVisible();
  } finally { await context.close(); }
});

test("on a phone, repair die ranges before replacing a draft and undo the import", async ({ page }, info) => {
  test.setTimeout(70_000);
  const gm = await tables(page, "gm");
  await gm.button("New table").click();
  const name = "Field kit " + randomUUID().slice(0, 6);
  await gm.dialog.getByLabel("Table name").fill(name);
  await gm.dialog.getByLabel("Result 1", { exact: true }).fill("Keep my draft");
  await page.setViewportSize({ width: 390, height: 844 });
  await gm.button("Paste or import").click();
  const text = gm.dialog.getByLabel("Paste results");
  await text.fill("d6\n1–2 | Chalk\n4–6 | Wax");
  await expect(gm.dialog.getByRole("alert")).toContainText("Start result 2 at 3.");
  await expect(gm.button("Replace results")).toBeDisabled();
  await text.fill("d6\n1–2 | Chalk\n3–5 | Wax\n6 | A lantern");
  await expect(gm.dialog).toContainText("3 distinct · 6 total weight");
  await evidence(page, gm.dialog, info, "tables-phone-import");
  await gm.button("Replace results").click();
  await expect(gm.dialog.getByLabel("Weight 2")).toHaveValue("3");
  await gm.button("Undo import").click();
  await expect(gm.dialog.getByLabel("Result 1", { exact: true })).toHaveValue("Keep my draft");
  await gm.button("Paste or import").click();
  await gm.button("Replace results").click();
  await expect(gm.dialog.getByLabel("Table name")).toHaveValue(name);
  await evidence(page, gm.dialog, info, "tables-phone-editor");
  await gm.button("Save table").click();
  await gm.active.selectOption({ label: name + " · loot" });
  await gm.button("Odds").click();
  await expect(gm.dialog).toContainText("Roll 3–5 · Weight 3");
  await evidence(page, gm.dialog, info, "tables-phone-odds");
  await gm.button("Close table").click();
  await expectReadablePrimaryHover(gm.button("Draw GM only"));
  await gm.button("Draw GM only").click();
  await expect(gm.results.filter({ hasText: name })).toBeInViewport({ ratio: .5 });
  if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath("tables-phone-draw.png"), animations: "disabled" });
});
