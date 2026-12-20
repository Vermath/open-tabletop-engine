import { expect, test } from "@playwright/test";
import { expectEmberTable } from "./table-seats.js";

// Even a redundant video override moves this file to a separate worker group.
if (process.env.OTTE_RECORD_MOTION === "1") test.use({ video: "on" });

test("an outgoing tab and floating panel fade without retaining interactive controls", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo", exact: true }).click();
  await expectEmberTable(page);
  const tabs = page.getByRole("tablist", { name: "Inspector panels" });
  await expect(tabs.getByRole("tab", { name: "Actors", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.evaluate(() => {
    const exits: Array<{ label: string; inert: boolean; pointerEvents: string; opacity: number[] }> = [];
    Object.defineProperty(window, "verifiedInterfaceExits", { get: () => exits });
    // A busy browser can deliver animationstart after the node has left the
    // document. Inspect the actual CSS animation when the exit is committed.
    new MutationObserver((changes) => {
      for (const { target } of changes) {
        if (!(target instanceof HTMLElement) || !target.hasAttribute("data-interface-exit")) continue;
        const fade = target.getAnimations().find((effect) => effect instanceof CSSAnimation && effect.animationName === "interface-exit");
        const frames = fade?.effect instanceof KeyframeEffect && Number(fade.effect.getComputedTiming().activeDuration) > 0
          ? fade.effect.getKeyframes() : [];
        exits.push({
          label: target.getAttribute("aria-label") ?? target.className,
          inert: target.inert, pointerEvents: getComputedStyle(target).pointerEvents,
          opacity: frames.map((frame) => Number(frame.opacity)),
        });
      }
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["data-interface-exit"] });
  });
  await tabs.getByRole("tab", { name: "Chat", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Chat message" })).toBeVisible();
  await expect(page.getByRole("tabpanel")).toHaveCount(1);

  const launcher = page.getByRole("button", { name: "Soundboard", exact: true });
  const panel = page.getByRole("complementary", { name: "Soundboard", exact: true });
  const close = panel.getByRole("button", { name: "Close soundboard", exact: true });
  await launcher.press("Enter");
  await expect(close).toBeFocused();
  await close.press("Enter");
  await expect(launcher).toBeFocused();
  await expect(panel).toHaveCount(0);
  await expect(page.locator(".inspector-panel-content[data-interface-exit], .audio-soundboard")).toHaveCount(0);
  const outgoing = { inert: true, pointerEvents: "none", opacity: [1, 0] };
  expect(await page.evaluate(() => Reflect.get(window, "verifiedInterfaceExits"))).toEqual(expect.arrayContaining([
    { label: "inspector-panel-content", ...outgoing },
    { label: "Soundboard", ...outgoing },
  ]));

  await page.emulateMedia({ reducedMotion: "reduce" });
  await launcher.press("Enter");
  await expect(close).toBeFocused();
  expect(await panel.evaluate((element) => getComputedStyle(element).animationName)).toBe("none");
  await close.press("Enter");
  await expect(launcher).toBeFocused();
  await expect(page.locator(".audio-soundboard")).toHaveCount(0);
});
