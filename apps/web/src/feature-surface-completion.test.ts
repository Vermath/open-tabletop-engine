import { resolve } from "node:path";
import type { Actor, Encounter, Scene } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { campaignMemoryChange, filterCampaignMemory, memoryFactStatus, type CampaignMemoryFact } from "./campaign-memory-panel.js";
import { aiResultsForReview } from "./proposal-review.js";
import { filterHandoutLibrary, parseHandoutTags, type HandoutLibraryItem } from "./handout-library-panel.js";
import { actorHitDicePools, preparedRestHitDieRolls, restPreviewPath, restPreviewValue, selectNextShortRestHitDie, selectedShortRestHitDice } from "./hit-dice-rest-card.js";
import { campaignSessionSort } from "./session-desk-panel.js";
import type { CampaignSessionInfo } from "./api.js";
import { canonicalSceneIdForWorldFilter, sceneWorldId, selectedSceneForWorldFilter, worldFilterMatchesScene } from "./world-atlas-panel.js";
import { encounterThreatCounts, encounterThreatFingerprint, savedEncountersForSystem } from "./encounter-builder.js";
import { readUiSource } from "./source-text.js";

const appSource = readUiSource(resolve(__dirname, "App.tsx"), "utf8");
const advancementHookSource = readUiSource(resolve(__dirname, "use-character-advancement.tsx"), "utf8");
const combatSource = readUiSource(resolve(__dirname, "use-combat-session.ts"), "utf8");
const sceneLibrarySource = readUiSource(resolve(__dirname, "use-scene-library.tsx"), "utf8");
const archivesSource = readUiSource(resolve(__dirname, "use-campaign-archives.tsx"), "utf8");
const actorPanelSource = readUiSource(resolve(__dirname, "actor-panel.tsx"), "utf8");
const advancementSource = readUiSource(resolve(__dirname, "advancement-flow.tsx"), "utf8");
const restSource = readUiSource(resolve(__dirname, "hit-dice-rest-card.tsx"), "utf8");
const archiveWizardSource = readUiSource(resolve(__dirname, "archive-wizards.tsx"), "utf8");
const chatSource = readUiSource(resolve(__dirname, "chat-rail.tsx"), "utf8");
const tableChatSource = readUiSource(resolve(__dirname, "use-table-chat.ts"), "utf8");
const stylesSource = readUiSource(resolve(__dirname, "styles.css"), "utf8");

describe("world atlas surface", () => {
  it("filters scenes by persisted world assignment and preserves an unfiled view", () => {
    const scene = { id: "scene-1", worldId: "world-1" } as Scene & { worldId?: string };
    const unfiled = { id: "scene-2" } as Scene;
    expect(sceneWorldId(scene)).toBe("world-1");
    expect(worldFilterMatchesScene(scene, "world-1")).toBe(true);
    expect(worldFilterMatchesScene(scene, "unfiled")).toBe(false);
    expect(worldFilterMatchesScene(unfiled, "unfiled")).toBe(true);
  });

  it("does not retain a scene from another world when the selected world is empty", () => {
    const first = { id: "scene-1", worldId: "world-1", active: true } as Scene & { worldId?: string };
    const second = { id: "scene-2", worldId: "world-2", active: false } as Scene & { worldId?: string };
    expect(selectedSceneForWorldFilter([first, second], first.id, "world-2")?.id).toBe(second.id);
    expect(canonicalSceneIdForWorldFilter([first, second], first.id, "world-2")).toBe(second.id);
    expect(selectedSceneForWorldFilter([first, second], first.id, "world-empty")).toBeUndefined();
    expect(canonicalSceneIdForWorldFilter([first, second], first.id, "world-empty")).toBe("");
    expect(appSource).toContain("canonicalPrepSceneId === sceneId");
  });

  it("wires first-class lore tabs and filters prep scenes only", () => {
    expect(appSource).toContain('"sessions", "worlds", "handouts", "journal", "memory"');
    expect(sceneLibrarySource).toContain('workspaceMode !== "prep" || worldFilterMatchesScene');
    expect(appSource).toContain("<WorldAtlasPanel");
    expect(appSource).toContain("<HandoutLibraryPanel");
    expect(appSource).toContain("<LazyCampaignMemoryPanel");
  });
});

describe("handout library surface", () => {
  const base: HandoutLibraryItem = {
    id: "handout-1",
    campaignId: "campaign-1",
    title: "Vault warning",
    body: "Do not wake the guardian.",
    visibility: "public",
    visibleToUserIds: [],
    visibleToActorIds: [],
    assetIds: [],
    tags: ["vault", "warning"],
    readByUserIds: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z"
  };

  it("deduplicates tags and combines text, world, and read filters", () => {
    expect(parseHandoutTags("vault, clue, vault")).toEqual(["vault", "clue"]);
    const inWorld = { ...base, worldId: "world-1" };
    expect(filterHandoutLibrary([inWorld], { query: "guardian", worldId: "world-1", read: "unread", userId: "user-1" })).toEqual([inWorld]);
    expect(filterHandoutLibrary([inWorld], { query: "", worldId: "unfiled", read: "all", userId: "user-1" })).toEqual([]);
  });
});

describe("campaign memory surface", () => {
  const facts = [
    { id: "candidate", campaignId: "campaign-1", text: "The bridge is trapped", status: "candidate", type: "location_profile", subject: "Old Bridge", visibility: "gm_only", sourceIds: [], updatedAt: "2026-01-02", createdAt: "2026-01-02" },
    { id: "canon", campaignId: "campaign-1", text: "Mira leads the guild", status: "approved", type: "npc_profile", subject: "Mira", visibility: "public", sourceIds: [], updatedAt: "2026-01-03", createdAt: "2026-01-03" },
    { id: "retconned", campaignId: "campaign-1", text: "Mira left the guild", status: "retconned", type: "retconned_fact", subject: "Mira", visibility: "public", sourceIds: ["journal-1"], updatedAt: "2026-01-04", createdAt: "2026-01-04" }
  ] as CampaignMemoryFact[];

  it("keeps candidates in review and approved facts in canon search", () => {
    expect(memoryFactStatus(facts[0]!)).toBe("candidate");
    expect(filterCampaignMemory(facts, { view: "canon", query: "Mira", type: "", subject: "", status: "", visibility: "" }).map((fact) => fact.id)).toEqual(["canon"]);
    expect(filterCampaignMemory(facts, { view: "review", query: "", type: "location_profile", subject: "bridge", status: "candidate", visibility: "gm_only" }).map((fact) => fact.id)).toEqual(["candidate"]);
    expect(filterCampaignMemory(facts, { view: "review", query: "", type: "", subject: "", status: "retconned", visibility: "" }).map((fact) => fact.id)).toEqual(["retconned"]);
  });

  it("preserves automatic approvals while a manual edit is in flight", () => {
    const automatic = facts[0]!;
    const manual = { ...automatic, id: "manual", text: "The toll is one gold piece" };
    const edited = { ...manual, text: "The toll is two gold pieces", updatedAt: "2026-01-05" };
    const run = { autoApprove: true, status: "running" as const, memoryIds: [automatic.id], proposalIds: [] };
    const pending = campaignMemoryChange({ after: manual })([automatic]);
    const snapshot = { memory: pending, proposals: [] };
    expect(aiResultsForReview(snapshot, [run]).memory).toEqual([manual]);
    expect(aiResultsForReview(snapshot, [{ ...run, autoApprove: false }]).memory).toEqual([manual, automatic]);

    const finishEdit = campaignMemoryChange({ before: manual, after: edited });
    const approved = { ...automatic, status: "approved" as const, updatedAt: "2026-01-06" };
    const latest = [manual, approved, facts[1]!];
    const memory = finishEdit(latest);
    expect(memory).toEqual([edited, approved, facts[1]]);
    expect(filterCampaignMemory(memory, { view: "review", status: "candidate", query: "", type: "", subject: "", visibility: "" })).toEqual([edited]);
    expect(campaignMemoryChange({ before: edited })(memory)).toEqual([approved, facts[1]]);
    expect(latest[0]).toBe(manual);
  });

  it("ignores late creates, edits and deletes after realtime has advanced the same fact", () => {
    const candidate = facts[0]!;
    const current = [{ ...candidate, status: "approved" as const, updatedAt: "2026-01-04" }];
    const staleEdit = campaignMemoryChange({ before: candidate, after: { ...candidate, updatedAt: "2026-01-03" } });
    expect(campaignMemoryChange({ after: candidate })(current)).toBe(current);
    expect(staleEdit(current)).toBe(current);
    expect(campaignMemoryChange({ before: candidate })(current)).toBe(current);
    expect(staleEdit([])).toEqual([]);
  });
});

describe("campaign session desk", () => {
  it("keeps the live session above planned and completed history", () => {
    const sessions = [
      { id: "done", status: "completed", number: 1 },
      { id: "plan", status: "planned", number: 3 },
      { id: "live", status: "live", number: 2 }
    ] as CampaignSessionInfo[];
    expect(campaignSessionSort(sessions).map((session) => session.id)).toEqual(["live", "plan", "done"]);
    expect(appSource).toContain("<SessionDeskPanel");
    expect(appSource).toContain("<LiveSessionBanner");
  });
});

describe("saved encounter builder lifecycle", () => {
  it("reopens only the active system plus honest legacy saves", () => {
    const encounters = [
      { id: "current", systemId: "generic-fantasy", updatedAt: "2026-01-03", threats: [{ id: "guard", count: 2 }] },
      { id: "other", systemId: "mystic-noir", updatedAt: "2026-01-04", threats: [{ id: "shade", count: 1 }] },
      { id: "legacy", updatedAt: "2026-01-02" }
    ] as Encounter[];
    expect(savedEncountersForSystem(encounters, "generic-fantasy").map((encounter) => encounter.id)).toEqual(["current", "legacy"]);
    expect(encounterThreatCounts({ threats: [{ id: "guard", count: 2 }] })).toEqual({ guard: 2 });
    expect(encounterThreatFingerprint([{ id: "guard", count: 2 }, { id: "mage", count: 1 }])).toBe("guard:2|mage:1");
  });

  it("uses authoritative snapshot callbacks and a permission-gated two-step delete", () => {
    const builderSource = readUiSource(resolve(__dirname, "encounter-builder.tsx"), "utf8");
    expect(appSource).toContain("savedEncounters={snapshot.encounters}");
    expect(appSource).toContain("onEncounterDeleted={removeEncounterFromSnapshot}");
    expect(appSource.match(/encounter\.campaignId !== realtimeSelectionRef\.current\.campaignId/g)).toHaveLength(2);
    expect(appSource).toContain("realtimeSelectionRef.current.campaignId === selectedCampaign.id");
    expect(builderSource).toContain("useDeleteConfirmation(changed || !props.canSave ? undefined : current)");
    expect(builderSource).toContain("!deletion.armed");
    expect(builderSource).toContain("deleteSavedEncounter(savedEncounter.id, current.updatedAt)");
    expect(builderSource).toContain("savedEncounter && props.canSave");
    expect(builderSource).toContain("Update encounter");
    expect(builderSource).toContain("Place & review combat");
    expect(builderSource).toContain("onLaunchThreats");
    expect(appSource).toContain("launchEncounterThreatTokens");
    expect(appSource).toContain("openEncounterCombatSetup(encounterId)");
    expect(combatSource).toContain("setCombatSetupOpen(true)");
    expect(appSource).toContain("/encounter-monster-placements");
    expect(appSource).toContain("encounterMonsterPlacementAttemptsRef");
  });
});

describe("player recovery and chat completion", () => {
  it("surfaces multiclass hit-dice pools and submits the explicitly selected dice", () => {
    const actor = { data: { hitDicePools: [{ className: "Wizard", size: "d6", current: 2, max: 2 }, { className: "Fighter", size: "d10", current: 4, max: 5 }] } } as unknown as Actor;
    const pools = actorHitDicePools(actor);
    expect(pools).toHaveLength(2);
    expect(selectedShortRestHitDice(pools, { Wizard: 2, Fighter: 1 })).toEqual([
      { className: "Wizard" },
      { className: "Wizard" },
      { className: "Fighter" }
    ]);
    expect(selectedShortRestHitDice(pools, {})).toEqual([]);
    expect(selectNextShortRestHitDie(pools, "Wizard", true)).toEqual({ Wizard: 1 });
    expect(selectNextShortRestHitDie(pools, "Fighter", true)).toEqual({ Fighter: 1 });
    expect(selectNextShortRestHitDie(pools, "Unknown", true)).toEqual({});
    expect(actorPanelSource).toContain("<HitDiceRestCard");
    expect(advancementHookSource).toContain("...(choices.hitPointMode ? { hitPointMode: choices.hitPointMode } : {})");
    expect(advancementHookSource).toContain("{ signal: request.controller.signal, idempotencyKey }");
  });

  it("prepares and reviews the exact advancement before an idempotent commit", () => {
    expect(advancementHookSource).toContain("prepare: true");
    expect(advancementHookSource).toContain("preparedPreviewKey");
    expect(appSource).toContain("onPreviewActor={previewSelectedActorAdvancement}");
    expect(advancementSource).toContain("advancement-preview:${browserUuid()}");
    expect(advancementSource).toContain("advancement-commit:${browserUuid()}");
    expect(advancementSource).toContain("Reviewed the exact proposed changes");
    expect(advancementSource).toContain("change.source.rulesVersion");
  });

  it("prepares and reviews exact server-rolled rests before an idempotent commit", () => {
    expect(appSource).toContain("onPreviewRestActor={previewSelectedActorRest}");
    expect(advancementHookSource).toContain('operation: "rest"');
    expect(advancementHookSource).toContain("...(preparedPreviewKey ? { preparedPreviewKey }");
    expect(restSource).toContain("-rest-preview:${browserUuid()}");
    expect(restSource).toContain("const preparedPreviewKey = restReview.preview.preparation.preparedPreviewKey ?? restReview.preview.preparation.idempotencyKey");
    expect(restSource).toContain("preparedPreviewKey,");
    expect(restSource).toContain("Reviewed the exact proposed rest changes");
    expect(restSource).toContain("change.source.rulesVersion");
    expect(preparedRestHitDieRolls({ preparation: { idempotencyKey: "preview", actorUpdatedAt: "now", request: { restType: "short", hitDice: [{ className: "Wizard", roll: 4 }, { className: "Fighter" }] } } })).toEqual([{ className: "Wizard", roll: 4 }]);
    expect(restPreviewPath("/hp/current")).toBe("Hp · Current");
    expect(restPreviewValue({ current: 7, max: 12 })).toBe('{"current":7,"max":12}');
  });

  it("exposes inline edit-own-message controls and supported dice presets accessibly", () => {
    expect(chatSource).toContain("onEditMessage");
    expect(chatSource).toContain('aria-label="Edit chat message"');
    expect(chatSource).toContain("onReplyToMessage");
    expect(chatSource).toContain("onDeleteMessage");
    expect(chatSource).toContain("onModerateMessage");
    expect(chatSource).toContain("Select delete again to confirm.");
    expect(chatSource).toContain("Moderation status for message from");
    expect(appSource).toContain("<ChatRail {...chatActions}");
    expect(tableChatSource).toContain("onReplyToMessage: (message) =>");
    expect(tableChatSource).toContain("Finish or clear your private reply first.");
    expect(tableChatSource).toContain("updateComposer({ replyId: message.id })");
    expect(appSource).toContain('canModerate={hasPermission("chat.moderate")}');
    expect(chatSource).toContain("Send failed:");
    expect(chatSource).toContain("Saving formula...");
    expect(chatSource).not.toContain("props.onSubmitCommand().catch(console.error)");
    expect(chatSource).toContain("diceQuickPresets.map");
    expect(chatSource).toContain("Reduce dice modifier by 1");
    expect(stylesSource).toContain("@media (max-width: 640px)");
    expect(stylesSource).toContain(".lore-panel button:focus-visible");
  });
});

describe("portable scoped exports", () => {
  it("offers world and selected-collection exports with required scope parameters", () => {
    expect(archiveWizardSource).toContain('<option value="world">One world</option>');
    expect(archiveWizardSource).toContain('<option value="selected_collections">Let me choose</option>');
    expect(archivesSource).toContain('params.set("scopeId", archiveExportWorldId)');
    expect(archivesSource).toContain('params.set("collections", archiveExportCollections.join(","))');
    expect(archiveWizardSource).toContain('aria-label="Archive export collection selection"');
    expect(stylesSource).toContain(".archive-export-collections");
  });

  it("reuses one idempotency key and immutable options when retrying an archive import", () => {
    const importer = readUiSource(resolve(__dirname, "use-archive-import.ts"), "utf8");
    expect(importer).toContain("idempotencyKey: attempt.idempotencyKey");
    expect(importer).toContain("setFailure({ file, message, attempt })");
    expect(importer).toContain("run(failure.file, failure.attempt)");
    expect(importer).toContain("approvedArchiveImport(review, importKey())");
  });
});
