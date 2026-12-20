import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { expectCurrentCampaign, tableApi, tableRoute } from "./table-seats.js";

const headers = () => ({ "idempotency-key": "encounter-" + randomUUID() });

async function openBuilder(page: Page) {
  await page.getByRole("button", { name: "Open command palette" }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox", { name: "Command palette search" }).fill("Open Encounter Builder");
  await palette.getByRole("option", { name: /Open Encounter Builder/ }).click();
  const builder = page.getByRole("dialog", { name: "Encounter builder" });
  await expect(builder).toBeVisible();
  return builder;
}

test("a GM reviews a local composition and recovers one interrupted save without overwriting a newer plan", async ({ page }, info) => {
  test.setTimeout(145_000);
  const login = await page.request.post(tableApi + "/auth/login", { data: { email: "gm@example.test" } });
  expect(login.ok(), await login.text()).toBe(true);
  const { user } = await login.json();
  const created = await page.request.post(tableApi + "/campaigns", {
    headers: headers(), data: { name: "Fort " + randomUUID().slice(0, 8), starterContent: true, defaultSystemId: "dnd-5e-srd" },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const campaign = await created.json();
  const url = tableApi + "/campaigns/" + campaign.id;
  try {
    await page.setViewportSize({ width: 1366, height: 850 });
    await page.addInitScript(({ userId, campaignId }) => {
      localStorage.setItem("otte:selectedCampaignId", campaignId);
      localStorage.setItem("otte:userId", userId);
      localStorage.setItem("otte:sessionTransport", "cookie");
    }, { userId: user.id as string, campaignId: campaign.id as string });
    await page.goto("/");
    await expectCurrentCampaign(page, campaign.name);
    const dialog = await openBuilder(page);
    const button = (name: string) => dialog.getByRole("button", { name, exact: true });
    const name = dialog.getByRole("textbox", { name: "Encounter name" });
    const livePlan = dialog.getByRole("region", { name: "Live encounter plan" });
    const copies = () => page.evaluate(() => Object.keys(localStorage)
      .filter((key) => key.includes("otte:draft:encounter-builder:")).map((key) => localStorage.getItem(key)));
    let previews = 0;
    let releasePreview!: () => void;
    const waitingForPreview = new Promise<void>((resolve) => { releasePreview = resolve; });
    const requests: { id: string; revision: string; key?: string; body: string | null; replay?: string }[] = [];
    await page.route(tableRoute(url + "/systems/dnd-5e-srd/encounter-plan"), async (route) => {
      const request = route.request();
      if (request.method() !== "POST") return route.continue();
      const data = request.postDataJSON();
      if (!data?.createEncounter) {
        previews++;
        if (data?.threats?.[0]?.count === 2) await waitingForPreview;
        return route.continue();
      }
      const response = await route.fetch();
      const { encounter } = await response.json();
      requests.push({
        id: encounter?.id, revision: encounter?.updatedAt, key: request.headers()["idempotency-key"], body: request.postData(),
        replay: response.headers()["idempotency-replayed"],
      });
      if (requests.length === 1 && response.ok()) return route.abort("failed");
      return route.fulfill({ response });
    });
    await name.fill("Mossbound sentries");
    await dialog.getByLabel("Search encounter threats").fill("Animated Armor");
    await button("Add Animated Armor from threat catalog").click();
    await expect(livePlan).toContainText("Animated Armor x1");
    try {
      await button("Increase Animated Armor count in threat catalog").click();
      await expect(livePlan).toContainText("Calculating difficulty");
      await expect(livePlan).not.toContainText("Animated Armor x1");
      await expect(button("Save encounter")).toBeDisabled();
    } finally {
      releasePreview();
    }
    await expect(livePlan).toContainText("Animated Armor x2");
    await expect(button("Save encounter")).toBeEnabled();
    expect(await copies()).toHaveLength(1);
    await button("Close encounter builder").click();
    await page.reload();
    await expectCurrentCampaign(page, campaign.name);
    const previous = previews;
    await openBuilder(page);
    await expect(name).toHaveValue("Mossbound sentries");
    await expect(name).toBeDisabled();
    await expect(dialog.getByRole("region", { name: "Encounter composition" })).toContainText("x2");
    await expect(button("Save encounter")).toBeDisabled();
    await expect(button("Resume draft")).toBeEnabled();
    await expect(livePlan).not.toContainText("Calculating difficulty");
    await expect(livePlan).not.toContainText("Animated Armor x2");
    if (process.env.OTTE_E2E_EVIDENCE === "true") {
      await page.screenshot({ path: info.outputPath("encounter-recovery.png"), animations: "disabled" });
    }
    expect(previews).toBe(previous);
    expect(requests).toEqual([]);
    await button("Resume draft").click();
    await button("Save encounter").click();
    await expect(dialog).toContainText("Save unconfirmed");
    const first = requests[0]!;
    expect(first.key).toBeTruthy();
    expect(JSON.parse(first.body!)).not.toHaveProperty("pendingCampaignRevision");
    const edit = async (expectedUpdatedAt: string, name: string) => {
      const response = await page.request.patch(tableApi + "/encounters/" + first.id, { headers: headers(), data: { expectedUpdatedAt, name } });
      expect(response.ok(), await response.text()).toBe(true);
      return response.json();
    };
    const updated = await edit(first.revision, "The silent watch");
    await page.reload();
    await expectCurrentCampaign(page, campaign.name);
    await openBuilder(page);
    await expect(name).toBeDisabled();
    expect(requests).toHaveLength(1);
    await button("Retry encounter save").click();
    await expect(dialog).toContainText("Save confirmed");
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual({ ...first, replay: "true" });
    expect(await copies()).toEqual([]);
    const list = dialog.getByRole("region", { name: "Saved encounters" });
    await expect(list).not.toContainText("Mossbound sentries");
    await list.getByRole("button", { name: /The silent watch/ }).click();
    await button("Delete").click();
    await expect(button("Confirm delete")).toBeVisible();
    await edit(updated.updatedAt, "The final watch");
    await expect(list).toContainText("The final watch");
    await expect(button("Confirm delete")).toHaveCount(0);
    await expect(button("Update encounter")).toBeDisabled();
    await button("Load latest").click();
    await expect(name).toHaveValue("The final watch");
    const snapshot = await (await page.request.get(url + "/snapshot")).json();
    expect(snapshot.encounters).toMatchObject([{ id: first.id, name: "The final watch", threats: [{ id: "animated-armor", count: 2 }] }]);
    expect(snapshot.tokens).toEqual([]);
  } finally {
    const current = await (await page.request.get(url)).json();
    const removed = await page.request.delete(url, { headers: headers(), params: { expectedUpdatedAt: current.updatedAt } });
    expect(removed.ok(), await removed.text()).toBe(true);
  }
});
