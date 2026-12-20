import { describe, expect, it } from "vitest";
import {
  actionPreviewContinuationMetadata,
  actionPreviewContinuationSelection,
  actionPreviewContinuationTickets,
  actorActionDraftForScope,
  actorActionDraftScopeKey,
  actorActionTargets,
  actionPreviewForFingerprint,
  actionPreviewIsReady,
  actionPreviewStatusMessage,
  createActionPreviewFingerprint,
  initialActorActionDraft,
  initialActionPreviewState,
  reduceActionPreviewState
} from "./action-preview-state.js";

function fingerprint(overrides: Partial<Parameters<typeof createActionPreviewFingerprint>[0]> = {}): string {
  return createActionPreviewFingerprint({
    campaignId: "camp-1",
    actorId: "actor-1",
    actorUpdatedAt: "2026-07-17T10:00:00.000Z",
    systemId: "dnd-5e-srd",
    rollId: "longsword-damage",
    targetActorId: "actor-2",
    targetActorUpdatedAt: "2026-07-17T10:00:01.000Z",
    applyEffect: true,
    consumeResources: true,
    saveOutcomes: { "actor-3": "failure", "actor-2": "success" },
    itemRevisions: [{ id: "item-2", updatedAt: "2" }, { id: "item-1", updatedAt: "1" }],
    combat: { id: "combat-1", updatedAt: "3", round: 2, turnIndex: 1, activeCombatantId: "combatant-1" },
    ...overrides
  });
}

describe("action preview identity", () => {
  it("is stable across record key order but changes with authoritative revisions and selections", () => {
    const first = fingerprint();
    const same = fingerprint({ saveOutcomes: { "actor-2": "success", "actor-3": "failure" } });

    expect(same).toBe(first);
    expect(fingerprint({ targetActorId: "actor-4" })).not.toBe(first);
    expect(fingerprint({ actorUpdatedAt: "2026-07-17T10:00:02.000Z" })).not.toBe(first);
    expect(fingerprint({ continuationId: "combat-1:2:1:actor-1:2" })).not.toBe(first);
    expect(fingerprint({ actorRevisions: [{ id: "actor-cleave", updatedAt: "2026-07-17T10:00:03.000Z" }] })).not.toBe(first);
    expect(fingerprint({ combat: { id: "combat-1", updatedAt: "4", round: 2, turnIndex: 1, activeCombatantId: "combatant-1" } })).not.toBe(first);
  });

  it("accepts only the latest matching request and never exposes a stale preview as ready", () => {
    const oldFingerprint = fingerprint();
    const nextFingerprint = fingerprint({ targetActorId: "actor-4" });
    let state = initialActionPreviewState<{ id: string }>();

    state = reduceActionPreviewState(state, { type: "request", requestId: 1, fingerprint: oldFingerprint });
    state = reduceActionPreviewState(state, { type: "invalidate" });
    state = reduceActionPreviewState(state, { type: "request", requestId: 3, fingerprint: nextFingerprint });
    state = reduceActionPreviewState(state, { type: "resolve", requestId: 1, fingerprint: oldFingerprint, preview: { id: "stale" } });

    expect(actionPreviewForFingerprint(state, nextFingerprint)).toBeUndefined();
    expect(actionPreviewIsReady(state, nextFingerprint)).toBe(false);

    state = reduceActionPreviewState(state, { type: "resolve", requestId: 3, fingerprint: nextFingerprint, preview: { id: "current" } });
    expect(actionPreviewForFingerprint(state, nextFingerprint)).toEqual({ id: "current" });
    expect(actionPreviewIsReady(state, nextFingerprint)).toBe(true);
    expect(actionPreviewForFingerprint(state, oldFingerprint)).toBeUndefined();
    expect(actionPreviewStatusMessage(state, oldFingerprint)).toBe("Preview changed; refreshing");
  });

  it("ignores a delayed failure after a newer preview is ready", () => {
    const currentFingerprint = fingerprint();
    let state = initialActionPreviewState<{ id: string }>();
    state = reduceActionPreviewState(state, { type: "request", requestId: 2, fingerprint: currentFingerprint });
    state = reduceActionPreviewState(state, { type: "resolve", requestId: 2, fingerprint: currentFingerprint, preview: { id: "ready" } });
    const afterDelayedFailure = reduceActionPreviewState(state, { type: "reject", requestId: 1, fingerprint: currentFingerprint, message: "old failure" });

    expect(afterDelayedFailure).toBe(state);
    expect(actionPreviewForFingerprint(afterDelayedFailure, currentFingerprint)).toEqual({ id: "ready" });
  });
});

describe("actor action draft boundaries", () => {
  it("synchronously resets destructive choices when actor, scene, or combat changes", () => {
    const firstScope = actorActionDraftScopeKey({ campaignId: "camp-1", actorId: "hero-1", sceneId: "scene-1", combatId: "combat-1" });
    const nextSceneScope = actorActionDraftScopeKey({ campaignId: "camp-1", actorId: "hero-1", sceneId: "scene-2", combatId: "combat-1" });
    const dirty = { ...initialActorActionDraft(firstScope, "hero-1"), targetActorId: "old-cultist", applyEffect: true, consumeResources: false };

    expect(actorActionDraftForScope(dirty, firstScope, "hero-1")).toBe(dirty);
    expect(actorActionDraftForScope(dirty, nextSceneScope, "hero-1")).toEqual({
      scopeKey: nextSceneScope,
      targetActorId: "hero-1",
      applyEffect: false,
      consumeResources: true
    });
    expect(actorActionDraftForScope(dirty, actorActionDraftScopeKey({ campaignId: "camp-1", actorId: "hero-1", sceneId: "scene-1", combatId: "combat-2" }), "hero-1"))
      .toMatchObject({ targetActorId: "hero-1", applyEffect: false, consumeResources: true });
    expect(actorActionDraftForScope(dirty, actorActionDraftScopeKey({ campaignId: "camp-1", actorId: "hero-2", sceneId: "scene-1", combatId: "combat-2" }), "hero-2"))
      .toMatchObject({ targetActorId: "hero-2", applyEffect: false, consumeResources: true });
    const switched = actorActionDraftScopeKey({ campaignId: "camp-1", actorId: "hero-1", sceneId: "scene-1", combatId: "combat-1", currentUserId: "another" });
    expect(actorActionDraftForScope(dirty, switched, "hero-1")).toEqual(initialActorActionDraft(switched, "hero-1"));
  });

  it("scopes targets to the scene, even when the source has no token and a namesake is on another map", () => {
    const actors = [{ id: "hero", name: "Aric" }, { id: "old", name: "Cultist" }, { id: "new", name: "Cultist" }];
    const result = actorActionTargets({
      actors, sourceActorId: "hero", currentUserId: "player", sceneId: "sanctum", combatActorIds: ["hero", "old", "new"],
      tokens: [
        { id: "one", name: "Old cultist", actorId: "old", sceneId: "market", targetedByUserIds: ["player"] },
        { id: "two", name: "New cultist", actorId: "new", sceneId: "sanctum" }
      ]
    });
    expect([...result.byId.keys()]).toEqual(["hero", "new"]);
    expect(result.labels).toEqual({ hero: "Aric", new: "Cultist" });
    expect(result.shortcuts).toEqual([]);
    expect(actorActionTargets({ actors, tokens: [], sourceActorId: "hero" }).actors).toEqual([actors[0]]);
    expect(actorActionTargets({ actors, tokens: [], sourceActorId: "hero", combatActorIds: ["new"] }).actors).toEqual(result.actors);
  });

  it("deduplicates marked creatures and distinguishes matching names, including repeated token aliases", () => {
    const actors = ["Aric", "Cultist", "Cultist", "cultist", "Cultist"].map((name, i) => ({ id: String(i), name }));
    const tokens = ["Aric", "North", "South", "South", "Cultist", "Clone", "No actor"].map((name, i) => ({
      id: "token-" + i, name, actorId: i === 5 ? "1" : String(i), sceneId: "hall",
      targetedByUserIds: i === 2 ? ["other"] : i === 0 ? [] : ["player"]
    }));
    const result = actorActionTargets({ actors, tokens, sceneId: "hall", sceneName: "Hall", sourceActorId: "0", sourceTokenId: "token-0", currentUserId: "player" });
    expect(result.labels).toEqual({
      0: "Aric", 1: "Cultist (North)", 2: "Cultist (South / token-2)", 3: "cultist (South / token-3)", 4: "Cultist (Hall / token-4)"
    });
    expect(result.shortcuts.map(({ actor }) => actor.id)).toEqual(["0", "1", "3", "4"]);
    expect(result.firstToken.get("1")).toBe(tokens[1]);
  });

  it("reads names and links a bounded number of times per target on a large board", () => {
    let nameReads = 0;
    let linkReads = 0;
    const actors = Array.from({ length: 500 }, (_, id) => ({ id: String(id), get name() { nameReads++; return "Hero " + id; } }));
    const tokens = actors.map(({ id }) => ({
      id: "token-" + id, name: "Hero " + id, sceneId: "large",
      get actorId() { linkReads++; return id; }, targetedByUserIds: ["player"]
    }));
    const result = actorActionTargets({ actors, tokens, sceneId: "large", sourceActorId: "0", currentUserId: "player" });
    expect(result.labels["499"]).toBe("Hero 499");
    expect(result.shortcuts).toHaveLength(500);
    expect(nameReads).toBeLessThanOrEqual(actors.length * 3);
    expect(linkReads).toBeLessThanOrEqual(tokens.length * 6);
  });
});

describe("action continuation metadata", () => {
  it("normalizes the exact server continuation and authoritative critical outcome", () => {
    expect(actionPreviewContinuationMetadata({
      action: {
        metadata: {
          continuationId: "combat-1:2:1:actor-1:4",
          criticalHitTargetActorIds: ["actor-2", "actor-2"],
          criticalOutcomes: [{
            targetActorId: "actor-2",
            naturalD20: 19,
            criticalMinimum: 19,
            outcome: "critical-hit",
            criticalNegated: false,
            finalCritical: true
          }]
        }
      }
    })).toEqual({
      continuationId: "combat-1:2:1:actor-1:4",
      criticalHitTargetActorIds: ["actor-2"],
      criticalOutcomes: [{
        targetActorId: "actor-2",
        naturalD20: 19,
        criticalMinimum: 19,
        outcome: "critical-hit",
        criticalNegated: false,
        finalCritical: true
      }]
    });
  });

  it("drops malformed metadata rather than enabling an untrusted continuation", () => {
    expect(actionPreviewContinuationMetadata({ action: { metadata: { continuationId: " ", criticalOutcomes: [{ outcome: "critical-hit" }] } } })).toEqual({
      criticalOutcomes: [],
      criticalHitTargetActorIds: []
    });
  });

  it("keeps every same-weapon Extra Attack ticket distinct with its own critical lineage", () => {
    const actorData = {
      rulesEngine: {
        actionEconomy: {
          continuations: {
            "combat-1": {
              round: 2,
              turnIndex: 1,
              actorId: "actor-1",
              tickets: [
                {
                  continuationId: "combat-1:2:1:actor-1:1",
                  sourceRollId: "item-sword-attack",
                  targetActorIds: ["actor-2"],
                  allowances: [{ rollId: "item-sword-damage" }],
                  criticalHitTargetActorIds: ["actor-2"],
                  criticalOutcomes: [{ targetActorId: "actor-2", naturalD20: 20, criticalMinimum: 20, outcome: "critical-hit", criticalNegated: false, finalCritical: true }]
                },
                {
                  continuationId: "combat-1:2:1:actor-1:2",
                  sourceRollId: "item-sword-attack",
                  targetActorIds: ["actor-2"],
                  allowances: [{ rollId: "item-sword-damage" }],
                  criticalOutcomes: [{ targetActorId: "actor-2", naturalD20: 14, criticalMinimum: 20, outcome: "hit", criticalNegated: false, finalCritical: false }]
                }
              ]
            }
          }
        }
      }
    };

    const tickets = actionPreviewContinuationTickets(actorData, "actor-1", { id: "combat-1", round: 2, turnIndex: 1 }, "item-sword-damage", ["actor-2"]);
    expect(tickets).toEqual([
      expect.objectContaining({ continuationId: "combat-1:2:1:actor-1:1", criticalHitTargetActorIds: ["actor-2"], criticalOutcomes: [expect.objectContaining({ naturalD20: 20, finalCritical: true })] }),
      expect.objectContaining({ continuationId: "combat-1:2:1:actor-1:2", criticalHitTargetActorIds: [], criticalOutcomes: [expect.objectContaining({ naturalD20: 14, finalCritical: false })] })
    ]);
    expect(actionPreviewContinuationSelection(tickets, undefined)).toBeUndefined();
    expect(actionPreviewContinuationSelection(tickets, "combat-1:2:1:actor-1:1")?.criticalOutcomes[0]).toMatchObject({ naturalD20: 20, finalCritical: true });
  });
});
