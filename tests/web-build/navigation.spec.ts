import { expect, test } from "@playwright/test";
import { capture } from "../e2e/map-drawing.js";

test("the workspace stays reachable across phone, tablet and desktop rotations", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Play the adventure" }).click();
  const modes = page.getByRole("group", { name: "Workspace mode" });
  const tools = page.getByRole("button", { name: "Tools", exact: true });
  const commands = page.getByRole("button", { name: "Open command palette" });
  await expect(modes.getByRole("button")).toHaveCount(4);
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [
    [320, 568], [360, 740], [390, 844], [640, 840], [641, 840], [768, 1024],
    [844, 390], [900, 640], [901, 640], [1024, 768], [1040, 760], [1041, 760], [1366, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => modes.getByRole("button").evaluateAll(buttons => buttons.flatMap(button => {
      const box = button.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      if (box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight &&
        (innerWidth > 1040 || (box.height >= 44 && box.width >= 44)) && button.contains(hit)) return [];
      return [button.textContent, box.toJSON()];
    })), { message: "Navigation hit areas at " + width }).toEqual([]);
    if (width <= 1040) {
      await expect(tools).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole("region", { name: "Demo mode" }).getByRole("button", { name: "Exit" })).toBeInViewport({ ratio: 1 });
      await expect(commands).toBeHidden();
    } else {
      await expect(tools).toBeHidden();
      await expect(commands).toBeInViewport({ ratio: 1 });
    }
    if (width === 844 || width === 901 || width === 1041) await capture(page, info, "vault-rotate-" + width);
  }
  await page.setViewportSize({ width: 320, height: 568 });
  await tools.click();
  await expect(commands).toBeInViewport({ ratio: 1 });
  await commands.click();
  await expect(page.getByRole("combobox", { name: "Command palette search" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(tools).toHaveAttribute("aria-expanded", "false");
  await tools.click();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(tools).toBeHidden();
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(tools).toHaveAttribute("aria-expanded", "false");
  await modes.getByRole("button", { name: "Manage" }).click();
  const manage = page.getByLabel("Manage workspace panel");
  await expect(manage.getByRole("button", { name: "Close", exact: true })).toBeInViewport({ ratio: 1 });
  for (const [width, height] of [[1024, 768], [1041, 760], [768, 1024], [844, 390], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    const layout = await manage.evaluate(panel => {
      const bounds = panel.getBoundingClientRect();
      const sections = panel.querySelector("nav")!;
      const content = panel.querySelector(".manage-category-content")!;
      const area = content.getBoundingClientRect();
      return {
        inset: bounds.left,
        coversWindow: bounds.right === innerWidth && bounds.top === 0 && bounds.bottom === innerHeight,
        opaque: getComputedStyle(panel).backgroundColor.startsWith("rgb("),
        fits: sections.scrollWidth <= sections.clientWidth + 1 && content.scrollWidth <= content.clientWidth + 1,
        usable: area.width >= bounds.width - 200 && area.height >= innerHeight * .45,
      };
    });
    expect(layout, "Manage workspace at " + width).toEqual({
      inset: width > 1040 ? 204 : 0, coversWindow: true, opaque: true, fits: true, usable: true,
    });
    await capture(page, info, "vault-manage-" + width);
  }
  await manage.getByRole("button", { name: "Close", exact: true }).click();
  await expect(modes.getByRole("button", { name: "Live Table" })).toHaveAttribute("aria-pressed", "true");
});
