import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectEmberTable, tableApi, tableRoute, tableSeat } from "./table-seats.js";

const headers = () => ({ "idempotency-key": randomUUID() });

for (const kind of ["deck", "table"] as const) {
  test(`a GM recovers one ${kind} after a lost creation response and reload without reverting play`, async ({ page }, info) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1366, height: 900 });
    await tableSeat(page, "gm");
    await selectInspectorPanel(page, "Chat");
    const deck = kind === "deck";
    const collection = tableApi + "/campaigns/camp_demo/" + (deck ? "card-decks" : "rollable-tables");
    const scope = deck ? page.getByRole("dialog", { name: "Card decks", exact: true }) : page.locator("details.rollable-tables");
    const button = (name: string) => scope.getByRole("button", { name, exact: true });
    const name = scope.getByLabel(deck ? "Deck name" : "Table name", { exact: true });
    const title = "Winter market " + randomUUID().slice(0, 8);
    const drafts = () => page.evaluate((kind) => Object.entries(localStorage)
      .filter(([key]) => key.includes("otte:draft:" + kind + ":")).map(([, value]) => value), kind);

    async function open() {
      if (deck) {
        await page.getByRole("button", { name: "Card decks", exact: true }).click();
        await expect(scope).toBeVisible({ timeout: 15_000 });
        if (await button("New deck").count()) await button("New deck").click();
      } else {
        if (!(await button("New table").isVisible())) await scope.locator("summary").click();
        await button("New table").click();
      }
      await expect(name).toBeVisible();
    }

    const attempts: { id: string; updatedAt: string; key?: string; body: string | null; check?: string; replay?: string }[] = [];
    let release!: () => void;
    const replay = new Promise<void>((resolve) => { release = resolve; });
    await page.route(tableRoute(collection), async (route) => {
      const request = route.request();
      if (request.method() !== "POST") return route.continue();
      const response = await route.fetch();
      const { id, updatedAt } = await response.json();
      attempts.push({
        id, updatedAt, key: request.headers()["idempotency-key"], body: request.postData(),
        check: request.headers()["x-otte-replay-only"], replay: response.headers()["idempotency-replayed"],
      });
      if (attempts.length === 1 && response.ok()) return route.abort("failed");
      if (attempts.length === 2) await replay;
      return route.fulfill({ response });
    });
    await open();
    await name.fill(title);
    if (!deck) await scope.getByLabel("Result 1", { exact: true }).fill("Lanterns in the fog");
    await button(deck ? "Create deck" : "Save table").click();
    await expect(scope).toContainText("Save unconfirmed");
    await expect(button("Retry save")).toBeEnabled();
    const first = attempts[0]!;
    expect(first.key).toMatch(/^create:[a-f0-9-]{36}$/);
    expect(first.check).toBeUndefined();
    expect(first.body).not.toContain(first.key!);
    expect(first.body).not.toContain("draftKey");
    const path = collection + "/" + first.id;
    try {
      // Another operation commits before the GM ever receives the save response.
      const expectedUpdatedAt = first.updatedAt;
      const response = deck
        ? await page.request.post(path + "/actions", { headers: headers(), data: { expectedUpdatedAt, action: { type: "draw", count: 1 } } })
        : await page.request.patch(path, { headers: headers(), data: { expectedUpdatedAt, name: title + " revised" } });
      expect(response.ok(), await response.text()).toBe(true);
      const live = await response.json();
      await page.reload();
      await expectEmberTable(page);
      await selectInspectorPanel(page, "Chat");
      await open();
      await expect(name).toHaveValue(title);
      await expect(name).toBeDisabled();
      await expect(button("Edit as new")).toBeEnabled();
      expect(attempts).toHaveLength(1);
      const [pending] = await drafts();
      expect(pending).toContain(first.key);
      if (deck) expect(pending).not.toContain(live.hand[0].id);
      if (process.env.OTTE_E2E_EVIDENCE === "true") {
        await page.screenshot({ path: info.outputPath(kind + "-pending.png"), animations: "disabled" });
      }
      await button("Retry save").click();
      await expect.poll(() => attempts.length).toBe(2);
      expect(await drafts()).toEqual([pending]);
      release();
      // A reload can already have selected the only table. Wait for the editor
      // to accept the replay and verify the current row before checking cleanup.
      if (!deck) await expect(scope.getByRole("dialog", { name: "New rollable table", exact: true })).toHaveCount(0);
      await expect(scope.getByRole("combobox", { name: "Campaign " + kind, exact: true })).toHaveValue(first.id);
      if (deck) {
        await expect(scope).toContainText("Deck save confirmed");
        await expect(scope.getByRole("group", { name: "Hand cards" }).getByRole("button")).toHaveCount(1);
      }
      expect(attempts).toEqual([first, { ...first, updatedAt: live.updatedAt, check: "1", replay: "true" }]);
      expect(await drafts()).toEqual([]);
      const rows = await (await page.request.get(collection)).json();
      expect(rows.filter((item: { name: string }) => item.name.startsWith(title))).toEqual([live]);
    } finally {
      release();
      const rows = await (await page.request.get(collection)).json();
      for (const item of rows.filter((item: { name: string }) => item.name.startsWith(title))) {
        const cleanup = await page.request.delete(collection + "/" + item.id + "?expectedUpdatedAt=" + encodeURIComponent(item.updatedAt), { headers: headers() });
        expect(cleanup.ok(), await cleanup.text()).toBe(true);
      }
    }
  });
}
