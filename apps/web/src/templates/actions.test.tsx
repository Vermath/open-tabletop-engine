import { seedState, type Actor, type SceneAnnotation, type Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "../api.js";
import { createBlankCanvasDemoSnapshot } from "../blank-canvas-demo.js";
import { useWorkspaceRequests } from "../use-workspace-requests.js";
import { templateActions } from "./actions.js";

const hit = { id: "roll-1", formula: "3d6", total: 17 };
const save = {
  quickRoll: { id: "save-intelligence", formula: "1d20+5" },
  roll: { id: "roll-2", actorId: "caster", userId: "gm", campaignId: "camp_demo", visibility: "gm_only", formula: "1d20+5", total: 14 }
};

function setup() {
  vi.stubGlobal("window", { crypto: globalThis.crypto });
  const seed = seedState();
  const scene = seed.scenes[0]!;
  const { campaignId, id: sceneId } = scene;
  const caster: Actor = { ...seed.actors[0]!, campaignId, id: "caster", name: "Luna", systemId: "dnd-5e-srd" };
  const tokens: Token[] = ["Luna", "Hidden echo"].map((name, index) => ({
    ...seed.tokens[0]!, name, sceneId, actorId: caster.id, id: "token-" + index, hidden: index === 1,
    x: 250 + index * 50, y: 300, conditions: []
  }));
  const area: SceneAnnotation = {
    ...scene, id: "area", sceneId, createdByUserId: "gm", kind: "template", templateShape: "circle",
    radius: 150, color: "#bd2266", points: [{ x: 300, y: 325 }], affectedTokenIds: tokens.map((token) => token.id),
    templateSaveAbility: "intelligence", templateSaveDc: 14, templateDamageFormula: "3d6", templateDamageType: "cold"
  };
  const snapshot = { ...createBlankCanvasDemoSnapshot(), actors: [caster], tokens, scenes: [{ ...scene, annotations: [area] }] };
  const snapshotRef = { current: snapshot };
  const realtimeSelectionRef = { current: { userId: "gm", campaignId, sceneId } };
  const refresh = vi.fn(async () => snapshot);
  const setStatus = vi.fn();
  const setRollStatusAfterDiceReveal = vi.fn();
  const applyTokensToSnapshot = vi.fn();
  const undo = { mutationId: "mutation", expectedActorUpdatedAt: {}, expectedItemUpdatedAt: {} };
  const review = vi.fn<Parameters<typeof templateActions>[0]["prepareAndApplyDndTypedDamage"]>().mockResolvedValue({
    applied: true, actor: caster, actors: [caster], previews: [], rulesMutationId: undo.mutationId, undo
  });
  let actions!: ReturnType<typeof templateActions>;
  function Probe() {
    const requests = useWorkspaceRequests(realtimeSelectionRef, snapshotRef, refresh);
    actions = templateActions({
      campaignId, sceneId, currentUserId: "gm", diceVisibility: "public", requests, setStatus, setRollStatusAfterDiceReveal,
      snapshotRef, realtimeSelectionRef, refresh, hasPermission: () => true, applyActorToSnapshot: vi.fn(),
      applyTokensToSnapshot, prepareAndApplyDndTypedDamage: review
    });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return { actions, area, caster, tokens, snapshot, selection: realtimeSelectionRef.current, refresh, review,
    setStatus, setRollStatusAfterDiceReveal, applyTokensToSnapshot, post: vi.spyOn(api, "apiPost"), patch: vi.spyOn(api, "apiPatch") };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("area actions", () => {
  it("uses one private sheet roll per D&D character, halves before defenses and never patches that character directly", async () => {
    const { actions, area, caster, post, patch, review, setStatus } = setup();
    post.mockResolvedValueOnce(hit).mockResolvedValueOnce(save);
    await actions.resolveTemplateSaves(area);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[0]).toMatchObject(["/api/v1/dice/roll", {
      label: "Circle template save damage", visibility: "public", expectedUserId: "gm"
    }, { idempotencyKey: expect.any(String), signal: expect.any(AbortSignal) }]);
    expect(post.mock.calls[1]).toMatchObject(["/api/v1/campaigns/" + caster.campaignId + "/systems/dnd-5e-srd/actors/caster/roll", {
      rollId: "save-intelligence", expectedUpdatedAt: caster.updatedAt, visibility: "gm_only", consumeResources: false, applyEffect: false
    }, { idempotencyKey: expect.any(String), signal: expect.any(AbortSignal) }]);
    expect(JSON.stringify(post.mock.calls)).not.toContain("Hidden echo");
    const [result] = review.mock.calls[0]!;
    expect(result.targets).toEqual([caster]);
    expect(result.saves?.get(caster.id)).toEqual({ damage: 8, outcomeLabel: "Saved Intelligence 14 vs DC 14 · 1d20+5" });
    expect(setStatus).toHaveBeenCalledWith("Resolved saves for 2 tokens");
    expect(patch).not.toHaveBeenCalled();
  });

  it("respects automatic failures and keeps private damage private", async () => {
    const { actions, area, post, review } = setup();
    post.mockResolvedValueOnce(hit).mockResolvedValueOnce({
      quickRoll: { id: "save-dexterity", metadata: { automaticFailure: true } }, roll: { ...save.roll, formula: "0", total: 0 }
    });
    await actions.resolveTemplateSaves({ ...area, visibility: "gm", templateSaveAbility: "dexterity" });
    expect(post.mock.calls[0]![1]).toMatchObject({ visibility: "gm_only" });
    expect(review.mock.calls[0]![0].saves?.get("caster")).toEqual({
      damage: 17, outcomeLabel: "Failed Dexterity 0 vs DC 14 · Automatic failure"
    });
  });

  it("can roll without applying, or apply without a save, and gives each new action its own roll", async () => {
    const { actions, area, post, review, setRollStatusAfterDiceReveal } = setup();
    post.mockResolvedValue(hit);
    await actions.rollTemplateDamage(area);
    expect(review).not.toHaveBeenCalled();
    expect(setRollStatusAfterDiceReveal).toHaveBeenCalledWith(hit, "Template damage 17");
    await actions.applyTemplateDamage(area);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[0]![2]?.idempotencyKey).not.toEqual(post.mock.calls[1]![2]?.idempotencyKey);
    expect(review.mock.calls[0]![0].saves).toBeUndefined();
  });

  it("keeps unlinked saves private and writes against the exact approved token revision", async () => {
    const { actions, area, tokens, post, patch, review, applyTokensToSnapshot } = setup();
    const token = tokens[1]!;
    delete token.actorId;
    post.mockResolvedValueOnce(hit).mockResolvedValueOnce({ total: 8 });
    patch.mockResolvedValue(token);
    await actions.resolveTemplateSaves({ ...area, affectedTokenIds: [token.id] });
    expect(post.mock.calls[1]![1]).toMatchObject({ formula: "1d20", label: "Hidden echo Intelligence save", visibility: "gm_only" });
    expect(patch.mock.calls[0]![1]).toMatchObject({
      expectedUpdatedAt: token.updatedAt, conditions: [{ name: "Failed Intelligence 8 vs DC 14 - Damaged 17 cold" }]
    });
    expect(applyTokensToSnapshot).toHaveBeenCalledWith([token]);
    expect(review).not.toHaveBeenCalled();
  });

  it("stops instead of substituting a plain d20 for a private or unverifiable D&D roll", async () => {
    const { actions, area, post, patch, snapshot, review } = setup();
    const actor = snapshot.actors[0]!;
    snapshot.actors = [];
    await expect(actions.resolveTemplateSaves(area)).rejects.toThrow("linked sheet");
    expect(post).not.toHaveBeenCalled();
    snapshot.actors = [actor];
    post.mockResolvedValueOnce(hit).mockResolvedValueOnce({ ...save, roll: { ...save.roll, actorId: "another" } });
    await expect(actions.resolveTemplateSaves(area)).rejects.toThrow("could not be verified");
    expect(post).toHaveBeenCalledTimes(2);
    expect(patch).not.toHaveBeenCalled();
    expect(review).not.toHaveBeenCalled();
  });

  it("never applies a mixed group's token notes if its D&D review is cancelled", async () => {
    const { actions, area, tokens, post, patch, review } = setup();
    delete tokens[1]!.actorId;
    post.mockResolvedValueOnce(hit).mockResolvedValueOnce(save).mockResolvedValueOnce({ total: 9 });
    review.mockRejectedValueOnce(new Error("Template damage cancelled."));
    await expect(actions.resolveTemplateSaves(area)).rejects.toThrow("cancelled");
    expect(post).toHaveBeenCalledTimes(3);
    expect(review.mock.calls[0]![0].targets.map(({ id }) => id)).toEqual(["caster"]);
    expect(review.mock.calls[0]![0].separate).toEqual([{
      name: "Hidden echo", amount: 17, outcomeLabel: "Failed Intelligence 9 vs DC 14"
    }]);
    expect(patch).not.toHaveBeenCalled();
  });

  it.each(["scene", "user", "revision"])("stops on a %s change before resolving saves", async (change) => {
    const { actions, area, selection, snapshot, post, patch, review, refresh } = setup();
    post.mockImplementationOnce(async () => {
      if (change === "scene") selection.sceneId = "other";
      if (change === "user") selection.userId = "other";
      if (change === "revision") snapshot.tokens[0] = { ...snapshot.tokens[0]!, updatedAt: "new" };
      return hit;
    });
    const run = actions.resolveTemplateSaves(area);
    if (change === "user") await run;
    else await expect(run).rejects.toThrow("Refresh the template");
    expect(post).toHaveBeenCalledOnce();
    expect(review).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
});
