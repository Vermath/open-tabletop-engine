import { expectEmberTable, tableSeat } from "./table-seats.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { openMoreTools } from "./hotbar.js";

const built = process.env.OTTE_TEST_BUILT_WEB === "true";
const apiBaseUrl = built ? "" : `http://127.0.0.1:${process.env.OTTE_E2E_API_PORT ?? 4100}`;

async function openEmberTable(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign In" })).toBeVisible();
  const explore = page.getByRole("button", { name: "Explore demo" });
  if (built) {
    // Keep the production sign-in screen free of the development shortcut.
    await expect(explore).toHaveCount(0);
    // Start a new document so the seat setup runs before the app reads the hash.
    await page.goto("about:blank");
    await tableSeat(page, "gm", "/#/c/camp_demo/live/scn_vault_entry");
  } else {
    await explore.click();
    await expectEmberTable(page);
  }
  await expect(page.getByLabel("Current campaign", { exact: true })).toBeVisible();
}

async function tabUntilFocused(page: Page, target: Locator, attempts = 140): Promise<number> {
  await expect(target).toBeAttached();
  for (let index = 0; index < attempts; index += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return index;
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
  return attempts;
}

async function followSkipLink(page: Page, link: Locator, target: Locator) {
  await expect(link).toBeFocused();
  await expect(link).toBeInViewport({ ratio: .99 });
  expect(await link.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  })).toBe(true);
  const address = page.url();
  await page.keyboard.press("Enter");
  await expect(target).toBeFocused();
  expect(page.url()).toBe(address);
}

async function createSceneToken(page: Page, input: { name: string; x: number; y: number; ownerUserIds: string[]; actorId?: string }) {
  return page.evaluate(
    async ({ apiBaseUrl, input }) => {
      const sceneResponse = await fetch(`${apiBaseUrl}/api/v1/scenes/scn_vault_entry`, {
        credentials: "include"
      });
      if (!sceneResponse.ok) throw new Error(await sceneResponse.text());
      const scene = await sceneResponse.json() as { updatedAt?: string };
      if (!scene.updatedAt) throw new Error("Scene has no revision for token setup");
      const response = await fetch(`${apiBaseUrl}/api/v1/scenes/scn_vault_entry/tokens`, {
        method: "POST",
        credentials: "include",
        headers: {
          "content-type": "application/json",
          "idempotency-key": `e2e-token-create-${encodeURIComponent(input.name)}-${scene.updatedAt}`
        },
        body: JSON.stringify({ ...input, width: 50, height: 50, hidden: false, locked: false, disposition: "neutral", expectedUpdatedAt: scene.updatedAt })
      });
      if (!response.ok) throw new Error(await response.text());
      return response.json() as Promise<{ id: string; name: string; updatedAt: string }>;
    },
    { apiBaseUrl, input }
  );
}

async function deleteTokenById(page: Page, tokenId: string) {
  await page.evaluate(
    async ({ apiBaseUrl, tokenId }) => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const tokensResponse = await fetch(`${apiBaseUrl}/api/v1/scenes/scn_vault_entry/tokens`, {
          credentials: "include"
        });
        if (!tokensResponse.ok) throw new Error(await tokensResponse.text());
        const tokens = await tokensResponse.json() as Array<{ id: string; updatedAt: string }>;
        const token = tokens.find((candidate) => candidate.id === tokenId);
        if (!token) return;
        const response = await fetch(`${apiBaseUrl}/api/v1/tokens/${tokenId}?expectedUpdatedAt=${encodeURIComponent(token.updatedAt)}`, {
          method: "DELETE",
          credentials: "include",
          headers: {
            "idempotency-key": `e2e-token-delete-${tokenId}-${token.updatedAt}-${attempt}`
          }
        });
        if (!response.ok && response.status !== 404 && response.status !== 409) throw new Error(await response.text());
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(`Token ${tokenId} still exists after cleanup retries`);
    },
    { apiBaseUrl, tokenId }
  );
}

async function openInspectorPanel(page: Page, panelName: string) {
  const reopen = page.getByRole("button", { name: "Show inspector", exact: true });
  if (await reopen.isVisible()) await reopen.click();
  const visiblePanelName = panelName === "SDK" ? "Plugins" : panelName === "Content" ? "Assets" : panelName;
  await selectInspectorPanel(page, visiblePanelName);
}

function selectedActorPanel(page: Page) {
  return page.locator(".inspector");
}

async function openActorDisclosure(root: Locator, summaryText: string) {
  const details = root.locator("details.actor-detail-disclosure").filter({ hasText: summaryText }).first();
  await expect(details.locator(":scope > summary")).toBeVisible();
  const isOpen = await details.evaluate((element) => (element as HTMLDetailsElement).open);
  if (!isOpen) {
    await details.locator(":scope > summary").click();
  }
}

async function clickElement(locator: Locator) {
  await expect(locator).toBeVisible();
  await locator.evaluate((element) => (element as HTMLElement).click());
}

test("main tabletop controls expose accessible names and keyboard reachability", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openEmberTable(page);
  await expect(page.getByRole("main", { name: "OpenTabletop workspace" })).toBeVisible();
  const campaigns = page.getByRole("navigation", { name: "Campaigns" });
  const switcher = page.getByLabel("Switch campaign: The Ember Vault", { exact: true });
  // With multiple campaigns the same navigation lives in a keyboard disclosure.
  const collapsed = await switcher.isVisible();
  if (collapsed) await switcher.press("Enter");
  await expect(campaigns).toBeVisible();
  const current = campaigns.getByRole("button", { name: "The Ember Vault", exact: true });
  await expect(current).toHaveAttribute("aria-pressed", "true");
  if (collapsed) {
    await current.press("Escape");
    await expect(campaigns).toBeHidden();
    await expect(switcher).toBeFocused();
  }
  await expect(page.getByRole("button", { name: "Live Table", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Prep", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("button", { name: "Add token" })).toBeVisible();
  await openInspectorPanel(page, "Chat");
  await expect(page.getByRole("textbox", { name: "Chat message" })).toBeVisible();

  const unnamedControls = await page.evaluate(() => {
    function isVisible(element: Element): boolean {
      const htmlElement = element as HTMLElement;
      const rect = htmlElement.getBoundingClientRect();
      const style = window.getComputedStyle(htmlElement);
      return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
    }

    function labelText(element: Element): string {
      if (!(element instanceof HTMLElement)) return "";
      const id = element.id;
      const ariaLabel = element.getAttribute("aria-label") ?? "";
      const ariaLabelledBy = element.getAttribute("aria-labelledby");
      const labelledByText = ariaLabelledBy
        ?.split(/\s+/)
        .map((labelId) => document.getElementById(labelId)?.textContent?.trim() ?? "")
        .join(" ");
      const wrappingLabel = element.closest("label")?.textContent?.trim() ?? "";
      const explicitLabel = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`)?.textContent?.trim() ?? "" : "";
      const text = element.textContent?.trim() ?? "";
      const placeholder = element.getAttribute("placeholder") ?? "";
      return [ariaLabel, labelledByText, explicitLabel, wrappingLabel, text, placeholder].find((value) => value?.trim()) ?? "";
    }

    return Array.from(document.querySelectorAll("button, input, select, textarea, a[href]"))
      .filter((element) => !(element instanceof HTMLInputElement && element.type === "hidden"))
      .filter(isVisible)
      .filter((element) => !labelText(element))
      .map((element) => ({
        tag: element.tagName.toLowerCase(),
        type: element.getAttribute("type") ?? "",
        className: element.getAttribute("class") ?? ""
      }));
  });
  expect(unnamedControls).toEqual([]);

  const toolbar = page.locator(".toolbar");
  await expect(toolbar.getByRole("button", { name: "Select", exact: true })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "Reveal fog" })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "Area template" })).toBeVisible();
  await expect((await openMoreTools(page)).getByRole("button", { name: "Delete annotation" })).toBeVisible();
  await page.keyboard.press("Escape");

  const keyboardBoard = page.getByRole("group", { name: /interactive battle map/ });
  await expect(keyboardBoard).toHaveAttribute("aria-keyshortcuts", /ArrowUp.*Enter.*Escape/);
  await toolbar.getByRole("button", { name: "Ruler", exact: true }).click();
  await keyboardBoard.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page.locator(".annotation-layer.keyboard-preview.complete")).toBeVisible();
  await expect(page.locator(".scene-viewport .sr-only[role='status']")).toContainText(/measurement complete/);
  await page.keyboard.press("Escape");
  await expect(page.locator(".annotation-layer.keyboard-preview.complete")).toHaveCount(0);
  await toolbar.getByRole("button", { name: "Select", exact: true }).click();

  const duplicateIds = await page.evaluate(() => {
    const seen = new Set<string>();
    const duplicates = new Set<string>();
    for (const element of Array.from(document.querySelectorAll("[id]"))) {
      const id = element.id.trim();
      if (!id) continue;
      if (seen.has(id)) duplicates.add(id);
      seen.add(id);
    }
    return Array.from(duplicates).sort();
  });
  expect(duplicateIds).toEqual([]);

  const { lowContrastSamples, placeholders } = await page.evaluate(() => {
    function parseRgb(value: string): [number, number, number, number] | undefined {
      const match = value.match(/rgba?\(([^)]+)\)/);
      if (!match) return undefined;
      const parts = match[1]!.split(",").map((part) => part.trim());
      const alpha = parts[3] === undefined ? 1 : Number(parts[3]);
      return [Number(parts[0]), Number(parts[1]), Number(parts[2]), Number.isFinite(alpha) ? alpha : 1];
    }

    function channel(value: number): number {
      const normalized = value / 255;
      return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
    }

    function luminance(rgb: [number, number, number]): number {
      return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
    }

    function contrast(foreground: [number, number, number], background: [number, number, number]): number {
      const lighter = Math.max(luminance(foreground), luminance(background));
      const darker = Math.min(luminance(foreground), luminance(background));
      return (lighter + 0.05) / (darker + 0.05);
    }

    function blend([red, green, blue, alpha]: [number, number, number, number], background: [number, number, number]): [number, number, number] {
      return [
        red * alpha + background[0] * (1 - alpha),
        green * alpha + background[1] * (1 - alpha),
        blue * alpha + background[2] * (1 - alpha)
      ];
    }

    function effectiveBackground(element: Element): [number, number, number] {
      const layers: Array<[number, number, number, number]> = [];
      let current: Element | null = element;
      while (current) {
        const parsed = parseRgb(window.getComputedStyle(current).backgroundColor);
        if (parsed && parsed[3] > 0) {
          layers.push(parsed);
          if (parsed[3] >= 1) break;
        }
        current = current.parentElement;
      }
      let composite: [number, number, number] = [255, 255, 255];
      for (let index = layers.length - 1; index >= 0; index -= 1) {
        composite = blend(layers[index]!, composite);
      }
      return composite;
    }

    function isVisible(element: Element): boolean {
      const htmlElement = element as HTMLElement;
      const rect = htmlElement.getBoundingClientRect();
      const style = window.getComputedStyle(htmlElement);
      return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
    }

    const placeholders = Array.from(document.querySelectorAll("input:enabled:placeholder-shown, textarea:enabled:placeholder-shown"))
      .filter(isVisible)
      .map((element) => {
        const style = window.getComputedStyle(element, "::placeholder");
        const [red, green, blue, alpha] = parseRgb(style.color) ?? [0, 0, 0, 0];
        const background = effectiveBackground(element);
        const foreground = blend([red, green, blue, alpha * Number(style.opacity)], background);
        const name = element.getAttribute("aria-label") ?? element.getAttribute("placeholder");
        return { name, ratio: contrast(foreground, background) };
      });
    const lowContrastSamples = Array.from(document.querySelectorAll("button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], .status-pill, .metric-card, .nav-item, .tab"))
      .filter(isVisible)
      .filter((element) => (element.textContent ?? element.getAttribute("aria-label") ?? element.getAttribute("title") ?? "").trim().length > 0)
      .map((element) => {
        const style = window.getComputedStyle(element);
        const color = parseRgb(style.color);
        if (!color) return undefined;
        const ratio = contrast([color[0], color[1], color[2]], effectiveBackground(element));
        return {
          tag: element.tagName.toLowerCase(),
          className: element.getAttribute("class") ?? "",
          text: (element.textContent ?? element.getAttribute("aria-label") ?? element.getAttribute("title") ?? "").trim().slice(0, 80),
          ratio: Number(ratio.toFixed(2))
        };
      })
      .filter((sample): sample is { tag: string; className: string; text: string; ratio: number } => Boolean(sample))
      .filter((sample) => sample.ratio < 4.5)
      .slice(0, 10);
    return { lowContrastSamples, placeholders };
  });
  expect(lowContrastSamples).toEqual([]);
  expect(placeholders.map(({ name }) => name)).toContain("Chat message");
  expect(placeholders.filter(({ ratio }) => !(ratio >= 4.5))).toEqual([]);

  const addToken = page.getByRole("button", { name: "Add token" });
  for (let attempts = 0; attempts < 80; attempts += 1) {
    if (await addToken.evaluate((element) => element === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(addToken).toBeFocused();
  await expect(addToken).toHaveCSS("outline-style", "solid");
  await expect(addToken).not.toHaveCSS("box-shadow", "none");

  const reducedMotionDurations = await addToken.evaluate((element) =>
    window.getComputedStyle(element).transitionDuration.split(",").map((duration) => duration.trim())
  );
  const longestReducedMotionMs = Math.max(
    ...reducedMotionDurations.map((duration) =>
      duration.endsWith("ms") ? Number(duration.slice(0, -2)) : Number(duration.slice(0, -1)) * 1000
    )
  );
  expect(longestReducedMotionMs).toBeLessThanOrEqual(0.01);

  const chatCommandLine = page.getByRole("textbox", { name: "Chat message" });
  await chatCommandLine.focus();
  await expect(chatCommandLine).toBeFocused();
  await chatCommandLine.fill("/roll 1d20");
  await page.getByRole("button", { name: "Send chat command" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Rolled \d+$/ })).toBeVisible();

  const chatTab = page.getByRole("tab", { name: "Chat", exact: true });
  await chatTab.focus();
  await expect(chatTab).toBeFocused();
  await chatTab.press("Enter");
  await expect(page.locator('[aria-label="Chat messages"]')).toBeVisible();
});

test("advanced panels expose labelled controls and keyboard focus states", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openEmberTable(page);

  await openInspectorPanel(page, "Chat");
  const chatCommandLine = page.getByRole("textbox", { name: "Chat message" });
  await expect(chatCommandLine).toBeVisible();
  await chatCommandLine.focus();
  await expect(chatCommandLine).toBeFocused();
  await chatCommandLine.fill("/gm accessibility review prompt");
  await expect(chatCommandLine).toHaveValue("/gm accessibility review prompt");

  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await selectInspectorPanel(page, "Assets");
  const assetSearch = page.getByRole("textbox", { name: "Asset search" });
  await expect(page.locator('[aria-label="Asset quota management"]')).toContainText("Quota policy");
  await assetSearch.focus();
  await expect(assetSearch).toBeFocused();
  await assetSearch.fill("vault");
  await expect(assetSearch).toHaveValue("vault");

  const aiAgentToggle = page.getByRole("button", { name: "AI Agent", exact: true });
  await aiAgentToggle.click();
  const aiAgent = page.getByRole("complementary", { name: "AI Agent" });
  const aiPrompt = aiAgent.getByLabel("AI Agent prompt");
  await expect(aiPrompt).toBeFocused();
  await aiPrompt.fill("accessibility review prompt");
  await expect(aiPrompt).toHaveValue("accessibility review prompt");
  await aiPrompt.press("Escape");
  await expect(aiAgent).toBeHidden();
  await expect(aiAgentToggle).toBeFocused();

  // Palette cleanup restores its opener before the destination takes focus.
  await page.getByRole("button", { name: "Prep", exact: true }).press("Control+k");
  const search = page.getByRole("combobox", { name: "Command palette search" });
  await search.fill("Open AI Agent");
  await search.press("Enter");
  await expect(aiPrompt).toBeFocused();
  await aiPrompt.press("Escape");
  await expect(aiAgent).toBeHidden();

  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await openInspectorPanel(page, "SDK");
  const pluginSearch = page.getByRole("textbox", { name: "Plugin marketplace search" });
  await expect(page.getByRole("region", { name: "Plugin marketplace filters" })).toBeVisible();
  await pluginSearch.focus();
  await expect(pluginSearch).toBeFocused();
  await pluginSearch.fill("versioned");
  await expect(page.locator("article", { hasText: "Versioned Browser Plugin" })).toBeVisible();
  await expect(page.locator("article", { hasText: "Example Macro Plugin" })).toHaveCount(0);
});

async function selectInspectorPanelWithKeyboard(page: Page, name: string) {
  const tab = page.getByRole("tablist", { name: "Inspector panels" }).getByRole("tab", { name, exact: true });
  if (await tab.isVisible()) {
    await tab.press("Enter");
  } else {
    const more = page.getByRole("button", { name: "More inspector panels" });
    await tabUntilFocused(page, more);
    await more.press("ArrowDown");
    const option = page.getByRole("menu", { name: "More inspector panels" }).getByRole("menuitem", { name, exact: true });
    await option.press("Enter");
  }
  await expect(tab).toBeFocused();
}

test("multi-panel keyboard journey remains operable without pointer input", async ({ page, browserName }, info) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openEmberTable(page);

  const nav = page.getByRole("tablist", { name: "Inspector panels" });
  let focusedTab = nav.getByRole("tab", { name: "Actors", exact: true });
  const jump = (name: string) => page.getByRole("link", { name, exact: true });
  const start = jump("Skip to inspector");
  const toInspector = await tabUntilFocused(page, start, 3);
  if (process.env.OTTE_E2E_EVIDENCE === "true") await page.screenshot({ path: info.outputPath("keyboard-table-entry.png") });
  await followSkipLink(page, start, focusedTab);
  await page.keyboard.press("Shift+Tab");
  const board = page.getByRole("group", { name: "Vault Entry interactive battle map" });
  await followSkipLink(page, jump("Back to map"), board);
  await page.keyboard.press("Shift+Tab");
  await followSkipLink(page, jump("Back to inspector"), focusedTab);
  for (const name of ["Compendium", "Handouts", "Journal", "Search"]) {
    await focusedTab.press("ArrowRight");
    focusedTab = nav.getByRole("tab", { name, exact: true });
    await expect(focusedTab).toBeFocused();
    await expect(focusedTab).toHaveAttribute("aria-selected", "true");
  }
  await expect(page.getByRole("region", { name: "Campaign Search" })).toBeVisible();
  await focusedTab.press("ArrowRight");
  await expect(nav.getByRole("tab", { name: /^Chat/ })).toBeFocused();
  await expect(page.locator('[aria-label="Chat messages"]')).toBeVisible();

  const chatCommandLine = page.getByRole("textbox", { name: "Chat message" });
  const skipChat = jump("Skip to chat message");
  const toComposer = await tabUntilFocused(page, skipChat, 5);
  if (process.env.OTTE_E2E_EVIDENCE === "true") {
    console.info("Table keyboard path", { toInspector, toComposer });
    await page.screenshot({ path: info.outputPath("keyboard-chat-entry.png") });
  }
  await followSkipLink(page, skipChat, chatCommandLine);
  await chatCommandLine.fill("Valen");
  await expect(chatCommandLine).toHaveValue("Valen");

  const prepWorkspace = page.getByRole("button", { name: "Prep", exact: true });
  if (browserName === "firefox") {
    // Firefox can cycle back to chat after Send instead of wrapping to the workspace buttons.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Send chat command" })).toBeFocused();
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("combobox", { name: "Command palette search" })).toBeFocused();
    await page.keyboard.insertText("Go to Prep");
    await expect(page.getByRole("listbox", { name: "Command results" }).getByRole("option").first()).toContainText("Go to Prep");
  } else {
    await tabUntilFocused(page, prepWorkspace);
  }
  await page.keyboard.press("Enter");
  await expect(prepWorkspace).toHaveAttribute("aria-pressed", "true");

  await selectInspectorPanelWithKeyboard(page, "Assets");
  await expect(page.getByRole("region", { name: "Asset library" })).toBeVisible();

  const assetSearch = page.getByRole("textbox", { name: "Asset search" });
  await tabUntilFocused(page, assetSearch);
  await assetSearch.fill("vault");
  await expect(assetSearch).toHaveValue("vault");

  await nav.getByRole("tab", { name: "Assets", exact: true }).press("ArrowRight");
  await expect(nav.getByRole("tab", { name: "Plugins", exact: true })).toBeFocused();
  await expect(page.getByRole("region", { name: "Plugin marketplace filters" })).toBeVisible();
  await expect(jump("Skip to map")).toHaveCount(0);
  await expect(jump("Back to map")).toHaveCount(0);

  const pluginSearch = page.getByRole("textbox", { name: "Plugin marketplace search" });
  await tabUntilFocused(page, pluginSearch);
  await pluginSearch.fill("versioned");
  await expect(page.locator("article", { hasText: "Versioned Browser Plugin" })).toBeVisible();
});

test("desktop map focus mode moves and restores keyboard focus", async ({ page }) => {
  await openEmberTable(page);

  const journalTab = await selectInspectorPanel(page, "Journal");
  await journalTab.focus();
  await journalTab.press("f");
  const shell = page.getByRole("main", { name: "OpenTabletop workspace" });
  await expect(shell).toHaveAttribute("data-table-focus", "true");
  await expect(page.getByRole("link", { name: "Skip to inspector" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Back to inspector" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Exit map focus mode" })).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(shell).not.toHaveAttribute("data-table-focus", "true");
  await expect(journalTab).toBeFocused();

  // Move as soon as the layout changes, before a queued animation frame can
  // pull focus back to the old control. Both entering and leaving matter.
  const token = page.locator('.scene-board [data-token-id="tok_valen"]');
  const exit = page.getByRole("button", { name: "Exit map focus mode" });
  for (const [trigger, key] of [[journalTab, "f"], [exit, "Escape"]] as const) {
    await trigger.focus();
    await token.evaluate(node => {
      const observer = new MutationObserver(() => {
        observer.disconnect();
        node.focus({ preventScroll: true });
      });
      observer.observe(node.closest("main")!, { attributeFilter: ["data-table-focus"] });
    });
    await trigger.press(key);
    await expect(exit).toHaveCount(key === "f" ? 1 : 0);
    const keptFocus = await token.evaluate(node => new Promise<boolean>(done =>
      requestAnimationFrame(() => requestAnimationFrame(() => done(node === document.activeElement)))));
    expect.soft(keptFocus, "The map kept the player's new focus after " + key).toBe(true);
  }

  // Closing the command palette can restore its own opener. The chosen
  // destination must still receive keyboard focus.
  await token.press("Control+k");
  const search = page.getByRole("combobox", { name: "Command palette search" });
  await search.fill("Focus the map");
  await search.press("Enter");
  await expect(exit).toBeFocused();
});

test("map focus on a short phone returns to the full-screen sheet and its keyboard target", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await tableSeat(page, "player");
  await page.getByRole("button", { name: "Sheet · full screen", exact: true }).press("Enter");
  const actors = page.getByRole("tablist", { name: "Inspector panels" }).getByRole("tab", { name: "Actors" });
  const scene = page.locator("#scene-workspace");
  const exit = page.getByRole("button", { name: "Exit map focus mode" });
  await expect(scene).toBeHidden();
  await actors.press("f");
  await expect(exit).toBeFocused();
  await expect(scene).toBeVisible();
  await exit.press("Escape");
  await expect(actors).toBeFocused();
  await expect(scene).toBeHidden();

  // A taller screen allows splitting, but focus mode must preserve the player's choice.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Split view with Sheet" })).toBeVisible();
  await expect(scene).toBeHidden();
});

test("actor sheet targeting controls expose screen-reader structure", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openEmberTable(page);
  await expect(page.getByRole("tablist", { name: "Actor sheet views" })).toBeVisible();

  const valen = page.getByRole("region", { name: "Party" }).getByRole("button", { name: "Valen Ash Fighter", exact: true });
  await valen.press("Enter");
  await expect(valen).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Sheet", exact: true }).click();
  const fullSheet = page.getByRole("dialog", { name: "Valen Ash" });
  await expect(fullSheet).toBeVisible();
  await expect(fullSheet.getByRole("region", { name: "Full sheet stats" }).getByLabel(/^Hit points/i)).toBeVisible();
  await expect(fullSheet.getByRole("region", { name: "Full sheet actions" })).toBeVisible();
  await expect(fullSheet.getByRole("region", { name: "Full sheet targeting" })).toContainText("Action target");
  await fullSheet.getByRole("button", { name: "Close full character sheet" }).focus();
  await expect(fullSheet.getByRole("button", { name: "Close full character sheet" })).toBeFocused();
  await fullSheet.getByRole("button", { name: "Close full character sheet" }).press("Enter");
  await expect(fullSheet).toHaveCount(0);

  const actorPanel = selectedActorPanel(page);
  await openActorDisclosure(actorPanel, "Token settings");
  const targetManager = page.getByRole("region", { name: "Canvas target manager" });
  await expect(targetManager).toBeVisible();
  await expect(targetManager.getByRole("group", { name: "Canvas target area" })).toBeVisible();
  await expect(targetManager.getByRole("status", { name: "Target area preview" })).toContainText("tokens in area");
  await expect(targetManager.getByRole("status", { name: "Latest drawing lasso preview" })).toContainText("Draw a lasso");

  const targetAreaX = targetManager.getByRole("spinbutton", { name: "Target area x" });
  await targetAreaX.focus();
  await expect(targetAreaX).toBeFocused();
  await targetAreaX.fill("10");
  await expect(targetAreaX).toHaveValue("10");

  await page.getByRole("tab", { name: "Loadout" }).focus();
  await expect(page.getByRole("tab", { name: "Loadout" })).toBeFocused();
  await page.getByRole("tab", { name: "Loadout" }).press("Enter");
  await expect(page.getByRole("region", { name: "Actor loadout sheet" })).toBeVisible();
});

test("destructive token dialog supports screen-reader and keyboard flow", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openEmberTable(page);
  const token = await createSceneToken(page, { name: "E2E Delete Target", actorId: "act_valen", x: 420, y: 360, ownerUserIds: ["usr_demo_player"] });
  try {
    await page.reload();
    await page.getByRole("button", { name: "Token E2E Delete Target" }).click();
    const actorPanel = selectedActorPanel(page);
    await openActorDisclosure(actorPanel, "Token settings");
    await clickElement(page.getByRole("button", { name: "Delete Token" }));

    const dialog = page.getByRole("dialog", { name: "Confirm token deletion" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(`Delete ${token.name} from Vault Entry`);
    await expect(page.getByRole("button", { name: "Confirm Delete Token" })).toBeFocused();

    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Confirm Delete Token" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    await clickElement(page.getByRole("button", { name: "Delete Token" }));
    await expect(page.getByRole("dialog", { name: "Confirm token deletion" })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status").filter({ hasText: "Token deleted" }).first()).toBeVisible();
  } finally {
    await deleteTokenById(page, token.id).catch(() => undefined);
  }
});

for (const seat of ["gm", "player"] as const) {
  test(`My notes keeps keyboard focus from quick entry through review for the ${seat}`, async ({ page }, info) => {
    test.setTimeout(90_000);
    await tableSeat(page, seat);
    const keys = page.keyboard;
    await keys.press("Control+k");
    await expect(page.getByRole("combobox", { name: "Command palette search" })).toBeFocused();
    await keys.insertText("private notes");
    await expect(page.getByRole("listbox", { name: "Command results" }).getByRole("option").first()).toContainText("My notes");
    await keys.press("Enter");
    const dialog = page.getByRole("dialog", { name: "My notes" });
    const note = dialog.getByRole("textbox", { name: "Personal note", exact: true });
    const entries = dialog.getByRole("list", { name: "Personal notes" });
    const button = (name: string) => dialog.getByRole("button", { name, exact: true });
    const launcher = page.getByRole("button", { name: "My notes", exact: true });
    await expect(note).toBeFocused({ timeout: 15_000 });
    await expect(note).toHaveAttribute("aria-keyshortcuts", "Control+Enter Meta+Enter");
    await keys.insertText("Ask about the north door");
    if (process.env.OTTE_E2E_EVIDENCE === "true") {
      await page.screenshot({ path: info.outputPath("keyboard-private-notes.png"), animations: "disabled" });
    }
    await keys.press("Control+Enter");
    await expect(entries).toContainText("Ask about the north door");
    await expect(note).toBeFocused();
    await keys.press("Escape");
    await expect(launcher).toBeFocused();
    await keys.press("Enter");
    await expect(note).toBeFocused();

    if (seat === "gm") {
      await keys.press("Shift+Tab");
      await keys.press("Shift+Tab");
      await expect(button("Files and storage")).toBeFocused();
      await keys.press("Enter");
      await tabUntilFocused(page, button("Use session only"), 3);
      await keys.press("Enter");
      await expect(button("Cancel")).toBeFocused();
      await expect(button("Cancel")).toHaveAccessibleDescription(/Delete the browser copy/);
      await keys.press("Escape");
      await expect(button("Use session only")).toBeFocused();
      await keys.press("Escape");
      await expect(note).toBeFocused();
    } else {
      await tabUntilFocused(page, button("Edit note"), 10);
      await keys.press("Enter");
      await expect(note).toBeFocused();
      await keys.press("Control+a");
      await keys.insertText("The north door is locked");
      await tabUntilFocused(page, button("Save edit"), 5);
      await keys.press("Enter");
      await expect(note).toBeFocused();
      await expect(entries).toContainText("The north door is locked");
      await tabUntilFocused(page, button("Delete note"), 10);
      await keys.press("Enter");
      await expect(button("Keep")).toBeFocused();
      await keys.press("Escape");
      await expect(button("Delete note")).toBeFocused();
      await keys.press("Enter");
      await keys.press("Tab");
      await expect(button("Delete")).toBeFocused();
      await keys.press("Enter");
      await expect(note).toBeFocused();
      await expect(entries.getByRole("listitem")).toHaveCount(0);
    }
    await keys.press("Escape");
    await expect(launcher).toBeFocused();
  });
}
