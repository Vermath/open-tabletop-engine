import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { devicePreference } from "./device-preference.js";
import { playPreferencesKey } from "./play-preferences.js";
import { TextSizePreference } from "./text-size.js";
import { indexOfflineTextSize, readOfflineTextSize, textSizeKey, validTextSize } from "./text-size-state.js";

const user = { id: "reader", createdAt: "2026-12-18" };
const key = textSizeKey(user);
const render = (visible = true, localDemo = false) =>
  renderToStaticMarkup(<TextSizePreference user={user} localDemo={localDemo} visible={visible} />);

afterEach(() => vi.unstubAllGlobals());

it("separates browser text size from account sync and replacement accounts", () => {
  const profile = playPreferencesKey(user);
  const settings = new Map([[profile, JSON.stringify({ sync: true })]]);
  const setItem = vi.fn((name: string, value: string) => settings.set(name, value));
  vi.stubGlobal("localStorage", { getItem: (name: string) => settings.get(name) ?? null, setItem });
  expect(render()).toContain('value="system" selected=""');
  expect(setItem).not.toHaveBeenCalled();
  const setting = devicePreference(key, "system", validTextSize);
  expect(setting.set("larger")).toBe(true);
  expect(render()).toContain('value="larger" selected=""');
  expect(render(false)).toBe("");
  expect(render(true, true)).toContain('value="system" selected=""');
  expect(setItem).toHaveBeenCalledExactlyOnceWith(key, '"larger"');
  expect(settings.get(profile)).toBe(JSON.stringify({ sync: true }));
  expect(textSizeKey({ ...user, id: "another" })).not.toBe(key);
  expect(textSizeKey({ ...user, createdAt: "later" })).not.toBe(key);
});

it("offers a labelled native selector and falls back to system size on untrusted or unavailable storage", () => {
  for (const size of ["compact", "system", "larger", "largest"]) expect(validTextSize(size)).toBe(true);
  for (const size of ["other", 10, null, {}, "toString", "__proto__"]) expect(validTextSize(size)).toBe(false);
  const getItem = vi.fn(() => JSON.stringify("other"));
  vi.stubGlobal("localStorage", { getItem });
  const markup = render();
  expect(markup).toMatch(/<label for="([^"]+)">Text size<\/label>.*<select id="\1" aria-describedby="\1-hint">/);
  expect(markup).toContain('value="system" selected=""');
  getItem.mockImplementation(() => { throw new Error("blocked"); });
  expect(render()).toBe(markup);
  getItem.mockClear();
  expect(render(true, true)).toContain("leave the demo or reload");
  expect(getItem).not.toHaveBeenCalled();
});

it("uses the same preference offline and never brings another account’s size into the active session", () => {
  const second = { id: "second", createdAt: "2026-12-19" };
  const settings = new Map([
    ["otte:userId", user.id], ["otte:sessionTransport", "cookie"],
    [key, '"largest"'], [textSizeKey(second), '"compact"'],
  ]);
  const setItem = vi.fn((name: string, value: string) => settings.set(name, value));
  vi.stubGlobal("localStorage", {
    getItem: (name: string) => settings.get(name) ?? null, setItem,
    removeItem: (name: string) => settings.delete(name),
  });
  indexOfflineTextSize(user);
  expect(setItem).toHaveBeenCalledExactlyOnceWith("otte:offline-text-generation:1", user.createdAt);
  expect(readOfflineTextSize()).toBe("largest");
  settings.set(key, '"larger"');
  expect(readOfflineTextSize()).toBe("larger");
  settings.delete(key);
  expect(readOfflineTextSize()).toBe("system");
  settings.set(key, '"largest"');
  settings.set("otte:userId", second.id);
  expect(readOfflineTextSize()).toBe("system");
  indexOfflineTextSize(second);
  indexOfflineTextSize(user); // an older tab must not replace the new lookup
  expect(readOfflineTextSize()).toBe("compact");
  settings.delete("otte:sessionTransport");
  expect(readOfflineTextSize()).toBe("system");
  settings.set("otte:sessionTransport", "cookie");
  settings.set(textSizeKey(second), '"unknown"');
  expect(readOfflineTextSize()).toBe("system");
  settings.set(textSizeKey(second), '"system"');
  indexOfflineTextSize(second);
  expect(settings.has("otte:offline-text-generation:1")).toBe(false);
  expect(settings.get(key)).toBe('"largest"');
  settings.clear();
  expect(readOfflineTextSize()).toBe("system");
  vi.stubGlobal("localStorage", undefined);
  expect(() => indexOfflineTextSize(user)).not.toThrow();
  expect(readOfflineTextSize()).toBe("system");
});
