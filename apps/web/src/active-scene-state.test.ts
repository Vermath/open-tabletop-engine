import type { Campaign, Scene } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { applyActiveSceneIdentity, applyAuthoritativeScene, applySceneResponse, displayableScenes, needsPlayerSceneSnapshot, selectedDisplayScene, tokenSceneReceipt } from "./active-scene-state.js";

function scene(id: string, campaignId: string, active: boolean, updatedAt = "2026-07-18T12:00:00.000Z"): Scene {
  return {
    id,
    campaignId,
    name: id,
    active,
    sortOrder: 0,
    width: 1200,
    height: 800,
    gridType: "square",
    gridSize: 50,
    fog: [],
    walls: [],
    lights: [],
    annotations: [],
    metadata: {},
    createdAt: updatedAt,
    updatedAt,
  };
}

describe("scene creation receipts", () => {
  const campaign: Campaign = {
    id: "table", name: "The Last Ferry", description: "", defaultSystemId: "custom",
    ownerUserId: "gm", visibility: "private",
    createdAt: "2026-07-18T12:00:00.000Z", updatedAt: "2026-07-18T12:00:00.000Z"
  };
  const other = { ...campaign, id: "another" };
  const current = { campaigns: [campaign, other], scenes: [scene("pier", campaign.id, true)] };
  const bridge = scene("bridge", campaign.id, true, "2026-07-18T12:00:01.000Z");
  const campaignUpdatedAt = "2026-07-18T12:00:01.001Z";
  const receipt = { ...bridge, campaignUpdatedAt };

  it("advances only the matching campaign with a clean scene in the same render", () => {
    const next = applySceneResponse(current, receipt);
    expect(next.campaigns).toEqual([{ ...campaign, updatedAt: campaignUpdatedAt }, other]);
    expect(next.campaigns[1]).toBe(other);
    expect(next.scenes).toEqual([{ ...current.scenes[0], active: false }, bridge]);
    expect(current.scenes[0]?.active).toBe(true);
    expect(applySceneResponse(next, receipt)).toBe(next);
  });

  it("keeps the newer map, activation and campaign when delivery order changes", () => {
    const later = "2026-07-18T12:01:00.000Z";
    const state = { ...current, scenes: [...current.scenes, { ...bridge, active: false, updatedAt: later }] };
    const arrivedFirst = applySceneResponse(state, receipt);
    expect(arrivedFirst.scenes).toBe(state.scenes);
    expect(arrivedFirst.campaigns[0]?.updatedAt).toBe(campaignUpdatedAt);
    const deleted = { ...current, campaigns: [{ ...campaign, updatedAt: later }] };
    expect(applySceneResponse(deleted, receipt)).toBe(deleted);
    expect(applySceneResponse(current, { ...receipt, campaignId: "missing" })).toBe(current);
  });

  it("accepts older hosts and ordinary map changes without guessing a campaign revision", () => {
    const created = applySceneResponse(current, bridge);
    expect(created.campaigns).toBe(current.campaigns);
    const changed = { ...bridge, name: "Broken bridge", updatedAt: "2026-07-18T12:01:00.000Z" };
    const next = applySceneResponse(created, changed);
    expect(next.scenes[1]).toBe(changed);
    expect(next.campaigns).toBe(current.campaigns);
  });
});

describe("active scene state", () => {
  it("uses the live map for a player who can still read the prior map by delegation", () => {
    const previous = scene("old", "table", false);
    previous.permissions = { player: ["scene.read"] };
    const live = scene("new", "table", true);
    const maps = [previous, live];
    const player = displayableScenes(maps, false);
    expect(player).toEqual([live]);
    expect(selectedDisplayScene(player, previous.id)).toBe(live);
    expect(selectedDisplayScene(displayableScenes(maps, true), previous.id)).toBe(previous);
    expect(selectedDisplayScene(displayableScenes([previous], false), previous.id)).toBeUndefined();
  });

  it("preserves the player's occupied floor and chooses the live map before a fallback floor", () => {
    const occupied = { ...scene("floor", "table", false), occupiedLevel: true };
    const live = scene("street", "table", true);
    const maps = displayableScenes([occupied, scene("prep", "table", false), live], false);
    expect(maps).toEqual([occupied, live]);
    expect(selectedDisplayScene(maps, occupied.id)).toBe(occupied);
    expect(selectedDisplayScene(maps, "removed")).toBe(live);
    expect(selectedDisplayScene([occupied], "removed")).toBe(occupied);
  });

  it("waits for a player's vision on activation and any following edits until the new active map is loaded", () => {
    const previous = scene("old", "table", true);
    const destination = scene("next", "table", true);
    const occupied = { ...destination, active: false, occupiedLevel: true };
    const edit = { ...destination, name: "After activation" };
    expect(needsPlayerSceneSnapshot([previous], destination, false)).toBe(true);
    expect(needsPlayerSceneSnapshot([previous, occupied], edit, false)).toBe(true);
    expect(needsPlayerSceneSnapshot([destination], edit, false)).toBe(false);
    expect(needsPlayerSceneSnapshot([previous], occupied, false)).toBe(false);
    expect(needsPlayerSceneSnapshot([previous], destination, true)).toBe(false);
  });

  it("loads replacement art with the player's mask on a live map or occupied floor", () => {
    const live = scene("live", "table", true);
    const painted = { ...live, backgroundAssetId: "courtyard" };
    const swap = { ...painted, backgroundAssetId: "vault" };
    expect(needsPlayerSceneSnapshot([live], painted, false)).toBe(true);
    expect(needsPlayerSceneSnapshot([painted], swap, false)).toBe(true);
    expect(needsPlayerSceneSnapshot([swap], { ...swap, name: "Updated" }, false)).toBe(false);
    expect(needsPlayerSceneSnapshot([painted], swap, true)).toBe(false);
    const floor = { ...painted, active: false, occupiedLevel: true };
    expect(needsPlayerSceneSnapshot([floor], { ...floor, backgroundAssetId: "cellar" }, false)).toBe(true);
  });

  it("advances only the matching map on a token receipt and preserves newer socket edits", () => {
    const other = scene("gate", "elsewhere", true);
    const active = scene("gate", "table", true);
    const floor = { ...scene("cellar", "table", false), occupiedLevel: true };
    const maps = [other, active, floor];
    const receipt = { ...active, updatedAt: "2026-07-18T12:01:00.000Z" };
    const next = tokenSceneReceipt(maps, receipt);
    expect(next[0]).toBe(other);
    expect(next[1]).toBe(receipt);
    expect(next[2]).toBe(floor);
    expect(maps[1]).toBe(active);
    expect(tokenSceneReceipt(next, { ...receipt })).toBe(next);
    expect(tokenSceneReceipt(next, active)).toBe(next);
    const below = { ...floor, updatedAt: receipt.updatedAt };
    expect(tokenSceneReceipt(next, below)[2]).toBe(below);
  });

  it("does not restore a removed, replaced or deactivated map or switch artwork on token placement", () => {
    const active = { ...scene("gate", "table", true), backgroundAssetId: "gatehouse" };
    const receipt = { ...active, updatedAt: "2026-07-18T12:02:00.000Z" };
    const maps = [active];
    for (const changed of [
      { id: "removed" }, { campaignId: "another" }, { createdAt: "2026-07-18T12:01:00.000Z" },
      { active: false }, { backgroundAssetId: "vault" }, { backgroundAssetId: undefined }
    ]) expect(tokenSceneReceipt(maps, { ...receipt, ...changed })).toBe(maps);
    const deactivated = [{ ...active, active: false }, scene("new", "table", true)];
    expect(tokenSceneReceipt(deactivated, receipt)).toBe(deactivated);
    expect(tokenSceneReceipt(deactivated, { ...receipt, active: false, occupiedLevel: true })).toBe(deactivated);
  });

  it("applies a session-start activation identity in one immutable update", () => {
    const previous = scene("scene-old", "campaign-one", true);
    const requested = scene("scene-next", "campaign-one", false);
    const otherCampaign = scene("scene-other", "campaign-two", true);
    const scenes = [previous, requested, otherCampaign];

    const next = applyActiveSceneIdentity(scenes, "campaign-one", requested.id);

    expect(next.filter((candidate) => candidate.campaignId === "campaign-one" && candidate.active).map((candidate) => candidate.id)).toEqual([requested.id]);
    expect(next.find((candidate) => candidate.id === otherCampaign.id)?.active).toBe(true);
    expect(scenes.map((candidate) => candidate.active)).toEqual([true, false, true]);
  });

  it("uses an authoritative activation response and clears the prior scene immediately", () => {
    const previous = scene("scene-old", "campaign-one", true);
    const target = scene("scene-next", "campaign-one", false);
    const authoritative = {
      ...target,
      active: true,
      updatedAt: "2026-07-18T12:05:00.000Z",
      activationHistory: [{
        id: "activation-one",
        sceneId: target.id,
        activatedAt: "2026-07-18T12:05:00.000Z",
        previousActiveSceneId: previous.id,
        deactivatedSceneIds: [previous.id],
        source: "activate" as const,
      }],
    };

    const next = applyAuthoritativeScene([previous, target], authoritative);

    expect(next.find((candidate) => candidate.id === previous.id)?.active).toBe(false);
    expect(next.find((candidate) => candidate.id === target.id)).toBe(authoritative);
    expect(next.filter((candidate) => candidate.active)).toHaveLength(1);
  });
});
