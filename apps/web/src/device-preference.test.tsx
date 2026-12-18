import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { devicePreference, devicePreferenceKey, readDevicePreference, useDevicePreference, writeDevicePreference } from "./device-preference.js";

const valid = (value: unknown): value is number => typeof value === "number" && value >= 1 && value <= 6;
const key = devicePreferenceKey("size", "campaign", "reader", "map");
function browser() {
  const data = new Map<string, string>();
  const storage = {
    getItem: vi.fn((name: string) => data.get(name) ?? null),
    setItem: vi.fn((name: string, value: string) => data.set(name, value)),
  };
  vi.stubGlobal("localStorage", storage);
  return { storage, data };
}

afterEach(() => vi.unstubAllGlobals());

describe("device view settings", () => {
  it("restores validated values without writes on mount and separates accounts and scenes", () => {
    const { storage, data } = browser();
    data.set(key, "3");
    function Panel() {
      const [n] = useDevicePreference(key, 1, valid);
      return <span>{n}</span>;
    }
    expect(renderToStaticMarkup(<Panel />)).toBe("<span>3</span>");
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(readDevicePreference(devicePreferenceKey("size", "campaign", "someone", "map"), valid)).toBeUndefined();
    expect(readDevicePreference(devicePreferenceKey("size", "campaign", "reader", "map2"), valid)).toBeUndefined();
    expect(devicePreferenceKey("a", "b:c", "d")).not.toBe(devicePreferenceKey("a", "b", "c:d"));
  });

  it("keeps live changes responsive when storage is blocked and avoids writing preview state", () => {
    const { storage } = browser();
    storage.getItem.mockImplementation(() => { throw new Error("blocked"); });
    storage.setItem.mockImplementation(() => { throw new Error("blocked"); });
    const local = devicePreference(key, 1, valid);
    const notify = vi.fn();
    const stop = local.subscribe(notify);
    local.set((n) => n + 1);
    local.set(2);
    stop();
    local.set(4);
    expect(notify).toHaveBeenCalledOnce();
    expect(local.get()).toBe(4);
    const preview = devicePreference(undefined, 1, valid);
    preview.set(5);
    expect(preview.get()).toBe(5);
    expect(storage.getItem).toHaveBeenCalledOnce();
    expect(storage.setItem).toHaveBeenCalledTimes(2);
  });

  it("ignores corrupted and oversized data, and only overwrites it on an explicit change", () => {
    const { data } = browser();
    for (const raw of ["oops", "{}", "999", " ".repeat(16384) + "1"]) {
      data.set(key, raw);
      const preference = devicePreference(key, 1, valid);
      expect(preference.get()).toBe(1);
      expect(data.get(key)).toBe(raw);
      expect(writeDevicePreference(key, "x".repeat(16385))).toBe(false);
      preference.set(2);
      expect(readDevicePreference(key, valid)).toBe(2);
    }
  });
});
