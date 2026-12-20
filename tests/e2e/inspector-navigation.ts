import { expect, type Locator, type Page } from "@playwright/test";

export async function selectInspectorPanel(page: Page, name: string | RegExp) {
  const tabs = page.getByRole("tablist", { name: "Inspector panels" });
  const more = page.getByRole("button", { name: "More inspector panels" });
  const options = { name: name === "Chat" ? /^Chat(?: \(.+\))?$/ : name, exact: true };
  const tab = tabs.getByRole("tab", options);
  await expect(tab.or(more).first()).toBeVisible();
  if (await tab.isVisible()) await tab.click();
  else {
    await more.click();
    await page.getByRole("menu", { name: "More inspector panels" }).getByRole("menuitem", options).click();
  }
  await expect(tab).toHaveAttribute("aria-selected", "true");
  return tab;
}

/** A quick return can reuse the outgoing editor while it animates out.
 * Device recovery needs a fresh editor, with no in-memory state. */
export async function remountInspectorPanel(page: Page, name: string, via: string) {
  await selectInspectorPanel(page, via);
  await expect(page.getByRole("tabpanel", { name: via, exact: true })).toBeVisible();
  await expect(page.locator(".inspector-panel-content[data-interface-exit]")).toHaveCount(0);
  await selectInspectorPanel(page, name);
}

export function abilityRoll(stats: Locator, ability: string, action: "check" | "saving throw") {
  return stats.getByRole("button", { name: new RegExp("^Roll " + ability + " " + action + "\\b") });
}
