import { expect, type Locator, type Page } from "@playwright/test";

/** Native details opens before the browser queues its toggle notification. */
export async function expectImmediateEscape(summary: Locator) {
  const result = await summary.evaluate((trigger) => {
    const details = trigger.closest("details");
    if (!(trigger instanceof HTMLElement) || !details || details.open) throw new Error("Expected a closed disclosure");
    trigger.click();
    const opened = details.open;
    details.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    return { opened, closed: !details.open, focusReturned: document.activeElement === trigger };
  });
  expect(result).toEqual({ opened: true, closed: true, focusReturned: true });
  await expect(summary).toBeFocused();
  await expect(summary.locator("..")).not.toHaveAttribute("open");
}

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

/** Chat launchers use a translucent hover fill. Nested primary actions need a solid fill. */
export async function expectReadablePrimaryHover(button: Locator) {
  await expect(button).toBeEnabled();
  await button.hover();
  const { hovered, color, background } = await button.evaluate(async (element) => {
    const transitions = element.getAnimations().filter((animation) => animation instanceof CSSTransition);
    await Promise.allSettled(transitions.map((animation) => animation.finished));
    const style = getComputedStyle(element);
    return { hovered: element.matches(":hover"), color: style.color, background: style.backgroundColor };
  });
  expect(hovered).toBe(true);
  function luminance(value: string) {
    const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(value);
    if (!match) throw new Error("Expected an opaque primary button color, got " + value);
    const channel = (part: string) => {
      const c = Number(part) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(match[1]!) + 0.7152 * channel(match[2]!) + 0.0722 * channel(match[3]!);
  }
  const text = luminance(color);
  const fill = luminance(background);
  const ratio = (Math.max(text, fill) + 0.05) / (Math.min(text, fill) + 0.05);
  expect(ratio, `Hovered label ${color} on ${background}`).toBeGreaterThanOrEqual(4.5);
}
