import { afterEach, describe, expect, it, vi } from "vitest";
import { watchTableVisibility } from "./page-visibility.js";

describe("table page visibility", () => {
  afterEach(() => vi.unstubAllGlobals());

  function watch(hidden = false) {
    const tab = new EventTarget();
    const page = Object.assign(new EventTarget(), { hidden });
    vi.stubGlobal("window", tab);
    vi.stubGlobal("document", page);
    const updates: boolean[] = [];
    const stop = watchTableVisibility(visible => updates.push(visible));
    return { tab, page, updates, stop };
  }

  it("marks regular tab switches and a return from the back/forward cache", () => {
    const { tab, page, updates, stop } = watch();
    page.hidden = true;
    page.dispatchEvent(new Event("visibilitychange"));
    page.hidden = false;
    page.dispatchEvent(new Event("visibilitychange"));
    tab.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
    tab.dispatchEvent(new Event("pageshow"));
    stop();
    page.hidden = true;
    page.dispatchEvent(new Event("visibilitychange"));
    expect(updates).toEqual([true, false, true, false, true]);
  });

  it("reports a background tab once on mount, then wakes on the first visible event", () => {
    const { tab, page, updates, stop } = watch(true);
    tab.dispatchEvent(new Event("pageshow"));
    page.dispatchEvent(new Event("visibilitychange"));
    expect(updates).toEqual([false]);
    page.hidden = false;
    page.dispatchEvent(new Event("visibilitychange"));
    tab.dispatchEvent(new Event("pageshow"));
    expect(updates).toEqual([false, true]);
    stop();
  });

  it("stops before the final visibility event of a discarded Firefox tab", () => {
    const { tab, page, updates, stop } = watch();
    tab.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: false }));
    page.hidden = true;
    page.dispatchEvent(new Event("visibilitychange"));
    expect(updates).toEqual([true]);
    stop();
  });
});
