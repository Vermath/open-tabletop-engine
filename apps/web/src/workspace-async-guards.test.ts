import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { closeWorkspaceDialogState } from "./workspace-ui-constants.js";

const appSource = readFileSync(resolve(__dirname, "App.tsx"), "utf8").replace(/\r\n/g, "\n");
const pluginSource = readFileSync(resolve(__dirname, "campaign-plugin-actions.ts"), "utf8").replace(/\r\n/g, "\n");
const actorActionsSource = readFileSync(resolve(__dirname, "use-actor-actions.ts"), "utf8").replace(/\r\n/g, "\n");
const soundboardSource = readFileSync(resolve(__dirname, "use-soundboard.ts"), "utf8").replace(/\r\n/g, "\n");
const tokenSource = readFileSync(resolve(__dirname, "use-token-mutations.ts"), "utf8").replace(/\r\n/g, "\n");
const compendiumSource = readFileSync(resolve(__dirname, "use-actor-compendium.ts"), "utf8").replace(/\r\n/g, "\n");
const characterCreationSource = readFileSync(resolve(__dirname, "use-character-creation.tsx"), "utf8").replace(/\r\n/g, "\n");
const inventorySource = readFileSync(resolve(__dirname, "use-inventory-actions.ts"), "utf8").replace(/\r\n/g, "\n");
const sceneFieldsSource = readFileSync(resolve(__dirname, "scene-manager-fields.tsx"), "utf8").replace(/\r\n/g, "\n");
const accountSource = readFileSync(resolve(__dirname, "use-account-settings.tsx"), "utf8").replace(/\r\n/g, "\n");
const sessionEntrySource = readFileSync(resolve(__dirname, "use-session-entry.tsx"), "utf8").replace(/\r\n/g, "\n");
const credentialsSource = readFileSync(resolve(__dirname, "use-session-credentials.ts"), "utf8").replace(/\r\n/g, "\n");
const workspaceAdminSource = readFileSync(resolve(__dirname, "use-workspace-admin.tsx"), "utf8").replace(/\r\n/g, "\n");
const requestsSource = readFileSync(resolve(__dirname, "use-workspace-requests.ts"), "utf8").replace(/\r\n/g, "\n");
const apiSource = readFileSync(resolve(__dirname, "api.ts"), "utf8").replace(/\r\n/g, "\n");
const adminSource = readFileSync(resolve(__dirname, "admin-panel.tsx"), "utf8").replace(/\r\n/g, "\n");
const adminPluginClientSource = readFileSync(resolve(__dirname, "admin-plugin-client.ts"), "utf8").replace(/\r\n/g, "\n");
const workspaceBoundActionSource = readFileSync(resolve(__dirname, "workspace-bound-action.ts"), "utf8").replace(/\r\n/g, "\n");

describe("workspace-bound async operations", () => {
  it("aborts registered work and drops results from an old campaign or user", () => {
    expect(requestsSource).toContain("async function runWorkspaceBoundAction<T>(");
    expect(requestsSource).toContain("const request = beginWorkspaceBoundRequest();");
    expect(requestsSource).toContain("await settleWorkspaceBoundAction(request, workspaceBoundRequestIsCurrent, task, onCurrentResult, finishWorkspaceBoundRequest);");
    expect(workspaceBoundActionSource).toContain("if (!isCurrent(request)) return;");
    expect(workspaceBoundActionSource).toContain("if (isCurrent(request)) throw error;");
    expect(appSource).toContain("abortWorkspaceRequests();");
    expect(requestsSource).toContain("for (const controller of workspaceAbortControllersRef.current) controller.abort();");
  });

  it("clears workspace-specific operation state during identity changes", () => {
    expect(appSource).toContain("setAiAgentReferenceAssetId(undefined);");
    expect(appSource).toContain("clearAdminState();");
    expect(workspaceAdminSource).toContain('setAdminStatus("Admin idle");');
    expect(workspaceAdminSource).toContain("setAdminSnapshot(undefined);");
    expect(appSource).toContain("tableAssets.reset();");
    const assets = readFileSync(resolve(__dirname, "use-table-assets.ts"), "utf8");
    const reset = assets.slice(assets.indexOf("function reset()"), assets.indexOf("async function uploadMap"));
    expect(reset).toContain("setFailedAssetUpload(undefined);");
    expect(reset).toContain('setAssetStatus("No asset action this session");');
    const clearTransientState = vi.fn();
    const closeAudioSoundboard = vi.fn();
    closeWorkspaceDialogState(clearTransientState, closeAudioSoundboard);
    expect(clearTransientState).toHaveBeenCalledOnce();
    expect(closeAudioSoundboard).toHaveBeenCalledWith(false);
  });

  it("guards admin, asset, audio, and plugin completion paths", () => {
    expect(workspaceAdminSource).toContain("async function runWorkspaceAdminAction<T>(");
    expect(workspaceAdminSource).toContain("loadAdminSnapshot({ signal: request.controller.signal })");
    expect(appSource).toContain("apiUploadAsset({");
    expect(appSource).toContain("idempotencyKey: uploadAttempt.idempotencyKey");
    const audioBody = soundboardSource.slice(soundboardSource.indexOf("async function toggleAudioTrack"), soundboardSource.indexOf("audioSoundboardOpen, setAudioSoundboardOpen,", soundboardSource.indexOf("async function deleteAudioTrack")));
    expect(soundboardSource).toContain("idempotencyKey: uploadAttempt.idempotencyKey");
    expect(audioBody).toContain("expectedUpdatedAt: latest.updatedAt");
    expect(audioBody).toContain("signal: request.controller.signal");
    expect(audioBody).toContain("idempotencyKey:");
    expect(pluginSource).toContain("return append(request, scope,");
    expect(pluginSource).toContain("syncCampaignPluginRegistry(request.campaignId, expectedRegistryRevision, request.controller.signal)");
    expect(pluginSource).toContain("idempotencyKey: attempt.idempotencyKey");
    expect(pluginSource).toContain("signal: request.controller.signal");
    expect(adminPluginClientSource).toContain('"/api/v1/plugins/registry/sync"');
    expect(adminPluginClientSource).toContain('"plugin-registry-sync"');
    expect(appSource).toContain("idempotencyKey: attempt.idempotencyKey");
  });

  it("binds the map file picker to the named selected scene", () => {
    expect(sceneFieldsSource).toContain("`Upload map to ${selectedScene.name} and calibrate`");
    expect(sceneFieldsSource).toContain("`Choose map file for ${selectedScene.name}`");
    expect(sceneFieldsSource).toContain("data-scene-id={selectedScene?.id}");
    expect(sceneFieldsSource).toContain('key={`map-upload-file:${selectedScene?.id ?? "none"}`}');
  });

  it("reports committed plugin, character-import, and proposal actions separately from reconciliation failures", () => {
    expect(pluginSource).toContain("Reload to reconcile plugin state.");
    const installPluginSource = pluginSource.slice(pluginSource.indexOf("async function installPlugin"), pluginSource.indexOf("async function syncPluginRegistries"));
    expect(installPluginSource).toContain("await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });");
    expect(characterCreationSource).toContain("applyActorToSnapshot(imported.actor);");
    expect(appSource).toContain("Proposal changes reverted; background refresh failed:");
    expect(appSource).toContain('key={`encounter-builder:${selectedCampaign.id}:${currentUserId}:${encounterBuilderSystem.id}`}');
  });

  it("supports AbortSignal on every low-level API method used by these paths", () => {
    expect(apiSource).toContain("export async function apiGet<T>(path: string, options: ApiRequestOptions = {})");
    expect(apiSource).toContain("export async function apiPatch<T>(path: string, body: unknown, options: ApiRequestOptions = {})");
    expect(apiSource).toContain("export async function apiDelete<T>(path: string, options: ApiRequestOptions = {})");
    expect(apiSource).toContain("signal: options.signal");
    expect(apiSource).toContain("export async function loadAdminSnapshot(options: ApiRequestOptions = {})");
  });

  it("guards admin-panel-owned requests and local form state with a workspace epoch", () => {
    expect(workspaceAdminSource).toContain('workspaceKey={`${campaignId}:${currentUserId}`}');
    expect(adminSource).toContain("const workspaceEpochRef = useRef(0);");
    expect(adminSource).toContain("for (const controller of workspaceControllersRef.current) controller.abort();");
    expect(adminSource).toContain("async function runAdminWorkspaceRequest<T>(");
    expect(adminSource).toContain("if (!adminWorkspaceRequestIsCurrent(request)) return;");
    expect(adminSource).toContain("{ signal: request.controller.signal }");
    expect(adminSource).toContain('setStorageBackupStatus("No storage backup run");');
    expect(adminSource).toContain('setAuditExportStatus("No audit export run");');
  });

  it("guards actor actions and non-abortable board rendering across workspace switches", () => {
    expect(actorActionsSource).toContain("async function rollSystemCheck()");
    expect(actorActionsSource).toContain("async function commitActorAction(rollId: string");
    expect(actorActionsSource).toContain("`/api/v1/campaigns/${request.campaignId}/systems/${actor.systemId}/actors/${actor.id}/roll`");
    expect(actorActionsSource).toContain("}, { signal: request.controller.signal })");
    expect(appSource).toContain("const dataUrl = await withDomBoardForCapture(board, (filter) => toPng(board");
    expect(appSource).toContain('if (!workspaceBoundRequestIsCurrent(request)) return "stale" as const;');
    expect(appSource).toContain("setAiAgentStatus(\"Agent ready\");");
    expect(appSource).toContain("if (result === \"sent\") setAiAgentStatus(\"Board capture sent\");");
  });

  it("drops token-vision mutation responses after the campaign or user changes", () => {
    expect(tokenSource).toContain("const tokenId = selectedToken.id;");
    expect(tokenSource).toContain("`/api/v1/tokens/${tokenId}`, payload, { signal: request.controller.signal, idempotencyKey:");
    expect(tokenSource).toContain("const payload = { ...patch, expectedUpdatedAt: latest.updatedAt };");
    expect(tokenSource).toContain("if (updated.id !== tokenId) return;");
    expect(tokenSource).toContain("return applied;");
  });

  it("routes item mutations through abortable workspace-bound requests", () => {
    const updateItemBody = inventorySource.slice(inventorySource.indexOf("async function updateItemData"), inventorySource.indexOf("async function assignItemToActor"));
    const assignItemBody = inventorySource.slice(inventorySource.indexOf("async function assignItemToActor"), inventorySource.indexOf("function canAssignItemFromSheet"));
    for (const body of [updateItemBody, assignItemBody]) {
      expect(body).toContain("await runWorkspaceBoundAction(");
      expect(body).toContain("signal: request.controller.signal");
      expect(body).toContain("idempotencyKey:");
      expect(body).toContain("expectedUpdatedAt: latest.updatedAt");
      expect(body).toContain("applyItemToSnapshot(updated);");
    }
  });

  it("guards item-producing compendium imports and purchases across identity changes", () => {
    const importBody = compendiumSource.slice(compendiumSource.indexOf("async function importCompendiumEntry"), compendiumSource.indexOf("async function purchaseCompendiumEntry"));
    const purchaseBody = compendiumSource.slice(compendiumSource.indexOf("async function purchaseCompendiumEntry"), compendiumSource.indexOf("function reportCompendiumError"));
    for (const body of [importBody, purchaseBody]) {
      expect(body).toContain("await runWorkspaceBoundAction(");
      expect(body).toContain("request.campaignId");
      expect(body).toContain("signal: request.controller.signal");
      expect(body).toContain("idempotencyKey:");
      expect(body).toContain("expectedUpdatedAt: actor.updatedAt");
      expect(body).toContain("await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });");
    }
  });

  it("clears and guards side-loaded lore state across campaign and user switches", () => {
    expect(appSource).toContain("function clearLoreWorkspaceState()");
    expect(appSource).toContain("loreRealtimeRefreshPendingRef.current = false;");
    expect(appSource).toContain('key={`worlds:${campaignId}:${currentUserId}`}');
    expect(appSource).toContain('key={`handouts:${campaignId}:${currentUserId}`}');
    expect(appSource).toContain('key={`sessions:${campaignId}:${currentUserId}`}');
    expect(appSource).toContain('key={`memory:${campaignId}:${currentUserId}`}');
    expect(appSource).toContain("const loreRequest = { campaignId, userId: currentUserId };");
    expect(appSource).toContain("workspaceRequestIsCurrent(loreRequest.campaignId, loreRequest.userId)");
    expect(appSource).toContain("const loreIsCurrent = () => sessionTransportEpoch === getSessionTransportEpoch() && workspaceRequestIsCurrent(campaignId, currentUserId);");
    expect(appSource).toContain("if (loreIsCurrent()) setWorlds(nextWorlds);");
    expect(appSource).toContain("if (loreIsCurrent()) setHandouts(update);");
    expect(appSource).toContain("if (loreIsCurrent()) selectHandout(id);");
    for (const panel of ["SessionDeskPanel", "WorldAtlasPanel", "HandoutLibraryPanel"]) {
      const start = appSource.indexOf(`<${panel} `);
      expect(start, panel).toBeGreaterThanOrEqual(0);
      expect(appSource.slice(start, appSource.indexOf("/>", start)), panel).toContain("{...loreCallbacks}");
    }
  });

  it("coalesces world updates and applies revision-aware handout changes to the active seat", () => {
    expect(appSource).toContain('event.type.startsWith("world.")');
    expect(appSource).toContain('handoutEventUpdate(handouts, event.type, payload)');
    expect(appSource).toContain('updateHandoutsForSeat(current, librarySeat, sessionTransportEpoch, update)');
    expect(appSource).not.toContain('apiGet<HandoutLibraryItem[]>');
    expect(appSource).toContain("if (loreRealtimeRefreshPendingRef.current)");
    expect(appSource).toContain("setLoreReloadVersion((version) => version + 1);");
  });

  it("drops stale demo-session login completions before they can overwrite credentials", () => {
    expect(credentialsSource).toContain("const sessionSwitchSeqRef = useRef(0);");
    expect(appSource).toContain("const requestId = beginSessionSwitch(sessionSwitchSeqRef, realtimeSelectionRef.current.userId, userId);");
    expect(appSource).toContain("if (requestId === undefined) return;");
    expect(appSource).toContain("const requestIsCurrent = () => {");
    expect(appSource).toContain("const login = await loginSession(userId, { persist: false, signal: controller.signal }).catch");
    expect(appSource).toContain("if (!requestIsCurrent()) return undefined;");
    expect(appSource).toContain("if (!login || !requestIsCurrent()) return;");
    const switchBody = appSource.slice(appSource.indexOf("async function switchSession"), appSource.indexOf("function nextBlankCanvasDemoId"));
    expect(switchBody).toContain("commitDeferredCredential(login, credentialTicket, requestIsCurrent");
    const demoBody = sessionEntrySource.slice(sessionEntrySource.indexOf("async function startDemoSession"), sessionEntrySource.indexOf("function startLocalDemo"));
    expect(demoBody).toContain('loginSession(seat === "gm" ? "usr_demo_gm" : "usr_demo_player", { persist: false })');
    expect(demoBody.indexOf("commitDeferredCredential(login")).toBeGreaterThan(0);
    expect(demoBody.indexOf("commitDeferredCredential(login")).toBeLessThan(demoBody.indexOf('setLaunch({ kind: "demo"'));
    expect(appSource).toContain('if (launch.kind === "demo")');
  });

  it("invalidates pending credential work on logout and identity changes", () => {
    expect(credentialsSource).toContain("function invalidatePendingSessionSwitch()");
    expect(credentialsSource).toContain("sessionSwitchAbortRef.current?.abort();");
    const logoutStart = appSource.indexOf("async function submitLogout()");
    expect(logoutStart).toBeGreaterThanOrEqual(0);
    const logoutBody = appSource.slice(logoutStart, appSource.indexOf("\n  }", logoutStart));
    expect(logoutBody).toContain("invalidatePendingSessionSwitch();");
    expect(logoutBody.indexOf("invalidatePendingSessionSwitch();")).toBeLessThan(logoutBody.indexOf("await logoutSession("));
    expect(appSource).toContain("loginSession(userId, { persist: false, signal: controller.signal })");
    expect(accountSource).toContain("changePasswordSession({");
    expect(accountSource).toContain("}, { persist: false, signal: request.controller.signal })");
  });

  it("cancels delayed invite acceptance before every authenticated credential or workspace rotation", () => {
    for (const [source, start, end] of ([
      [appSource, "async function switchSession(userId: string)", "function nextBlankCanvasDemoId"],
      [accountSource, "async function switchActiveOrganization", "async function createWorkspace"],
      [accountSource, "async function createWorkspace", "async function submitPasswordChange"],
      [accountSource, "async function submitPasswordChange", "async function startMfaEnrollment"]
    ] as const)) {
      expect(source.indexOf(start)).toBeGreaterThanOrEqual(0);
      expect(source.indexOf(end)).toBeGreaterThan(source.indexOf(start));
      const body = source.slice(source.indexOf(start), source.indexOf(end));
      expect(body).toContain("cancelInviteAcceptance();");
    }
  });

  it("commits an accepted invite session before loading the invited campaign", () => {
    const body = sessionEntrySource.slice(sessionEntrySource.indexOf("async function acceptInvite()"), sessionEntrySource.indexOf("function renderSessionEntry"));
    expect(body.indexOf("await commitDeferredCredential(result")).toBeGreaterThanOrEqual(0);
    expect(body.indexOf("await commitDeferredCredential(result")).toBeLessThan(body.indexOf('setLaunch({ kind: "invite", campaignId: result.campaign.id, sceneId: "" })'));
  });

  it("mounts account reads only in Manage and dispatches transfer notices from the scoped campaign receiver", () => {
    expect(appSource).toContain('accountOpen: snapshotReady && workspaceMode === "manage" && manageCategory === "account"');
    expect(appSource).toContain('characterTransferPanel = workspaceMode === "manage" && deviceSeat?.permissions.includes("actor.read")');
    const receiver = appSource.slice(appSource.indexOf("const applyRealtimeEvent ="), appSource.indexOf("const { inviteToken, showSetupInvite"));
    expect(receiver).toContain('event.campaignId !== campaignId) return "ignored"');
    expect(receiver.indexOf("characterTransferNotice(event, currentUserId)")).toBeGreaterThan(receiver.indexOf("event.campaignId !== campaignId"));
    expect(receiver).toContain("setCharacterTransferRevision(");
  });

  it("clears account secrets and scopes MFA completions to the active session", () => {
    expect(appSource).toContain("clearAccountSecurityState();");
    expect(accountSource).toContain("function clearAccountSecurityState()");
    expect(accountSource).toContain('setMfaSecret("");');
    expect(accountSource).toContain("setMfaRecoveryCodes([]);");
    expect(accountSource).toContain("loadMfaStatus({ signal: request.controller.signal })");
    expect(accountSource).toContain("enrollTotpMfa({ currentPassword: mfaPassword }, { signal: request.controller.signal })");
    expect(accountSource).toContain("confirmTotpMfa({ code: mfaCode.trim() }, { signal: request.controller.signal })");
    expect(apiSource).toContain("export async function loadMfaStatus(options: ApiRequestOptions = {})");
  });

  it("protects unsaved Scene Manager drafts from indirect workspace changes", () => {
    expect(appSource).toContain("const hasUnsavedSceneDraft = workspaceMode === \"manage\" && manageCategory === \"scenes\" && sceneEditDirty;");
    expect(appSource).toContain('blockUnsavedSceneDraft("switching sessions")');
    expect(accountSource).toContain('blockUnsavedSceneDraft("switching workspaces")');
    expect(appSource).toContain('blockUnsavedSceneDraft("applying a scene proposal")');
    expect(appSource).toContain('window.addEventListener("beforeunload", warnBeforeUnload);');
  });
});
