import { expectCurrentCampaign, expectEmberTable, prepareTableSeat, tableRoute, watchForSentText } from "./table-seats.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { randomUUID } from "node:crypto";
import { expect, test, type APIResponse, type Page } from "@playwright/test";

const apiBaseUrl = `http://127.0.0.1:${process.env.OTTE_E2E_API_PORT ?? 4100}`;
const campaignPath = "/api/v1/campaigns/camp_demo";
const gmHeaders = { "x-user-id": "usr_demo_gm" };

interface SavedRecord {
  id: string;
  updatedAt: string;
}

function mutationHeaders() {
  return { ...gmHeaders, "idempotency-key": `e2e-editor:${randomUUID()}` };
}

async function json<T = SavedRecord>(pending: Promise<Pick<APIResponse, "ok" | "text">>): Promise<T> {
  const response = await pending;
  const body = await response.text();
  expect(response.ok(), body).toBe(true);
  return JSON.parse(body) as T;
}

async function prepareDemoGm(page: Page) {
  // These tests create their records with the API before the first navigation.
  test.slow();
  await prepareTableSeat(page, "gm");
}

async function deleteRecord(page: Page, path: string) {
  const current = await json(page.request.get(`${apiBaseUrl}${path}`, { headers: gmHeaders }));
  await json(page.request.delete(`${apiBaseUrl}${path}?expectedUpdatedAt=${encodeURIComponent(current.updatedAt)}`, {
    headers: mutationHeaders(),
  }));
}

const editors = [
  { kind: "session", panel: "Sessions", region: "Session Desk", collection: "sessions", resource: "campaign-sessions", titleKey: "title", titleLabel: "Session title", contentKey: "notes", contentLabel: "Session notes", save: "Save" },
  { kind: "world", panel: "Worlds", region: "World Atlas", collection: "worlds", resource: "worlds", titleKey: "name", titleLabel: "World name", contentKey: "description", contentLabel: "World description", save: "Save world" },
  { kind: "handout", panel: "Handouts", region: "Handout Library", collection: "handouts", resource: "handouts", titleKey: "title", titleLabel: "Handout title", contentKey: "body", contentLabel: "Handout body", save: "Save handout" },
] as const;

for (const editor of editors) {
  test(`${editor.kind} editor preserves a dirty title when another writer changes saved content`, async ({ page }) => {
    const title = `Concurrent ${editor.kind} ${randomUUID().slice(0, 8)}`;
    const originalContent = `Original ${editor.kind} content.`;
    const remoteContent = `Another GM saved new ${editor.kind} content.`;
    await prepareDemoGm(page);
    const campaign = await json(page.request.get(`${apiBaseUrl}${campaignPath}`, { headers: gmHeaders }));
    const created = await json(page.request.post(`${apiBaseUrl}${campaignPath}/${editor.collection}`, {
      headers: mutationHeaders(),
      data: {
        ...(editor.kind === "session" ? {} : { expectedUpdatedAt: campaign.updatedAt }),
        [editor.titleKey]: title,
        [editor.contentKey]: originalContent,
        ...(editor.kind === "handout" ? { visibility: "public", visibleToUserIds: [], visibleToActorIds: [], assetIds: [], tags: [] } : {}),
      },
    }));
    const recordPath = `/api/v1/${editor.resource}/${created.id}`;

    try {
      await page.goto("/");
      await expectEmberTable(page);
      await page.getByRole("button", { name: "Prep", exact: true }).click();
      await selectInspectorPanel(page, editor.panel);
      const panel = page.getByRole("region", { name: editor.region, exact: true });
      if (editor.kind === "world") {
        await panel.getByRole("group", { name: "Filter prep scenes by world" }).getByRole("button", { name: new RegExp(`^${title} `) }).click();
      } else {
        await panel.getByRole("listitem").filter({ hasText: title }).getByRole("button").first().click();
      }
      const form = panel.getByRole("form", { name: `Edit ${editor.kind} ${title}`, exact: true });
      const titleField = form.getByRole("textbox", { name: editor.titleLabel, exact: true });
      const contentField = form.getByRole("textbox", { name: editor.contentLabel, exact: true });
      await expect(contentField).toHaveValue(originalContent);
      await titleField.fill(`${title} local draft`);
      // Opening a handout may mark it read, so obtain the second writer's current revision after opening it.
      const current = await json(page.request.get(`${apiBaseUrl}${recordPath}`, { headers: gmHeaders }));
      await json(page.request.patch(`${apiBaseUrl}${recordPath}`, {
        headers: mutationHeaders(),
        data: { expectedUpdatedAt: current.updatedAt, [editor.contentKey]: remoteContent },
      }));

      const conflict = form.getByRole("alert").filter({ hasText: `This ${editor.kind} changed elsewhere` });
      await expect(conflict).toBeVisible();
      await expect(titleField).toHaveValue(`${title} local draft`);
      await expect(contentField).toHaveValue(originalContent);
      await expect(form.getByRole("button", { name: editor.save, exact: true })).toBeDisabled();
      await conflict.locator("summary").click();
      await expect(conflict.getByText(remoteContent, { exact: editor.kind !== "session" })).toBeVisible();
      const saved = await json(page.request.get(`${apiBaseUrl}${recordPath}`, { headers: gmHeaders }));
      expect(saved).toMatchObject({ [editor.titleKey]: title, [editor.contentKey]: remoteContent });

      await conflict.getByRole("button", { name: "Discard draft and load latest", exact: true }).click();
      await expect(conflict).toHaveCount(0);
      await expect(titleField).toHaveValue(title);
      await expect(contentField).toHaveValue(remoteContent);
      await expect(form.getByRole("button", { name: editor.save, exact: true })).toBeEnabled();
      await titleField.fill(`${title} merged`);
      const confirmedSave = page.waitForResponse((response) => response.request().method() === "PATCH" && new URL(response.url()).pathname === recordPath);
      await form.getByRole("button", { name: editor.save, exact: true }).click();
      const result = await json(confirmedSave);
      expect(result).toMatchObject({ [editor.titleKey]: `${title} merged`, [editor.contentKey]: remoteContent });
    } finally {
      await deleteRecord(page, recordPath);
    }
  });
}

test("a restored session plan keeps its writing and valid links when a scene and encounter disappear", async ({ page }) => {
  await prepareDemoGm(page);
  const name = `Lost links ${randomUUID().slice(0, 8)}`;
  const campaign = await json(page.request.post(apiBaseUrl + "/api/v1/campaigns", { headers: mutationHeaders(), data: { name } }));
  const path = "/api/v1/campaigns/" + campaign.id;
  const create = async (collection: "scenes" | "encounters", data: object) => {
    const current = await json(page.request.get(apiBaseUrl + path, { headers: gmHeaders }));
    return json(page.request.post(apiBaseUrl + path + "/" + collection, {
      headers: mutationHeaders(), data: { expectedUpdatedAt: current.updatedAt, ...data },
    }));
  };
  try {
    const map = { width: 900, height: 700, gridSize: 50 };
    const bridge = await create("scenes", { ...map, name: "Bridge", active: true });
    const cave = await create("scenes", { ...map, name: "Cave", active: false });
    const patrol = await create("encounters", { name: "Patrol", tokenIds: [] });
    const ambush = await create("encounters", { name: "Ambush", tokenIds: [] });
    const note = "Remember the signal lantern";
    const sent = watchForSentText(page, note);
    await page.goto("/#/c/" + campaign.id + "/live/" + bridge.id);
    await expectCurrentCampaign(page, name);
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await selectInspectorPanel(page, "Sessions");
    const desk = page.getByRole("region", { name: "Session Desk" });
    const plan = desk.getByRole("button", { name: "Plan session", exact: true });
    const draft = desk.getByRole("form", { name: "Plan campaign session" });
    const link = (name: string) => draft.getByRole("checkbox", { name, exact: true });
    const save = draft.getByRole("button", { name: "Save", exact: true });
    await plan.click();
    await draft.getByRole("textbox", { name: "Session notes" }).fill(note);
    for (const label of ["Bridge", "Cave", "Patrol", "Ambush"]) await link(label).check();
    await expect(draft).toContainText("Draft saved on this device");
    await draft.getByRole("button", { name: "Cancel" }).click();
    await deleteRecord(page, "/api/v1/scenes/" + cave.id);
    await deleteRecord(page, "/api/v1/encounters/" + ambush.id);
    await page.reload();
    await expectCurrentCampaign(page, name);
    await plan.click();
    await expect(save).toBeDisabled();
    await draft.getByText("Review unavailable links", { exact: true }).click();
    await expect(draft).toContainText("Scenes to keep · Bridge");
    await expect(draft).toContainText("Encounters to keep · Patrol");
    await draft.getByRole("button", { name: "Remove unavailable links" }).click();
    await expect(link("Bridge")).toBeChecked();
    await expect(link("Patrol")).toBeChecked();
    await expect(draft.getByRole("textbox", { name: "Session notes" })).toHaveValue(note);
    await expect(save).toBeEnabled();
    expect(sent).toEqual([]);
    const saved = page.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname === path + "/sessions");
    await save.click();
    expect(await json(saved)).toMatchObject({ notes: note, sceneIds: [bridge.id], encounterIds: [patrol.id] });
  } finally {
    await deleteRecord(page, path);
  }
});

test("replacing a session's linked scene clears its old start selection and starts the saved replacement", async ({ page }) => {
  await prepareDemoGm(page);
  const campaignName = `Session scene replacement ${randomUUID().slice(0, 8)}`;
  const campaign = await json(page.request.post(`${apiBaseUrl}/api/v1/campaigns`, {
    headers: mutationHeaders(), data: { name: campaignName },
  }));
  const path = `/api/v1/campaigns/${campaign.id}`;

  try {
    const scenes: SavedRecord[] = [];
    for (const name of ["Original linked scene", "Replacement linked scene"]) {
      const latestCampaign = await json(page.request.get(`${apiBaseUrl}${path}`, { headers: gmHeaders }));
      scenes.push(await json(page.request.post(`${apiBaseUrl}${path}/scenes`, {
        headers: mutationHeaders(),
        data: { expectedUpdatedAt: latestCampaign.updatedAt, name, active: scenes.length === 0, width: 900, height: 700, gridSize: 50 },
      })));
    }
    const session = await json(page.request.post(`${apiBaseUrl}${path}/sessions`, {
      headers: mutationHeaders(), data: { title: "Swap the linked scene", sceneIds: [scenes[0]!.id] },
    }));
    await page.goto("/");
    await expectEmberTable(page);
    await page.locator("details.campaign-switcher > summary").click();
    await page.getByRole("navigation", { name: "Campaigns" }).getByRole("button", { name: campaignName, exact: true }).click();
    await expect(page.getByLabel("Current campaign", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Current campaign", { exact: true })).toHaveText(campaignName);
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await selectInspectorPanel(page, "Sessions");
    await page.getByRole("region", { name: "Session Desk" }).getByRole("listitem").filter({ hasText: "Swap the linked scene" }).getByRole("button").first().click();
    const form = page.getByRole("form", { name: "Edit session Swap the linked scene", exact: true });
    const activation = form.getByRole("combobox", { name: "Scene to activate when session starts" });
    await expect(activation).toHaveValue(scenes[0]!.id);
    await form.locator("summary").filter({ hasText: "Linked scenes" }).click();
    await form.getByRole("checkbox", { name: "Original linked scene", exact: true }).uncheck();
    await form.getByRole("checkbox", { name: "Replacement linked scene", exact: true }).check();
    await expect(form.getByRole("button", { name: "Start session", exact: true })).toBeDisabled();
    const savedResponse = page.waitForResponse((response) => response.request().method() === "PATCH" && new URL(response.url()).pathname === `/api/v1/campaign-sessions/${session.id}`);
    await form.getByRole("button", { name: "Save", exact: true }).click();
    expect(await json(savedResponse)).toMatchObject({ sceneIds: [scenes[1]!.id] });
    await expect(activation).toHaveValue("");
    await expect(activation.getByRole("option", { name: "Original linked scene", exact: true })).toHaveCount(0);
    await activation.selectOption({ label: "Replacement linked scene" });
    const startedResponse = page.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname === `/api/v1/campaign-sessions/${session.id}/start`);
    await form.getByRole("button", { name: "Start session", exact: true }).click();
    const started = await startedResponse;
    expect(started.request().postDataJSON()).toMatchObject({ activateSceneId: scenes[1]!.id });
    expect(await json(Promise.resolve(started))).toMatchObject({ status: "live", sceneIds: [scenes[1]!.id] });
    await expect(form.getByRole("button", { name: "Complete session", exact: true })).toBeEnabled();
    const persistedScenes = await json<Array<SavedRecord & { active: boolean }>>(page.request.get(`${apiBaseUrl}${path}/scenes`, { headers: gmHeaders }));
    expect(persistedScenes.filter((scene) => scene.active).map((scene) => scene.id)).toEqual([scenes[1]!.id]);
  } finally {
    await deleteRecord(page, path);
  }
});

test("a scene background can be cleared and reselected when realtime precedes the save acknowledgement", async ({ page }) => {
  await prepareDemoGm(page);
  const name = `Scene save race ${randomUUID().slice(0, 8)}`;
  const campaign = await json(page.request.post(`${apiBaseUrl}/api/v1/campaigns`, { headers: mutationHeaders(), data: { name } }));
  const campaignUrl = `/api/v1/campaigns/${campaign.id}`;
  try {
    const scene = await json(page.request.post(apiBaseUrl + campaignUrl + "/scenes", {
      headers: mutationHeaders(), data: { expectedUpdatedAt: campaign.updatedAt, name: "Prepared map", active: true, width: 900, height: 700, gridSize: 50 },
    }));
    const sceneUrl = `/api/v1/scenes/${scene.id}`;
    const assetName = "prepared-map.svg";
    const { asset, scene: withMap } = await json<{ asset: SavedRecord; scene: SavedRecord }>(page.request.post(apiBaseUrl + campaignUrl + "/assets/upload", {
      params: { sceneId: scene.id, setAsBackground: true, expectedSceneUpdatedAt: scene.updatedAt },
      headers: { ...mutationHeaders(), "content-type": "image/svg+xml", "x-asset-name": assetName },
      data: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="red"/></svg>',
    }));
    await json(page.request.post(apiBaseUrl + sceneUrl + "/tokens", {
      headers: mutationHeaders(), data: { name: "Map anchor", x: 50, y: 50, expectedUpdatedAt: withMap.updatedAt },
    }));
    await page.goto("/");
    await expectEmberTable(page);
    await page.locator("details.campaign-switcher > summary").click();
    await page.getByRole("navigation", { name: "Campaigns" }).getByRole("button", { name, exact: true }).click();
    await page.getByRole("button", { name: "Manage", exact: true }).click();
    await page.getByRole("region", { name: "Manage workspace panel" }).getByRole("button", { name: /^Scenes\b/ }).click();
    const form = page.getByRole("form", { name: "Edit scene Prepared map" });
    const background = form.getByRole("combobox", { name: "Edit scene background asset" });
    const save = form.getByRole("button", { name: "Save", exact: true });
    await expect(background).toHaveValue(asset.id);

    let release!: () => void;
    const acknowledgement = new Promise<void>((resolve) => { release = resolve; });
    let applied!: () => void;
    const committed = new Promise<void>((resolve) => { applied = resolve; });
    const sceneRoute = tableRoute(apiBaseUrl + sceneUrl);
    await page.route(sceneRoute, async (route) => {
      if (route.request().method() !== "PATCH") return route.continue();
      const response = await route.fetch();
      applied();
      await acknowledgement;
      await route.fulfill({ response });
    });
    try {
      await background.selectOption("");
      await save.click();
      await committed;
      await expect(background).toBeDisabled();
      await expect(save).toBeDisabled();
      // Deliver the next native change as soon as the refreshed form accepts input.
      await background.evaluate((element, nextAssetId) => {
        const select = element as HTMLSelectElement;
        const observer = new MutationObserver(() => {
          if (select.matches(":disabled")) return;
          observer.disconnect();
          select.value = nextAssetId;
          select.dispatchEvent(new Event("change", { bubbles: true }));
        });
        observer.observe(select.closest("fieldset")!, { attributes: true, attributeFilter: ["disabled"] });
      }, asset.id);
    } finally { release(); }
    await expect(background).toBeEnabled();
    await page.unroute(sceneRoute);
    await expect(form.locator(".scene-background-preview")).toContainText("No background");

    await expect(background).toHaveValue(asset.id);
    await save.click();
    await page.getByRole("dialog", { name: "Place " + assetName, exact: true }).getByRole("button", { name: "Keep canvas and replace map" }).click();
    await expect(form.locator(".scene-background-preview")).toContainText(assetName);
    await expect(save).toBeEnabled();
    expect(await json(page.request.get(apiBaseUrl + sceneUrl, { headers: gmHeaders }))).toMatchObject({ backgroundAssetId: asset.id });
  } finally { await deleteRecord(page, campaignUrl); }
});
