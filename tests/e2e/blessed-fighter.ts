import { expect, type Page } from "@playwright/test";
import type { Actor, Scene } from "../../packages/core/src/types.js";
import { placeSceneToken } from "./active-scene-fixture.js";
import { tableApi } from "./table-seats.js";

export async function createBlessedFighter(gm: Page, campaignUrl: string) {
  const ownerUserId = "usr_demo_player";
  const created = await gm.request.post(campaignUrl + "/systems/dnd-5e-srd/characters", {
    headers: { "idempotency-key": crypto.randomUUID() },
    data: { templateId: "fighter", name: "Valen Ash", ownerUserId },
  });
  await expect(created).toBeOK();
  const { actor } = await created.json() as { actor: Actor };
  const updated = await gm.request.patch(tableApi + "/actors/" + actor.id, {
    headers: { "idempotency-key": crypto.randomUUID() },
    data: {
      expectedUpdatedAt: actor.updatedAt, data: { ...actor.data, conditions: ["blessed", "prone"] },
      manualOverrideReason: "Start the fighter prone with a blessing on saving throws",
    },
  });
  await expect(updated).toBeOK();
  const scenes = await gm.request.get(campaignUrl + "/scenes");
  await expect(scenes).toBeOK();
  const scene = (await scenes.json() as Scene[]).find(row => row.active)!;
  await placeSceneToken(gm.request, scene.id, {
    name: actor.name, actorId: actor.id, ownerUserIds: [ownerUserId], x: 700, y: 550,
  });
  return await updated.json() as Actor;
}

export async function expectWholeRollLabels(page: Page) {
  const buttons = page.locator(".ability-roll-actions button:not([data-roll-mode])");
  await expect(buttons.first()).toBeVisible();
  await expect(buttons.filter({ hasText: /Save.*1d4/ })).toHaveCount(6);
  // Label and modifier can stack on a phone, but neither should split in two.
  expect(await buttons.evaluateAll(rows => rows.flatMap(button => {
    if (button.scrollWidth > button.clientWidth + 1) return [button.getAttribute("aria-label")];
    const range = document.createRange();
    for (const label of [button.firstChild, button.querySelector("strong")?.firstChild]) {
      if (!label) continue;
      range.selectNodeContents(label);
      if (range.getClientRects().length > 1) return [button.getAttribute("aria-label")];
    }
    return [];
  }))).toEqual([]);
}
