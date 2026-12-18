import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { ChatMessage } from "../../packages/core/src/types.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { capture } from "./map-drawing.js";
import { tableApi, tableRoute, tableSeat } from "./table-seats.js";

const campaign = tableApi + "/campaigns/camp_demo";
const chat = tableApi + "/chat/messages";
const chatRoute = tableRoute(chat);
const mutation = () => ({ "idempotency-key": randomUUID() });

test("a phone player approves a current character name for exactly one private message through reconnect", async ({ page, browser, baseURL }, info) => {
  test.setTimeout(120_000);
  const phone = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! },
    viewport: { width: 390, height: 844 }, reducedMotion: "reduce", hasTouch: true });
  const peer = await phone.newPage();
  const nonce = randomUUID().slice(0, 6);
  const alias = "Keeper " + nonce;
  const changed = "Gatewarden " + nonce;
  const text = "The lantern is ready " + nonce;
  const composer = peer.getByRole("textbox", { name: "Chat message", exact: true });
  const preview = peer.locator(".chat-speaker-preview");
  const sent: ChatMessage[] = [];
  let actorUrl = "";
  const post = async (action: () => Promise<unknown>) => {
    const response = peer.waitForResponse((result) => chatRoute(result.url()) && result.request().method() === "POST");
    await action();
    const reply = await response;
    expect(reply.ok(), await reply.text()).toBe(true);
    const result = await reply.json() as ChatMessage;
    sent.push(result);
    return result;
  };
  try {
    await page.setViewportSize({ width: 1366, height: 850 });
    await tableSeat(page, "gm");
    const current = await (await page.request.get(campaign)).json();
    const add = await page.request.post(campaign + "/actors", { headers: mutation(), data: {
      name: alias, type: "npc", ownerUserId: "usr_demo_player", systemId: "dnd-5e-srd", expectedUpdatedAt: current.updatedAt,
      data: { ruleset: "SRD 5.2.1", hp: { current: 8, max: 8 }, conditions: [],
        attributes: { strength: 10, dexterity: 12, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 } },
    } });
    expect(add.ok(), await add.text()).toBe(true);
    const actor = await add.json();
    actorUrl = tableApi + "/actors/" + actor.id;
    await tableSeat(peer, "player");
    await peer.getByRole("button", { name: "Chat · full screen" }).click();
    await selectInspectorPanel(page, "Chat");
    const choose = async (label: string) => {
      await peer.getByRole("button", { name: "Speak as a character" }).tap();
      const picker = peer.getByRole("combobox", { name: "Speak as" });
      await expect(picker).toBeFocused();
      await picker.selectOption({ label });
      await expect(composer).toBeFocused();
      await expect(preview).toContainText(label);
    };
    await expect(preview).toHaveCount(0);
    await choose(alias);
    await composer.fill('/w "Demo GM" ' + text);
    await expect(preview).toContainText("Whisper to Demo GM");
    const rename = await page.request.patch(actorUrl, { headers: mutation(), data: { expectedUpdatedAt: actor.updatedAt, name: changed } });
    expect(rename.ok(), await rename.text()).toBe(true);
    await expect(preview).toContainText("Character changed", { timeout: 15_000 });
    await expect(preview).not.toContainText(alias);
    await expect(peer.getByRole("button", { name: "Send chat command" })).toBeDisabled();
    await choose(changed);
    await expect(preview).toContainText("Moderators can read");
    await expect(composer).toHaveValue('/w "Demo GM" ' + text);
    expect(await preview.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await capture(peer, info, "speaker-preview-phone");
    await phone.setOffline(true);
    await expect(peer.getByRole("button", { name: "Outbox · Offline" })).toBeVisible();
    await composer.press("Enter");
    await peer.getByRole("button", { name: "Outbox · 1 queued" }).tap();
    await expect(peer.getByRole("dialog", { name: "Table outbox" })).toContainText("Message as character · Whisper");
    await peer.getByRole("button", { name: "Close outbox" }).tap();
    const result = await post(() => phone.setOffline(false));
    expect(result).toMatchObject({ body: text, userId: "usr_demo_player", speakerName: changed, visibility: "whisper", recipientUserIds: ["usr_demo_gm"] });
    expect(result).not.toHaveProperty("speakAs");
    expect(JSON.stringify(result)).not.toContain(actor.id);
    const received = page.locator(".chat-rail-stream article").filter({ hasText: text });
    await expect(received).toHaveCount(1);
    await expect(received.locator(".chat-author")).toContainText("Demo Player");
    await expect(received.locator(".chat-author")).toContainText(changed);
    await capture(page, info, "speaker-private-byline");
    await expect(preview).toHaveCount(0);
    await composer.fill("Next morning " + nonce);
    const next = await post(() => composer.press("Enter"));
    expect(next).not.toHaveProperty("speakerName");
    expect(next.visibility).toBe("public");
    await page.getByRole("button", { name: "Chat log", exact: true }).click();
    await page.getByRole("searchbox", { name: "Search loaded messages by sender or text" }).fill(changed);
    const history = page.getByRole("list", { name: "Matching messages, newest first" });
    await expect(history).toContainText(text);
    await expect(history).toContainText("Demo Player");
    await expect(history).toContainText(changed);
    await expect(history).not.toContainText(next.body);
  } finally {
    await phone.close();
    for (const row of sent) await page.request.delete(chat + "/" + row.id, { headers: mutation(), params: { expectedUpdatedAt: row.updatedAt } });
    if (actorUrl) {
      const latest = await (await page.request.get(actorUrl)).json();
      await page.request.delete(actorUrl, { headers: mutation(), params: { expectedUpdatedAt: latest.updatedAt } });
    }
  }
});
