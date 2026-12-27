import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import * as profile from "./profile-preferences.js";
import { playPreferenceStore, playPreferencesKey, validDeviceProfile } from "./play-preferences.js";
import { useProfilePreferences } from "./use-profile-preferences.js";

function browser() {
  const data = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key)
  };
  vi.stubGlobal("localStorage", localStorage);
  vi.stubGlobal("window", { localStorage, matchMedia: () => ({ matches: false }), dispatchEvent: vi.fn() });
  vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
  vi.stubGlobal("document", { documentElement: { dataset: {} }, hidden: false, querySelector: () => null });
  return data;
}

function fixture(signedIn = true, localDemo = false, sync = false) {
  const data = browser();
  const snapshot = createBlankCanvasDemoSnapshot("2026-07-17T12:00:00.000Z");
  const user = snapshot.session!.user;
  if (sync) data.set(playPreferencesKey(user), JSON.stringify({ sync: true }));
  if (!signedIn) delete snapshot.session;
  const signedInUser = snapshot.session?.user;
  const realtimeSelectionRef = {
    current: { campaignId: snapshot.campaigns[0]!.id, sceneId: snapshot.scenes[0]!.id, userId: user.id }
  };
  const pending: Promise<void>[] = [];
  const runAction = vi.fn((_label: string, action: () => Promise<void>) => {
    const task = action();
    pending.push(task);
    return task;
  });
  const setStatus = vi.fn();
  let rendered = snapshot;
  let controls!: ReturnType<typeof useProfilePreferences>;
  function Probe() {
    controls = useProfilePreferences({
      signedInUser, localDemo, realtimeSelectionRef, runAction, setStatus,
      // No intermediate renders. Queued requests must use each response's revision.
      snapshotRef: { current: snapshot },
      setSnapshot(change) { rendered = typeof change === "function" ? change(rendered) : change; },
      sounds: { masterVolume: 1, muted: false, userId: user.id, actors: [], tokens: [] }
    });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  let revision = 0;
  const save = vi.spyOn(profile, "updateUserProfile").mockImplementation(async ({ user, displayName, preferences }) => ({
    user: { ...user, displayName, preferences, updatedAt: new Date(Date.parse(user.createdAt) + ++revision * 1000).toISOString() }
  }));
  const input = {
    user, displayName: "Robin", idempotencyKey: "profile-form",
    preferences: { ...profile.defaultUserPreferences, interfaceSounds: { enabled: true, volume: 0.84 } }
  };
  return { data, controls, input, pending, runAction, save, setStatus, realtimeSelectionRef, rendered: () => rendered };
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.resetModules(); });

describe("profile form and shortcuts", () => {
  it("changes local preferences and display names without writing to the host account", async () => {
    const { controls, input, pending, save, setStatus, rendered } = fixture(true, true);
    await controls.saveProfilePreferences(input);
    controls.toggleTheme();
    controls.toggleInterfaceSounds();
    await Promise.all(pending);
    expect(save).not.toHaveBeenCalled();
    expect(rendered().session?.user).toMatchObject({ displayName: input.displayName, preferences: { theme: "ember" } });
    expect(setStatus).toHaveBeenCalledWith("Preferences updated in this tab");
  });

  it("returns one confirmation to the profile form and only announces shortcut saves on the rail", async () => {
    const { controls, input, pending, setStatus } = fixture();
    await expect(controls.saveProfilePreferences({ ...input, sync: true })).resolves.toBe("Profile preferences synced");
    expect(setStatus).not.toHaveBeenCalled();
    controls.toggleTheme();
    await Promise.all(pending);
    expect(setStatus).toHaveBeenCalledTimes(1);
    expect(setStatus).toHaveBeenCalledWith("Profile preferences synced");
  });

  it("keeps play settings local by default without changing the server revision", async () => {
    const { data, controls, input, pending, save, rendered } = fixture();
    const status = await controls.saveProfilePreferences({ ...input, displayName: input.user.displayName });
    expect(status).toContain("on this device");
    controls.toggleTheme();
    controls.toggleDice3d();
    controls.toggleInterfaceSounds();
    await Promise.all(pending);
    expect(save).not.toHaveBeenCalled();
    expect(rendered().session!.user).toEqual(input.user);
    const raw = data.get(playPreferencesKey(input.user))!;
    const stored = JSON.parse(raw);
    expect(validDeviceProfile(stored)).toBe(true);
    expect(stored).toEqual({ sync: false, preferences: {
      ...input.preferences, theme: "ember", dice3dEnabled: false, interfaceSounds: { enabled: false, volume: 0.84 },
    } });
    expect(raw).not.toContain(input.user.displayName);
    expect(data.get(playPreferencesKey({ ...input.user, id: "someone-else" }))).toBeUndefined();
    for (const bad of [{ sync: 1 }, { sync: true, name: "hidden" }, { preferences: {} }, { sync: false, preferences: { ...input.preferences, theme: "invalid" } },
      { sync: false, preferences: { ...input.preferences, interfaceSounds: { enabled: false, volume: 2 } } }]) {
      expect(validDeviceProfile(bad)).toBe(false);
    }
  });

  it("updates the public name separately and stops syncing as soon as a player opts out", async () => {
    const { controls, data, pending, input, save } = fixture(true, false, true);
    await controls.saveProfilePreferences({ ...input, sync: false });
    expect(save.mock.calls[0]![0]).toMatchObject({ displayName: "Robin", sync: false });
    controls.toggleTheme();
    await Promise.all(pending);
    expect(save).toHaveBeenCalledOnce();
    expect(JSON.parse(data.get(playPreferencesKey(input.user))!).sync).toBe(false);
  });

  it("does not silently send personal settings to the host when device storage is blocked", async () => {
    const { controls, pending, save, setStatus } = fixture();
    vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("full"); });
    controls.toggleDice3d();
    await Promise.all(pending);
    expect(save).not.toHaveBeenCalled();
    expect(setStatus).toHaveBeenCalledWith(expect.stringContaining("storage is unavailable"));
  });

  it("uses the latest opt-out before its storage event and rejects a stale profile submission", async () => {
    const { data, input, controls, pending, save } = fixture(true, false, true);
    const key = playPreferencesKey(input.user);
    const local = { ...input.preferences, chatNotifications: "none" };
    data.set(key, JSON.stringify({ sync: false, preferences: local }));
    controls.toggleDice3d();
    await Promise.all(pending);
    await expect(controls.saveProfilePreferences({ ...input, sync: true })).rejects.toThrow("another tab");
    expect(save).not.toHaveBeenCalled();
    expect(JSON.parse(data.get(key)!)).toEqual({ sync: false, preferences: { ...local, dice3dEnabled: false } });
  });

  it("keeps a newer local choice when a previously authorized PATCH completes after opt-out", async () => {
    const { data, input, controls, pending, save, setStatus } = fixture(true, false, true);
    const key = playPreferencesKey(input.user);
    const local = JSON.stringify({ sync: false, preferences: { ...input.preferences, reducedMotion: true } });
    save.mockImplementationOnce(async ({ user, preferences }) => {
      data.set(key, local);
      return { user: { ...user, preferences, updatedAt: "2026-07-17T12:00:05.000Z" } };
    });
    controls.toggleTheme();
    await Promise.all(pending);
    expect(data.get(key)).toBe(local);
    expect(setStatus).toHaveBeenCalledWith(expect.stringContaining("another tab"));
    controls.toggleDice3d();
    await Promise.all(pending);
    expect(save).toHaveBeenCalledOnce();
    expect(JSON.parse(data.get(key)!)).toMatchObject({ sync: false, preferences: { reducedMotion: true, dice3dEnabled: false } });
  });

  it("follows valid changes and resets from another tab without echoing old events", () => {
    const data = browser();
    const events = new EventTarget();
    vi.stubGlobal("window", events);
    data.set("me", JSON.stringify({ sync: true }));
    const store = playPreferenceStore("me");
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    const changed = (key: string | null) => events.dispatchEvent(Object.assign(new Event("storage"), { key, newValue: '{"sync":true}' }));
    const local = { sync: false, preferences: profile.defaultUserPreferences };
    data.set("me", JSON.stringify(local));
    changed("someone-else");
    expect(listener).not.toHaveBeenCalled();
    changed("me");
    changed("me");
    expect(listener).toHaveBeenCalledOnce();
    expect(store.get()).toEqual(local);
    data.clear();
    changed(null);
    expect(store.get()).toBeUndefined();
    expect(data.size).toBe(0);
    stop();
    data.set("me", JSON.stringify({ sync: true }));
    changed("me");
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("merges unfinished form edits with queued local shortcuts, including separate mute and volume controls", async () => {
    const { data, controls, input, pending, save } = fixture();
    controls.toggleTheme();
    controls.toggleInterfaceSounds();
    await controls.saveProfilePreferences({ ...input, displayName: input.user.displayName, sync: false,
      preferences: { ...input.preferences, reducedMotion: true } });
    await Promise.all(pending);
    expect(save).not.toHaveBeenCalled();
    expect(JSON.parse(data.get(playPreferencesKey(input.user))!)).toEqual({
      sync: false, preferences: {
        ...input.preferences, theme: "ember", reducedMotion: true, interfaceSounds: { enabled: false, volume: 0.84 }
      }
    });
  });

  it("merges queued shortcut changes into the latest profile revision and name", async () => {
    const { controls, input, pending, save, rendered, runAction } = fixture();
    const form = controls.saveProfilePreferences({ ...input, sync: true });
    controls.toggleTheme();
    controls.toggleDice3d();
    controls.toggleInterfaceSounds();
    await Promise.all([form, ...pending]);

    expect(runAction.mock.calls.map(([label]) => label)).toEqual(["Switch theme to Ember", "Use text-only dice", "Set interface sounds"]);
    expect(save.mock.calls.map(([request]) => request.user.updatedAt)).toEqual([
      "2026-07-17T12:00:00.000Z", "2026-07-17T12:00:01.000Z", "2026-07-17T12:00:02.000Z", "2026-07-17T12:00:03.000Z"
    ]);
    for (const [request] of save.mock.calls) expect(request.idempotencyKey.endsWith(":" + request.user.updatedAt)).toBe(true);
    expect(rendered().session?.user.preferences).toEqual({
      ...input.preferences, theme: "ember", dice3dEnabled: false, interfaceSounds: { enabled: false, volume: 0.84 }
    });
    expect(rendered().members[0]?.user.displayName).toBe("Robin");
    expect(rendered().organizationMembers[0]?.user.displayName).toBe("Robin");
  });

  it("skips superseded sound toggles before writing them", async () => {
    const { controls, pending, save } = fixture(true, false, true);
    controls.toggleInterfaceSounds();
    controls.toggleInterfaceSounds();
    await Promise.all(pending);
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0]![0].preferences.interfaceSounds?.enabled).toBe(true);
  });

  it("discards a returned profile and queued updates when the account changes", async () => {
    const { controls, input, pending, save, rendered, setStatus, realtimeSelectionRef } = fixture();
    save.mockImplementationOnce(async () => {
      realtimeSelectionRef.current.userId = "new-account";
      return { user: { ...input.user, displayName: "Robin" } };
    });
    const form = controls.saveProfilePreferences(input);
    controls.toggleDice3d();
    await Promise.all([form, ...pending]);
    await expect(controls.saveProfilePreferences(input)).rejects.toThrow("signed-in account changed");
    expect(save).toHaveBeenCalledOnce();
    expect(setStatus).not.toHaveBeenCalled();
    expect(rendered().session?.user).toEqual(input.user);
  });

  it("allows a signed-out shell without attempting profile updates", () => {
    const { controls, runAction } = fixture(false);
    controls.toggleDice3d();
    controls.toggleTheme();
    expect(runAction).not.toHaveBeenCalled();
  });

  it("keeps a published table's appearance, dice and personal motion choices separate from the host and other tables", async () => {
    const data = browser();
    data.set("otte:uiTheme", "ember");
    data.set("otte:dice3d", "off");
    data.set("otte:pause-map-motion:gm", "true");

    async function open(mount: string) {
      vi.stubGlobal("location", new URL("https://relay.test" + mount));
      vi.resetModules();
      const { uiThemeStorageKey, initialUiTheme } = await import("./ui-theme.js");
      const { dice3dStorageKey, initialDice3dEnabled } = await import("./dice-3d.js");
      const { mapMotionMode, setMapMotionPaused } = await import("./scene-motion.js");
      const read = (key: string) => data.get(key) ?? null;
      return {
        current: () => [initialUiTheme(read), initialDice3dEnabled(read), mapMotionMode("gm")],
        uiThemeStorageKey, dice3dStorageKey, setMapMotionPaused
      };
    }

    const first = await open("/t/tbl_synthetic_public_table_A");
    expect(first.current()).toEqual(["midnight", true, "playing"]);
    data.set(first.uiThemeStorageKey, "ember");
    data.set(first.dice3dStorageKey, "off");
    first.setMapMotionPaused("gm", true);
    const second = await open("/t/tbl_synthetic_public_table_B");
    expect(second.current()).toEqual(["midnight", true, "playing"]);
    expect(first.current()).toEqual(["ember", false, "paused"]);
    first.setMapMotionPaused("gm", false);
    expect(first.current()).toEqual(["ember", false, "playing"]);
    expect((await open("/")).current()).toEqual(["ember", false, "paused"]);
  });
});
