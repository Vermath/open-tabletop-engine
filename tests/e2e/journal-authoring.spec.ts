import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, prepareTableSeat, tableApi, watchForSentText } from "./table-seats.js";

const headers = () => ({ "idempotency-key": randomUUID() });

async function post<T>(client: APIRequestContext, path: string, data: object): Promise<T> {
  const response = await client.post(tableApi + path, { headers: headers(), data });
  await expect(response).toBeOK();
  return response.json();
}

test("a player author can send the GM a record without adding it to the player's journal", async ({ page, request: gm }) => {
  test.setTimeout(90_000);
  await post(gm, "/auth/login", { email: "gm@example.test" });
  await prepareTableSeat(page, "player");
  const name = "Field notes " + randomUUID().slice(0, 8);
  const campaign = await post<{ id: string }>(gm, "/campaigns", { name, permissionTemplate: "player_authoring" });
  const path = "/campaigns/" + campaign.id;
  const revision = async () => {
    const response = await gm.get(tableApi + path);
    await expect(response).toBeOK();
    return (await response.json()).updatedAt as string;
  };
  try {
    const invitation = await post<{ token: string; invite: { updatedAt: string } }>(gm, path + "/invites", {
      email: "player@example.test", role: "player",
    });
    await post(page.request, "/invites/accept", { token: invitation.token, expectedUpdatedAt: invitation.invite.updatedAt });
    const scene = await post<{ id: string }>(gm, path + "/scenes", {
      name: "Camp", active: true, width: 800, height: 600, gridType: "square", gridSize: 50, expectedUpdatedAt: await revision(),
    });
    const journal = page.getByRole("region", { name: "Journal hierarchy" });
    const title = page.getByLabel("Journal title", { exact: true });
    const visibility = page.getByLabel("Journal visibility", { exact: true });
    const create = page.getByRole("button", { name: "Create entry", exact: true });
    const warning = page.getByRole("status").filter({ hasText: "This record goes to GMs." });
    const clue = "The key is a decoy";
    const shared = "We found a brass key";
    const sent = watchForSentText(page, clue);
    // prepareTableSeat remembers Ember Vault. Opening the link must skip that
    // campaign entirely, even on reload with an unfinished journal.
    const unrelated: string[] = [];
    page.on("request", request => {
      const { pathname } = new URL(request.url());
      if (pathname === "/api/v1/campaigns/camp_demo/snapshot" || pathname.includes("/actors/act_valen/")) unrelated.push(pathname);
    });
    await page.goto("/#/c/" + campaign.id + "/live/" + scene.id);
    await expectCurrentCampaign(page, name);
    await selectInspectorPanel(page, "Journal");
    if (!await title.isVisible()) await page.getByText("New journal record", { exact: true }).click();
    await expect(visibility).toHaveValue("gm_only");
    await expect(warning).toContainText("For private writing, use My notes.");
    await title.fill(clue);
    await expect(page.getByRole("status").filter({ hasText: "Journal draft saved in this browser." })).toBeVisible();
    await page.reload();
    await expectCurrentCampaign(page, name);
    await expect(page.getByRole("tab", { name: "Journal", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(title).toHaveValue(clue);
    await expect(visibility).toHaveValue("gm_only");
    await expect(warning).toBeVisible();
    expect(sent).toEqual([]);
    expect(unrelated).toEqual([]);
    await create.click();
    await expect(page.locator(".panel-success").filter({ hasText: "Saved for GMs." })).toBeVisible();
    await expect(journal).not.toContainText(clue);
    await expect(title).toHaveValue("");
    await page.reload();
    await expectCurrentCampaign(page, name);
    await expect(page.getByRole("tab", { name: "Journal", exact: true })).toHaveAttribute("aria-selected", "true");
    if (!await title.isVisible()) await page.getByText("New journal record", { exact: true }).click();
    await expect(title).toHaveValue("");
    await expect(journal).not.toContainText(clue);

    await title.fill(shared);
    await visibility.selectOption("public");
    await expect(warning).toHaveCount(0);
    await create.click();
    await expect(journal).toContainText(shared);
    await expect(journal).not.toContainText(clue);
    const gmView = await gm.get(tableApi + path + "/snapshot");
    await expect(gmView).toBeOK();
    expect((await gmView.json()).journals).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: clue, visibility: "gm_only" }),
      expect.objectContaining({ title: shared, visibility: "public" }),
    ]));
    await page.reload();
    await expectCurrentCampaign(page, name);
    await expect(journal).toContainText(shared);
    expect(unrelated).toEqual([]);
    await expect(journal).not.toContainText(clue);
  } finally {
    await expect(await gm.delete(tableApi + path, { headers: headers(), params: { expectedUpdatedAt: await revision() } })).toBeOK();
  }
});
