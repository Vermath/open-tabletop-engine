import { seedState, type Item } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createActionPreviewFingerprint } from "./action-preview-state.js";
import { actorActionRequest } from "./actor-action-review.js";
import { weaponPath, weaponPathOptions } from "./actor-weapon-map.js";
import type { CampaignMemberInfo } from "./api.js";

function duel() {
  const state = seedState();
  const actor = state.actors[0]!;
  const target = { ...actor, id: "foe", ownerUserId: "gm" };
  const scene = { ...state.scenes[0]!, walls: [] };
  const source = { ...state.tokens[0]!, actorId: actor.id, x: 100, y: 100 };
  const other = { ...source, id: "enemy", name: "Enemy", actorId: target.id, x: 200 };
  const weapon: Item = {
    id: "spear", campaignId: actor.campaignId, systemId: actor.systemId, name: "Spear", type: "item",
    actorId: actor.id, data: { weaponKind: "melee", properties: ["thrown"], range: "20/60" },
    createdAt: actor.createdAt, updatedAt: actor.updatedAt,
  };
  const seat: CampaignMemberInfo = {
    ...state.members[0]!, user: state.users[0]!, role: "gm", active: true, permissions: [
      "campaign.read", "actor.read", "scene.read", "token.read", "dice.roll", "scene.update", "token.reveal",
      "actor.readPrivate", "actor.update", "combat.manage", "chat.write", "chat.read",
    ],
  };
  const input = { seat, actor, target, scene, tokens: [source, other], items: [weapon], rollId: "item-spear-attack", scope: "turn" };
  const options = weaponPathOptions(input)!;
  return { input, source, other, seat, options };
}

describe("opt-in map attack controls", () => {
  it("keeps ordinary rolls unchanged and carries the selected pair through preview, review and serialization", () => {
    const { input, source, other, options } = duel();
    const { actor, target, scene, rollId } = input;
    const off = weaponPath(options, undefined, vi.fn());
    expect(off.input).toEqual({});
    expect(renderToStaticMarkup(<>{off.control}</>)).toContain("Check range and cover");
    const select = { ...options.initial, mode: "thrown" as const };
    const on = weaponPath(options, select, vi.fn());
    const html = renderToStaticMarkup(<>{on.control}</>);
    expect(html).toContain("10 ft · Thrown 20/60 ft · no cover");
    expect(html).toContain("GM ruling for this attack");
    const base = { campaignId: actor.campaignId, systemId: actor.systemId, actorId: actor.id, actorUpdatedAt: actor.updatedAt,
      rollId, targetActorId: target.id, applyEffect: false, consumeResources: true };
    const body = actorActionRequest(rollId, actor.updatedAt, { ...base, ...on.input }, "public");
    expect(body.weaponTargeting).toEqual({
      sourceTokenId: source.id, targetTokenId: other.id, mode: "thrown", sceneId: scene.id, expectedSceneUpdatedAt: scene.updatedAt,
      expectedSourceUpdatedAt: source.updatedAt, expectedTargetUpdatedAt: other.updatedAt,
    });
    const fingerprint = createActionPreviewFingerprint({ ...base, ...on.input });
    expect(createActionPreviewFingerprint(base)).not.toBe(fingerprint);
    const moved = weaponPathOptions({ ...input, tokens: [source, { ...other, updatedAt: "later" }] });
    const next = weaponPath(moved, { ...select, ruling: { revision: "previous", value: "advantage" } }, vi.fn());
    expect(next.input.weaponTargeting).not.toHaveProperty("ruling");
    expect(createActionPreviewFingerprint({ ...base, ...next.input })).not.toBe(fingerprint);
  });

  it("uses the selected monster attack's own reach or range without requiring inventory", () => {
    const { input } = duel();
    const quickRoll = { id: "monster-quills-attack", label: "Quills Attack", formula: "1d20+6",
      metadata: { attackType: "monster", range: "reach 10 ft. or range 60 ft." } };
    const attack = { ...input, rollId: quickRoll.id, quickRoll, items: [] };
    const options = weaponPathOptions(attack)!;
    const active = weaponPath(options, { ...options.initial, mode: "ranged" }, vi.fn());
    const html = renderToStaticMarkup(<>{active.control}</>);
    expect(html).toContain("Ranged");
    expect(html).not.toContain("Thrown");
    expect(html).toContain("10 ft · Range 60 ft · no cover");
    expect(active.input.weaponTargeting?.mode).toBe("ranged");
    expect(weaponPathOptions({ ...attack, rollId: "monster-quills-damage" })).toBeUndefined();
    quickRoll.metadata.range = "reach 5 ft.; animal form only";
    expect(weaponPathOptions(attack)).toBeUndefined();
  });

  it("requires exact piece selection on repeated actors and never silently rebinds a missing target", () => {
    const { input, source, other } = duel();
    const twin = { ...other, id: "other", x: 250 };
    const options = weaponPathOptions({ ...input, tokens: [source, other, twin] })!;
    expect(options.initial.to).toBeUndefined();
    expect(weaponPath(options, options.initial, vi.fn()).problem).toContain("Choose both pieces");
    const marked = weaponPathOptions({ ...input, tokens: [source, other, { ...twin, targetedByUserIds: [input.seat.userId] }] })!;
    expect(marked.initial.to).toBe(twin.id);
    const gone = weaponPath(weaponPathOptions(input), marked.initial, vi.fn());
    expect(gone.problem).toBeDefined();
    expect(gone.input).toEqual({});
    expect(renderToStaticMarkup(<>{gone.control}</>)).toContain("Target on map");
  });

  it("never carries a GM ruling to another seat or offers an override to the player", () => {
    const { input, options, seat } = duel();
    const player = { ...seat, role: "player" as const, userId: input.actor.ownerUserId! };
    const personal = weaponPathOptions({ ...input, seat: player })!;
    const old = weaponPath(personal, options.initial, vi.fn());
    expect(old.input).toEqual({});
    const active = weaponPath(personal, personal.initial, vi.fn());
    expect(active.input.weaponTargeting).toBeDefined();
    expect(renderToStaticMarkup(<>{active.control}</>)).not.toContain("GM ruling for this attack");
    for (const change of [
      { seat: { ...player, userId: "other" } }, { seat: { ...seat, active: false } },
      { seat: { ...seat, permissions: [] } }, { target: input.actor }, { rollId: "item-spear-damage" },
      { scene: { ...input.scene, gridType: "gridless" as const } },
    ]) expect(weaponPathOptions({ ...input, ...change })).toBeUndefined();
  });
});
