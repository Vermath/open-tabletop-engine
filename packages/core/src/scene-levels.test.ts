import { describe, expect, it } from "vitest";
import { applyProposal, revertProposal } from "./proposals.js";
import { levelPartyMember, linkedFloors, pairedLink } from "./scene-levels.js";
import { createTimestamped, seedState } from "./state.js";
import type { Proposal, Scene, SceneLevelLink } from "./types.js";

const link = (id: string, destination: string): SceneLevelLink => ({
  id, destinationSceneId: destination, kind: "stairs", audience: "players", label: "Stairs", x: 0, y: 10, width: 150, height: 150,
});

function tower() {
  const state = seedState();
  const ground = state.scenes[0]!;
  const token = state.tokens[0]!;
  const first: Scene = { ...ground, id: "first", active: false, levels: { links: [link("a", ground.id), link("b", "top")], arrivals: [token.id] } };
  const top: Scene = { ...ground, id: "top", active: false, levels: { links: [link("b", first.id)] } };
  ground.levels = { links: [link("a", first.id)] };
  token.sceneId = first.id;
  state.scenes.push(first, top);
  return { state, ground, first, top, token };
}

describe("scene levels", () => {
  it("walks reciprocal stairs once per map and rejects one-sided, mismatched and cross-campaign links", () => {
    const { state, first, ground, top } = tower();
    expect([...linkedFloors(state.scenes, ground).keys()]).toEqual([ground.id, first.id, top.id]);
    expect(linkedFloors(state.scenes, top).size).toBe(3);
    expect(pairedLink(first, first.levels!.links[1]!, { ...top, campaignId: "different" })).toBeUndefined();
    top.levels!.links[0]!.kind = "portal";
    expect(linkedFloors(state.scenes, ground).size).toBe(2);
    first.levels = undefined;
    expect(linkedFloors(state.scenes, ground).size).toBe(1);
    expect(linkedFloors(state.scenes, first).size).toBe(1);
  });

  it("checks both kinds of control, the player layer and hidden flag", () => {
    const { state, ground, token } = tower();
    const seat = "usr_demo_player";
    const owned = levelPartyMember(state.actors, ground.campaignId, new Set([seat]));
    expect(owned({ ...token, ownerUserIds: [] })).toBe(true);
    expect(owned({ ...token, actorId: undefined, ownerUserIds: [seat] })).toBe(true);
    for (const layer of ["gm", "map"] as const) expect(owned({ ...token, layer })).toBe(false);
    expect(owned({ ...token, hidden: true })).toBe(false);
    expect(levelPartyMember(state.actors, ground.campaignId, new Set())(token)).toBe(false);
  });

  it.each(["delete", "update"] as const)("retires an arrival during a token %s and restores it on a clean proposal revert", (action) => {
    const { state, first, ground, token } = tower();
    const proposal: Proposal = createTimestamped("prop", {
      campaignId: ground.campaignId, createdByUserId: "usr_demo_gm", createdByType: "user" as const, status: "approved" as const,
      approvalRequired: true, approvedByUserId: "usr_demo_gm", title: "Review party token", summary: "Token change", diffJson: {},
      changesJson: [{ action, entity: "token" as const, id: token.id, data: action === "update" ? { sceneId: ground.id } : {} }],
    });
    state.proposals.push(proposal);
    const applied = applyProposal(state, proposal, "usr_demo_gm");
    expect(applied.scenes[1]!.levels!.arrivals).toEqual([]);
    expect(first.levels!.arrivals).toEqual([token.id]);
    const reverted = revertProposal(applied, applied.proposals[0]!, "usr_demo_gm");
    expect(reverted.tokens.find((piece) => piece.id === token.id)?.sceneId).toBe(first.id);
    expect(reverted.scenes[1]!.levels).toEqual(first.levels);
  });
});
