import type { Campaign, Scene } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { applyActiveSceneIdentity, applyAuthoritativeScene, applySceneResponse } from "./active-scene-state.js";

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
