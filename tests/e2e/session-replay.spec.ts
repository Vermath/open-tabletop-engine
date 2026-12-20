import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { temporaryChat } from "./chat-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { routeOnce } from "./route-once.js";
import { expectCurrentCampaign, tableApi, tableRoute, tableSeat } from "./table-seats.js";

const journals = tableApi + "/campaigns/camp_demo/journal";
const mutation = () => ({ "idempotency-key": "replay:" + randomUUID() });

test("keeping highlights and publishing a recap protect the hidden draft after a second tab clears it", async ({ page, context }) => {
  test.slow();
  await page.setViewportSize({ width: 1366, height: 850 });
  await tableSeat(page, "gm");
  await selectInspectorPanel(page, "Journal");
  await page.getByLabel("Recap scope", { exact: true }).selectOption("");
  await page.getByRole("button", { name: "Generate campaign activity recap" }).click();
  const editor = page.getByRole("dialog", { name: "Session highlights" });
  const title = editor.getByLabel("Recap title");
  const button = (name: string) => editor.getByRole("button", { name, exact: true });
  await title.fill("The crossing");
  await button("GM only").click();
  await title.fill("Secret crossing");
  await editor.getByLabel("Opening note").fill("A hidden way through the marsh");
  await button("For the table").click();
  await editor.press("Escape");
  await expect(button("Keep drafts and close")).toBeVisible();
  const other = await context.newPage();
  await other.goto("/");
  const removed = await other.evaluate(() => {
    const key = Object.keys(localStorage).find(value => value.startsWith("otte:draft:session-recap:") && value.endsWith(":gm_only"));
    if (!key) return false;
    localStorage.removeItem(key);
    return true;
  });
  expect(removed).toBe(true);
  await other.close();
  await button("Keep drafts and close").click();
  await expect(editor.getByRole("alert")).toContainText("A saved draft changed");
  await expect(title).toHaveValue("The crossing");
  await expect(button("Keep drafts and close")).toHaveCount(0);
  await button("Keep editing").click();
  await button("GM only").click();
  await expect(title).toHaveValue("Secret crossing");
  await button("For the table").click();
  if (await button("Clear").isEnabled()) await button("Clear").click();
  await button("Add moment").click();
  await editor.getByLabel("Moment text").fill("We reached the shore.");
  await button("Preview recap").click();
  const journalRoute = tableRoute(journals);
  const saved = page.waitForResponse((response) => journalRoute(response.url()) && response.request().method() === "POST");
  await button("Save public recap").click();
  const response = await saved;
  expect(response.ok(), await response.text()).toBe(true);
  const entry = await response.json() as { id: string; updatedAt: string };
  try {
    expect(response.request().postDataJSON()).toMatchObject({ title: "The crossing", visibility: "public" });
    expect(response.request().postData()).not.toMatch(/Secret crossing|hidden way/);
    await expect(editor.getByRole("alert")).toContainText("Public recap saved");
    await expect(editor).not.toContainText("A hidden way through the marsh");
    await expect(title).not.toHaveValue("Secret crossing");
    await button("Review GM draft").click();
    await expect(title).toHaveValue("Secret crossing");
    await expect(editor.getByLabel("Opening note")).toHaveValue("A hidden way through the marsh");
    await editor.press("Escape");
    await expect(button("Keep drafts and close")).toHaveCount(0);
    await button("Discard").click();
  } finally {
    await page.request.delete(tableApi + "/journal/" + entry.id + "?expectedUpdatedAt=" + encodeURIComponent(entry.updatedAt), { headers: mutation() });
  }
});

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
  const campaignName = "Chapel crossing " + id;
  const campaign = await temporaryChat(page, campaignName);
  const campaignJournals = campaign.url + "/journal";
  const entries: { id: string }[] = [];
  const post = async (seat: Page, path: string, data: object) => {
    const response = await seat.request.post(tableApi + path, { headers: mutation(), data: { campaignId: campaign.id, ...data } });
    expect(response.ok(), await response.text()).toBe(true);
  };
  try {
    await page.setViewportSize({ width: 1366, height: 850 });
    await campaign.invitePlayer(player);
    // Page one ends at moment 40. The GM's last row is private, while
    // the public view ends that page with the player's roll instead.
    for (let i = 1; i <= 38; i++) await campaign.post("Crossing marker " + i);
    await post(player, "/chat/messages", { visibility: "public", body: first });
    await post(player, "/chat/messages", { visibility: "whisper", recipientUserIds: ["usr_demo_gm"], body: whisper });
    await post(page, "/dice/roll", { visibility: "gm_only", formula: "1d20+811", label: secret });
    await post(player, "/dice/roll", { visibility: "public", formula: "1d20+573" });
    await post(player, "/chat/messages", { visibility: "public", body: last });
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, campaignName);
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
    const previous = button("Previous highlights page");
    await expect(button("For the table")).toHaveAttribute("aria-pressed", "true");
    await end();
    await expect(row(last)).toBeVisible();
    await expect(editor).not.toContainText(secret);
    await expect(editor).not.toContainText(whisper);
    await previous.click();
    await expect(row(first)).toBeVisible();
    await expect(row("1d20+573")).toBeVisible();
    await expect(editor).not.toContainText(secret);
    await expect(editor).not.toContainText(whisper);
    await button("GM only").click();
    await end();
    await expect(row(last)).toBeVisible();
    await expect(row("1d20+573")).toBeVisible();
    await expect(editor).not.toContainText(whisper);
    await previous.click();
    await expect(row(secret)).toBeVisible();
    await expect(editor).not.toContainText(whisper);
    await editor.getByLabel("Recap title").fill(privateTitle);
    await button("For the table").click();
    await expect(editor.getByLabel("Recap title")).not.toHaveValue(privateTitle);
    await editor.getByLabel("Recap title").fill(title);
    await editor.getByLabel("Opening note").fill("We found the last crossing before dusk.");
    await button("Clear").click();
    await end();
    await row(last).getByRole("checkbox").check();
    await previous.click();
    await row("1d20+573").getByRole("checkbox").check();
    await row(first).getByRole("checkbox").check();
    await row(first).getByRole("checkbox").uncheck();
    await row(first).getByRole("checkbox").check();
    await end();
    await row(last).getByRole("button").click();
    await editor.getByLabel("Moment text").fill(caption);
    await expect(editor).toContainText("Draft saved on this device");
    await editor.press("Escape");
    await button("Keep drafts and close").click();
    await launch.click();
    await expect(editor.getByLabel("Recap title")).toHaveValue(title);
    await expect(editor).toContainText("Draft restored from this device");
    await expect(editor).not.toContainText(privateTitle);
    await end();
    await row(caption).getByRole("button").click();
    await editor.getByText("View original message").click();
    await expect(editor.getByText(last, { exact: true })).toBeVisible();
    await capture(page, "replay-editor");
    await button("Preview recap").click();
    await expect(editor).toContainText(caption);
    await expect(editor).not.toContainText(last);
    await expect(editor).not.toContainText(secret);
    await capture(page, "replay-preview");

    const keys: string[] = [];
    await page.route(tableRoute(campaignJournals), async (route) => {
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
    await expect(editor.getByLabel("Recap title")).toHaveValue(privateTitle);
    await editor.getByLabel("Recap title").fill(privateTitle);
    if (await button("Clear").isEnabled()) await button("Clear").click();
    await button("Add moment").click();
    await editor.getByLabel("Moment text").fill(secret);
    await button("Preview recap").click();
    await button("Save GM recap").click();
    await expect(editor).not.toBeVisible();
    expect(entries.at(-1)).toMatchObject({ visibility: "gm_only", title: privateTitle });

    const response = await player.request.get(campaignJournals);
    await expect(response).toBeOK();
    const visible = await response.text();
    expect(visible).toContain(caption);
    for (const hidden of [whisper, secret, privateTitle, last]) expect(visible).not.toContain(hidden);
    await player.goto(campaign.live + "/journal/" + entries[0]!.id);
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
    await campaign.remove();
  }
});

test("the Session Desk loads older evidence for one completed session and flags changed sources", async ({ page }, info) => {
  test.setTimeout(120_000);
  await tableSeat(page, "gm");
  async function post(path: string, data: object) {
    const response = await page.request.post(tableApi + path, { headers: mutation(), data });
    expect(response.ok(), await response.text()).toBe(true);
    return await response.json() as { id: string; updatedAt: string };
  }
  const name = "The sunken garden " + randomUUID().slice(0, 6);
  const campaign = await post("/campaigns", { name });
  const path = "/campaigns/" + campaign.id;
  const chat = (body: string) => post("/chat/messages", { campaignId: campaign.id, body, visibility: "public" });
  try {
    await post(path + "/scenes", {
      expectedUpdatedAt: campaign.updatedAt, name: "Glasshouse", active: true, width: 900, height: 700, gridSize: 50,
    });
    const planned = await post(path + "/sessions", { title: "Secret garden", notes: "Secret preparations" });
    await chat("Before the session");
    const started = await post("/campaign-sessions/" + planned.id + "/start", { expectedUpdatedAt: planned.updatedAt });
    const opening = await chat("The vines begin to move.");
    await post("/dice/roll", { campaignId: campaign.id, visibility: "public", formula: "2d6+7" });
    const closing = await chat("A second blossom opens.");
    await post("/campaign-sessions/" + planned.id + "/complete", { expectedUpdatedAt: started.updatedAt });
    await chat("After the session");

    await page.route("**/api/v1" + path + "/snapshot*", (route) => {
      const url = new URL(route.request().url());
      url.searchParams.set("historyLimit", "1");
      return route.continue({ url: url.toString() });
    });
    const revised = "The vines climb the gate.";
    const missed = "The vines seal the gate.";
    let openingVersion = opening.updatedAt;
    let sawEdit = false;
    let droppedEdit = false;
    let reconnected = false;
    await page.routeWebSocket(/\/api\/v1\/realtime\?/, client => {
      const server = client.connectToServer();
      if (droppedEdit) reconnected = true;
      server.onMessage(async payload => {
        const frame = String(payload);
        const edit = frame.includes("chat.message.updated") && frame.includes(opening.id);
        // Cut the connection precisely when the second edit would arrive.
        if (edit && frame.includes(missed) && !droppedEdit) {
          droppedEdit = true;
          await Promise.all([client.close(), server.close()]);
          return;
        }
        client.send(payload);
        if (edit && frame.includes(revised)) sawEdit = true;
      });
    });
    await page.goto("/?replay=bounded#/c/" + campaign.id + "/prep/panel/sessions");
    await expectCurrentCampaign(page, name);
    await expect(page.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    const desk = page.getByRole("region", { name: "Session Desk" });
    await desk.getByRole("button", { name: /Secret garden/ }).first().click();
    await desk.getByRole("button", { name: "Session highlights" }).click();
    const editor = page.getByRole("dialog", { name: "Session highlights" });
    const button = (name: string) => editor.getByRole("button", { name, exact: true });
    await expect(editor).toContainText("Earlier chat or rolls");
    await expect(button("Preview recap")).toBeDisabled();
    // The older page has left the database, but its original text must not
    // overwrite an edit that reaches the live connection before the page.
    await routeOnce(page, tableRoute(tableApi + "/chat/messages?campaignId=" + campaign.id + "&limit=200"), async route => {
      const response = await route.fetch();
      await expect(response).toBeOK();
      expect((await response.json()).items).toContainEqual(expect.objectContaining({ id: opening.id, body: "The vines begin to move." }));
      const edit = await page.request.patch(tableApi + "/chat/messages/" + opening.id, {
        headers: mutation(), data: { body: revised, expectedUpdatedAt: opening.updatedAt },
      });
      await expect(edit).toBeOK();
      openingVersion = (await edit.json()).updatedAt;
      await expect.poll(() => sawEdit).toBe(true);
      await route.fulfill({ response });
    });
    await button("Load earlier history").click();
    await expect(editor).toContainText(revised);
    await expect(editor).not.toContainText("The vines begin to move.");
    await expect(editor).toContainText("2d6+7");
    await expect(editor).toContainText("A second blossom opens.");
    await expect(editor).not.toContainText(/Before the session|After the session|Secret/);
    await button("Clear").click();
    await button("Undo selection").click();
    await expect(editor.getByRole("status")).toContainText("3 selected");
    await button("Preview recap").click();
    const update = await page.request.patch(tableApi + "/chat/messages/" + closing.id, {
      headers: mutation(), data: { body: "A third blossom opens.", expectedUpdatedAt: closing.updatedAt },
    });
    expect(update.ok(), await update.text()).toBe(true);
    await expect(editor.getByRole("alert")).toContainText("Sources changed");
    await expect(button("Save public recap")).toBeDisabled();
    await button("Edit").click();
    await expect(editor).toContainText("A third blossom opens.");
    await button("Select all").click();
    await button("Preview recap").click();
    await expect(editor).toContainText("A third blossom opens.");
    await expect(await page.request.delete(tableApi + "/chat/messages/" + closing.id, {
      headers: mutation(), params: { expectedUpdatedAt: (await update.json()).updatedAt },
    })).toBeOK();
    await expect(editor.getByRole("alert")).toContainText("Sources changed");
    await expect(button("Save public recap")).toBeDisabled();
    await button("Edit").click();
    await expect(editor).not.toContainText(/second blossom|third blossom/);
    await expect(editor).toContainText(revised);
    await expect(editor.getByRole("status")).toContainText("2 selected");

    // The reconnect snapshot cannot vouch for older pages. Drop their
    // evidence and require a fresh read before reviewing those picks again.
    await button("Preview recap").click();
    await expect(button("Save public recap")).toBeEnabled();
    const resync = page.waitForResponse(response => reconnected && response.request().method() === "GET"
      && new URL(response.url()).pathname === "/api/v1" + path + "/snapshot");
    await expect(await page.request.patch(tableApi + "/chat/messages/" + opening.id, {
      headers: mutation(), data: { body: missed, expectedUpdatedAt: openingVersion },
    })).toBeOK();
    const snapshot = await resync;
    expect(snapshot.ok()).toBe(true);
    expect((await snapshot.json()).chat).toEqual([expect.objectContaining({ body: "After the session" })]);
    await expect(page.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    await expect(editor.getByRole("alert")).toContainText("Sources changed");
    await expect(button("Save public recap")).toBeDisabled();
    await button("Edit").click();
    await expect(button("Load earlier history")).toBeVisible();
    await expect(editor).not.toContainText(revised);
    await expect(editor).not.toContainText(missed);
    await button("Load earlier history").click();
    await expect(editor).toContainText(missed);
    await expect(editor).not.toContainText(revised);
    await expect(editor).not.toContainText(/second blossom|third blossom/);
    await expect(editor).toContainText("2d6+7");
    await page.setViewportSize({ width: 390, height: 844 });
    if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath("phone-editor.png"), animations: "disabled" });
    expect(await editor.evaluate((root) => [root, ...root.querySelectorAll(".replay-scroll, .replay-stage, .replay-timeline")]
      .every((element) => element.scrollWidth <= element.clientWidth + 1))).toBe(true);
    await editor.press("Escape");
    await button("Discard").click();
    await expect(editor).not.toBeVisible();
  } finally {
    const latest = await page.request.get(tableApi + path);
    if (latest.ok()) {
      const { updatedAt } = await latest.json();
      await page.request.delete(tableApi + path + "?expectedUpdatedAt=" + encodeURIComponent(updatedAt), { headers: mutation() });
    }
  }
});
