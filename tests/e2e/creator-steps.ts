import { expect, type Locator } from "@playwright/test";

export type CreatorStepName = "Class" | "Species" | "Background" | "Abilities" | "Skills" | "Spells" | "Equipment" | "Finish";

/** Open a page of the character creator from its list of steps. */
export async function openCreatorStep(dialog: Locator, step: CreatorStepName): Promise<void> {
  await dialog.locator(".creator-steps").getByRole("button", { name: new RegExp("^" + step) }).click();
  await expect(dialog.getByRole("group", { name: step + " choices", exact: true })).toBeVisible();
}

/** Every group of picks shows how many are chosen, such as "Fighter class skills (0/2)". */
export async function satisfyCountedCheckboxGroups(dialog: Locator): Promise<void> {
  const groups = dialog.locator("fieldset");
  for (let groupIndex = 0; groupIndex < await groups.count(); groupIndex += 1) {
    const group = groups.nth(groupIndex);
    const legend = (await group.locator("legend").first().textContent()) ?? "";
    const counts = legend.match(/\((\d+)\/(\d+)\)/);
    if (!counts) continue;
    let selected = Number(counts[1]);
    const required = Number(counts[2]);
    while (selected < required) {
      const choice = group.locator('input[type="checkbox"]:not(:checked):not(:disabled)').first();
      await expect(choice, `available choice for ${legend}`).toBeVisible();
      await choice.check();
      selected += 1;
    }
  }
}

/** Pick any valid option for everything still open, then stop on Finish. */
export async function finishCreatorChoices(dialog: Locator): Promise<void> {
  for (const step of ["Skills", "Spells", "Equipment"] as const) {
    if (!await dialog.locator(".creator-steps").getByRole("button", { name: new RegExp("^" + step) }).count()) continue;
    await openCreatorStep(dialog, step);
    const tool = dialog.getByRole("combobox", { name: "Background tool proficiency" });
    if (await tool.count()) await tool.selectOption({ index: 1 });
    await satisfyCountedCheckboxGroups(dialog);
    await expect(dialog.locator(".creator-validation")).toHaveCount(0);
  }
  await openCreatorStep(dialog, "Finish");
}
