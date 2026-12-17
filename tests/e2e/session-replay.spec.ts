import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableApi, tableSeat } from "./table-seats.js";

const journals = tableApi + "/campaigns/camp_demo/journal";
const mutation = () => ({ "idempotency-key": "replay:" + randomUUID() });

test("a GM reviews public highlights and a phone player replays the saved journal offline", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(150_000);
  const phone = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! },
    viewport: { width: 390, height: 844 }, timezoneId: "America/Los_Angeles", reducedMotion: "reduce" });
  const player = await phone.newPage();
  const capture = async (seat: Page, name: string) => {
    if (process.env.OTTE_E2E_EVIDENCE === "true") await seat.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
  };
  const id = randomUUID().slice(0, 6);
  const title = "The bell beneath the lake · " + id;
  const first = "The ferry reaches the drowned chapel. " + id;
  const last = "I pull the bronze rope. " + id;
  const caption = "The chapel bell rings over the valley.";
  const whisper = "I hid the key · " + id;
  const secret = "Invisible guardian · " + id;
  const privateTitle = "A submerged trap · " + id;
  const messages: string[] = [];
  const entries: { id: string; updatedAt: string }[] = [];
  const post = async (seat: Page, path: string, data: object) => {
    const response = await seat.request.post(tableApi + path, { headers: mutation(), data: { campaignId: "camp_demo", ...data } });
    expect(response.ok(), await response.text()).toBe(true);
    if (path === "/chat/messages") messages.push((await response.json()).id);
  };
  try {
    await page.setViewportSize({ width: 1366, height: 850 });
    await tableSeat(page, "gm");
    await tableSeat(player, "player");
    await post(player, "/chat/messages", { visibility: "public", body: first });
    await post(player, "/chat/messages", { visibility: "whisper", recipientUserIds: ["usr_demo_gm"], body: whisper });
    await post(page, "/dice/roll", { visibility: "gm_only", formula: "1d20+811", label: secret });
    await post(player, "/dice/roll", { visibility: "public", formula: "1d20+573" });
    await post(player, "/chat/messages", { visibility: "public", body: last });
    await page.reload();
    await selectInspectorPanel(page, "Journal");
    const launch = page.getByRole("button", { name: "Generate campaign activity recap" });
    await page.getByLabel("Recap scope", { exact: true }).selectOption("");
    await launch.click();
    const editor = page.getByRole("dialog", { name: "Session highlights" });
    const button = (name: string) => editor.getByRole("button", { name, exact: true });
    const timeline = editor.getByRole("region", { name: "Timeline" });
    const row = (text: string) => timeline.getByRole("listitem").filter({ hasText: text });
    const end = async () => {
      const slider = editor.getByRole("slider", { name: "Replay position" });
      if (await slider.isEnabled()) await slider.press("End");
    };
    await expect(button("For the table")).toHaveAttribute("aria-pressed", "true");
    await end();
    await expect(editor).not.toContainText(secret);
    await expect(editor).not.toContainText(whisper);
    await button("GM only").click();
    await end();
    await expect(editor).toContainText(secret);
    await expect(editor).not.toContainText(whisper);
    await editor.getByLabel("Recap title").fill(privateTitle);
    await button("For the table").click();
    await expect(editor.getByLabel("Recap title")).not.toHaveValue(privateTitle);
    await editor.getByLabel("Recap title").fill(title);
    await editor.getByLabel("Opening note").fill("We found the last crossing before dusk.");
    await button("Clear").click();
    await end();
    // All three recent rows can straddle a page boundary in a long-running fixture.
    for (const name of [last, "1d20+573", first]) {
      if (!(await row(name).count())) await button("Previous highlights page").click();
      await row(name).getByRole("checkbox").check();
    }
    await row(first).getByRole("checkbox").uncheck();
    await row(first).getByRole("checkbox").check();
    await end();
    await row(last).getByRole("button").click();
    await editor.getByLabel("Moment text").fill(caption);
    await editor.getByText("View original message").click();
    await expect(editor.getByText(last, { exact: true })).toBeVisible();
    await capture(page, "replay-editor");
    await button("Preview recap").click();
    await expect(editor).toContainText(caption);
    await expect(editor).not.toContainText(last);
    await expect(editor).not.toContainText(secret);
    await capture(page, "replay-preview");

    const keys: string[] = [];
    await page.route("**/api/v1/campaigns/camp_demo/journal", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      const response = await route.fetch();
      const record = await response.json();
      entries.push(record);
      keys.push(route.request().headers()["idempotency-key"]!);
      if (keys.length === 1) return route.abort("failed");
      return route.fulfill({ response });
    });
    await button("Save public recap").click();
    await expect(editor.getByRole("alert")).toBeVisible();
    await button("Save public recap").click();
    await expect(editor).not.toBeVisible();
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(entries[0]!.id).toBe(entries[1]!.id);
    expect(JSON.stringify(entries[0])).not.toMatch(/Invisible guardian|hid the key|submerged trap|1d20\+811/);

    await launch.click();
    await button("GM only").click();
    await editor.getByLabel("Recap title").fill(privateTitle);
    if (await button("Clear").isEnabled()) await button("Clear").click();
    await button("Add moment").click();
    await editor.getByLabel("Moment text").fill(secret);
    await button("Preview recap").click();
    await button("Save GM recap").click();
    await expect(editor).not.toBeVisible();
    expect(entries.at(-1)).toMatchObject({ visibility: "gm_only", title: privateTitle });

    const response = await player.request.get(journals);
    expect(response.ok()).toBe(true);
    const visible = await response.text();
    expect(visible).toContain(caption);
    for (const hidden of [whisper, secret, privateTitle, last]) expect(visible).not.toContain(hidden);
    await player.goto("/#/c/camp_demo/live/journal/" + entries[0]!.id);
    await player.reload();
    const saved = player.getByRole("article", { name: "Journal entry " + title });
    await saved.getByRole("button", { name: "Replay highlights" }).click();
    const replay = player.getByRole("dialog", { name: "Session replay" });
    const slider = replay.getByRole("slider", { name: "Replay position" });
    await expect(slider).toHaveValue("1");
    await slider.press("End");
    await expect(slider).toHaveValue("3");
    await expect(replay.getByRole("region", { name: "Current moment" })).toContainText(caption);
    await replay.getByRole("button", { name: "Previous moment" }).click();
    await expect(slider).toHaveValue("2");
    await replay.getByRole("button", { name: "Play replay" }).click();
    await replay.getByRole("button", { name: "Pause replay" }).click();
    await capture(player, "phone-replay");
    expect(await replay.evaluate((root) => [root, ...root.querySelectorAll(".replay-scroll, .replay-stage, .replay-timeline")]
      .every((element) => element.scrollWidth <= element.clientWidth + 1))).toBe(true);
    await phone.setOffline(true);
    const [download] = await Promise.all([
      player.waitForEvent("download"),
      replay.getByRole("button", { name: "Download HTML" }).click(),
    ]);
    const output = await readFile(await download.path(), "utf8");
    expect(output).toContain(caption);
    expect(output).toContain('href="#moment-2"');
    for (const hidden of [whisper, secret, privateTitle, last, "<script"]) expect(output).not.toContain(hidden);
  } finally {
    await phone.close();
    for (const entry of new Map(entries.map((item) => [item.id, item])).values()) {
      await page.request.delete(tableApi + "/journal/" + entry.id + "?expectedUpdatedAt=" + encodeURIComponent(entry.updatedAt), { headers: mutation() });
    }
    for (const message of messages) await page.request.delete(tableApi + "/chat/messages/" + message, { headers: mutation() });
  }
});
