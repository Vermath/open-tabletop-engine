import { randomUUID } from "node:crypto";
import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import type { Token } from "../../packages/core/src/types.js";
import { openTable, placeSceneToken, test } from "./active-scene-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { retireTokenImage, tokenSettings, uploadTokenImage } from "./token-settings.js";
import { tableApi, watchForSentText } from "./table-seats.js";

const gm = { "x-user-id": "usr_demo_gm" };
async function stored(request: APIRequestContext, source: Token, player = false): Promise<Token> {
  const res = await request.get(tableApi + "/scenes/" + source.sceneId + "/tokens", { headers: player ? { "x-user-id": "usr_demo_player" } : gm });
  expect(res.ok()).toBe(true);
  const token = (await res.json() as Token[]).find(piece => piece.id === source.id);
  expect(token).toBeDefined();
  return token!;
}

async function editElsewhere(request: APIRequestContext, source: Token, fields: Partial<Token>) {
  const changed = await request.patch(tableApi + "/tokens/" + source.id, {
    headers: { ...gm, "idempotency-key": randomUUID() },
    data: { ...fields, expectedUpdatedAt: (await stored(request, source)).updatedAt },
  });
  expect(changed.ok(), await changed.text()).toBe(true);
}

function inspect(page: Page, board: Locator, source: Token) {
  return tokenSettings(page, board.locator('[data-token-id="' + source.id + '"]'));
}

test("shared token notes stay local through a reload until the author reviews and submits", async ({ page, request, activeTestScene }, info) => {
  test.setTimeout(90_000);
  const marker = "draft-" + randomUUID();
  const sent = watchForSentText(page, marker);
  const token = await placeSceneToken(request, activeTestScene.id, { name: "Archivist" });
  const board = await openTable(page, activeTestScene.name);
  const settings = await inspect(page, board, token);
  const editor = settings.getByRole("region", { name: "Notes on this token" });
  const note = editor.getByRole("textbox", { name: "Token notes" });
  const save = editor.getByRole("button", { name: "Save token notes" });
  await expect(editor).toContainText("Table members who can see this token");
  await expect(editor).toContainText("Notes stay off the projector");
  const longDraft = marker + "x".repeat(2000);
  await note.fill(longDraft);
  await expect(note).toHaveValue(longDraft);
  await expect(save).toBeDisabled();
  await expect(editor).toContainText("2,000 characters");
  await note.fill(marker);
  await note.blur();
  await expect(editor).toContainText("Draft saved on this device");
  await page.reload();
  await expect(board).toBeVisible();
  await inspect(page, board, token);
  await expect(note).toHaveValue(marker);
  await expect(editor).toContainText("Draft restored");
  expect((await stored(request, token, true)).notes).toBeFalsy();
  expect(sent).toEqual([]);

  const incoming = "Check the other door";
  await editElsewhere(request, token, { notes: incoming });
  await expect(editor).toContainText(incoming);
  await expect(note).toHaveValue(marker);
  await expect(save).toHaveCount(0);
  if (process.env.OTTE_E2E_EVIDENCE) await editor.screenshot({ path: info.outputPath("compare-notes.png") });
  await editor.getByRole("button", { name: "Keep my draft" }).click();
  expect(sent).toEqual([]);
  await save.click();
  await expect(save).toHaveCount(0);
  expect((await stored(request, token, true)).notes).toBe(marker);
  expect(sent).toEqual(["PATCH"]);
  await note.fill("");
  await editor.getByRole("button", { name: "Clear token notes" }).click();
  await expect(editor.getByRole("button", { name: "Discard draft" })).toHaveCount(0);
  expect((await stored(request, token, true)).notes).toBe("");
});

test("a note too large for device storage stays private through player preview and reopening the inspector", async ({ page, request, activeTestScene }) => {
  test.setTimeout(75_000);
  const marker = "unsaved-" + randomUUID();
  const sent = watchForSentText(page, marker);
  const token = await placeSceneToken(request, activeTestScene.id, { name: "Scribe" });
  const board = await openTable(page, activeTestScene.name);
  const settings = await inspect(page, board, token);
  const editor = settings.getByRole("region", { name: "Notes on this token" });
  const note = editor.getByRole("textbox", { name: "Token notes" });
  const draft = marker + "x".repeat(20_000);
  await note.fill(draft);
  await expect(editor).toContainText("Could not update the draft");
  await page.getByLabel("Advanced tools", { exact: true }).click();
  await page.getByRole("button", { name: "Preview player view", exact: true }).click();
  const preview = page.getByRole("dialog", { name: "Player view", exact: true });
  await expect(preview).toBeVisible();
  await expect(preview).not.toContainText(marker);
  await preview.getByRole("button", { name: "Exit player view" }).click();
  await expect(note).toHaveValue(draft);
  await selectInspectorPanel(page, "Chat");
  await inspect(page, board, token);
  await expect(note).toHaveValue(draft);
  await editor.getByRole("button", { name: "Discard draft" }).click();
  await selectInspectorPanel(page, "Chat");
  await inspect(page, board, token);
  await expect(note).toHaveValue("");
  expect(sent).toEqual([]);
  expect((await stored(request, token, true)).notes).toBeFalsy();
});

test("a move keeps a local rename, competing fields need review and blank dimensions never write", async ({ page, request, activeTestScene }) => {
  test.setTimeout(75_000);
  const token = await placeSceneToken(request, activeTestScene.id, { name: "Wayfinder" });
  const board = await openTable(page, activeTestScene.name);
  const settings = await inspect(page, board, token);
  const writes: object[] = [];
  page.on("request", req => {
    if (req.method() === "PATCH" && req.url().endsWith("/tokens/" + token.id)) writes.push(req.postDataJSON());
  });
  const name = settings.getByRole("textbox", { name: "Token inspector name" });
  const x = settings.getByRole("spinbutton", { name: "Token x" });
  const width = settings.getByRole("spinbutton", { name: "Token width" });
  await name.fill("Sentry");
  await editElsewhere(request, token, { x: 400 });
  await expect(x).toHaveValue("400");
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("Sentry");
  await name.blur();
  await expect.poll(async () => (await stored(request, token)).name).toBe("Sentry");
  await expect(name).toBeEditable();
  await name.fill("Guard");
  await editElsewhere(request, token, { name: "Lookout" });
  await expect(settings).toContainText("Current value is Lookout");
  await name.blur();
  await expect(name).toHaveValue("Guard");
  await settings.getByRole("button", { name: "Use current" }).click();
  await expect(name).toHaveValue("Lookout");
  await width.fill("");
  await width.blur();
  await expect(settings).toContainText("Enter a number.");
  await settings.getByRole("button", { name: "Use current" }).click();
  await expect(width).toHaveValue("50");
  await x.focus();
  await x.blur();
  expect(writes).toEqual([{ name: "Sentry", expectedUpdatedAt: expect.any(String) }]);
  expect(await stored(request, token)).toMatchObject({ name: "Lookout", width: 50, x: 400 });
});

test("clearing linked art and an actor survives a fresh table read", async ({ page, request, activeTestScene }) => {
  test.setTimeout(90_000);
  const art = await uploadTokenImage(page, request, "Signal", true);
  const token = await placeSceneToken(request, activeTestScene.id, { name: "Signal", imageAssetId: art.id });
  const board = await openTable(page, activeTestScene.name);
  const settings = await inspect(page, board, token);
  const image = settings.getByRole("combobox", { name: "Token image asset" });
  const actor = settings.getByRole("combobox", { name: "Token inspector actor" });
  await expect(image).toHaveValue(art.id);
  await image.selectOption({ label: "Default marker" });
  await expect(image).toHaveValue("");
  expect((await stored(request, token)).imageAssetId).toBeUndefined();
  await retireTokenImage(request, art);
  await actor.selectOption("act_valen");
  await expect.poll(async () => (await stored(request, token)).actorId).toBe("act_valen");
  await expect(settings.locator("select[aria-label='Token inspector actor']")).toHaveValue("act_valen");
  if (!await settings.evaluate(node => (node as HTMLDetailsElement).open)) await settings.locator(":scope > summary").click();
  await actor.selectOption({ label: "Unlinked" });
  await expect(actor).toHaveValue("");
  const fresh = await stored(request, token);
  expect(fresh.actorId).toBeUndefined();
  expect(fresh.imageAssetId).toBeUndefined();
});
