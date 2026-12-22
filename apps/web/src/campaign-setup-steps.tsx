import { emberVaultLayout, type Actor, type Campaign, type Scene, type Token, type UserRole } from "@open-tabletop/core";
import { ArrowLeft, ArrowRight, Check, Shield } from "lucide-react";
import { useEffect, useRef, type Ref } from "react";
import { campaignPermissionTemplates, type CampaignPermissionTemplateId } from "./admin-data.js";
import { campaignSetupSteps, moveCampaignSetupRoute, type CampaignSetupDraftInput, type CampaignSetupStepId } from "./campaign-setup-state.js";
import { gridLabels, SceneGridFields, sceneGridFormSummary } from "./scene-grid-fields.js";
import { VaultStage } from "./vault-invitation.js";
import "./campaign-setup.css";
import { t } from "./i18n.js";

const stepLabels: Record<CampaignSetupStepId, string> = {
  campaign: "Campaign",
  scene: "Scene & map",
  invitation: "Invitation",
  review: "Review"
};

const stepHeadings: Record<CampaignSetupStepId, string> = {
  campaign: "Name the campaign",
  scene: "Prepare the first scene",
  invitation: "Invite the table",
  review: "Review and create"
};

export interface CampaignSetupStepsProps {
  draft: CampaignSetupDraftInput;
  systems: Array<{ id: string; name: string }>;
  busy: boolean;
  recoveryPending: boolean;
  draftNotice?: string;
  submitButtonRef?: Ref<HTMLButtonElement>;
  onChange(patch: Partial<CampaignSetupDraftInput>): void;
  onSubmit(): void | Promise<void>;
  onCancel(): void;
  onKeep(): void | Promise<void>;
  onDiscardDraft(): void;
}

export function CampaignSetupSteps(props: CampaignSetupStepsProps) {
  const { draft } = props;
  const step = draft.route.step;
  const heading = useRef<HTMLHeadingElement>(null);
  const focusStep = useRef(false);
  useEffect(() => {
    if (!focusStep.current) return;
    focusStep.current = false;
    heading.current?.focus();
  }, [step]);
  const emberVault = draft.starterAdventure === "ember-vault";
  const activeIndex = campaignSetupSteps.indexOf(step);
  const permissionTemplate = campaignPermissionTemplates.find((template) => template.id === draft.permissionTemplate) ?? campaignPermissionTemplates[0]!;
  const update = (patch: Partial<CampaignSetupDraftInput>) => props.onChange({
    ...patch,
    route: { ...draft.route, skipped: draft.route.skipped.filter((step) => step !== draft.route.step) }
  });
  function move(action: "back" | "next" | "skip" | CampaignSetupStepId) {
    const route = moveCampaignSetupRoute(draft.route, action);
    focusStep.current = route.step !== step;
    props.onChange({
      ...(action === "skip" && step === "scene" ? { starterContent: true } : {}),
      ...(action === "skip" && step === "invitation" ? { inviteEnabled: false } : {}),
      route
    });
  }

  return (
    <form
      className="create-drawer-form campaign-setup-steps"
      aria-busy={props.busy}
      onSubmit={(event) => {
        event.preventDefault();
        if (draft.route.step !== "review" && !props.recoveryPending) move("next");
        else void props.onSubmit();
      }}
    >
      <div className="setup-progress">
        <span className="section-title">{t("Campaign Setup")}</span>
        <span>{t("Step {0} of {1}", activeIndex + 1, campaignSetupSteps.length)}</span>
      </div>
      {props.draftNotice && (
        <div className="campaign-setup-draft-notice" role="status">
          <span>{props.draftNotice}</span>
          <button className="ghost-button" type="button" onClick={props.onDiscardDraft}>{t("Start fresh")}</button>
        </div>
      )}
      <ol className="campaign-setup-step-nav" aria-label={t("Campaign setup steps")}>
        {campaignSetupSteps.map((step, index) => (
          <li key={step}>
            <button
              type="button"
              disabled={props.busy || props.recoveryPending}
              aria-current={step === draft.route.step ? "step" : undefined}
              aria-label={`${index + 1}. ${t(stepLabels[step])}${draft.route.skipped.includes(step) ? t(" (skipped)") : ""}`}
              onClick={() => move(step)}
            >
              <span>{index + 1}</span> {t(stepLabels[step])}
              {draft.route.skipped.includes(step) && <small>{t("Skipped")}</small>}
            </button>
          </li>
        ))}
      </ol>
      <fieldset className="campaign-setup-fieldset" disabled={props.busy || props.recoveryPending}>
        <legend className="sr-only">{t(stepLabels[step])}</legend>
        <section className="campaign-setup-step" aria-labelledby="campaign-setup-heading">
          <h3 ref={heading} tabIndex={-1} id="campaign-setup-heading">{t(stepHeadings[step])}</h3>
          {step === "campaign" && <CampaignBasics draft={draft} systems={props.systems} update={update} />}
          {step === "scene" && <CampaignOpening draft={draft} update={update} />}
          {step === "invitation" && (
            <>
              <p className="account-summary">{t("You can also create an invite later in People.")}</p>
              <label className="inline-check">
                <input aria-label={t("Create starter invite")} type="checkbox" checked={draft.inviteEnabled}
                  onChange={(event) => update({ inviteEnabled: event.target.checked })} />
                <span>{t("Create starter invite")}</span>
              </label>
              {draft.inviteEnabled && <div className="setup-pair">
                <label><span>{t("Invite email")} <small>{t("Optional")}</small></span>
                  <input aria-label={t("Setup invite email")} type="email" autoComplete="email" value={draft.inviteEmail}
                    placeholder={t("player@example.com")} onChange={(event) => update({ inviteEmail: event.target.value })} />
                </label>
                <label><span>{t("Invited role")}</span>
                  <select aria-label={t("Setup default player permission preset")} value={draft.inviteRole}
                    onChange={(event) => update({ inviteRole: event.target.value as UserRole })}>
                    <option value="player">{t("Player - owns characters and plays live")}</option>
                    <option value="observer">{t("Observer - read-only table access")}</option>
                    <option value="assistant_gm">{t("Assistant GM - prep and moderation")}</option>
                    <option value="gm">{t("GM - full campaign management")}</option>
                  </select>
                </label>
              </div>}
              {draft.inviteEnabled && <p className="setup-invite-note" role="status">
                <Shield size={16} aria-hidden="true" />
                {inviteAccess(draft)}
              </p>}
              <details className="campaign-setup-advanced">
                <summary>{t("Advanced permission settings")}</summary>
                <div className="campaign-setup-advanced-fields">
                  <label><span>{t("Campaign permission template")}</span>
                    <select aria-label={t("Setup campaign permission template")} value={draft.permissionTemplate}
                      onChange={(event) => update({ permissionTemplate: event.target.value as CampaignPermissionTemplateId })}>
                      {campaignPermissionTemplates.map((template) => <option key={template.id} value={template.id}>{t(template.label)}</option>)}
                    </select>
                  </label>
                  <p className="account-summary">{t(permissionTemplate.description)}</p>
                </div>
              </details>
            </>
          )}
          {step === "review" && <>
            {!draft.name.trim() && <p className="account-summary" role="alert">
              {t("Add a campaign name in step one before creating the table.")}
              <button className="ghost-button" type="button" onClick={() => move("campaign")}>{t("Name the campaign")}</button>
            </p>}
            {emberVault && <p className="account-summary">{t("Valen Ash and Mira Vale start at the vault entrance. The Vault Watch encounter is ready to run.")}</p>}
            <SetupImpact draft={draft} systems={props.systems} permissionLabel={permissionTemplate.label} />
          </>}
        </section>
      </fieldset>
      {props.recoveryPending && <p className="account-summary campaign-setup-recovery" role="status">{t("The campaign already exists. Retry to finish the remaining setup without creating a duplicate.")}</p>}
      <div className="campaign-setup-actions">
        {activeIndex > 0 && !props.recoveryPending && !props.busy &&
          <button className="ghost-button" type="button" onClick={() => move("back")}><ArrowLeft size={15} aria-hidden="true" /> {t("Back")}</button>}
        {(step === "scene" || step === "invitation") && !props.recoveryPending &&
          <button className="ghost-button" type="button" onClick={() => move("skip")}>{t("Skip for now")}</button>}
        {props.busy && <button className="ghost-button" type="button" onClick={props.onCancel}>{t("Cancel setup")}</button>}
        {props.recoveryPending && <button className="ghost-button" type="button" onClick={() => void props.onKeep()}>{t("Keep campaign as-is")}</button>}
        {step === "review" || props.recoveryPending ? (
          <button ref={props.submitButtonRef} className="primary-button" type="submit" disabled={!draft.name.trim() || props.busy}>
            <Check size={16} aria-hidden="true" />
            {props.busy ? t("Creating campaign...") : props.recoveryPending ? t("Retry Campaign Setup") : t("Create Campaign Setup")}
          </button>
        ) : (
          <button className="primary-button" type="submit" disabled={step === "campaign" && !draft.name.trim()}>
            {t("Next: {0}", t(stepLabels[campaignSetupSteps[activeIndex + 1]!]))} <ArrowRight size={15} aria-hidden="true" />
          </button>
        )}
      </div>
    </form>
  );
}

interface SetupFields {
  draft: CampaignSetupDraftInput;
  update(patch: Partial<CampaignSetupDraftInput>): void;
}

function CampaignBasics({ draft, update, systems }: SetupFields & Pick<CampaignSetupStepsProps, "systems">) {
  const emberVault = draft.starterAdventure === "ember-vault";
  const hasVault = systems.length === 0 || systems.some((system) => system.id === "dnd-5e-srd");
  return (
    <div className="setup-basics">
      <label><span>{t("Campaign name")}</span>
        <input autoFocus aria-label={t("Campaign name")} value={draft.name} required placeholder={t("The Silver Coast")}
          onChange={(event) => update({ name: event.target.value })} />
      </label>
      <label><span>{t("Description")} <small>{t("Optional")}</small></span>
        <textarea aria-label={t("Campaign description")} value={draft.description} rows={2} placeholder={t("What brings the party together?")}
          onChange={(event) => update({ description: event.target.value })} />
      </label>
      <div className="setup-adventure" data-selected={emberVault || undefined}>
        {hasVault && <VaultStage lazy />}
        <label><span>{t("Starting adventure")}</span>
          <select aria-label={t("Starting adventure")} aria-describedby="setup-adventure-note" value={draft.starterAdventure ?? "blank"}
            onChange={(event) => update(event.target.value === "ember-vault"
              ? { starterAdventure: "ember-vault", systemId: "dnd-5e-srd", starterContent: true, name: draft.name.trim() ? draft.name : "The Ember Vault" }
              : { starterAdventure: undefined })}>
            <option value="blank">{t("Blank campaign")}</option>
            <option value="ember-vault" disabled={!hasVault}>{t("Play Ember Vault")}</option>
          </select>
        </label>
        <p className="account-summary" id="setup-adventure-note">
          {emberVault ? t("Includes the illustrated vault, two equipped heroes and the Vault Watch encounter. Uses D&D 5.5e SRD.")
            : hasVault ? t("Choose Play Ember Vault for the illustrated map, two heroes and a ready encounter.")
            : t("The Ember Vault needs D&D 5.5e SRD, which is unavailable here.")}
        </p>
      </div>
      <div className="setup-pair">
        <label><span>{t("Rules system")}</span>
          <select aria-label={t("Campaign rules system")} disabled={emberVault} value={draft.systemId} onChange={(event) => update({ systemId: event.target.value })}>
            {systems.length === 0 ? <option value="dnd-5e-srd">{t("D&D 5.5e SRD")}</option> : systems.map((system) => <option key={system.id} value={system.id}>{system.name}</option>)}
          </select>
        </label>
        <label><span>{t("Who can find it")}</span>
          <select aria-label={t("Campaign visibility")} value={draft.visibility} onChange={(event) => update({ visibility: event.target.value as Campaign["visibility"] })}>
            <option value="private">{t("Private")}</option>
            <option value="invite_only">{t("Invite only")}</option>
            <option value="public">{t("Public")}</option>
          </select>
        </label>
      </div>
    </div>
  );
}

function CampaignOpening({ draft, update }: SetupFields) {
  if (draft.starterAdventure === "ember-vault") return (
    <div className="setup-vault-scene">
      <VaultStage lazy />
      <div>
        <strong>{t("Vault Entry")}</strong>
        <p>{t("Vault Entry includes a calibrated map, Valen Ash and Mira Vale, and three adversaries. The Ember Key handout introduces the party’s objective.")}</p>
        <small>{sceneGridFormSummary("square", emberVaultLayout.width, emberVaultLayout.height, emberVaultLayout.gridSize)} · D&amp;D 5.5e SRD</small>
      </div>
    </div>
  );
  const { starterContent } = draft;
  return (
    <>
      <label className="inline-check">
        <input aria-label={t("Include starter content")} type="checkbox" checked={starterContent}
          onChange={(event) => update({ starterContent: event.target.checked })} />
        <span>{t("Include starter content")}</span>
      </label>
      <p className="account-summary">
        {starterContent ? t("First Session includes a blank board, a welcome journal and private GM notes. Turn off starter content to customize the scene.")
          : t("Set up a blank board now. You can add a map and tokens in Prep.")}
      </p>
      <label><span>{t("Custom scene name")}</span>
        <input aria-label={t("Setup initial scene name")} disabled={starterContent} value={draft.sceneName} placeholder={t("Opening Scene")}
          onChange={(event) => update({ sceneName: event.target.value })} />
      </label>
      <details className="campaign-setup-advanced">
        <summary>{t("Advanced scene and onboarding settings")}</summary>
        <div className="campaign-setup-advanced-fields">
          <label><span>{t("Scene folder")} <small>{t("Optional")}</small></span>
            <input aria-label={t("Setup initial scene folder")} disabled={starterContent} value={draft.sceneFolder} placeholder={t("session-0")}
              onChange={(event) => update({ sceneFolder: event.target.value })} />
          </label>
          <div className="setup-pair">
            <label><span>{t("Width (px)")}</span>
              <input aria-label={t("Setup scene width")} type="number" min={200} disabled={starterContent} value={draft.sceneWidth}
                onChange={(event) => update({ sceneWidth: Number(event.target.value) })} />
            </label>
            <label><span>{t("Height (px)")}</span>
              <input aria-label={t("Setup scene height")} type="number" min={200} disabled={starterContent} value={draft.sceneHeight}
                onChange={(event) => update({ sceneHeight: Number(event.target.value) })} />
            </label>
          </div>
          <fieldset className="campaign-setup-grid-fields setup-pair" disabled={starterContent}>
            <legend className="sr-only">{t("Scene grid")}</legend>
            <SceneGridFields mode="setup" gridType={draft.sceneGridType} gridSize={draft.sceneGridSize}
              onGridTypeChange={(sceneGridType) => update({ sceneGridType })} onGridSizeChange={(sceneGridSize) => update({ sceneGridSize })} />
          </fieldset>
          {!starterContent && <p className="account-summary">
            {sceneGridFormSummary(draft.sceneGridType, Math.max(200, draft.sceneWidth), Math.max(200, draft.sceneHeight), Math.max(10, draft.sceneGridSize))}
          </p>}
          <label><span>{t("Welcome handout title")}</span>
            <input aria-label={t("Setup onboarding title")} disabled={starterContent} value={draft.onboardingTitle} placeholder={t("Welcome to the Table")}
              onChange={(event) => update({ onboardingTitle: event.target.value })} />
          </label>
          <label><span>{t("Public handout text")} <small>{t("Optional")}</small></span>
            <textarea aria-label={t("Setup onboarding copy")} disabled={starterContent} value={draft.onboardingBody} placeholder={t("Table rules and first-session goals")}
              onChange={(event) => update({ onboardingBody: event.target.value })} />
          </label>
          <p className="account-summary">{t("Leave the text blank to skip the public handout.")}</p>
        </div>
      </details>
    </>
  );
}

function inviteAccess(draft: CampaignSetupDraftInput) {
  const role = roleLabel(draft.inviteRole);
  return draft.inviteEmail.trim()
    ? "Only an account with this email can accept the " + role + " invite."
    : "Anyone signed in with this link can accept the " + role + " invite.";
}

function setupSceneSummary(draft: CampaignSetupDraftInput) {
  if (draft.starterAdventure === "ember-vault") {
    const { width, height, gridSize } = emberVaultLayout;
    return "Vault Entry - " + width + "x" + height + " - grid " + gridSize;
  }
  // The server supplies a fixed board for starter content, even if the draft
  // contains custom dimensions from an earlier step or organization defaults.
  if (draft.starterContent) return "First Session - 1200x800 - grid 50 - starter content";
  const kind = draft.sceneGridType;
  const grid = kind === "gridless" ? "gridless" : "grid " + Math.max(10, draft.sceneGridSize);
  return [
    draft.sceneName.trim() || "Opening Scene",
    Math.max(200, draft.sceneWidth) + "x" + Math.max(200, draft.sceneHeight),
    kind === "square" || kind === "gridless" ? grid : gridLabels[kind] + " · " + grid,
    draft.sceneFolder.trim() || "no folder"
  ].join(" - ");
}

function SetupImpact({ draft, systems, permissionLabel }: Pick<CampaignSetupStepsProps, "draft" | "systems"> & { permissionLabel: string }) {
  const systemName = systems.find((system) => system.id === draft.systemId)?.name ?? (draft.systemId === "dnd-5e-srd" ? "D&D 5.5e SRD" : draft.systemId);
  const visibility = draft.visibility === "invite_only" ? "Invite only" : draft.visibility === "public" ? "Public" : "Private";
  const invite = draft.inviteEnabled ? roleLabel(draft.inviteRole) + " invite" + (draft.inviteEmail.trim() ? " for " + draft.inviteEmail.trim() : "") : "No starter invite";
  const onboarding = draft.starterAdventure === "ember-vault" ? "The Ember Key player handout"
    : draft.starterContent ? "Starter content: First Session and welcome notes"
    : draft.onboardingBody.trim() ? "Public handout: " + (draft.onboardingTitle.trim() || "Welcome to the Table") : "No onboarding handout";
  return (
    <dl className="campaign-setup-impact" aria-label={t("Campaign setup impact")}>
      <div><dt>{t("Campaign")}</dt><dd>{draft.name.trim() || t("Name required")}</dd></div>
      <div><dt>{t("Rules system")}</dt><dd>{systemName}</dd></div>
      <div><dt>{t("Scene")}</dt><dd>{setupSceneSummary(draft)}</dd></div>
      <div><dt>{t("Onboarding")}</dt><dd>{onboarding}</dd></div>
      <div><dt>{t("Access")}</dt><dd>{visibility} - {invite}{draft.inviteEnabled && <small>{inviteAccess(draft)}</small>}</dd></div>
      <div><dt>{t("Permissions")}</dt><dd>{permissionLabel}</dd></div>
    </dl>
  );
}

export interface FirstSessionSetupInput {
  actors: Array<Pick<Actor, "id" | "ownerUserId" | "type">>;
  currentUserId: string;
  canManage: boolean;
  canCreateCharacter: boolean;
  memberCount: number;
  pendingInviteCount: number;
  scenes: Array<Pick<Scene, "id" | "backgroundAssetId" | "gridType" | "metadata">>;
  tokens: Array<Pick<Token, "sceneId"> & Partial<Pick<Token, "layer">>>;
  encounterCount: number;
}

export interface FirstSessionSetupStep {
  id: "character" | "invitation" | "scene" | "encounter" | "play";
  label: string;
  detail: string;
  complete: boolean;
}

export function deriveFirstSessionSetupSteps(input: FirstSessionSetupInput): FirstSessionSetupStep[] {
  const characterReady = input.actors.some((actor) => actor.type === "character" && (input.canManage || actor.ownerUserId === input.currentUserId));
  const readyScene = input.scenes.find((scene) => sceneMapIsReady(scene) && input.tokens.some((token) => token.sceneId === scene.id && token.layer !== "map"));
  if (!input.canManage) return [
    { id: "character", label: "Your character", detail: characterReady ? "Your character is ready." : input.canCreateCharacter ? "Create or claim the character you will play." : "Ask the GM to assign your character.", complete: characterReady },
    { id: "play", label: "Join the table", detail: readyScene ? "The table has a playable scene ready." : "The GM is still preparing a map and token on the first scene.", complete: characterReady && Boolean(readyScene) }
  ];
  const sceneParts = [
    input.scenes.length > 0,
    input.scenes.some((scene) => Boolean(scene.backgroundAssetId)),
    input.scenes.some((scene) => sceneMapIsReady(scene)),
    input.scenes.some((scene) => input.tokens.some((token) => token.sceneId === scene.id && token.layer !== "map"))
  ];
  const missingSceneParts = ["scene", "map", "map calibration", "token"].filter((_, index) => !sceneParts[index]);
  const sceneDetail = readyScene
    ? "The first tabletop scene is ready."
    : missingSceneParts.length === 0
      ? "Put a map and token together on the same scene."
      : `To complete this step, add ${missingSceneParts.join(", ")}.`;
  return [
    { id: "character", label: "Create a character", detail: characterReady ? "At least one player character is ready." : "Create or import the first player character.", complete: characterReady },
    { id: "invitation", label: "Invite players", detail: input.memberCount > 1 ? "A player has joined the campaign." : input.pendingInviteCount > 0 ? "An invitation is waiting to be accepted." : "Create an invitation when the player is ready.", complete: input.memberCount > 1 || input.pendingInviteCount > 0 },
    { id: "scene", label: "Prepare scene, map & tokens", detail: sceneDetail, complete: Boolean(readyScene) },
    { id: "encounter", label: "Prepare an encounter", detail: input.encounterCount > 0 ? "An encounter is ready to run." : "Build an encounter now or improvise one during play.", complete: input.encounterCount > 0 },
    { id: "play", label: "Start play", detail: readyScene && characterReady ? "The table is ready to open." : "Finish a character and a playable scene first.", complete: characterReady && Boolean(readyScene) }
  ];
}

export function sceneMapIsReady(scene: Pick<Scene, "backgroundAssetId" | "gridType" | "metadata">): boolean {
  if (!scene.backgroundAssetId) return false;
  return scene.gridType === "gridless" || scene.metadata.mapCalibrationComplete === true;
}

export function FirstSessionSetupChecklist(props: FirstSessionSetupInput & { onOpen(step: FirstSessionSetupStep["id"]): void }) {
  const steps = deriveFirstSessionSetupSteps(props);
  const next = steps.find((step) => !step.complete);
  return (
    <section className="account-box first-session-setup" aria-labelledby="first-session-setup-heading">
      <div className="section-title">{t("First-session steps")}</div>
      <h2 id="first-session-setup-heading">{next ? t("Next: {0}", next.label) : t("Ready to play")}</h2>
      <ol>{steps.map((step, index) => (
        <li key={step.id} className={step.complete ? "complete" : step.id === next?.id ? "next" : "pending"}>
          <button type="button" onClick={() => props.onOpen(step.id)}>
            <span className="setup-step-state" aria-hidden="true">{step.complete ? t("Done") : step.id === next?.id ? t("Next") : `${index + 1}`}</span>
            <span><strong>{t(step.label)}</strong><small>{t(step.detail)}</small></span>
          </button>
        </li>
      ))}</ol>
    </section>
  );
}

function roleLabel(role: UserRole): string {
  return role === "gm" ? "GM" : role === "assistant_gm" ? "Assistant GM" : role.slice(0, 1).toUpperCase() + role.slice(1);
}
