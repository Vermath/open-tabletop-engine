import type { Page } from "@playwright/test";

/** Open the shortcut editor on a slot. With nothing pinned the bar offers the
 * character's own actions, so the way in is the pencil rather than an empty slot. */
export async function editHotbarSlot(page: Page, slot: number) {
  const bar = page.getByRole("group", { name: "Personal action hotbar" });
  const empty = bar.getByRole("button", { name: `Slot ${slot}: Assign` });
  const edit = bar.getByRole("button", { name: "Edit hotbar" });
  await empty.or(edit).first().waitFor();
  if (await empty.isVisible()) return empty.click();
  await edit.click();
  await page.getByRole("dialog", { name: "Edit hotbar" }).getByRole("combobox", { name: "Slot", exact: true }).selectOption({ index: slot - 1 });
}

/** Pins, levels, foreground and other board editors sit behind one button. */
export async function openBoardActions(page: Page) {
  const actions = page.getByRole("button", { name: "Board actions", exact: true });
  await actions.waitFor();
  if (await actions.getAttribute("aria-expanded") !== "true") await actions.click();
}

/** Rarely used map tools are in the toolbar's More menu. */
export async function openMoreTools(page: Page) {
  const more = page.locator(".toolbar .tool-more");
  if (await more.getAttribute("open") === null) await more.locator(":scope > summary").click();
  return more.locator(".tool-more-panel");
}
