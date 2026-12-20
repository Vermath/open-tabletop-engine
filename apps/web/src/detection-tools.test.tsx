import { seedState } from "@open-tabletop/core";
import type { DetectionReview } from "@open-tabletop/api-contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { DetectionChecks } from "./detection-checks.js";
import { DetectionTools } from "./detection-tools.js";

const { tokens, actors, scenes, items } = seedState();
const token = tokens.find(piece => piece.id === "tok_valen")!;
const actor = actors.find(row => row.id === token.actorId)!;
const scene = scenes.find(map => map.id === token.sceneId)!;
const owner: CampaignMemberInfo = {
  id: "mem-one", role: "player", userId: actor.ownerUserId!, campaignId: actor.campaignId, active: true,
  createdAt: scene.createdAt, updatedAt: scene.updatedAt, user: { id: actor.ownerUserId!, displayName: "Scout" },
  permissions: ["actor.read", "actor.updateOwned", "token.read"],
};

it("shows the private action only on the active owner's current D&D token or to an authorized GM", () => {
  const render = (seat: CampaignMemberInfo, subject = actor) => renderToStaticMarkup(
    <DetectionTools {...{ seat, token, scene, actor: subject, actors, tokens, items }} />,
  );
  expect(render(owner)).toContain("Hide &amp; Search");
  expect(render({ ...owner, active: false })).toBe("");
  expect(render({ ...owner, campaignId: "new-table" })).toBe("");
  expect(render(owner, { ...actor, ownerUserId: undefined, permissions: { [owner.userId]: ["actor.readPrivate"] } })).toBe("");
  expect(render(owner, { ...actor, systemId: "other" })).toBe("");
  expect(render(owner, { ...actor, id: "unrelated" })).toBe("");
  expect(render({ ...owner, role: "observer" })).toBe("");
  expect(render({ ...owner, role: "gm" })).toBe("");
  expect(render({ ...owner, role: "gm", userId: "gm", user: { id: "gm", displayName: "GM" }, permissions: [
    "actor.read", "actor.readPrivate", "actor.update", "scene.update", "token.read", "token.reveal", "token.update",
  ] })).toContain("Hide &amp; Search");
});

it("keeps private comparisons and disclosure choices out of a player review even with stale GM fields", () => {
  const passive = { score: 16, base: 11, adjustment: 5, sources: ["Advantage from tracking"] };
  const review: DetectionReview = {
    revision: "v1", canJudge: false, canRoll: true, passive,
    stealth: { formula: "1d20+3", sources: [] }, perception: { formula: "2d20kh1+1", sources: [] },
    dc: 11, hide: { checkedAt: actor.createdAt, total: 11 },
    observers: [{ name: "Hidden sentry", clearRays: 0, sightNotes: ["Blinded"], passive, staleSearch: true, noticedBy: "passive" }],
    matches: [{ name: "Second secret", dc: 13, noticedBy: "search" }],
  };
  const render = (canJudge: boolean, layer = token.layer) => renderToStaticMarkup(<DetectionChecks review={{ ...review, canJudge }}
    token={{ ...token, layer, hidden: true }} onCommand={() => {}} updateToken={async () => true} disabled={false} />);
  const player = render(false);
  expect(player).toContain("Passive Perception 16");
  expect(player).toContain("Advantage from tracking");
  expect(player).toContain("Set by the GM");
  expect(player).not.toMatch(/Hidden sentry|Blinded|Second secret|Fixed Hide DC|End Hide|Reveal on map|Hide ·/);
  const gm = render(true);
  expect(gm).toContain("0/5 clear sight lines");
  expect(gm).toContain("Earlier Search expired");
  expect(gm).toContain("Second secret");
  expect(gm).toContain("Reveal on map");
  expect(gm).toContain("When does Invisible apply?");
  expect(render(true, "gm")).not.toContain("Reveal on map");
});

it("shows only explicitly available action costs while keeping roll-only choices", () => {
  const render = (turn?: DetectionReview["turn"]) => renderToStaticMarkup(<DetectionChecks review={{
    revision: "v1", canJudge: false, canRoll: true, turn,
    passive: { score: 11, base: 11, adjustment: 0, sources: [] },
    stealth: { formula: "1d20+3", sources: [] }, perception: { formula: "1d20+1", sources: [] },
  }} token={token} onCommand={() => {}} disabled={false} />);
  const outside = render();
  expect(outside).toContain("Hide · 1d20+3");
  expect(outside).not.toContain("Spend");
  const active = render({ round: 2 });
  expect(active).toContain("Spend Action and Search");
  expect(active).not.toContain("Cunning Action");
  const rogue = render({ round: 2, actionBlocked: "Action used", cunningAction: {} });
  expect(rogue).toContain("Action used");
  expect(rogue).toContain("Cunning Action · Spend Bonus Action and Hide");
  expect(rogue).not.toContain("Spend Action and Search");
  expect(rogue).toContain("Search · 1d20+1");
});
