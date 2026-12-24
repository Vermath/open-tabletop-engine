import { expect, test, type Page } from "@playwright/test";
import { battle } from "./turn-battle.js";

/** Remember every animation the board has played, since each one is gone in about a second. */
async function recordMoments(page: Page) {
  await expect(page.locator(".signal-layer")).toBeAttached();
  await page.locator(".signal-layer").evaluate((canvas) => {
    const seen: string[] = [];
    Object.assign(window, { otteMoments: seen });
    new MutationObserver(() => { if ((canvas as HTMLElement).dataset.cast) seen.push((canvas as HTMLElement).dataset.cast!); })
      .observe(canvas, { attributes: true, attributeFilter: ["data-cast"] });
  });
  return () => page.evaluate(() => (window as unknown as { otteMoments: string[] }).otteMoments);
}

for (const still of [false, true]) {
  test("a committed strike plays on the map, then its number appears" + (still ? " (reduced motion)" : ""), async ({ page }, info) => {
    test.slow();
    if (still) await page.emulateMedia({ reducedMotion: "reduce" });
    const { table, review, rollId, preview, action, combatants } = await battle(page, {
      class: "Fighter", level: 5, attributes: { strength: 18, dexterity: 12 },
    }, { name: "Longsword", data: { category: "weapon", weaponKind: "melee", damage: "1d8", damageType: "slashing", ability: "strength", equipped: true } });
    try {
      const played = await recordMoments(page);
      await (still ? expect(page.locator(".signal-layer")) : expect(page.locator(".signal-layer")).not).toHaveAttribute("data-still", "true");
      await action.selectOption(rollId);
      await preview.getByLabel("Action target actor").selectOption(combatants[1]!.actorId!);
      expect(await played()).toEqual([]);
      await review(rollId, "Longsword");
      await expect.poll(played).toContain("steel");
      if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("strike.png") });
      await expect(page.locator(".signal-layer")).not.toHaveAttribute("data-cast", /./);
    } finally {
      await table.remove();
    }
  });
}
