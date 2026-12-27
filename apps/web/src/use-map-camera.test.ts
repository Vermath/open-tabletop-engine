import { afterEach, describe, expect, it, vi } from "vitest";
import { seedState } from "@open-tabletop/core";
import type { CampaignMemberInfo } from "./api.js";
import { combatantView, mapPositionKey, openingSelectionView, openingVaultView, playerMapHero, rememberMapPosition } from "./use-map-camera.js";

const scene = { id: "s", campaignId: "c", createdAt: "now", width: 1200, height: 800, backgroundAssetId: "map" };
const seat = { id: "seat", userId: "player", user: { id: "player" }, campaignId: "c", active: true,
  permissions: ["scene.read"], createdAt: "yesterday", role: "player" } as CampaignMemberInfo;
const key = mapPositionKey(seat, scene)!;
const original = { zoom: 2, at: { x: 250, y: 100 } };

function setup(raw?: string, opening?: () => typeof original) {
  const store = { getItem: vi.fn(() => raw ?? null), setItem: vi.fn() };
  vi.stubGlobal("localStorage", store);
  vi.useFakeTimers();
  const clock = Object.assign(new EventTarget(), { document: new EventTarget(), setTimeout, clearTimeout });
  const viewport = new EventTarget();
  const camera = { scene, show: vi.fn(() => true), read: vi.fn(() => original) };
  const controls = rememberMapPosition(key, camera, viewport as HTMLElement, clock as unknown as Window, opening);
  return { store, clock, viewport, camera, controls };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("camera recovery", () => {
  it("offers a way back only to a friendly, visible piece controlled by this seat", () => {
    const seed = seedState();
    const map = { ...seed.scenes[0]!, ...scene, active: true };
    const player: CampaignMemberInfo = { ...seat, permissions: ["scene.read", "token.read"] };
    const first = { ...seed.tokens[0]!, sceneId: map.id, ownerUserIds: [player.userId] };
    const second = { ...first, id: "other" };
    const stranger = { ...first, id: "foreign", ownerUserIds: ["someone"] };
    const visible = [stranger, first, second];
    expect(playerMapHero(map, player, visible, new Map(), second)).toBe(second);
    expect(playerMapHero(map, player, visible, new Map(), stranger)).toBe(first);
    expect(playerMapHero(map, player, [stranger], new Map(), second)).toBeUndefined();
    expect(playerMapHero(map, player, [], new Map(), first)).toBeUndefined();
    for (const change of [{ hidden: true }, { layer: "gm" as const }, { disposition: "hostile" as const }, { sceneId: "another" }]) {
      expect(playerMapHero(map, player, [{ ...first, ...change }], new Map(), first)).toBeUndefined();
    }
    expect(playerMapHero({ ...map, active: false }, player, visible, new Map())).toBeUndefined();
    expect(playerMapHero(map, seat, visible, new Map())).toBeUndefined();
  });

  it("opens a phone on the visible, owned hero's approach to the gate", () => {
    const seed = seedState();
    const vault = { ...seed.scenes[0]!, ...scene, width: 2800, height: 2100, metadata: { demoPresentationVersion: 1 } };
    const player: CampaignMemberInfo = { ...seat, permissions: ["scene.read", "token.read"] };
    const hero = { ...seed.tokens[0]!, sceneId: vault.id, x: 1260, y: 1730, width: 100, height: 100 };
    const actor = { ...seed.actors[0]!, campaignId: vault.campaignId, ownerUserId: player.userId };
    const actors = new Map([[actor.id, actor]]);
    const viewport = { width: 374, height: 220 };
    const fit = { width: 267, height: 200 };
    const view = openingVaultView(vault, player, viewport, fit, [hero], actors)!;
    expect(view.zoom).toBe(3);
    expect(view.at.x).toBe(1310);
    const screenY = (y: number) => (y - view.at.y) * fit.height * view.zoom / vault.height + viewport.height / 2;
    expect(screenY(1450)).toBeGreaterThan(60);
    expect(screenY(1830)).toBeLessThan(viewport.height);
    expect(openingVaultView({ ...vault, metadata: { starterAdventure: "ember-vault" } }, player, viewport, fit,
      [{ ...hero, ownerUserIds: [player.userId] }], new Map())).toEqual(view);
    for (const member of [undefined, seat, { ...player, role: "gm" as const }, { ...player, active: false }]) {
      expect(openingVaultView(vault, member, viewport, fit, [hero], actors)).toBeUndefined();
    }
    for (const token of [{ ...hero, hidden: true }, { ...hero, layer: "gm" as const }, { ...hero, sceneId: "other" },
      { ...hero, actorId: "foreign" }, { ...hero, disposition: "hostile" as const }]) {
      expect(openingVaultView(vault, player, viewport, fit, [token], actors, hero)).toBeUndefined();
    }
    expect(openingVaultView({ ...vault, metadata: {} }, player, viewport, fit, [hero], actors)).toBeUndefined();
    expect(openingVaultView(vault, player, { ...viewport, width: 900 }, fit, [hero], actors)).toBeUndefined();
  });

  it("respects a saved reset to fit instead of applying the opening zoom again", () => {
    const opening = vi.fn(() => original);
    const fit = { zoom: 1, at: { x: scene.width / 2, y: scene.height / 2 } };
    const restored = setup(JSON.stringify(fit), opening);
    expect(restored.camera.show).toHaveBeenCalledWith(fit);
    expect(opening).not.toHaveBeenCalled();
    restored.controls.close();
    const fresh = setup(undefined, opening);
    expect(fresh.camera.show).toHaveBeenCalledWith(original);
    fresh.controls.close();
  });

  it("keys saved centres to an authorized seat and specific scene art without an edit revision", () => {
    expect(key).toContain("otte:preference:camera:");
    for (const change of [{ role: "gm" as const }, { id: "other" }, { createdAt: "new" }]) {
      expect(mapPositionKey({ ...seat, ...change }, scene)).not.toBe(key);
    }
    for (const change of [{ backgroundAssetId: "replacement" }, { width: 800 }, { createdAt: "different" }]) {
      expect(mapPositionKey(seat, { ...scene, ...change })).not.toBe(key);
    }
    for (const change of [{ active: false }, { permissions: [] }, { userId: "someone" }, { campaignId: "other" }]) {
      expect(mapPositionKey({ ...seat, ...change }, scene)).toBeUndefined();
    }
    expect(mapPositionKey(undefined, scene)).toBeUndefined();
  });

  it("loads a valid camera, coalesces scroll writes and flushes the last view before leaving", () => {
    const { store, clock, viewport, camera, controls } = setup(JSON.stringify(original));
    expect(camera.show).toHaveBeenCalledWith(original);
    expect(store.setItem).not.toHaveBeenCalled();
    viewport.dispatchEvent(new Event("scroll"));
    controls.moved();
    const last = { ...original, zoom: 1.75 };
    camera.read.mockReturnValue(last);
    viewport.dispatchEvent(new Event("scroll"));
    expect(store.setItem).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(store.setItem).toHaveBeenCalledExactlyOnceWith(key, JSON.stringify(last));
    controls.moved();
    clock.dispatchEvent(new Event("pagehide"));
    controls.close();
    viewport.dispatchEvent(new Event("scroll"));
    vi.runAllTimers();
    expect(store.setItem).toHaveBeenCalledTimes(2);
  });

  it.each(["{}", "bad", '{"zoom":0,"at":{"x":1,"y":1}}', '{"zoom":2,"at":{"x":1800,"y":1}}'])("ignores an unusable position %s", (raw) => {
    const { camera, controls, store } = setup(raw);
    controls.close();
    expect(camera.show).not.toHaveBeenCalled();
    expect(store.setItem).not.toHaveBeenCalled();
  });
});

describe("active-area views", () => {
  const seed = seedState();
  const map = { ...seed.scenes[0]!, ...scene };
  const gm: CampaignMemberInfo = { ...seat, role: "gm", permissions: ["scene.read", "token.read"] };
  const hero = { ...seed.tokens[0]!, sceneId: map.id, x: 450, y: 475, width: 50, height: 50 };
  const foe = { ...hero, id: "foe", x: 650, y: 425, disposition: "hostile" as const };
  const current = new Set([hero.id]);
  const phone = { width: 390, height: 268 };
  const fit = { width: 360, height: 240 };

  it("opens only a small illustrated board near the selected, visible piece", () => {
    const opening = openingSelectionView(map, gm, phone, fit, [hero], hero);
    expect(opening?.at).toEqual({ x: 475, y: 500 });
    expect(opening?.zoom).toBeGreaterThan(2);
    expect(openingSelectionView(map, gm, phone, fit, [], hero)).toBeUndefined();
    expect(openingSelectionView(map, gm, phone, fit, [hero], { ...hero })).toBeUndefined();
    expect(openingSelectionView({ ...map, backgroundAssetId: undefined }, gm, phone, fit, [hero], hero)).toBeUndefined();
    expect(openingSelectionView(map, gm, { ...phone, width: 1180 }, fit, [hero], hero)).toBeUndefined();
    expect(openingSelectionView(map, gm, { ...phone, height: 125 }, fit, [hero], hero)).toBeUndefined();
    for (const viewer of [undefined, seat, { ...gm, active: false }, { ...gm, campaignId: "another" }]) {
      expect(openingSelectionView(map, viewer, phone, fit, [hero], hero)).toBeUndefined();
    }
  });

  it("frames a tapped combatant together with the current one, without changing a roomy desktop camera", () => {
    const pair = combatantView(map, [hero, foe], foe.id, current, phone, fit);
    expect(pair?.at).toEqual({ x: 575, y: 475 });
    expect(pair?.zoom).toBeGreaterThan(1);
    expect(pair!.zoom * fit.width / map.width * (foe.x + foe.width - hero.x)).toBeLessThan(phone.width);
    const far = { ...foe, x: 1150, y: 0 };
    expect(combatantView(map, [hero, far], foe.id, current, phone, fit)?.zoom).toBeLessThan(pair!.zoom);
    expect(combatantView(map, [hero, foe], foe.id, current, { width: 980, height: 740 }, fit)).toBeUndefined();
  });

  it("never reveals an unseen or out-of-scene combatant through the camera", () => {
    const solo = combatantView(map, [foe], foe.id, current, phone, fit);
    expect(solo?.at).toEqual({ x: 675, y: 450 });
    expect(combatantView(map, [hero], foe.id, current, phone, fit)).toBeUndefined();
    for (const change of [{ hidden: true }, { layer: "gm" as const }, { sceneId: "another" }]) {
      const hidden = { ...hero, ...change };
      expect(openingSelectionView(map, gm, phone, fit, [hidden], hidden)).toBeUndefined();
      expect(combatantView(map, [hidden, foe], hero.id, current, phone, fit)).toBeUndefined();
      expect(combatantView(map, [hidden, foe], foe.id, current, phone, fit)).toEqual(solo);
    }
  });
});
