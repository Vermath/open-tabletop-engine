import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import type { ChatMessage, DiceMacro } from "../../packages/core/src/types.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { capture } from "./map-drawing.js";
import { tableApi, tableSeat } from "./table-seats.js";

const mutation = () => ({ "idempotency-key": randomUUID() });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Dice macros" });
const button = (page: Page, name: string) => dialog(page).getByRole("button", { name, exact: true });

test("a public chat invitation opens a review on a phone and expires when the GM makes the macro private", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(120_000);
  const phone = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! }, reducedMotion: "reduce",
    viewport: { width: 390, height: 844 }, hasTouch: true });
  const player = await phone.newPage();
  const id = randomUUID().slice(0, 6);
  const name = "Stand watch " + id;
  const prompt = "Who takes first watch? " + id;
  const secret = "Hidden outcome " + id;
  const chat = tableApi + "/chat/messages";
  const macros = tableApi + "/dice-macros/";
  let macro: DiceMacro | undefined;
  let invitation: ChatMessage | undefined;
  try {
    await page.setViewportSize({ width: 1366, height: 850 });
    await tableSeat(page, "gm");
    const saved = await page.request.post(tableApi + "/campaigns/camp_demo/dice-macros", {
      headers: mutation(), data: { name, formula: "1d8+7", visibility: "public" },
    });
    expect(saved.ok(), await saved.text()).toBe(true);
    macro = await saved.json() as DiceMacro;
    await tableSeat(player, "player");
    await player.getByRole("button", { name: "Chat · full screen" }).click();
    await selectInspectorPanel(page, "Chat");
    let posts = 0, rolls = 0;
    for (const seat of [page, player]) seat.on("request", (request) => {
      if (request.method() !== "POST") return;
      if (request.url().endsWith("/chat/messages")) posts++;
      if (request.url().endsWith("/dice/roll")) rolls++;
    });

    await page.getByRole("button", { name: "Macros", exact: true }).click();
    await button(page, "Invite table to " + name).click();
    const text = dialog(page).getByRole("textbox", { name: "Public prompt" });
    await text.fill("/gmroll 1d8+7");
    await expect(button(page, "Post invitation")).toBeDisabled();
    await text.fill(prompt);
    await text.press("Enter");
    await expect(button(page, "Post invitation")).toBeEnabled();
    await capture(page, info, "invite-public-preview");
    expect([posts, rolls]).toEqual([0, 0]);
    const posted = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/chat/messages"));
    await button(page, "Post invitation").click();
    const published = await posted;
    expect(published.ok(), await published.text()).toBe(true);
    invitation = await published.json() as ChatMessage;
    const reference = { macroId: macro.id, expectedMacroUpdatedAt: macro.updatedAt };
    expect(invitation).toMatchObject({ body: prompt, visibility: "public", macroInvite: reference });
    expect(JSON.stringify(invitation)).not.toContain(macro.formula);
    expect(JSON.stringify(invitation)).not.toContain(name);
    await expect(dialog(page)).toBeHidden();
    const review = player.locator(".chat-rail-stream").getByRole("button", { name: "Review " + name, exact: true });
    await expect(review).toBeVisible();
    await capture(player, info, "invite-phone");
    await review.click();
    await expect(dialog(player)).toContainText(prompt);
    await expect(dialog(player)).toContainText(macro.formula);
    await button(player, "GM only").click();
    await expect(button(player, "Roll for GM")).toBeEnabled();
    await button(player, "Public").click();
    await expect(button(player, "Roll for everyone")).toBeEnabled();
    expect(await dialog(player).evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    expect([posts, rolls]).toEqual([1, 0]);
    await capture(player, info, "invite-review-phone");
    const rolled = player.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/dice/roll"));
    await button(player, "Roll for everyone").click();
    const response = await rolled;
    expect(response.ok(), await response.text()).toBe(true);
    expect(response.request().postDataJSON()).toMatchObject({
      campaignId: "camp_demo", expectedUserId: "usr_demo_player", formula: macro.formula, visibility: "public",
      macro: { ...reference, inviteMessageId: invitation.id },
    });
    await expect(dialog(player)).toBeHidden();
    const result = page.locator(".chat-message").filter({ has: page.locator(".chat-roll-summary").filter({ hasText: name }) });
    await expect(result.locator(".chat-reply-context")).toContainText(prompt);

    await review.click();
    await expect(button(player, "Roll for everyone")).toBeEnabled();
    const hidden = await page.request.patch(macros + macro.id, { headers: mutation(), data: {
      name: secret, formula: "8d12+9", visibility: "gm_only", expectedUpdatedAt: macro.updatedAt,
    } });
    expect(hidden.ok(), await hidden.text()).toBe(true);
    macro = await hidden.json() as DiceMacro;
    await expect(dialog(player)).toContainText("This invitation is no longer available");
    await expect(dialog(player)).not.toContainText(secret);
    await expect(dialog(player)).not.toContainText(macro.formula);
    await expect(button(player, "Load latest version")).toHaveCount(0);
    await expect(button(player, "Roll for everyone")).toHaveCount(0);
    await button(player, "Close dice macros").click();
    await expect(review).toHaveCount(0);
    await expect(player.locator(".chat-rail-stream")).toContainText("Roll invitation unavailable");
    expect([posts, rolls]).toEqual([1, 1]);
  } finally {
    await phone.close();
    if (invitation) await page.request.delete(chat + "/" + invitation.id, {
      headers: mutation(), params: { expectedUpdatedAt: invitation.updatedAt },
    });
    if (macro) await page.request.delete(macros + macro.id, {
      headers: mutation(), params: { expectedUpdatedAt: macro.updatedAt },
    });
  }
});
