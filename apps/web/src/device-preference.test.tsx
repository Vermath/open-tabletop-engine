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

  it("resets an open setting only on its actual deletion and leaves private drafts and later updates alone", () => {
    const { data, storage } = browser();
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    const change = (name: string | null, newValue: string | null = null, area: unknown = storage) =>
      target.dispatchEvent(Object.assign(new Event("storage"), { key: name, newValue, storageArea: area }));
    data.set(key, "4");
    const draft = "otte:draft:chat";
    data.set(draft, "unsent");
    const mode = devicePreference(key, 1, valid);
    const first = vi.fn(), other = vi.fn();
    const stop = mode.subscribe(first), stopOther = mode.subscribe(other);
    expect(mode.snapshot()).toEqual({ value: 4, resetVersion: 0 });
    change(key); // A late event after a new selection.
    change(key, "5");
    data.delete(key);
    change(key, null, {});
    change(key + ":other");
    expect(first).not.toHaveBeenCalled();
    change(key);
    expect(mode.snapshot()).toEqual({ value: 1, resetVersion: 1 });
    expect(first).toHaveBeenCalledOnce();
    expect(other).toHaveBeenCalledOnce();
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(data.get(draft)).toBe("unsent");
    stop();
    mode.set((old) => old + 1);
    expect(data.get(key)).toBe("2");
    data.clear();
    change(null);
    expect(mode.snapshot()).toEqual({ value: 1, resetVersion: 2 });
    expect(first).toHaveBeenCalledOnce();
    expect(other).toHaveBeenCalledTimes(3);
    stopOther();
    change(key);
    expect(mode.snapshot().resetVersion).toBe(2);
    expect(data.size).toBe(0);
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
