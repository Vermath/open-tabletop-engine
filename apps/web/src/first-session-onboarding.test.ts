import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const appSource = readFileSync(resolve(__dirname, "App.tsx"), "utf8");
const sceneFieldsSource = readFileSync(resolve(__dirname, "scene-manager-fields.tsx"), "utf8");
const setupFlowSource = readFileSync(resolve(__dirname, "use-campaign-setup.tsx"), "utf8");
const peopleSource = readFileSync(resolve(__dirname, "use-campaign-people.tsx"), "utf8");
const setupSource = readFileSync(resolve(__dirname, "campaign-setup-steps.tsx"), "utf8");
const backgroundCalibrationSource = readFileSync(resolve(__dirname, "scene-background-calibration.ts"), "utf8");
const journalPanelSource = readFileSync(resolve(__dirname, "journal-panel.tsx"), "utf8");
const stylesSource = readFileSync(resolve(__dirname, "styles.css"), "utf8");

describe("first-session onboarding", () => {
  it("opts the setup wizard into API starter content by default", () => {
    expect(appSource).toContain("renderCampaignSetup(selectedCampaign, reportError)");
    expect(setupFlowSource).toContain("setupStarterContent");
    expect(setupSource).toContain('aria-label="Include starter content"');
    expect(setupFlowSource).toContain("starterContent: setupStarterContent");
    expect(setupFlowSource).toContain('scene.name === "First Session"');
  });

  it("keeps setup wizard scene and handout controls on the bare campaign path", () => {
    expect(setupFlowSource).toContain("if (!setupStarterContent && !progress.scene)");
    expect(setupFlowSource).toContain("if (!setupStarterContent && !progress.onboardingCreated)");
    expect(setupSource).toContain("Setup initial scene name");
    expect(setupSource).toContain("Setup onboarding title");
  });

  it("makes empty states actionable without new flows", () => {
    expect(appSource).toContain("Create a scene to open the tabletop.");
    expect(appSource).toContain('aria-label="Create scene from empty board"');
    expect(appSource).toContain("createScene().catch");
    expect(appSource).toContain("No party actors yet.");
    expect(appSource).toContain('aria-label="Open character creator from party rail"');
    expect(journalPanelSource).toContain("Recap is ready after play.");
    expect(stylesSource).toContain("First-session onboarding empty-state CTAs");
  });

  it("hands completed setup to the next useful workspace without duplicate submissions", () => {
    expect(setupFlowSource).toContain("campaignSetupBusyRef.current");
    expect(setupFlowSource).toContain("campaignSetupProgressRef.current");
    expect(setupFlowSource).toContain("organizationId: activeOrganizationId");
    expect(setupFlowSource).toContain("userId: currentUserId");
    expect(setupSource).toContain('className="campaign-setup-fieldset" disabled={props.busy || props.recoveryPending}');
    expect(setupFlowSource).toContain("campaignSetupGenerationRef.current");
    expect(setupFlowSource).toContain("campaignSetupAbortRef.current");
    expect(setupFlowSource).toContain("campaignSetupIdempotencyRef.current");
    expect(setupFlowSource).toContain("idempotencyKey: setupIdempotencyKeys.campaign");
    expect(setupFlowSource).toContain("idempotencyKey: setupIdempotencyKeys.scene");
    expect(setupFlowSource).toContain("idempotencyKey: setupIdempotencyKeys.journal");
    expect(setupFlowSource).toContain("setupRequestIsCurrent()");
    expect(setupFlowSource).toContain('selectWorkspaceContext(campaign.id, progress.scene?.id ?? "", currentUserId, { preserveCampaignSetup: true });');
    expect(setupFlowSource).toContain("campaignSetupProgressRef.current = progress;");
    expect(setupFlowSource).toContain('resetWorkspaceNavigation("prep", setupStarterContent ? "sessions" : "content")');
    expect(setupFlowSource).toContain('setManageCategory("people")');
    expect(setupSource).toContain("Creating campaign...");
    expect(setupSource).toContain("Retry Campaign Setup");
    expect(setupSource).toContain("Cancel setup");
    expect(setupSource).toContain("Keep campaign as-is");
  });

  it("shows and clears the shareable link for the current campaign and issuer", () => {
    expect(setupFlowSource).toContain("showSetupInvite(progress);");
    expect(peopleSource).toContain("setIssuedInvite(setupInvite)");
    expect(peopleSource).toContain("setIssuedInvite(result)");
    expect(peopleSource).toContain("issuedInvite?.invite.campaignId === campaignId");
    expect(peopleSource).toContain("issuedInvite.invite.invitedByUserId === currentUserId");
    expect(peopleSource).toContain('activeInvite ? absoluteInviteUrl(activeInvite.acceptUrl) : ""');
    expect(peopleSource).toContain('aria-label="Invite link"');
    expect(peopleSource).toContain("copyInviteLink()");
    expect(peopleSource).toContain("setIssuedInvite(undefined)");
    expect(peopleSource).toContain("current?.invite.id === inviteId ? undefined : current");
    expect(peopleSource).toContain("progress.inviteEmail");
    expect(peopleSource).toContain("progress.inviteRole");
    expect(peopleSource).toContain("focusInviteLinkAfterSetupRef.current = true");
    expect(peopleSource).toContain('workspaceMode !== "manage" || manageCategory !== "people" || !inviteAcceptUrl');
    expect(peopleSource).toContain("inviteLink.focus()");
  });

  it("makes map upload a recoverable background-to-calibration workflow", () => {
    const assets = readFileSync(resolve(__dirname, "use-table-assets.ts"), "utf8");
    expect(assets).toContain('throw new Error("Select a scene before uploading a map.")');
    expect(assets).toContain("await uploadAssetToLibrary(file, true");
    expect(assets).toContain("uploadPreparedSceneMap({ scene: currentSceneForMutation(backgroundScene)");
    expect(appSource).toContain("selected: options.selected ?? realtimeSelectionRef.current.sceneId === scene.id");
    expect(appSource).toContain("setGridCalibrationOpen(plan.calibrationOpen)");
    expect(backgroundCalibrationSource).toContain('if (scene.gridType === "gridless")');
    expect(assets).toContain("finishSceneBackgroundChange(result.scene");
    expect(backgroundCalibrationSource).toContain('mapCalibrationComplete: scene.gridType === "gridless" && Boolean(scene.backgroundAssetId)');
    expect(appSource).toContain('mapCalibrationComplete: Boolean(targetScene.backgroundAssetId)');
    expect(sceneFieldsSource).toContain('Map upload failed: ${errorMessage(error)}');
    expect(sceneFieldsSource).toContain('finally(() => { input.value = ""; })');
    expect(sceneFieldsSource).toContain('disabled={!selectedScene || !hasPermission("scene.create") || !hasPermission("scene.update")}');
  });
});
