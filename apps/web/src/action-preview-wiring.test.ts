import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { changesRealtimeRecord } from "./realtime-snapshot-delta.js";
import { readUiSource } from "./source-text.js";

const actorPanelSource = readUiSource(resolve(__dirname, "actor-panel.tsx"), "utf8");
const appSource = readUiSource(resolve(__dirname, "App.tsx"), "utf8");
const actorActionsSource = readUiSource(resolve(__dirname, "use-actor-actions.ts"), "utf8");
const recordsSource = readUiSource(resolve(__dirname, "use-actor-records.ts"), "utf8");

describe("actor action preview wiring", () => {
  it("invalidates every action-selection control before a replacement preview starts", () => {
    expect(actorPanelSource).toContain("selectActionPreview(action.rollId)");
    expect(actorPanelSource).toContain("selectActionTarget(event.target.value)");
    expect(actorPanelSource).toContain("selectActionApplyEffect(event.target.checked)");
    expect(actorPanelSource).toContain("selectActionConsumeResources(event.target.checked)");
    expect(actorPanelSource).toContain("onChange={selectWeaponMasteryDraft}");
    expect(actorPanelSource).toContain("selectActionEffectChoice(event.target.value)");
    expect(actorPanelSource).not.toContain("onChange={(event) => props.setActionTargetActorId(event.target.value)}");
    expect(actorPanelSource).not.toContain("onChange={(event) => props.setActionApplyEffect(event.target.checked)}");
    expect(actorPanelSource).not.toContain("onChange={(event) => props.setActionConsumeResources(event.target.checked)}");
  });

  it("isolates action drafts by actor, scene, combat, signed-in seat and sheet access", () => {
    expect(actorPanelSource).toContain("actorActionDraftScopeKey({ campaignId: props.campaignId");
    expect(actorPanelSource).toContain("actorActionDraftForScope(storedActionDraft, actionDraftScopeKey");
    expect(actorPanelSource).toContain("sceneId: props.scene?.id");
    expect(actorPanelSource).toContain("combatId: props.combat?.id");
    expect(actorPanelSource).toContain("actionTargetActors.map((actor)");
    expect(actorPanelSource).toContain("actorActionTargets({");
    expect(actorPanelSource).toContain("shortcuts: tokenActionTargetOptions");
    expect(actorPanelSource).toContain("reviewActorNames: actionTargetNameOverrides");
    expect(actorActionsSource).toContain("options.reviewActorNames?.[candidate.id] ?? candidate.name");
    expect(actorPanelSource).not.toContain("props.actionTargetActorId");
    expect(actorPanelSource).not.toContain("props.actionApplyEffect");
    const panelKey = appSource.match(/key=\{`actor-panel:([^`]*)`\}/)?.[1] ?? "";
    for (const dimension of [
      "campaignId", "currentUserId", "sessionTransportEpoch", "Boolean(sheetActor)",
      'selectedActor?.id ?? "none"', 'selectedScene?.id ?? "none"', 'activeCombat?.id ?? "none"',
    ]) expect(panelKey).toContain("${" + dimension + "}");
  });

  it("keeps the review available and never bypasses the exact prepared commit, even in one step", () => {
    expect(actorPanelSource).toContain("Preview ready - nothing committed");
    expect(actorPanelSource).toContain("Continue to final review shows the exact outcome first");
    expect(actorPanelSource).toContain('aria-label="Continue to final review"');
    // One-step use is opt-in per click, and only skips the dialog for a result the server resolved completely.
    expect(actorPanelSource).toContain("commitCurrentActionPreview = () => submitActionPreview(false)");
    expect(actorPanelSource).toContain("useCurrentActionPreviewNow = () => submitActionPreview(true)");
    expect(actorPanelSource).toContain("props.useActorAction(previewAction.rollId, oneStep ? { ...previewActionCommitOptions, oneStep } : previewActionCommitOptions)");
    expect(actorActionsSource).toContain("const quickUse = !options.consumable || checkPreparedConsumable(prepared, options.consumable);");
    expect(actorActionsSource).toContain("committedWithoutReview = Boolean(options.oneStep) && quickUse && preparedActionIsRoutine(prepared, review);");
    expect(actorActionsSource).toContain("if (!await consequenceReview.review(review)) return { cancelled: true };");
    // The modal announces its uncommitted state. A separate toast can obscure both choices on a phone.
    expect(actorActionsSource).not.toContain("final exact-action review open");
    expect(actorActionsSource).toContain("preparedPreviewKey: prepared.preparation.preparedPreviewKey");
    expect(actorActionsSource).toContain("action pending GM confirmation");
  });

  it("binds commits to one current authoritative preview and continuation", () => {
    expect(actorPanelSource).toContain("expectedUpdatedAt: props.actor.updatedAt");
    expect(actorPanelSource).toContain("actionPreviewForFingerprint(actionPreviewState, actionPreviewFingerprint)");
    expect(actorPanelSource).toContain("!actionPreviewReady");
    expect(actorPanelSource).toContain("if (!actionPreviewReady || !actionPreview || !previewAction) return;");
    expect(actorPanelSource).toContain("continuationId: previewContinuation.continuationId");
    expect(actorPanelSource).toContain("continuationId: selectedActionContinuationId");
    expect(actorPanelSource).toContain("setPreferredActionContinuationId(previewContinuation.continuationId)");
    expect(actorPanelSource).toContain("actionPreviewContinuationSelection(availableActionContinuations, preferredActionContinuationId)");
    expect(actorPanelSource).toContain("Preview did not bind to the selected committed attack");
    expect(actorPanelSource).toContain("Bound to exact server ticket");
    expect(actorPanelSource).toContain("Retry preview");
    expect(actorActionsSource).toContain("actorActionRequest(rollId, actor.updatedAt, { ...options, consumeResources }, diceVisibility)");
    expect(readUiSource(resolve(__dirname, "actor-action-review.ts"), "utf8")).toContain("continuationId: options.continuationId");
  });

  it("includes the Cleave secondary actor and owned items in preview identity", () => {
    expect(actorPanelSource).toContain("selectedPreviewWeaponMasteryUse?.secondaryTargetActorId");
    expect(actorPanelSource).toContain("[props.actor?.id, selectedPreviewTargetId, secondaryPreviewTargetId]");
    expect(actorPanelSource).toContain("actorRevisions: previewActorRevisions");
    expect(actorPanelSource).toContain("itemRevisions: previewItemRevisions");
  });

  it("does not let delayed actor, item, or combat events replace a newer HTTP revision", () => {
    expect(recordsSource).toContain("upsertNewestRealtimeRecord(current.actors, actor)");
    expect(recordsSource).toContain("upsertNewestRealtimeRecord(current.items, item)");
    expect(recordsSource).toContain("upsertNewestRealtimeRecord(current.combats, combat)");
    expect(recordsSource).toContain("if (!changesRealtimeRecord(knownActor, actor)) return;");
    expect(changesRealtimeRecord(
      { updatedAt: "2026-07-17T12:00:02.000Z" },
      { updatedAt: "2026-07-17T12:00:01.000Z" }
    )).toBe(false);
  });
});
