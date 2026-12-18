import { afterEach, describe, expect, it, vi } from "vitest";
import { deskKey } from "./audio-cues.js";
import { listeningDevice } from "./audio-listening.js";

const key = deskKey("campaign", "player") + ":listen";
function browser() {
  const entries = new Map<string, string>();
  const localStorage = {
    getItem: (entry: string) => entries.get(entry) ?? null,
    setItem: vi.fn((entry: string, value: string) => { entries.set(entry, value); }),
  };
  const tab = Object.assign(new EventTarget(), { localStorage });
  vi.stubGlobal("window", tab);
  const event = (key: string | null) => tab.dispatchEvent(Object.assign(new Event("storage"), {
    key, newValue: JSON.stringify({ linked: true, muted: false }),
  }));
  return { entries, localStorage, tab, event };
}

afterEach(() => vi.unstubAllGlobals());

describe("listening choices on the same device", () => {
  it("rechecks permission, volume and mute in other tabs without echoing or trusting an event's old value", () => {
    const { entries, localStorage, event } = browser();
    entries.set(key, JSON.stringify({ linked: true, files: true }));
    const device = listeningDevice(key, false);
    const changed = vi.fn();
    const release = device.subscribe(changed);
    expect(device.snapshot().prefs.linked).toBe(true);
    entries.set(key, JSON.stringify({ muted: true, linked: false, files: false, mapSounds: false, masterVolume: .45 }));
    event("different-user");
    expect(changed).not.toHaveBeenCalled();
    event(key);
    event(key);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(device.snapshot().prefs).toEqual({ muted: true, linked: false, files: false, masterVolume: .45, mapSounds: false });
    expect(localStorage.setItem).not.toHaveBeenCalled();
    release();
    entries.clear();
    event(null);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("preserves an unseen revoke or mute when the current tab changes a different setting", () => {
    const { entries, event, tab } = browser();
    const device = listeningDevice(key, true);
    const release = device.subscribe(vi.fn());
    device.change({ linked: true, files: true });
    entries.set(key, JSON.stringify({ muted: true, linked: false, files: true }));
    device.change({ masterVolume: .25 });
    expect(JSON.parse(entries.get(key)!)).toMatchObject({ muted: true, masterVolume: .25, linked: false });
    device.change({ linked: true });
    entries.set(key, "broken");
    tab.dispatchEvent(new Event("pageshow"));
    expect(device.snapshot().prefs).toMatchObject({ files: false, linked: false });
    device.change({ linked: true });
    entries.clear();
    event(null);
    expect(device.snapshot().prefs.linked).toBe(false);
    release();
  });

  it("keeps controls usable with blocked storage", () => {
    const { localStorage, tab } = browser();
    localStorage.setItem.mockImplementation(() => { throw new Error("quota"); });
    const device = listeningDevice(key, false);
    const release = device.subscribe(vi.fn());
    device.change({ muted: true });
    device.change({ masterVolume: .3 });
    tab.dispatchEvent(new Event("pageshow"));
    expect(device.snapshot()).toMatchObject({ saved: false, prefs: { muted: true, masterVolume: .3, linked: false } });
    release();
  });

  it("honours an in-tab removal without unmuting or recreating the cleared entry", () => {
    const { entries, tab, localStorage } = browser();
    entries.set(key, JSON.stringify({ linked: true, files: false, masterVolume: 0 }));
    const device = listeningDevice(key, false);
    const release = device.subscribe(vi.fn());
    entries.clear();
    tab.dispatchEvent(Object.assign(new Event("storage"), { key, newValue: null, storageArea: localStorage }));
    expect(device.snapshot().prefs).toMatchObject({ linked: false, muted: true });
    expect(entries.size).toBe(0);
    device.change({ masterVolume: .4 });
    expect(JSON.parse(entries.get(key)!)).toMatchObject({ muted: true, masterVolume: .4, linked: false });
    release();
  });

  it("does not restore an old opt-in after local revocation hit a quota error", () => {
    const { entries, event, localStorage, tab } = browser();
    entries.set(key, JSON.stringify({ linked: true }));
    const device = listeningDevice(key, false);
    const release = device.subscribe(vi.fn());
    localStorage.setItem.mockImplementation(() => { throw new Error("quota"); });
    device.change({ linked: false });
    tab.dispatchEvent(new Event("pageshow"));
    entries.set(key, JSON.stringify({ linked: true, muted: true }));
    event(key);
    expect(device.snapshot()).toMatchObject({ saved: false, prefs: { linked: false, muted: true } });
    release();
  });
});
