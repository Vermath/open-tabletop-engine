import { expectEmberTable } from "./table-seats.js";
import { expect, test, type Page } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";

async function holdTableControls(page: Page) {
  let release!: () => void;
  const controls = new Promise<void>((resolve) => { release = resolve; });
  // Accept both precompiled chunks and Vite’s optional lazy module requests.
  await page.route((url) => {
    const module = url.pathname.endsWith("/@vite/lazy") ? url.searchParams.get("id") : url.pathname;
    return /\/(party-roll|table-tools)-panel[.-]/.test(module ?? "");
  }, async (route) => {
    await controls;
    await route.continue();
  });
  return release;
}

test("the campaign loading shell settles below 0.05 cumulative layout shift", async ({ page }) => {
  // Separate the first frame, room connection and lazy controls. If they all
  // finish in one paint, a wrapping status can move the board undetected.
  let releaseConnection!: () => void;
  const connection = new Promise<void>((resolve) => { releaseConnection = resolve; });
  await page.routeWebSocket(/\/api\/v1\/realtime\?/, async (socket) => {
    await connection;
    socket.connectToServer();
  });
  const releaseControls = await holdTableControls(page);
  let releaseSnapshot!: () => void;
  const pendingSnapshot = new Promise<void>((resolve) => { releaseSnapshot = resolve; });
  await page.route("**/api/v1/campaigns/*/snapshot*", async (route) => {
    await pendingSnapshot;
    await route.continue();
  });

  try {
    await page.goto("/");
    const requested = page.waitForRequest("**/api/v1/campaigns/*/snapshot*");
    await page.getByRole("button", { name: "Explore demo", exact: true }).click();
    await requested;
    const loading = page.locator(".workspace-loading");
    await expect(loading).toHaveAttribute("aria-busy", "true");
    await expect(loading.getByRole("heading", { name: "Loading campaign" })).toBeVisible();
    await page.evaluate(() => {
      const shifts: Array<{ value: number; targets: Array<string | undefined> }> = [];
      Object.defineProperty(window, "campaignLoadingLayoutShift", { get: () => shifts });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean; sources: Array<{ node: Node | null }> };
          if (!shift.hadRecentInput) shifts.push({ value: shift.value, targets: shift.sources.map(({ node }) => node instanceof Element ? node.getAttribute("class") ?? node.tagName : node?.parentElement?.className) });
        }
      }).observe({ type: "layout-shift" });
    });
    // Wait past the user-input exclusion window so this measures the swap itself.
    await page.waitForTimeout(600);
    releaseSnapshot();
    await expect(loading).toHaveCount(0);
    await expect(page.locator(".scene-viewport")).toBeVisible();
    const pulse = page.locator(".workspace-heading .session-pulse");
    const paint = () => page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(pulse).toHaveAttribute("data-connection-state", "connecting");
    await paint();
    const boardTop = () => page.locator(".table-grid").evaluate((board) => board.getBoundingClientRect().top);
    const opening = await boardTop();
    releaseConnection();
    await expect(pulse).toHaveAttribute("data-connection-state", "connected");
    await paint();
    const connected = await boardTop();
    releaseControls();
    await expect(page.getByRole("button", { name: "Table tools", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Party rolls\b/ })).toBeVisible();
    await paint();
    const loaded = await boardTop();
    const shifts = await page.evaluate(() => Reflect.get(window, "campaignLoadingLayoutShift") as Array<{ value: number; targets: string[] }>);
    expect(shifts.reduce((total, entry) => total + entry.value, 0), JSON.stringify({ opening, connected, loaded, shifts })).toBeLessThan(0.05);
    expect(connected).toBeCloseTo(opening, 0);
    expect(loaded).toBeCloseTo(opening, 0);
  } finally {
    releaseSnapshot();
    releaseConnection();
    releaseControls();
  }
});

test("phone table controls keep their footprint while loading", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const releaseControls = await holdTableControls(page);
  const actions = page.getByRole("group", { name: "Live table actions" });
  const boardTop = () => page.locator(".table-grid").evaluate((board) => board.getBoundingClientRect().top);
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "Explore demo", exact: true }).click();
    await expectEmberTable(page);
    await expect(page.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    await expect(actions.getByRole("status").filter({ hasText: "Loading table tools" })).toBeVisible();
    const before = await boardTop();
    releaseControls();
    await expect(actions.getByRole("button", { name: "Table tools", exact: true })).toBeVisible();
    await expect(actions.getByRole("button", { name: /^Party rolls\b/ })).toBeVisible();
    expect(await boardTop()).toBeCloseTo(before, 0);
  } finally {
    releaseControls();
  }
});

const apiBase = `http://127.0.0.1:${process.env.OTTE_E2E_API_PORT ?? 4100}`;
const webBase = `http://127.0.0.1:${process.env.OTTE_E2E_WEB_PORT ?? 5174}`;

async function gmApi<T>(page: Page, method: "GET" | "POST" | "PATCH", path: string, data?: unknown): Promise<T> {
  const response = await page.request.fetch(apiBase + path, {
    method, data,
    headers: { authorization: "Bearer otte-cookie-session", origin: webBase, "idempotency-key": crypto.randomUUID() }
  });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json() as Promise<T>;
}

async function sceneSwitchFixture(page: Page) {
  test.slow(); // Includes a login, scene creation, reload and a held snapshot.
  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo", exact: true }).click();
  await expectEmberTable(page);
  const campaign = await gmApi<{ updatedAt: string }>(page, "GET", "/api/v1/campaigns/camp_demo");
  const scene = await gmApi<{ id: string; name: string }>(page, "POST", "/api/v1/campaigns/camp_demo/scenes", {
    name: "Switch target " + crypto.randomUUID().slice(0, 8), expectedUpdatedAt: campaign.updatedAt
  });
  await page.reload();
  await expectEmberTable(page);
  const target = page.locator(".scene-tabs button.scene-tab").filter({ hasText: scene.name });
  const path = /\/api\/v1\/campaigns\/camp_demo\/snapshot/;
  let release!: () => void;
  let observed!: () => void;
  let requests = 0;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const started = new Promise<void>((resolve) => { observed = resolve; });
  await page.route(path, async (route) => {
    if (new URL(route.request().url()).searchParams.get("sceneId") !== scene.id) return route.continue();
    if (requests++ > 0) return route.continue();
    observed();
    await pending;
    await route.continue();
  });
  return { scene, target, started, release, requests: () => requests };
}

test("scene switching retries when a realtime token edit supersedes the pending snapshot", async ({ page }) => {
  const { target, scene, started, release, requests } = await sceneSwitchFixture(page);
  try {
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    const piece = page.locator('[data-token-id="tok_valen"]');
    await expect(piece).toBeVisible();
    const calibrate = page.getByRole("button", { name: "Calibrate grid", exact: true });
    await expect(calibrate).toBeVisible();
    const weather = page.getByRole("button", { name: "Scene weather and motion", exact: true });
    await expect(weather).toBeEnabled();
    const priorPosition = await piece.evaluate((element) => (element as HTMLElement).style.left);
    await target.click();
    await started;
    // Keep scene tabs available but prevent actions on the outgoing map.
    await expect(page.locator(".prep-primary-actions")).toHaveAttribute("inert", "");
    await expect(weather).toBeDisabled();
    await expect(page.getByRole("button", { name: "Zoom battle map in" })).toBeEnabled();
    // Inert buttons stay mounted. Check browser focus and pointer hit
    // testing directly while the original scene remains visible.
    const outgoing = page.locator(".prep-primary-actions button").filter({ hasText: "Calibrate grid" });
    expect(await outgoing.evaluate((button) => {
      button.focus();
      const rect = button.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return document.activeElement === button || button.contains(hit);
    })).toBe(false);
    const tokens = await gmApi<Array<{ id: string; x: number; updatedAt: string }>>(page, "GET", "/api/v1/scenes/scn_vault_entry/tokens");
    const token = tokens.find(({ id }) => id === "tok_valen");
    if (!token) throw new Error("The vault is missing Valen's seeded token");
    await gmApi(page, "PATCH", "/api/v1/tokens/tok_valen", { x: token.x + 25, expectedUpdatedAt: token.updatedAt });
    await expect.poll(() => piece.evaluate((element) => (element as HTMLElement).style.left)).not.toBe(priorPosition);
    await page.keyboard.press("Control+k");
    const search = page.getByRole("combobox", { name: "Command palette search" });
    const results = page.getByRole("listbox", { name: "Command results" });
    await search.fill("weather");
    await expect(results).not.toContainText("Scene weather and motion");
    release();
    await expect(page.getByRole("group", { name: scene.name + " interactive battle map" })).toBeVisible();
    expect(requests()).toBeGreaterThanOrEqual(2);
    await expect(weather).toBeEnabled();
    await expect(results.getByRole("option").first()).toContainText("Scene weather and motion");
    await search.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Scene weather and motion", exact: true });
    await expect(dialog).toContainText(scene.name);
    await dialog.getByRole("button", { name: "Close scene weather" }).click();
    await calibrate.click();
    await expect(page.locator(".grid-calibration-panel")).toBeVisible();
  } finally {
    release();
  }
});

test("a scene draft edited while the destination loads stays on the original scene", async ({ page }) => {
  const { scene, started, release } = await sceneSwitchFixture(page);
  try {
    await page.getByRole("button", { name: "Manage", exact: true }).click();
    const manager = page.getByRole("region", { name: "Manage workspace panel" });
    await manager.locator(".manage-category-button", { hasText: "Scenes" }).click();
    const editName = page.getByRole("textbox", { name: "Edit scene name" });
    await expect(editName).toHaveValue("Vault Entry");
    await manager.locator(".scene-gallery button.scene-card", { hasText: scene.name }).click();
    await started;
    await editName.fill("Vault Entry work in progress");
    release();
    await expect(page.getByText("Save or discard scene changes before switching scenes", { exact: true }).first()).toBeVisible();
    await expect(editName).toHaveValue("Vault Entry work in progress");
  } finally {
    release();
  }
});

test("a search result opens the requested scene across worlds", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo", exact: true }).click();
  await expectEmberTable(page);
  const campaignPath = "/api/v1/campaigns/camp_demo";
  const revision = async () => (await gmApi<{ updatedAt: string }>(page, "GET", campaignPath)).updatedAt;
  const world = await gmApi<{ id: string }>(page, "POST", campaignPath + "/worlds", {
    name: "Other world " + crypto.randomUUID().slice(0, 8), expectedUpdatedAt: await revision()
  });
  await gmApi(page, "POST", campaignPath + "/scenes", {
    name: "First scene in other world", worldId: world.id, expectedUpdatedAt: await revision()
  });
  const destination = await gmApi<{ id: string; name: string }>(page, "POST", campaignPath + "/scenes", {
    name: "Hidden Harbor " + crypto.randomUUID().slice(0, 8), worldId: world.id, expectedUpdatedAt: await revision()
  });
  await page.reload();
  await expectEmberTable(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/v1/campaigns/camp_demo/snapshot*", async (route) => {
    if (new URL(route.request().url()).searchParams.get("sceneId") === destination.id) await pending;
    await route.continue();
  });
  try {
    await selectInspectorPanel(page, "Search");
    const search = page.getByRole("region", { name: "Campaign Search" });
    await search.getByRole("textbox", { name: "Search this campaign" }).fill(destination.name);
    await search.getByRole("button", { name: new RegExp(destination.name) }).click();
    await expect(page.getByRole("progressbar", { name: "Loading selected scene" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Vault Entry interactive battle map" })).toBeVisible();
    release();
    await expect(page.getByRole("group", { name: destination.name + " interactive battle map" })).toBeVisible();
    await expect(page.getByRole("progressbar", { name: "Loading selected scene" })).toHaveCount(0);
  } finally {
    release();
  }
});

test("the empty saved-encounter action is disabled during the first save", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo", exact: true }).click();
  await expectEmberTable(page);
  const campaign = await gmApi<{ name: string }>(page, "POST", "/api/v1/campaigns", {
    name: "Encounter test " + crypto.randomUUID().slice(0, 8)
  });
  await page.reload();
  await expectEmberTable(page);
  await page.locator("details.campaign-switcher > summary").click();
  await page.getByRole("navigation", { name: "Campaigns" }).getByRole("button", { name: campaign.name, exact: true }).click();
  await expect(page.getByLabel("Current campaign", { exact: true })).toHaveText(campaign.name);
  await page.getByRole("button", { name: "Open command palette" }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox", { name: "Command palette search" }).fill("Open Encounter Builder");
  await palette.getByRole("option", { name: /Open Encounter Builder/ }).click();
  const dialog = page.getByRole("dialog", { name: "Encounter builder" });
  const startEncounter = dialog.getByRole("button", { name: "Start an encounter" });
  await expect(startEncounter).toBeEnabled();
  await dialog.getByRole("textbox", { name: "Encounter name" }).fill("First saved encounter");
  await dialog.getByRole("textbox", { name: "Search encounter threats" }).fill("Goblin");
  const goblin = dialog.locator("article.encounter-threat").filter({ hasText: "Goblin" }).first();
  await goblin.getByRole("button", { name: "Add" }).click();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/encounter-plan", async (route) => {
    if (route.request().postDataJSON()?.createEncounter) await pending;
    await route.continue();
  });
  try {
    await dialog.getByRole("button", { name: "Save encounter", exact: true }).click();
    await expect(startEncounter).toBeDisabled();
    release();
    await expect(dialog.getByRole("region", { name: "Saved encounters" })).toContainText("First saved encounter");
  } finally {
    release();
  }
});
