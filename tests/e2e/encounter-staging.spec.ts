import { randomUUID } from "node:crypto";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { tableApi } from "./table-seats.js";

const headers = () => ({ "idempotency-key": "stage-" + randomUUID() });

async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE !== "true") return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath("encounter-" + name + ".png"), animations: "disabled" });
}

test("a GM copies a linked encounter into a different campaign and reviews combat without placing duplicates", async ({ page }, info) => {
  test.setTimeout(105_000);
  const login = await page.request.post(tableApi + "/auth/login", { data: { email: "gm@example.test" } });
  expect(login.ok(), await login.text()).toBe(true);
  const { user } = await login.json();
  const created: string[] = [];
  const post = async (path: string, data: object) => {
    const response = await page.request.post(tableApi + path, { headers: headers(), data });
    expect(response.ok(), (await response.text()).slice(0, 270)).toBe(true);
    return response.json();
  };
  const campaign = async (title: string) => {
    const result = await post("/campaigns", { name: title + " " + randomUUID().slice(0, 6), starterContent: true, defaultSystemId: "dnd-5e-srd" });
    created.push(result.id);
    return result;
  };
  try {
    const source = await campaign("The Palace");
    const destination = await campaign("The Crossing");
    const from = "/campaigns/" + source.id;
    const into = "/campaigns/" + destination.id;
    const { encounter } = await post(from + "/systems/dnd-5e-srd/encounter-plan", {
      name: "Clockwork patrol", createEncounter: true, expectedUpdatedAt: source.updatedAt, partyActorIds: [],
      threats: [{ id: "animated-armor", count: 5 }],
    });
    const [scene] = await (await page.request.get(tableApi + from + "/scenes")).json();
    await post("/scenes/" + scene.id + "/encounter-monster-placements", {
      encounterId: encounter.id, systemId: encounter.systemId, expectedUpdatedAt: scene.updatedAt,
      expectedEncounterUpdatedAt: encounter.updatedAt,
      placements: Array.from({ length: 5 }, (_, index) => ({
        threatId: "animated-armor", name: "Private watchman " + index,
        x: index * 50, y: 100, width: 50, height: 50, layer: "gm", disposition: "hostile",
      })),
    });
    await post(from + "/journal", {
      title: "Palace gate", body: "The brass bell wakes the sentries.", visibility: "gm_only",
      links: [{ targetType: "encounter", targetId: encounter.id }],
    });
    await page.setViewportSize({ width: 1366, height: 860 });
    await page.addInitScript(({ userId, campaignId }) => {
      localStorage.setItem("otte:selectedCampaignId", campaignId);
      localStorage.setItem("otte:userId", userId);
      localStorage.setItem("otte:sessionTransport", "cookie");
    }, { userId: user.id as string, campaignId: destination.id as string });
    await page.goto("/");
    await expect(page.getByLabel("Current campaign", { exact: true })).toHaveText(destination.name, { timeout: 20_000 });
    await page.getByRole("button", { name: "Manage", exact: true }).click();
    const manage = page.getByRole("region", { name: "Manage workspace panel" });
    await manage.locator(".manage-category-button", { hasText: "Campaign" }).click();
    await manage.getByRole("button", { name: "Copy from another campaign" }).click();
    const copy = page.getByRole("dialog", { name: "Copy from another campaign" });
    const button = (name: string) => copy.getByRole("button", { name, exact: true });
    await button("Open library " + source.name).click();
    await copy.getByRole("checkbox", { name: "Journal · Palace gate", exact: true }).check();
    await expect(copy.getByRole("checkbox", { name: "Linked Encounter · Clockwork patrol" })).not.toBeChecked();
    await button("Add linked items (2)").click();
    await expect(copy.getByRole("checkbox", { name: "Linked Scene · First Session" })).toBeChecked();
    await button("Undo linked items").click();
    await button("Add linked items (2)").click();
    await copy.getByLabel("Copy name for Clockwork patrol").fill("The bridge guard");
    await copy.getByLabel("Source credit").fill("Original encounter by the Palace GM. SRD 5.2 material under CC BY 4.0.");
    await button("Review copies").click();
    await expect(copy).toContainText("5 × Animated Armor");
    await expect(copy).toContainText("Separate map copies");
    await expect(copy).not.toContainText("Private watchman");
    await capture(page, info, "review");
    await copy.getByRole("checkbox", { name: /I reviewed the copies/ }).check();
    await button("Copy selected items").click();
    const open = button("Open encounter · The bridge guard");
    await expect(open).toBeVisible();
    const readSnapshot = async () => (await page.request.get(tableApi + into + "/snapshot")).json();
    const copied = await readSnapshot();
    expect(copied.encounters).toHaveLength(1);
    expect(copied.encounters[0].tokenIds).toEqual([]);
    expect(copied.actors).toHaveLength(0);
    expect(copied.tokens).toHaveLength(0);
    expect(copied.scenes).toHaveLength(2);
    await open.click();

    const builder = page.getByRole("dialog", { name: "Encounter builder" });
    const formation = builder.getByRole("region", { name: "Formation preview" });
    await expect(formation).toContainText("5 new");
    await formation.getByRole("radio", { name: "Northwest" }).check();
    await formation.getByRole("button", { name: "Row" }).click();
    await formation.getByRole("checkbox", { name: "Place new monsters on GM layer" }).check();
    await expect(formation).toContainText("stay hidden");
    await capture(page, info, "formation");
    await page.setViewportSize({ width: 390, height: 844 });
    await formation.getByRole("button", { name: "Column" }).click();
    await formation.getByRole("radio", { name: "East", exact: true }).check();
    await expect(formation.getByRole("radio", { name: "East", exact: true })).toBeChecked();
    await expect(builder).toBeInViewport();
    expect(await builder.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await capture(page, info, "phone");
    let batches = 0;
    page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith("/encounter-monster-placements")) batches++; });
    const place = builder.getByRole("button", { name: "Place monsters on scene", exact: true });
    await place.click();
    await expect(formation).toContainText("All 5 already on scene");
    await expect(place).toBeDisabled();
    const staged = await readSnapshot();
    expect(staged.encounters[0].tokenIds).toHaveLength(5);
    expect(staged.tokens).toHaveLength(5);
    expect(staged.actors).toHaveLength(5);
    for (const token of staged.tokens) {
      expect(token.layer).toBe("gm");
      expect(token.x).toBeGreaterThan(840);
      expect(token.x + token.width).toBeLessThanOrEqual(1200);
      expect(token.y).toBeGreaterThanOrEqual(0);
      expect(token.y + token.height).toBeLessThanOrEqual(800);
    }
    expect(new Set(staged.tokens.map(({ y }: { y: number }) => y)).size).toBe(5);
    await page.setViewportSize({ width: 1366, height: 860 });
    await builder.getByRole("button", { name: "Place & review combat" }).click();
    await expect(page.getByRole("dialog", { name: /^Review First Session/ })).toBeVisible();
    expect(batches).toBe(1);
    expect((await readSnapshot()).tokens).toHaveLength(5);
  } finally {
    for (const id of created.reverse()) {
      const path = tableApi + "/campaigns/" + id;
      const current = await (await page.request.get(path)).json();
      const removed = await page.request.delete(path, { headers: headers(), params: { expectedUpdatedAt: current.updatedAt } });
      expect(removed.ok(), await removed.text()).toBe(true);
    }
  }
});
