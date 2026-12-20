import { seedState, type VisionSnapshot } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { canResumePlan, movementDraftKey, privatePlan, validPrivatePlan } from "./movement-draft.js";

const state = seedState();
const scene = state.scenes[0]!;
const scout = { ...state.tokens[0]!, id: "scout", sceneId: scene.id, locked: false, name: "Private name" };
const guide = { ...scout, id: "guide", y: 150 };
const movers = [scout, guide];
const deviceSeat: CampaignMemberInfo = {
  id: "seat", campaignId: scene.campaignId, userId: "player", role: "player", active: true, permissions: ["token.move"],
  user: { id: "player", displayName: "Scout", email: "test@example.com" }, createdAt: scene.createdAt, updatedAt: scene.updatedAt,
};
const owner = { scene, deviceSeat, userId: "player", eligible: movers, order: [scout.id], combatActive: true,
  vision: { userId: "player", sceneId: scene.id, fogActive: true, polygons: [] } satisfies VisionSnapshot };
const hidden = { x: 150, y: 125, name: "Secret" };
const inputs = { budgetText: "25", dash: false, avoid: true, mode: "single-file" as const, selected: hidden,
  via: [hidden], reviewedReactions: ["guard"], route: [hidden], approved: true };
const plan = privatePlan(scene, movers, true, inputs);

describe("interrupted move plans", () => {
  it("can resume from the leader or exact party without persisting sight, names, geometry or consent", () => {
    expect(validPrivatePlan(plan)).toBe(true);
    expect(canResumePlan(plan, owner)).toBe(true);
    expect(canResumePlan(plan, { ...owner, order: movers.map((token) => token.id) })).toBe(true);
    expect(plan).toMatchObject({ mode: "single-file", avoid: true, budgetText: "25", via: [{ x: 150, y: 125 }] });
    expect(JSON.stringify(plan)).not.toMatch(/Private name|Secret|guard|approved|reviewedReactions|route|polygons|walls|light/);
    const via = [{ x: 150, y: 125 }];
    expect(privatePlan(scene, movers, true, { ...inputs, via }).via).toBe(via);
  });

  it("separates accounts, roles, campaigns, copied maps and leaders", () => {
    const keys = [owner, { ...owner, deviceSeat: { ...deviceSeat, id: "reissued" } }, { ...owner, vision: undefined },
      { ...owner, scene: { ...scene, id: "other" }, vision: undefined }, { ...owner, scene: { ...scene, createdAt: "new" } },
      { ...owner, deviceSeat: { ...deviceSeat, createdAt: "reassigned" } }, { ...owner, order: [guide.id] }];
    for (const unavailable of [{ ...owner, deviceSeat: undefined }, { ...owner, userId: "other" },
      { ...owner, deviceSeat: { ...deviceSeat, active: false } }, { ...owner, deviceSeat: { ...deviceSeat, permissions: [] } },
      { ...owner, scene: { ...scene, campaignId: "other" } }, { ...owner, scene: { ...scene, id: "other" } },
    ]) expect(movementDraftKey(unavailable)).toBeUndefined();
    expect(new Set(keys.map(movementDraftKey)).size).toBe(keys.length);
  });

  it("ignores a stale, locked or missing member and never silently replaces a deliberate group", () => {
    for (const scope of [
      { ...owner, eligible: [scout] }, { ...owner, eligible: [scout, { ...guide, locked: true }] },
      { ...owner, eligible: [scout, { ...guide, updatedAt: "changed" }] }, { ...owner, order: [guide.id, scout.id] },
      { ...owner, order: [scout.id, "different"] }, { ...owner, scene: { ...scene, updatedAt: "changed" } },
      { ...owner, combatActive: false },
    ]) expect(canResumePlan(plan, scope)).toBe(false);
  });

  it("rejects damaged storage, duplicate members, excessive point counts and off-map coordinates", () => {
    for (const invalid of [null, [], 2, { ...plan, via: [null] }, { ...plan, via: Array(7).fill(hidden) },
      { ...plan, members: [plan.members[0], plan.members[0]] }, { ...plan, selected: { x: "20", y: 5 } },
      { ...plan, mode: "any" }, { ...plan, avoid: "true" }, { ...plan, members: [null] },
    ]) expect(validPrivatePlan(invalid)).toBe(false);
    for (const invalid of [{ ...plan, budgetText: "10000000" }, { ...plan, selected: { x: -1, y: 5 } },
      { ...plan, via: [{ x: 1, y: scene.height + 1 }] }]) expect(canResumePlan(invalid, owner)).toBe(false);
  });
});
