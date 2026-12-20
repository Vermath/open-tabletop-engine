import { expect, test } from "@playwright/test";
import type { Actor, Combat, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectCurrentCampaign, tableApi, temporaryCampaign } from "./table-seats.js";

test("a bear can resume Multiattack on another target after a reviewed bite and reload", async ({ page }, info) => {
  test.slow();
  const name = "Orchard " + crypto.randomUUID().slice(0, 8);
  const table = await temporaryCampaign(page, name, "dnd-5e-srd");
  const post = async <T>(path: string, data: object) => {
    const result = await page.request.post(table.url + path, { data, headers: { "idempotency-key": crypto.randomUUID() } });
    await expect(result).toBeOK();
    return result.json() as Promise<T>;
  };
  const version = async () => (await (await page.request.get(table.url)).json()).updatedAt;
  try {
    const scene = (await (await page.request.get(table.url + "/scenes")).json() as Scene[]).find((scene) => scene.active)!;
    const { actor: bear } = await post<{ actor: Actor }>("/systems/dnd-5e-srd/monsters", {
      threatId: "brown-bear", name: "Bramble", ownerUserId: "usr_demo_gm",
    });
    const combatants: Combat["combatants"] = [];
    for (const [i, name] of [bear.name, "Pine", "Rowan"].entries()) {
      const actor = i === 0 ? bear : await post<Actor>("/actors", {
        name, type: "character", systemId: "dnd-5e-srd", ownerUserId: "usr_demo_gm",
        data: { hp: { current: 50, max: 50 } }, expectedUpdatedAt: await version(),
      });
      const token = await placeSceneToken(page.request, scene.id, {
        name, actorId: actor.id, x: [300, 250, 350][i]!, y: 250, disposition: i ? "friendly" : "hostile",
      });
      combatants.push({ id: "seat-" + i, actorId: actor.id, tokenId: token.id, name, initiative: 18 - i, defeated: false });
    }
    const combat = await post<Combat>("/combats", { combatants, expectedUpdatedAt: await version() });
    const sheet = page.getByRole("region", { name: "Actor action sheet" });
    const routine = sheet.getByRole("group", { name: "Multiattack", exact: true });
    const preview = sheet.getByRole("region", { name: "Action resolution preview" });
    const strike = preview.getByRole("checkbox", { name: "Roll damage on a hit" });
    const open = async () => {
      await expectCurrentCampaign(page, name);
      await selectInspectorPanel(page, "Actors");
      await page.locator('[data-token-id="' + combatants[0]!.tokenId + '"]').click();
      await page.getByRole("tab", { name: "Actions", exact: true }).click();
      await expect(routine).toBeVisible({ timeout: 15_000 });
    };
    const review = async (label: string, index: number) => {
      await routine.getByRole("button", { name: label + " Attack", exact: true }).click();
      const rollId = "monster-" + label.toLowerCase() + "-attack";
      const targetActorId = combatants[index]!.actorId!;
      await expect(sheet.getByLabel("Choose an action", { exact: true })).toHaveValue(rollId);
      await preview.getByLabel("Action target actor").selectOption(targetActorId);
      if (index === 1) await strike.check();
      else await expect(strike).toHaveCount(0); // Prone requires a separate size ruling.
      const prepared = page.waitForResponse((response) => response.url().endsWith("/actors/" + bear.id + "/roll") &&
        response.request().method() === "POST" && response.request().postDataJSON()?.prepare === true);
      await preview.getByRole("button", { name: "Continue to final review for previewed action" }).click();
      const result = await prepared;
      expect(result.ok(), (await result.text()).slice(0, 150)).toBe(true);
      const sent = result.request().postDataJSON();
      expect(sent).toMatchObject({ rollId, targetActorId });
      expect(Boolean(sent.strike)).toBe(index === 1);
      const dialog = page.getByRole("dialog", { name: /^Review / });
      if (index === 1) {
        await expect(dialog).toContainText("Attack result");
        await expect(dialog).toContainText("1 Multiattack choice left");
      }
      await dialog.getByRole("button", { name: "Commit exact action" }).click();
      await expect(dialog).toHaveCount(0);
    };

    await page.goto(table.live);
    await open();
    await review("Bite", 1);
    await expect(routine).toContainText("1 Multiattack choice left");
    await page.reload();
    await open();
    await expect(routine.getByRole("button", { name: "Bite Attack", exact: true })).toHaveCount(0);
    await expect(routine.getByRole("button", { name: "Claw Attack", exact: true })).toBeVisible();
    if (process.env.OTTE_E2E_EVIDENCE === "true") {
      await routine.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("resume-multiattack.png") });
    }
    await review("Claw", 2);
    await expect(routine).toContainText("Multiattack complete.");
    await expect(preview).toContainText("Standard Action already used");
    const saved = await page.request.get(tableApi + "/actors/" + bear.id);
    await expect(saved).toBeOK();
    expect((await saved.json()).data.rulesEngine.actionEconomy.standardActions[combat.id]).toMatchObject({
      actionsUsed: 1, uses: [{ multiattack: { picks: ["monster-bite-attack", "monster-claw-attack"], next: [] } }],
    });
  } finally {
    await table.remove();
  }
});
