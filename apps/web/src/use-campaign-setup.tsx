import { browserUuid } from "./browser-uuid.js";
import type { Campaign, JournalEntry, Scene } from "@open-tabletop/core";
import { Plus } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { apiGet, apiPost, loadCampaignInvites, type InviteCreateInfo, type Snapshot } from "./api.js";
import type { InspectorTab } from "./workspace-navigation.js";
import { campaignPermissionTemplates } from "./admin-data.js";
import { campaignSetupDraftStorageKey, defaultCampaignSetupDraft, emberVaultDraft, openCampaignSetupDraft, setupStorageConflict, setupStorageUnavailable, supportsEmberVault, type CampaignSetupDraftInput, type CampaignSetupDraftScope, type CampaignSetupIdempotencyKeys, type CampaignSetupProgress } from "./campaign-setup-state.js";
import type { SessionLaunch } from "./use-session-entry.js";
import { DeferredPanel, LazyCampaignSetupSteps } from "./deferred-panels.js";
import { isAbortError } from "./ai-agent-event-utils.js";
import type { ManageCategoryId, WorkspaceMode } from "./workspace-types.js";
import type { RefreshWorkspace, SelectWorkspace } from "./use-workspace-requests.js";
import { t } from "./i18n.js";

interface CampaignSetupOptions {
  entryRequest?: SessionLaunch["setup"];
  canManageCampaignSettings: boolean;
  campaignId: string;
  currentUserId: string;
  activeOrganizationId: string;
  snapshotReady: boolean;
  snapshot: Pick<Snapshot, "campaigns" | "scenes" | "systems" | "workspaceDefaults">;
  setStatus(text: string): void;
  refresh: RefreshWorkspace;
  invalidateInFlightRefreshes(): void;
  selectWorkspaceContext: SelectWorkspace;
  resetWorkspaceNavigation(mode?: WorkspaceMode, nextTab?: InspectorTab): void;
  setManageCategory(category: ManageCategoryId): void;
  setWorkspaceMode(mode: WorkspaceMode): void;
  showSetupInvite(progress: CampaignSetupProgress): RefObject<HTMLInputElement | null> | undefined;
  workspaceButton(mode: WorkspaceMode): HTMLButtonElement | null | undefined;
  selectStarterScene(sceneId: string): void;
}

interface SetupFocus {
  campaignId: string;
  currentUserId: string;
  mode: WorkspaceMode;
  inviteLink?: RefObject<HTMLInputElement | null>;
}

/** Return the request only while the new workspace is still mounting or syncing. */
export function focusCampaignSetupDestination(
  request: SetupFocus,
  current: Pick<CampaignSetupOptions, "campaignId" | "currentUserId" | "snapshotReady" | "workspaceButton">
): SetupFocus | undefined {
  if (request.campaignId !== current.campaignId || request.currentUserId !== current.currentUserId) return;
  if (!current.snapshotReady) return request;
  const button = current.workspaceButton(request.mode);
  if (!button || button.closest("[inert]")) return request;
  const { activeElement, body } = button.ownerDocument;
  // A new selection or a user's own focus takes precedence over setup.
  if (button.getAttribute("aria-pressed") !== "true" || (activeElement && activeElement !== body)) return;
  (request.inviteLink?.current ?? button).focus();
}

/** One resumable setup per browser, organization, user and originating campaign. */
export function useCampaignSetup(options: CampaignSetupOptions) {
  const {
    entryRequest, canManageCampaignSettings,
    campaignId, currentUserId, activeOrganizationId, snapshotReady, snapshot,
    setStatus, refresh, invalidateInFlightRefreshes, selectWorkspaceContext, resetWorkspaceNavigation,
    setManageCategory, setWorkspaceMode, showSetupInvite, selectStarterScene
  } = options;
  const campaignSetupSubmitRef = useRef<HTMLButtonElement | null>(null);
  const pendingFocus = useRef<SetupFocus>(undefined);
  // A frame after the refresh promise can still show the switching screen.
  // Recheck after each commit until the destination can take focus once.
  useLayoutEffect(() => {
    if (pendingFocus.current) pendingFocus.current = focusCampaignSetupDestination(pendingFocus.current, options);
  });
  const [campaignSetupForm, setCampaignSetupForm] = useState<Omit<CampaignSetupDraftInput, "idempotencyKeys" | "progress">>(() => defaultCampaignSetupDraft());
  const { name: newCampaignName, description: newCampaignDescription, systemId: newCampaignSystemId, visibility: newCampaignVisibility, starterContent: setupStarterContent, starterAdventure: setupStarterAdventure, sceneName: setupSceneName, sceneFolder: setupSceneFolder, sceneWidth: setupSceneWidth, sceneHeight: setupSceneHeight, sceneGridType: setupSceneGridType, sceneGridSize: setupSceneGridSize } = campaignSetupForm;
  const { inviteEnabled: setupInviteEnabled, inviteEmail: setupInviteEmail, inviteRole: setupInviteRole, permissionTemplate: setupPermissionTemplate, onboardingTitle: setupOnboardingTitle, onboardingBody: setupOnboardingBody } = campaignSetupForm;
  const [isCreatingCampaignSetup, setIsCreatingCampaignSetup] = useState(false);
  const [campaignSetupRecoveryPending, setCampaignSetupRecoveryPending] = useState(false);
  const [campaignSetupDraftNotice, setCampaignSetupDraftNotice] = useState("");
  const setupDraftStore = useRef<ReturnType<typeof openCampaignSetupDraft> | null>(null);
  const [loadedCampaignSetupDraftKey, setLoadedCampaignSetupDraftKey] = useState("");
  const [campaignSetupDirty, setCampaignSetupDirty] = useState(false);
  const campaignSetupBusyRef = useRef(false);
  const campaignSetupGenerationRef = useRef(0);
  const campaignSetupAbortRef = useRef<AbortController | null>(null);
  const campaignSetupIdempotencyRef = useRef<CampaignSetupIdempotencyKeys | null>(null);
  const campaignSetupProgressRef = useRef<CampaignSetupProgress | null>(null);
  const setupDefaultsAppliedRef = useRef("");
  const handledEntry = useRef<SessionLaunch["setup"]>(undefined);
  const setupDrawer = useRef<HTMLDetailsElement>(null);
  const pendingDrawerFocus = useRef("");
  const [vaultChoiceKey, setVaultChoiceKey] = useState("");
  const campaignSetupDraftScope = useMemo(() => activeOrganizationId && currentUserId ? { organizationId: activeOrganizationId, userId: currentUserId, campaignId: campaignId || "new" } satisfies CampaignSetupDraftScope : undefined, [activeOrganizationId, campaignId, currentUserId]);
  const campaignSetupDraftKey = campaignSetupDraftScope ? campaignSetupDraftStorageKey(campaignSetupDraftScope) : "";
  const selectedPermissionTemplate = campaignPermissionTemplates.find((template) => template.id === setupPermissionTemplate) ?? campaignPermissionTemplates[0]!;

  useEffect(() => {
    if (!snapshotReady || campaignSetupBusyRef.current || !campaignSetupDraftScope || !campaignSetupDraftKey || loadedCampaignSetupDraftKey === campaignSetupDraftKey) return;
    setVaultChoiceKey("");
    setupDraftStore.current = openCampaignSetupDraft(campaignSetupDraftScope);
    const restored = setupDraftStore.current.initial;
    if (restored.status !== "ready") {
      campaignSetupIdempotencyRef.current = null;
      campaignSetupProgressRef.current = null;
      setCampaignSetupRecoveryPending(false);
      resetCampaignSetupDraft();
      if (restored.status !== "missing") setCampaignSetupDraftNotice(restored.message);
      setLoadedCampaignSetupDraftKey(campaignSetupDraftKey);
      return;
    }
    const draft = restored.draft;
    const { idempotencyKeys, progress: storedProgress, ...form } = draft;
    setCampaignSetupForm(form);
    campaignSetupIdempotencyRef.current = idempotencyKeys ?? null;
    const campaign = storedProgress ? snapshot.campaigns.find((candidate) => candidate.id === storedProgress.campaignId) : undefined;
    if (storedProgress && campaign) {
      campaignSetupProgressRef.current = { key: idempotencyKeys?.draftKey ?? JSON.stringify(draft), organizationId: campaignSetupDraftScope.organizationId, userId: campaignSetupDraftScope.userId, campaign, draftScopeCampaignId: storedProgress.sourceCampaignId ?? campaignSetupDraftScope.campaignId, scene: snapshot.scenes.find((scene) => scene.id === storedProgress.sceneId), onboardingCreated: storedProgress.onboardingCreated, inviteEmail: storedProgress.inviteEmail, inviteRole: storedProgress.inviteRole, inviteRequestStarted: storedProgress.inviteRequestStarted, inviteCreatedWithoutLink: storedProgress.inviteCreatedWithoutLink };
      setCampaignSetupRecoveryPending(true);
      setCampaignSetupDraftNotice(t("Resumed {0}; retry to finish its remaining setup or keep it as-is.", campaign.name));
    } else {
      campaignSetupProgressRef.current = null;
      setCampaignSetupRecoveryPending(false);
      if (storedProgress) {
        campaignSetupIdempotencyRef.current = null;
        setCampaignSetupDraftNotice(t("The campaign recorded by this draft is no longer available. Its safe inputs were recovered; start fresh before creating it again."));
      } else {
        setCampaignSetupDraftNotice(t("Resumed the setup draft saved in this browser."));
      }
    }
    if (snapshot.workspaceDefaults) setupDefaultsAppliedRef.current = `${snapshot.workspaceDefaults.id}:${snapshot.workspaceDefaults.updatedAt}`;
    setCampaignSetupDirty(false);
    setLoadedCampaignSetupDraftKey(campaignSetupDraftKey);
  }, [campaignSetupDraftKey, campaignSetupDraftScope, isCreatingCampaignSetup, loadedCampaignSetupDraftKey, snapshot.campaigns, snapshot.scenes, snapshot.workspaceDefaults, snapshotReady]);

  useEffect(() => {
    if (!campaignSetupDirty || !campaignSetupDraftScope || loadedCampaignSetupDraftKey !== campaignSetupDraftKey) return;
    persistCampaignSetupDraft();
  }, [campaignSetupDirty, campaignSetupDraftKey, campaignSetupDraftScope, campaignSetupForm, loadedCampaignSetupDraftKey]);

  useEffect(() => {
    const defaults = snapshot.workspaceDefaults;
    if (!defaults) return;
    if (campaignSetupBusyRef.current || campaignSetupProgressRef.current) return;
    const defaultsKey = `${defaults.id}:${defaults.updatedAt}`;
    if (setupDefaultsAppliedRef.current === defaultsKey || setupStarterAdventure === "ember-vault") return;
    setCampaignSetupForm((current) => ({ ...current, systemId: defaults.defaultSystemId, visibility: defaults.defaultCampaignVisibility, sceneName: defaults.defaultSceneName, sceneFolder: defaults.defaultSceneFolder, sceneWidth: defaults.defaultSceneWidth, sceneHeight: defaults.defaultSceneHeight, sceneGridSize: defaults.defaultSceneGridSize, inviteRole: defaults.defaultInviteRole, permissionTemplate: defaults.defaultPermissionTemplate, onboardingTitle: defaults.onboardingTitle, onboardingBody: defaults.onboardingBody }));
    setupDefaultsAppliedRef.current = defaultsKey;
  }, [campaignSetupRecoveryPending, isCreatingCampaignSetup, snapshot.workspaceDefaults, setupStarterAdventure]);

  // Apply an entry request once, after authentication and recovery of this
  // account's draft. No campaign, invite or draft is written by this handoff.
  useEffect(() => {
    if (!entryRequest || handledEntry.current === entryRequest || !snapshotReady || campaignSetupBusyRef.current) return;
    if (entryRequest.userId !== currentUserId || !activeOrganizationId || !canManageCampaignSettings) {
      handledEntry.current = entryRequest;
      setStatus(t("This account cannot start a campaign here. Switch to a workspace you manage."));
      return;
    }
    if (loadedCampaignSetupDraftKey !== campaignSetupDraftKey) return;
    handledEntry.current = entryRequest;
    if (entryRequest.kind === "ember-vault") {
      if (!supportsEmberVault(snapshot.systems)) {
        setStatus(t("The Ember Vault needs D&D 5.5e SRD, which is unavailable here."));
        return;
      }
      const saved = setupDraftStore.current?.initial.status;
      if (campaignSetupDirty || (saved !== "missing" && saved !== "unavailable")) {
        setVaultChoiceKey(campaignSetupDraftKey);
      } else {
        setCampaignSetupForm(emberVaultDraft(t("The Ember Vault")));
      }
    }
    pendingDrawerFocus.current = campaignSetupDraftKey;
    resetWorkspaceNavigation("manage");
  }, [entryRequest, snapshotReady, currentUserId, activeOrganizationId, canManageCampaignSettings, loadedCampaignSetupDraftKey, campaignSetupDraftKey, campaignSetupDirty, snapshot.systems, resetWorkspaceNavigation, setStatus]);

  useLayoutEffect(() => {
    const drawer = setupDrawer.current;
    if (!drawer || pendingDrawerFocus.current !== campaignSetupDraftKey || !campaignSetupDraftKey) return;
    pendingDrawerFocus.current = "";
    drawer.open = true;
    if (!drawer.contains(document.activeElement)) drawer.querySelector("summary")?.focus();
  });

  function blockCampaignSetupNavigation(action: string): boolean {
    const recoveryCampaign = campaignSetupProgressRef.current?.campaign.name;
    if (!campaignSetupBusyRef.current && !recoveryCampaign) return false;
    setStatus(campaignSetupBusyRef.current ? t("Finish or cancel campaign setup before {0}", action) : t("Retry or keep {0} as-is before {1}", recoveryCampaign, action));
    return true;
  }

  function resetCampaignSetupDraft() {
    setCampaignSetupForm(defaultCampaignSetupDraft());
    setCampaignSetupDraftNotice("");
    setCampaignSetupDirty(false);
    setupDefaultsAppliedRef.current = "";
  }

  function currentCampaignSetupDraft(progress = campaignSetupProgressRef.current, idempotencyKeys = campaignSetupIdempotencyRef.current): CampaignSetupDraftInput {
    return {
      ...campaignSetupForm,
      ...(idempotencyKeys ? { idempotencyKeys } : {}),
      ...(progress ? { progress: { campaignId: progress.campaign.id, ...(progress.draftScopeCampaignId ? { sourceCampaignId: progress.draftScopeCampaignId } : {}), ...(progress.scene ? { sceneId: progress.scene.id } : {}), onboardingCreated: progress.onboardingCreated, ...(progress.inviteEmail !== undefined ? { inviteEmail: progress.inviteEmail } : {}), ...(progress.inviteRole ? { inviteRole: progress.inviteRole } : {}), ...(progress.inviteRequestStarted ? { inviteRequestStarted: true } : {}), ...(progress.inviteCreatedWithoutLink ? { inviteCreatedWithoutLink: true } : {}) } } : {})
    };
  }

  function persistCampaignSetupDraft(progress = campaignSetupProgressRef.current) {
    const store = setupDraftStore.current;
    if (!store || loadedCampaignSetupDraftKey !== campaignSetupDraftKey) return;
    const result = store.save(currentCampaignSetupDraft(progress));
    if (result === "failed") setCampaignSetupDraftNotice(setupStorageUnavailable);
    if (result === "conflict" && (store.initial.status === "ready" || store.initial.status === "missing")) {
      setCampaignSetupDraftNotice(setupStorageConflict);
    }
    if (result === "saved") setCampaignSetupDraftNotice((notice) => notice === setupStorageUnavailable ? "" : notice);
  }

  function updateCampaignSetupDraft(patch: Partial<CampaignSetupDraftInput>) {
    const { idempotencyKeys: _idempotencyKeys, progress: _progress, ...safePatch } = patch;
    setCampaignSetupForm((current) => ({ ...current, ...safePatch }));
    setCampaignSetupDirty(true);
  }

  function discardCampaignSetupDraft() {
    const result = setupDraftStore.current?.clear();
    if (result === "conflict") {
      setCampaignSetupDraftNotice(setupStorageConflict);
      return;
    }
    invalidateCampaignSetupProgress();
    resetCampaignSetupDraft();
    if (vaultChoiceKey && vaultChoiceKey === campaignSetupDraftKey && supportsEmberVault(snapshot.systems)) {
      setCampaignSetupForm(emberVaultDraft(t("The Ember Vault")));
    }
    if (result === "failed") setCampaignSetupDraftNotice(setupStorageUnavailable);
    setStatus(result === "idle" ? t("Campaign setup draft cleared") : t("Setup reset in this tab. Could not clear device storage."));
  }

  function invalidateCampaignSetupProgress() {
    pendingFocus.current = undefined;
    pendingDrawerFocus.current = "";
    setVaultChoiceKey("");
    campaignSetupAbortRef.current?.abort();
    campaignSetupAbortRef.current = null;
    campaignSetupGenerationRef.current += 1;
    campaignSetupProgressRef.current = null;
    campaignSetupIdempotencyRef.current = null;
    campaignSetupBusyRef.current = false;
    setIsCreatingCampaignSetup(false);
    setCampaignSetupRecoveryPending(false);
  }

  function cancelCampaignSetup() {
    const progress = campaignSetupProgressRef.current;
    campaignSetupAbortRef.current?.abort();
    campaignSetupAbortRef.current = null;
    invalidateInFlightRefreshes();
    campaignSetupGenerationRef.current += 1;
    campaignSetupBusyRef.current = false;
    setIsCreatingCampaignSetup(false);
    if (progress) {
      campaignSetupProgressRef.current = progress;
      persistCampaignSetupDraft(progress);
      setCampaignSetupRecoveryPending(true);
      setStatus(t("{0} was kept; retry to finish its remaining setup", progress.campaign.name));
      window.requestAnimationFrame(() => campaignSetupSubmitRef.current?.focus());
      return;
    }
    campaignSetupProgressRef.current = null;
    setCampaignSetupRecoveryPending(false);
    setStatus(t("Campaign setup canceled before confirmation; check the campaign list before trying again"));
    window.requestAnimationFrame(() => campaignSetupSubmitRef.current?.focus());
  }

  async function keepCampaignSetupAsIs() {
    const progress = campaignSetupProgressRef.current;
    if (!progress) return;
    setupDraftStore.current?.clear();
    const setupInvite = progress.invite;
    const hasSetupInvite = Boolean(setupInvite || progress.inviteCreatedWithoutLink);
    const targetSceneId = progress.scene?.id ?? "";
    invalidateCampaignSetupProgress();
    resetCampaignSetupDraft();
    selectWorkspaceContext(progress.campaign.id, targetSceneId, currentUserId);
    const inviteLink = showSetupInvite(progress);
    if (hasSetupInvite) {
      setManageCategory("people");
    } else {
      setManageCategory("campaign");
    }
    setWorkspaceMode("manage");
    pendingFocus.current = { campaignId: progress.campaign.id, currentUserId, mode: "manage", inviteLink };
    await refresh(progress.campaign.id, targetSceneId, { syncStatus: false });
    setStatus(progress.inviteCreatedWithoutLink ? t("{0} kept; revoke the existing invite and create a new one to get a fresh link", progress.campaign.name) : t("{0} kept as-is", progress.campaign.name));
  }

  function leaveCampaignSetup() {
    const hadCampaignSetupProgress = Boolean(campaignSetupProgressRef.current);
    invalidateCampaignSetupProgress();
    if (hadCampaignSetupProgress) resetCampaignSetupDraft();
  }

  async function createCampaignFromSetup() {
    const name = newCampaignName.trim();
    if (!name || campaignSetupBusyRef.current) return;
    campaignSetupBusyRef.current = true;
    const requestGeneration = ++campaignSetupGenerationRef.current;
    const controller = new AbortController();
    campaignSetupAbortRef.current = controller;
    const setupRequestIsCurrent = () => campaignSetupGenerationRef.current === requestGeneration;
    setIsCreatingCampaignSetup(true);
    setCampaignSetupRecoveryPending(false);
    const sceneName = setupSceneName.trim() || "Opening Scene";
    const progressKey = JSON.stringify({
      organizationId: activeOrganizationId,
      userId: currentUserId,
      name,
      description: newCampaignDescription.trim(),
      systemId: newCampaignSystemId,
      visibility: newCampaignVisibility,
      permissionTemplate: setupPermissionTemplate,
      starterContent: setupStarterContent,
      ...(setupStarterAdventure ? { starterAdventure: setupStarterAdventure } : {}),
      sceneName,
      sceneFolder: setupSceneFolder.trim(),
      sceneWidth: Math.max(200, setupSceneWidth),
      sceneHeight: Math.max(200, setupSceneHeight),
      sceneGridType: setupSceneGridType,
      sceneGridSize: Math.max(10, setupSceneGridSize),
      onboardingTitle: setupOnboardingTitle.trim(),
      onboardingBody: setupOnboardingBody.trim()
    });
    const existingIdempotencyKeys = campaignSetupIdempotencyRef.current;
    const setupIdempotencyKeys = existingIdempotencyKeys?.draftKey === progressKey ? existingIdempotencyKeys : {
      draftKey: progressKey,
      campaign: `campaign-setup:${browserUuid()}:campaign`,
      scene: `campaign-setup:${browserUuid()}:scene`,
      journal: `campaign-setup:${browserUuid()}:journal`,
      invite: `campaign-setup:${browserUuid()}:invite`
    };
    campaignSetupIdempotencyRef.current = setupIdempotencyKeys;
    persistCampaignSetupDraft();
    try {
      const storedProgress = campaignSetupProgressRef.current;
      let progress = storedProgress?.organizationId === activeOrganizationId && storedProgress.userId === currentUserId ? storedProgress : null;
      if (!progress) {
        const campaign = await apiPost<Campaign>("/api/v1/campaigns", {
          name,
          description: newCampaignDescription.trim(),
          defaultSystemId: newCampaignSystemId,
          visibility: newCampaignVisibility,
          permissionTemplate: setupPermissionTemplate,
          starterContent: setupStarterContent,
          ...(setupStarterAdventure ? { starterAdventure: setupStarterAdventure } : {})
        }, { signal: controller.signal, idempotencyKey: setupIdempotencyKeys.campaign });
        if (!setupRequestIsCurrent()) return;
        progress = { key: progressKey, organizationId: activeOrganizationId, userId: currentUserId, campaign, draftScopeCampaignId: campaignSetupDraftScope?.campaignId, onboardingCreated: setupStarterContent };
        campaignSetupProgressRef.current = progress;
        persistCampaignSetupDraft(progress);
      } else {
        setStatus(t("Continuing {0} setup", progress.campaign.name));
      }
      const campaign = progress.campaign;
      if (!setupStarterContent && !progress.scene) {
        const scenePayload = {
          name: sceneName,
          folder: setupSceneFolder.trim() || undefined,
          width: Math.max(200, setupSceneWidth),
          height: Math.max(200, setupSceneHeight),
          gridType: setupSceneGridType,
          ...(setupSceneGridType !== "gridless" ? { gridSize: Math.max(10, setupSceneGridSize) } : {}),
          active: true,
          sortOrder: 1,
          expectedUpdatedAt: campaign.updatedAt
        };
        const scene = await apiPost<Scene>(`/api/v1/campaigns/${campaign.id}/scenes`, scenePayload, { signal: controller.signal, idempotencyKey: setupIdempotencyKeys.scene });
        if (!setupRequestIsCurrent()) return;
        progress.scene = scene;
        progress.campaign = await apiGet<Campaign>(`/api/v1/campaigns/${campaign.id}`, { signal: controller.signal });
        persistCampaignSetupDraft(progress);
      }
      const onboardingBody = setupOnboardingBody.trim();
      if (!setupStarterContent && !progress.onboardingCreated) {
        if (onboardingBody) {
          await apiPost<JournalEntry>(`/api/v1/campaigns/${campaign.id}/journal`, {
            title: setupOnboardingTitle.trim() || "Welcome to the Table",
            body: onboardingBody,
            visibility: "public",
            tags: ["onboarding", "setup"]
          }, { signal: controller.signal, idempotencyKey: setupIdempotencyKeys.journal });
          if (!setupRequestIsCurrent()) return;
        }
        progress.onboardingCreated = true;
        persistCampaignSetupDraft(progress);
      }
      if (setupInviteEnabled && !progress.invite) {
        const inviteEmailDraft = setupInviteEmail.trim();
        const inviteRoleDraft = setupInviteRole;
        progress.inviteEmail = inviteEmailDraft;
        progress.inviteRole = inviteRoleDraft;
        persistCampaignSetupDraft(progress);
        if (progress.inviteRequestStarted) {
          // A campaign creator can check this table's receipts without workspace admin access.
          const invites = await loadCampaignInvites(campaign.id, controller.signal);
          if (!setupRequestIsCurrent()) return;
          progress.inviteCreatedWithoutLink = invites.some((invite) => (
            invite.campaignId === campaign.id
            && invite.invitedByUserId === currentUserId
            && invite.status === "pending"
            && (invite.email ?? "") === inviteEmailDraft.trim().toLowerCase()
            && invite.role === inviteRoleDraft
            && invite.createdAt >= campaign.createdAt
          ));
          persistCampaignSetupDraft(progress);
        }
        if (!progress.inviteCreatedWithoutLink) {
          progress.inviteRequestStarted = true;
          persistCampaignSetupDraft(progress);
          const invite = await apiPost<InviteCreateInfo>(`/api/v1/campaigns/${campaign.id}/invites`, {
            email: inviteEmailDraft || undefined,
            role: inviteRoleDraft
          }, { signal: controller.signal, idempotencyKey: setupIdempotencyKeys.invite });
          if (!setupRequestIsCurrent()) return;
          progress.invite = invite;
          persistCampaignSetupDraft(progress);
        }
      }
      const setupInvite = progress.invite;
      const hasSetupInvite = Boolean(setupInvite || progress.inviteCreatedWithoutLink);
      selectWorkspaceContext(campaign.id, progress.scene?.id ?? "", currentUserId, { preserveCampaignSetup: true });
      campaignSetupProgressRef.current = progress;
      const inviteLink = showSetupInvite(progress);
      const refreshed = await refresh(campaign.id, progress.scene?.id ?? "", { syncStatus: false });
      if (!setupRequestIsCurrent()) return;
      const starterScene = setupStarterContent ? refreshed.scenes.find((scene) => scene.name === "First Session" && scene.active) ?? refreshed.scenes.find((scene) => scene.active) : progress.scene;
      if (starterScene) {
        selectStarterScene(starterScene.id);
      }
      if (hasSetupInvite) {
        setManageCategory("people");
        setWorkspaceMode("manage");
      } else if (setupStarterAdventure) {
        resetWorkspaceNavigation("live", "combat");
      } else {
        resetWorkspaceNavigation("prep", setupStarterContent ? "sessions" : "content");
      }
      setupDraftStore.current?.clear();
      campaignSetupProgressRef.current = null;
      campaignSetupIdempotencyRef.current = null;
      resetCampaignSetupDraft();
      setCampaignSetupDirty(false);
      const permissionSummary = setupPermissionTemplate === "standard" ? "" : `; ${selectedPermissionTemplate.label} permissions applied`;
      const createdWith = starterScene ? ` with ${starterScene.name}` : "";
      setStatus(progress.inviteCreatedWithoutLink
        ? t("{0} created{1}; invite exists but its one-time link could not be recovered - revoke it and create a new invite{2}", campaign.name, createdWith, permissionSummary)
        : setupInvite
          ? t("{0} created{1}; invite link ready to copy{2}", campaign.name, createdWith, permissionSummary)
          : `${campaign.name} created${createdWith}; opened ${setupStarterAdventure ? "live table" : "session prep"}${permissionSummary}`);
      pendingFocus.current = { campaignId: campaign.id, currentUserId, mode: hasSetupInvite ? "manage" : setupStarterAdventure ? "live" : "prep", inviteLink };
    } catch (error) {
      if (isAbortError(error)) return;
      throw error;
    } finally {
      if (campaignSetupAbortRef.current === controller) campaignSetupAbortRef.current = null;
      if (campaignSetupGenerationRef.current === requestGeneration) {
        campaignSetupBusyRef.current = false;
        setIsCreatingCampaignSetup(false);
        setCampaignSetupRecoveryPending(Boolean(campaignSetupProgressRef.current));
      }
    }
  }

  function renderCampaignSetup(selectedCampaign: Campaign | undefined, reportError: (error: unknown) => void) {
    return (
      <details className="account-box create-drawer campaign-create" open={!selectedCampaign || undefined} ref={setupDrawer}>
        <summary><Plus size={15} /> {t("New campaign")}</summary>
        {vaultChoiceKey && vaultChoiceKey === campaignSetupDraftKey ? (
          <div className="create-drawer-form">
            <strong>{t("You have a saved setup draft.")}</strong>
            <span role="status">{campaignSetupDraftNotice}</span>
            <button type="button" className="ghost-button" onClick={() => setVaultChoiceKey("")}>{t("Keep saved setup")}</button>
            <button type="button" className="primary-button" disabled={!supportsEmberVault(snapshot.systems)} onClick={discardCampaignSetupDraft}>
              {t("Discard draft and start The Ember Vault")}
            </button>
          </div>
        ) : <DeferredPanel label={t("campaign setup")}>
          <LazyCampaignSetupSteps
            draft={currentCampaignSetupDraft()}
            systems={snapshot.systems}
            busy={isCreatingCampaignSetup}
            recoveryPending={campaignSetupRecoveryPending}
            draftNotice={campaignSetupDraftNotice}
            submitButtonRef={campaignSetupSubmitRef}
            onChange={updateCampaignSetupDraft}
            onSubmit={() => createCampaignFromSetup().catch(reportError)}
            onCancel={cancelCampaignSetup}
            onKeep={() => keepCampaignSetupAsIs().catch(reportError)}
            onDiscardDraft={discardCampaignSetupDraft}
          />
        </DeferredPanel>}
      </details>
    );
  }

  return {
    isCreatingCampaignSetup, campaignSetupRecoveryPending,
    blockCampaignSetupNavigation, invalidateCampaignSetupProgress, resetCampaignSetupDraft,
    leaveCampaignSetup, renderCampaignSetup
  };
}
