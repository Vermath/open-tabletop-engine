import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Actor, Combat, CombatLegendaryActionPrompt } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { boundedCombatCounter, CombatPanel, combatRosterPatch, combatTurnCombatant, CombatVitalsControls, LegendaryActionPromptCard, nextCombatTurnPosition, parseCombatantConditions } from "./combat-panel.js";

const source = readFileSync(resolve(__dirname, "combat-panel.tsx"), "utf8").replace(/\r\n/g, "\n");
const appSource = readFileSync(resolve(__dirname, "App.tsx"), "utf8").replace(/\r\n/g, "\n");
const combatSource = readFileSync(resolve(__dirname, "use-combat-session.ts"), "utf8").replace(/\r\n/g, "\n");
const sheetSource = readFileSync(resolve(__dirname, "use-actor-sheet.ts"), "utf8").replace(/\r\n/g, "\n");
const legendaryClientSource = readFileSync(resolve(__dirname, "legendary-action-client.ts"), "utf8").replace(/\r\n/g, "\n");
const stylesSource = readFileSync(resolve(__dirname, "styles.css"), "utf8").replace(/\r\n/g, "\n");

describe("combatant draft editing", () => {
  it("normalizes committed combat fields", () => {
    expect(parseCombatantConditions(" prone, stunned,  ")).toEqual(["prone", "stunned"]);
    expect(boundedCombatCounter("9")).toBe(3);
    expect(boundedCombatCounter("-1")).toBe(0);
  });

  it("keeps keystrokes local and commits once on blur", () => {
    expect(source).toContain("function CombatantDraftInput(props:");
    expect(source).toContain("if (pendingRef.current || draft === props.value) return;");
    expect(source).toContain("onChange={(event) => setDraft(event.target.value)}");
    expect(source).toContain("if (skipBlurCommitRef.current)");
    expect(source).toContain("void commit();");
    expect(source).not.toContain("onChange={(event) => props.onUpdateCombatant(props.combat!, combatant.id, { initiative:");
  });

  it("synchronously guards combat toggles, turn changes, and GM actions", () => {
    expect(source).toContain("const pendingControlsRef = useRef<Set<string>>(new Set());");
    expect(source).toContain("if (pendingControlsRef.current.has(key)) return;");
    expect(source).toContain("pendingControlsRef.current.add(key);");
    expect(source).toContain("pendingControlsRef.current.delete(key);");
    expect(source).toContain("runPendingControl(`action:${action.id}`");
    expect(source).toContain("runPendingControl(`turn:${props.combat!.id}`");
    expect(source).toContain("runPendingControl(`combatant:${combatant.id}:readiness`");
    expect(source).toContain("runPendingControl(`combatant:${combatant.id}:defeated`");
    expect(source).toContain("runPendingControl(`combatant:${combatant.id}:resource`");
    expect(source).toContain('runPendingControl("combat:start", "Start combat", props.onStart)');
    expect(source).toContain("<RetryableActionNotice");
    expect(source).not.toContain("console.error");
  });

  it("shows both rolled amounts and applied defenses only in the GM's pending damage review", () => {
    const combat = testCombat();
    const hit = { type: "damage", targetActorName: "Scout", amount: 3, before: 30, after: 27,
      resistance: ["piercing"], immunity: ["poison"] };
    const resolution = {
      rollId: "monster-bite-damage",
      action: { metadata: {
        damageComponents: [{ formula: "1d8+3", damageType: "piercing" }, { formula: "2d6", damageType: "poison" }],
        damageBreakdown: { piercing: 7, poison: 5 }
      } },
      effects: [hit]
    };
    combat.actions = [{
      id: "bite", actorId: "spider", actorName: "Spider", campaignId: combat.campaignId, combatId: combat.id,
      rollId: resolution.rollId, actionLabel: "Bite Damage", targetActorIds: ["b"], applyEffect: true, consumeResources: true,
      requestedByUserId: "player", status: "pending_gm", actorUpdates: [], rolls: [], preparedPreviewKey: "review",
      expectedCombatUpdatedAt: combat.updatedAt, expectedActorUpdatedAt: {}, expectedItemUpdatedAt: {}, resolution,
      createdAt: combat.updatedAt, updatedAt: combat.updatedAt
    }];
    const panel = (canManage: boolean) => {
      const props: Partial<Parameters<typeof CombatPanel>[0]> = {
        combat, campaignId: combat.campaignId, currentUserId: canManage ? "gm" : "player", canManage,
        actors: [], tokens: [], recentCombats: [], auditLogs: [], portraits: new Map()
      };
      return renderToStaticMarkup(createElement(CombatPanel, props as Parameters<typeof CombatPanel>[0]));
    };
    expect(panel(true)).toContain("Scout · 7 piercing + 5 poison before defenses · piercing resistance · poison immunity · 30 → 27 HP");
    expect(panel(false)).not.toMatch(/poison immunity|piercing resistance|30 → 27 HP|before defenses/);
    combat.actions[0]!.resolution = { ...resolution, effects: [{ type: "damage", amount: 3 }] };
    expect(panel(true)).toContain("7 piercing + 5 poison before defenses</small>");
  });

  it("reports Savage Attacker comparisons in GM review only when both rolls are visible", () => {
    const combat = testCombat();
    const panel = (canManage: boolean, savageAttacker?: unknown) => {
      combat.actions = [{
        id: "hit", actorId: "actor-a", actorName: "A", campaignId: combat.campaignId, combatId: combat.id,
        rollId: "item-sword-damage", actionLabel: "Longsword", targetActorIds: ["b"], applyEffect: true, consumeResources: true,
        requestedByUserId: "player", status: "pending_gm", actorUpdates: [], rolls: [], preparedPreviewKey: "review",
        expectedCombatUpdatedAt: combat.updatedAt, expectedActorUpdatedAt: {}, expectedItemUpdatedAt: {},
        resolution: { action: { metadata: { savageAttackerUsed: true, savageAttacker } } },
        createdAt: combat.updatedAt, updatedAt: combat.updatedAt
      }];
      const props: Partial<Parameters<typeof CombatPanel>[0]> = {
        combat, campaignId: combat.campaignId, currentUserId: canManage ? "gm" : "player", canManage,
        actors: [], tokens: [], recentCombats: [], auditLogs: [], portraits: new Map()
      };
      return renderToStaticMarkup(createElement(CombatPanel, props as Parameters<typeof CombatPanel>[0]));
    };
    const result = { totals: [12, 8], kept: 0 };
    expect(panel(true, result)).toContain("Savage Attacker · 12 or 8 · kept 12 · Adjusted damage before defenses");
    expect(panel(false, result)).not.toMatch(/Savage Attacker|12 or 8/);
    expect(panel(true)).not.toContain("Savage Attacker");
    expect(panel(false)).toContain("Roll details unavailable");
  });

  it("offers only Reject for a GM when Undo restores a pending review from an earlier revision", () => {
    const combat = testCombat();
    combat.actions = [{
      id: "attack", actorId: "actor-a", actorName: "A", campaignId: combat.campaignId, combatId: combat.id,
      rollId: "sword", actionLabel: "Sword", targetActorIds: ["b"], applyEffect: true, consumeResources: true,
      requestedByUserId: "player", status: "pending_gm", actorUpdates: [], rolls: [], preparedPreviewKey: "review",
      expectedCombatUpdatedAt: combat.updatedAt, expectedActorUpdatedAt: {}, expectedItemUpdatedAt: {},
      createdAt: combat.updatedAt, updatedAt: combat.updatedAt
    }];
    const props: Partial<Parameters<typeof CombatPanel>[0]> = {
      combat, campaignId: combat.campaignId, currentUserId: "gm", canManage: true,
      actors: [], tokens: [], recentCombats: [], auditLogs: [], portraits: new Map()
    };
    const review = () => renderToStaticMarkup(createElement(CombatPanel, props as Parameters<typeof CombatPanel>[0]))
      .split('aria-label="Pending combat actions"')[1]!.split("</section>")[0]!;
    const buttons = (html: string) => Array.from(html.matchAll(/<button([^>]*)>(.*?)<\/button>/g), match =>
      [match[2]!.replace(/<[^>]*>/g, "").trim(), match[1]!.includes("disabled")]);
    expect(buttons(review())).toEqual([["Reject", false], ["Confirm", false]]);
    expect(review()).toContain("Changing the turn expires the current review.");
    combat.updatedAt = "2026-07-17T00:00:02.000Z";
    expect(review()).toContain("This review has expired");
    expect(buttons(review())).toEqual([["Reject", false], ["Confirm", true]]);
    combat.actions.push({ ...combat.actions[0]!, id: "new", actionLabel: "Torch", expectedCombatUpdatedAt: combat.updatedAt });
    expect(review()).toContain("or rejecting an older review");
    expect(review().indexOf("Torch")).toBeLessThan(review().indexOf("Sword"));
    expect(combat.actions.map(row => row.id)).toEqual(["attack", "new"]);
  });

  it("preserves the active combatant when initiative sorting changes around a roster update", () => {
    const combat = testCombat();
    const added = { id: "c", tokenId: "token-c", name: "C", initiative: 20, defeated: false };
    expect(combatRosterPatch(combat, [...combat.combatants, added])).toEqual({
      combatants: [...combat.combatants, added],
      turnIndex: 1
    });
    expect(combatRosterPatch(combat, combat.combatants.filter((combatant) => combatant.id !== "a"))).toEqual({
      combatants: [combat.combatants[1]],
      turnIndex: 0
    });
  });

  it("wraps initiative and skips defeated combatants for the next-turn cue", () => {
    const combat = testCombat();
    expect(nextCombatTurnPosition(combat, 1)).toEqual({ turnIndex: 1, round: 1 });
    expect(nextCombatTurnPosition({ ...combat, turnIndex: 1 }, 1)).toEqual({ turnIndex: 0, round: 2 });
    expect(nextCombatTurnPosition({ ...combat, combatants: [{ ...combat.combatants[0]!, defeated: false }, { ...combat.combatants[1]!, defeated: true }] }, 1)).toEqual({ turnIndex: 0, round: 2 });
    expect(nextCombatTurnPosition({ ...combat, combatants: combat.combatants.map((combatant) => ({ ...combatant, defeated: true })) }, 1)).toEqual({ turnIndex: 0, round: 1 });
  });

  it("stops previous navigation at the first reachable turn and rewinds later rounds correctly", () => {
    const combat = testCombat();
    expect(nextCombatTurnPosition(combat, -1)).toEqual({ turnIndex: 0, round: 1 });
    expect(nextCombatTurnPosition({ ...combat, turnIndex: 1 }, -1)).toEqual({ turnIndex: 0, round: 1 });
    expect(nextCombatTurnPosition({ ...combat, round: 2 }, -1)).toEqual({ turnIndex: 1, round: 1 });
    const leadingDefeated = { ...combat, turnIndex: 1, combatants: [{ ...combat.combatants[0]!, defeated: true }, combat.combatants[1]!] };
    expect(nextCombatTurnPosition(leadingDefeated, -1)).toEqual({ turnIndex: 1, round: 1 });
    expect(nextCombatTurnPosition({ ...leadingDefeated, round: 2 }, -1)).toEqual({ turnIndex: 1, round: 1 });
    expect(nextCombatTurnPosition({ ...combat, combatants: [combat.combatants[0]!] }, -1)).toEqual({ turnIndex: 0, round: 1 });
    expect(nextCombatTurnPosition({ ...combat, combatants: combat.combatants.map((combatant) => ({ ...combatant, defeated: true })) }, -1)).toEqual({ turnIndex: 0, round: 1 });
    expect(source).toContain("disabled={!canGoPrevious || turnPending}");
  });

  it("uses privacy-safe turn presentation and falls back for legacy combat payloads", () => {
    const legacy = testCombat();
    expect(combatTurnCombatant(legacy, "current")?.id).toBe("a");
    expect(combatTurnCombatant(legacy, "next")?.id).toBe("b");

    const hiddenCurrent = { ...legacy, turnPresentation: { nextCombatantId: "b" } };
    expect(combatTurnCombatant(hiddenCurrent, "current")).toBeUndefined();
    expect(combatTurnCombatant(hiddenCurrent, "next")?.id).toBe("b");

    const hiddenNext = { ...legacy, turnPresentation: { currentCombatantId: "a" } };
    expect(combatTurnCombatant(hiddenNext, "current")?.id).toBe("a");
    expect(combatTurnCombatant(hiddenNext, "next")).toBeUndefined();
  });

  it("renders keyboard-reachable disabled vitals controls with a permission reason", () => {
    const html = renderToStaticMarkup(createElement(CombatVitalsControls, {
      actor: testActor(),
      combat: testCombat(),
      canAdjust: false,
      disabledReason: "Requires actor.update permission",
      onAdjust: async () => undefined
    }));
    expect(html).toContain('aria-label="Hero healing amount"');
    expect(html).toContain('aria-label="Hero temporary hit points"');
    expect(html).toContain('title="Requires actor.update permission"');
    expect(html).toContain("disabled");
  });

  it("connects damage, healing, temporary HP, and roster changes to authoritative App handlers", () => {
    expect(source).toContain("<TypedDamageCard");
    expect(source).toContain('onAdjust(props.actor, kind, amount, props.combat)');
    expect(source).toContain("Keep the selected token and initiative available for explicit retry.");
    expect(source).toContain("Preserve both drafts so correcting a conflict or retrying never loses input.");
    expect(sheetSource).toContain("/combat-vitals`");
    expect(sheetSource).toContain("applyActorToSnapshot(result.actor)");
    expect(sheetSource).toContain("if (result.combat) applyCombatToSnapshot(result.combat)");
    expect(appSource).toContain("onAddCombatant={addCombatantToActiveCombat}");
    expect(appSource).toContain("onRemoveCombatant={removeCombatantFromActiveCombat}");
    expect(stylesSource).toContain("@media (max-width: 640px)");
    expect(stylesSource).toContain(".combat-vitals-controls");
  });

  it("renders the full reviewed legendary-action opportunity and permission state", () => {
    const prompt = testLegendaryActionPrompt();
    const allowedHtml = renderToStaticMarkup(createElement(LegendaryActionPromptCard, {
      combat: testCombat(),
      prompt,
      canSpend: true,
      disabledReason: "Requires combat.manage permission",
      onSpend: async () => undefined
    }));
    expect(allowedHtml).toContain("Legendary action available (2/3)");
    expect(allowedHtml).toContain('aria-label="Ancient Dragon legendary action option"');
    expect(allowedHtml).toContain('<option value="Detect" selected="">Detect</option>');
    expect(allowedHtml).toContain('<option value="Tail Attack">Tail Attack</option>');
    expect(allowedHtml).toContain('aria-label="Ancient Dragon legendary action cost"');
    expect(allowedHtml).toContain("Reviewed/manual: choose targets and resolve the option at the table.");

    const deniedHtml = renderToStaticMarkup(createElement(LegendaryActionPromptCard, {
      combat: testCombat(),
      prompt,
      canSpend: false,
      disabledReason: "Requires actor.update permission",
      onSpend: async () => undefined
    }));
    expect(deniedHtml).toContain('title="Requires actor.update permission"');
    expect(deniedHtml).toContain("Requires actor.update permission");
    expect(deniedHtml).toContain("disabled");
  });

  it("posts an exact revision-guarded legendary-action spend and keeps failed drafts retryable", () => {
    expect(source).toContain("Keep the option and cost so the GM can resolve a stale revision and retry.");
    expect(source).toContain("parsedCost > props.prompt.remainingUses");
    expect(source).toContain("await props.onSpend(props.combat, props.prompt, selectedOption, parsedCost)");
    expect(legendaryClientSource).toContain("/legendary-actions/${latestActor.id}/spend");
    expect(legendaryClientSource).toContain("expectedActorUpdatedAt: latestActor.updatedAt");
    expect(legendaryClientSource).toContain("expectedCombatUpdatedAt: latestCombat.updatedAt");
    expect(legendaryClientSource).toContain('idempotencyKey: newMutationAttemptKey("legendary-action")');
    expect(combatSource).toContain("applyActorToSnapshot(result.actor)");
    expect(combatSource).toContain("applyCombatToSnapshot(result.combat)");
  });
});

function testActor(): Actor {
  return {
    id: "actor-a",
    campaignId: "campaign-a",
    systemId: "dnd-5e-srd",
    ownerUserId: "user-a",
    type: "character",
    name: "Hero",
    data: { hp: { current: 0, max: 10 } },
    permissions: {},
    createdAt: "2026-07-17T00:00:00.000Z",
    updatedAt: "2026-07-17T00:00:00.000Z"
  };
}

function testCombat(): Combat {
  return {
    id: "combat-a",
    campaignId: "campaign-a",
    active: true,
    round: 1,
    turnIndex: 0,
    manualTurnOrder: false,
    combatants: [
      { id: "a", tokenId: "token-a", actorId: "actor-a", name: "A", initiative: 10, defeated: false },
      { id: "b", tokenId: "token-b", name: "B", initiative: 5, defeated: false }
    ],
    createdAt: "2026-07-17T00:00:00.000Z",
    updatedAt: "2026-07-17T00:00:00.000Z"
  };
}

function testLegendaryActionPrompt(): CombatLegendaryActionPrompt {
  return {
    id: "legendary-prompt-a",
    actorId: "dragon-a",
    combatantId: "combatant-dragon-a",
    actorName: "Ancient Dragon",
    round: 2,
    afterTurnIndex: 1,
    remainingUses: 2,
    maximumUses: 3,
    options: ["Detect", "Tail Attack"],
    resolution: "reviewed-manual",
    createdAt: "2026-07-17T00:00:00.000Z",
    updatedAt: "2026-07-17T00:00:00.000Z"
  };
}
