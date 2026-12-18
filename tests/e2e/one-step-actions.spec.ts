import { randomUUID } from "node:crypto";
import { expect, test as base, type APIResponse, type Page } from "@playwright/test";
import { seedState } from "../../packages/core/src/state.js";
import type { Actor, Campaign, DndRulesMutationUndoDescriptor } from "../../packages/core/src/index.js";
import { expectCurrentCampaign, prepareTableSeat, tableApi } from "./table-seats.js";

const gm = { "x-user-id": "usr_demo_gm" };
const mutation = () => ({ ...gm, "idempotency-key": randomUUID() });

async function json<T>(pending: Promise<APIResponse>): Promise<T> {
  const response = await pending;
  await expect(response).toBeOK();
  return response.json();
}

type ActionTable = { campaign: Campaign; actorId: string };

// Another journey can leave the demo stunned, out of uses or in someone
// else's combat turn. Give each test its own injured fighter and turn state.
const test = base.extend<{ actionTable: ActionTable }>({
  actionTable: async ({ request }, use) => {
    const valen = seedState().actors.find((actor) => actor.id === "act_valen");
    if (!valen) throw new Error("The Valen Ash fixture is missing");
    const campaign = await json<Campaign>(request.post(tableApi + "/campaigns", {
      headers: mutation(),
      data: { name: "Action table " + randomUUID().slice(0, 8), defaultSystemId: valen.systemId, starterContent: true },
    }));
    const url = tableApi + "/campaigns/" + campaign.id;
    try {
      const actor = await json<Actor>(request.post(url + "/actors", {
        headers: mutation(),
        data: {
          name: valen.name, type: valen.type, systemId: valen.systemId, data: valen.data,
          ownerUserId: campaign.ownerUserId, expectedUpdatedAt: campaign.updatedAt,
        },
      }));
      await use({ campaign, actorId: actor.id });
    } finally {
      const { updatedAt } = await json<Campaign>(request.get(url, { headers: gm }));
      await expect(await request.delete(url, { headers: mutation(), params: { expectedUpdatedAt: updatedAt } })).toBeOK();
    }
  },
});

async function previewSecondWind(page: Page, { campaign, actorId }: ActionTable) {
  await prepareTableSeat(page, "gm");
  await page.goto("/#/c/" + campaign.id + "/live");
  await expectCurrentCampaign(page, campaign.name);
  await expect(page.locator(".scene-board")).toBeVisible();
  await page.locator("#inspector-tab-actors").click();
  await page.getByRole("region", { name: "Party" }).getByRole("button", { name: "Valen Ash Fighter", exact: true }).click();
  await expect(page.locator(".inspector").getByRole("heading", { name: "Valen Ash" })).toBeVisible();
  await page.getByRole("tab", { name: "Actions" }).click();
  const sheet = page.getByRole("region", { name: "Actor action sheet" });
  await expect(sheet).toBeVisible();
  // Target and effect options live in the collapsed actor details.
  const details = page.locator(".inspector details.actor-detail-disclosure").filter({ hasText: "Actor details" }).first();
  if (!(await details.evaluate((element) => (element as HTMLDetailsElement).open))) await details.locator(":scope > summary").click();
  const inspector = page.locator(".inspector");
  const resources = inspector.locator(".metric-row", { hasText: "Resources" });
  await expect(resources).toContainText("Second Wind 2/2");
  const hp = inspector.locator(".hp-bar-value").first();
  const hpBefore = await hp.innerText();
  await page.getByRole("combobox", { name: "Action target actor" }).selectOption(actorId);
  await page.getByRole("checkbox", { name: "Apply action effect" }).check();
  await page.getByRole("checkbox", { name: "Consume action resources" }).check();
  const secondWind = sheet.locator("article", { hasText: "Second Wind Healing" }).first();
  await secondWind.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByRole("status", { name: "Action review progress" })).toContainText("Preview ready - nothing committed");
  return { secondWind, resources, hp, hpBefore };
}

function statusLine(page: Page, text: string | RegExp) {
  return page.getByRole("status").filter({ hasText: text }).first();
}

test("a routine action commits in one step and can be undone from its toast", async ({ page, actionTable }) => {
  const { secondWind, resources, hp, hpBefore } = await previewSecondWind(page, actionTable);
  await secondWind.getByRole("button", { name: /^Use .* now$/ }).click();

  // No review dialog: the result is committed and reported with an undo.
  const toast = page.locator(".toast").filter({ hasText: "Valen Ash used action: Second Wind 1; healing applied" });
  await expect(toast).toBeVisible();
  await expect(page.getByRole("dialog", { name: /^Review / })).toHaveCount(0);
  await expect(resources).toContainText("Second Wind 1/2");
  await expect(hp).not.toHaveText(hpBefore);

  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(statusLine(page, "Last D&D rules change undone")).toBeVisible();
  await expect(resources).toContainText("Second Wind 2/2");
  await expect(hp).toHaveText(hpBefore);
});

test("the review is still one click away and cancelling it commits nothing", async ({ page, actionTable }) => {
  const { secondWind, resources, hp, hpBefore } = await previewSecondWind(page, actionTable);
  await secondWind.getByRole("button", { name: "Continue to final review" }).click();
  const review = page.getByRole("dialog", { name: /^Review / });
  await expect(review).toBeVisible();
  await expect(review.getByRole("button", { name: "Commit exact action", exact: true })).toBeVisible();
  await review.getByRole("button", { name: /Cancel/ }).first().click();
  await expect(review).toHaveCount(0);
  await expect(statusLine(page, "Valen Ash action cancelled after review")).toBeVisible();
  await expect(resources).toContainText("Second Wind 2/2");
  await expect(hp).toHaveText(hpBefore);
});

test("undoing from the rail dismisses the matching action toast", async ({ page, actionTable }) => {
  const { secondWind, resources } = await previewSecondWind(page, actionTable);
  await secondWind.getByRole("button", { name: /^Use .* now$/ }).click();
  const toast = page.locator(".toast").filter({ has: page.getByRole("button", { name: "Undo", exact: true }) });
  await expect(toast).toBeVisible();
  let undoRequests = 0;
  page.on("request", (request) => { if (/\/rules-mutations\/[^/]+\/undo$/.test(new URL(request.url()).pathname)) undoRequests += 1; });
  await page.getByRole("button", { name: "Undo last D&D rules change", exact: true }).click();
  await expect(statusLine(page, "Last D&D rules change undone")).toBeVisible();
  await expect(resources).toContainText("Second Wind 2/2");
  await expect(toast).toHaveCount(0);
  expect(undoRequests).toBe(1);
});

for (const transition of ["campaign", "user"] as const) {
  test(`action undo is dismissed when switching ${transition}`, async ({ page, request, actionTable }) => {
    const { campaign, actorId } = actionTable;
    const url = tableApi + "/campaigns/" + campaign.id;
    if (transition === "user") {
      const invitation = await json<{ token: string; invite: { updatedAt: string } }>(request.post(url + "/invites", {
        headers: mutation(), data: { email: "player@example.test", role: "player" },
      }));
      // Join before signing the browser into the GM seat. The separate request
      // fixture remains the GM for cleanup after the visible session changes.
      await expect(await page.request.post(tableApi + "/invites/accept", {
        headers: { "idempotency-key": randomUUID() },
        data: { userId: "usr_demo_player", token: invitation.token, expectedUpdatedAt: invitation.invite.updatedAt },
      })).toBeOK();
    }
    const { secondWind } = await previewSecondWind(page, actionTable);
    let undo: DndRulesMutationUndoDescriptor | undefined;
    try {
      const [response] = await Promise.all([
        page.waitForResponse((response) => {
          const http = response.request();
          return http.method() === "POST" && new URL(response.url()).pathname.endsWith("/actors/" + actorId + "/roll") &&
            typeof http.postDataJSON()?.preparedPreviewKey === "string";
        }),
        secondWind.getByRole("button", { name: /^Use .* now$/ }).click(),
      ]);
      expect(response.ok()).toBe(true);
      undo = (await response.json() as { undo: DndRulesMutationUndoDescriptor }).undo;
      expect(undo).toBeDefined();
      const toast = page.locator(".toast").filter({ has: page.getByRole("button", { name: "Undo", exact: true }) });
      await expect(toast).toBeVisible();
      let undoRequests = 0;
      page.on("request", (http) => { if (/\/rules-mutations\/[^/]+\/undo$/.test(new URL(http.url()).pathname)) undoRequests += 1; });
      if (transition === "campaign") {
        await page.getByLabel("Switch campaign: " + campaign.name, { exact: true }).click();
        await page.getByRole("navigation", { name: "Campaigns" }).getByRole("button", { name: "The Ember Vault", exact: true }).click();
        await expectCurrentCampaign(page, "The Ember Vault");
      } else {
        await page.getByRole("combobox", { name: "Session user", exact: true }).selectOption("usr_demo_player");
        await expect(page.getByRole("combobox", { name: "Session user", exact: true })).toHaveValue("usr_demo_player");
      }
      await expect(toast).toHaveCount(0);
      expect(undoRequests).toBe(0);
    } finally {
      if (undo) {
        const restored = await request.post(`${url}/dnd/rules-mutations/${undo.mutationId}/undo`, {
          headers: { "x-user-id": "usr_demo_gm", "idempotency-key": `cleanup:${undo.mutationId}` },
          data: { expectedActorUpdatedAt: undo.expectedActorUpdatedAt, expectedItemUpdatedAt: undo.expectedItemUpdatedAt, ...(undo.expectedCombatUpdatedAt ? { expectedCombatUpdatedAt: undo.expectedCombatUpdatedAt } : {}) }
        });
        expect(restored.ok()).toBe(true);
      }
    }
  });
}
