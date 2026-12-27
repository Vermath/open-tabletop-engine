import { browserUuid } from "./browser-uuid.js";
import { useProfilePreferences } from "./use-profile-preferences.js";
import { useBoardSelection } from "./use-board-selection.js";
import { campaignPluginActions } from "./campaign-plugin-actions.js";
import { useActorActions } from "./use-actor-actions.js";
import { useRollDamage } from "./use-roll-damage.js";
import { useBoardHistory } from "./use-board-history.js";
import { useBoardSync } from "./use-board-sync.js";
import { useJournalActions } from "./use-journal-actions.js";
import { useSoundboard } from "./use-soundboard.js";
import { useTokenMutations } from "./use-token-mutations.js";
import { useSceneTools } from "./use-scene-tools.js";
import { currentMapResult } from "./map-tool-session.js";
import { useActorCompendium } from "./use-actor-compendium.js";
import { campaignSurpriseEnabled, supportsCharacterFiles } from "@open-tabletop/core";
import { useCharacterCreation } from "./use-character-creation.js";
import { useCharacterAdvancement } from "./use-character-advancement.js";
import { useCombatSession } from "./use-combat-session.js";
import { useActorRecords } from "./use-actor-records.js";
import { useActorSheet } from "./use-actor-sheet.js";
import { useInventoryActions } from "./use-inventory-actions.js";
import { useSceneLibrary } from "./use-scene-library.js";
import { useSceneEditor } from "./use-scene-editor.js";
import { activeTableSeat } from "./table-seat.js";
import { useSceneCreation, type DemoSceneInput } from "./use-scene-creation.js";
import { SceneMapUpload } from "./scene-manager-fields.js";
import { useCampaignSettings } from "./use-campaign-settings.js";
import { useCampaignSetup } from "./use-campaign-setup.js";
import { useCampaignPeople } from "./use-campaign-people.js";
import { useAccountSettings } from "./use-account-settings.js";
import { apiOfflineStatus, type SessionEntry, type SessionLaunch } from "./use-session-entry.js";
import { useCampaignArchives } from "./use-campaign-archives.js";
import { useWorkspaceAdmin } from "./use-workspace-admin.js";
import { useWorkspaceRequests, type WorkspaceRefreshOptions } from "./use-workspace-requests.js";
import type { CharacterClaimOption } from "@open-tabletop/api-contracts";
import { CharacterClaimPanel, submitCharacterChoice } from "./character-claim-panel.js";
import { compendiumPlacementActions, type PlacementAttempts } from "./compendium-placement-client.js";
import { EmptyState, WorkspaceLoading, canCommitSceneSwitch, preloadWorkspaceScene, retrySceneSwitch } from "./workspace-states.js";
import { boardRenderCounts } from "./board-render-counts.js";
import { applySceneVision, hasSceneVision, workspaceScene } from "./player-scene-visibility.js";
import type { Actor, AiMemoryFact, AiThread, AiToolCall, Combat, Encounter, EncounterMonsterPlacementBatchInput, EncounterMonsterPlacementBatchResult, Item, JournalEntry, MapAsset, PermissionName, Proposal, Scene, SceneAnnotation, SceneCreationReceipt, Token, TokenLayer, VisionPoint } from "@open-tabletop/core";
import { Bot, Sparkles, Boxes, Check, ChevronDown, ChevronUp, Crosshair, Download, Eye, Flame, Grip, Hand, Image as ImageIcon, KeyRound, Layers, MapPin, Maximize2, Minimize2, Moon, Music, Plus, RotateCcw, Search, Send, Shield, Swords, Upload, UserCog, UserPlus, X } from "lucide-react";
import type { DragEvent as ReactDragEvent, KeyboardEvent as ReactKeyboardEvent } from "react";
import { Suspense, startTransition, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PhotoMapLauncher } from "./photo-map/control.js";
import { LazyCombatDock, LazyCombatSetupDialog, LazySetupWizard, LazyDeviceStoragePanel, LazyFirstSessionSetupChecklist, LazyUniversalVttImportPanel } from "./deferred-panels.js";
import { ApiError, apiDelete, apiGet, apiPatch, apiPost, apiUploadAsset, assetBlobUrl, clearSession, getSessionTransportEpoch, getSessionUserId, createEmptySnapshot, loadSnapshot, loginSession, logoutSession, setStatelessDemoApiMode, type CampaignSessionInfo, type Snapshot } from "./api.js";
import { actorForSelection, actorRoster, campaignParty, canReadActorSheet } from "./actor-rails.js";
import { ActorRailList } from "./actor-rail-list.js";
import { boardArtPlacement } from "./board-art.js";
import { useBoardImages } from "./board-image-import.js";
import { CanvasAssetDock, useAssetPicker } from "./canvas-asset-dock.js";
import { useTableAssets } from "./use-table-assets.js";
import { activeSceneAnnotations } from "./annotation-expiry.js";
import { applyActiveSceneIdentity, applySceneResponse, displayableScenes, needsPlayerSceneSnapshot, selectedDisplayScene, tokenSceneReceipt } from "./active-scene-state.js";
import { blankCanvasDemoCampaignId, blankCanvasDemoNotice, blankCanvasDemoSceneId, blankCanvasDemoUserId, createBlankCanvasDemoSnapshot, editBlankCanvasPin } from "./blank-canvas-demo.js";
import { activeShortcutModal, dispatchBoardShortcut, tableShortcut } from "./board-keyboard.js";
import { boundedBoardCapturePixelRatio } from "./board-capture.js";
import { RailUtilityButton } from "./rail-utility-button.js";
import { RailTools } from "./rail-tools.js";
import { AudioPlaybackLayer } from "./audio-workspace.js";
import { useTableChat } from "./use-table-chat.js";
import { useDiceMacros } from "./use-dice-macros.js";
import { useDiceTray } from "./table-device.js";
import { workspaceCommands } from "./tool-commands.js";
import { palettePinKey, type PaletteCommand } from "./command-palette.js";
import { PaletteLaunch, usePaletteLaunch } from "./palette-launch.js";
import { paletteDestinations } from "./palette-destinations.js";
import { useSetupWizard } from "./setup-wizard-state.js";
import { useDiceReveal } from "./use-dice-reveal.js";
import { useTableOutbox } from "./use-table-outbox.js";
import { type AiDecision, AiDecisions, aiResultsForReview, applyProposalChangesToSnapshot, proposalApplicationState, proposalChangesExternalLore, proposalReviewActionLabel, proposalReviewSteps, recordMemoryDecision, recordProposalDecision, setProposalHidden, visibleAiAgentProposals } from "./proposal-review.js";
import { realtimeConnectionIdentity, realtimeUiLabel } from "./realtime-connection.js";
import { useLiveConnection } from "./use-live-connection.js";
import { createSnapshotRequests } from "./snapshot-requests.js";
import { boardCaptureRequestDecision, cascadeRefresh, characterTransferNotice, type BoardCaptureRequestDecision, type RealtimeApplyResult, type RealtimeReconcileScope } from "./realtime-refresh.js";
import { createVisionReconciliation } from "./vision-reconciliation.js";
import { loadRealtimeWorkspaceChanges, matchPlayerVision } from "./realtime-workspace-load.js";
import { applyHistoryChange, historyChange } from "./realtime-history.js";
import { ChatCorrections, createChatCorrections, invalidatesEarlierHistory } from "./chat-corrections.js";
import { removeRealtimeRecord, sameSnapshotValue, upsertNewestRealtimeRecord, upsertRealtimeRecord } from "./realtime-snapshot-delta.js";
import { usePlayerPresentation } from "./presentation.js";
import { settleWorkspaceLoreLoad, workspaceLoreCallbacks } from "./workspace-lore-load.js";
import { type WorkspaceBoundRequest } from "./workspace-bound-action.js";
import { sceneSelectionDestination } from "./scene-tabs.js";
import { TableSkipLink } from "./table-skip-link.js";
import { inspectorPanelNames, useWorkspacePanelVisibility, WorkspaceCampaignSwitcher, WorkspaceHeading, WorkspaceInspectorTabs, WorkspaceSceneTabs, WorkspaceViewControls, type InspectorTab } from "./workspace-navigation.js";
import { useWorkspaceHistory } from "./use-workspace-history.js";
import { workspaceAccess } from "./workspace-access.js";
import { canOpenWorkspace, initialWorkspaceSelection } from "./workspace-route.js";
import { placeMissingPartyTokens, ScenePartyPlacementControl } from "./scene-party-placement.js";
import { SceneAtmosphere } from "./scene-atmosphere.js";
import { useSceneMapPreparation } from "./scene-map-preparation.js";
import { GridCalibrationPanel, useGridAlignment } from "./grid-calibration.js";
import { alignmentSource, type GridApproval } from "./grid-alignment.js";
import { useSceneGeometry } from "./map-geometry/use-scene-geometry.js";
import { roomKeyPermissions } from "@open-tabletop/core";
import { useDungeonBuilder } from "./dungeon/control.js";
import { sceneBackgroundChangePlan } from "./scene-background-calibration.js";
import { PushNotifications, usePushDevice } from "./push-notifications.js";
import { TextSizePreference } from "./text-size.js";
import { saveScenePin } from "./scene-pin-client.js";
import type { ActionMapPick } from "./action-map-target.js";
import { useMedia } from "./use-media.js";
import { ChatSplitter, PhonePanels, PhonePanelSize, useLiveLayout } from "./live-layout.js";
import { MemoizedChatRail as ChatRail } from "./chat-rail.js";
import { campaignPeopleCount } from "./campaign-people-state.js";
import { combatTurnCombatant } from "./combat-order.js";
import { PersonalHotbar } from "./personal-hotbar.js";
import { hotbarStoragePrefix } from "./personal-hotbar-state.js";
import { prepareDeclarativeRoll, rollDeclarativeActor } from "./declarative-system-client.js";
import { LiveMapLayerStack, LiveSceneCanvas } from "./live-scene-canvas.js";
import { MapSelectionStatus, MapZoomControls, Toolbar, battleMapZoomStep, isUsableImageAsset, tokenCoordinatesFromCenter, tokenLayer, tokenLayerLabel, useAnnotationExpiryClock } from "./scene-canvas.js";
import { MetricTile } from "./metric-tile.js";
import { prepareEncounterCombatants, type EncounterStagingPlan } from "./encounter-staging.js";
import { canonicalSceneIdForWorldFilter, selectedSceneForWorldFilter, worldFilterMatchesScene, type LoreCollectionLoadState, type WorldAtlasFilter } from "./world-scene-filter.js";
import type { WorldAtlasWorld } from "./world-atlas-panel.js";
import { handoutEventUpdate, handoutsForSeat, updateHandoutsForSeat, type HandoutLibraryUpdate } from "./handout-library-state.js";
import { campaignSearchAnchorId, campaignSearchDestination, campaignSearchTypeHasRenderedAnchor, type CampaignSearchResult } from "./campaign-search-navigation.js";
import { fireReviewer } from "./line-of-fire/control.js";
import {
  LazyDesktopHost,
  LazyTacticalMapAids,
  LazySceneDelegationPanel,
  LazyEncounterBuilderDialog as EncounterBuilderDialog,
  LazyCombatPanel as CombatPanel,
  LazyJournalPanel as JournalPanel,
  useNotebookAccess,
  LazyProfilePreferences as ProfilePreferences,
  LazyWorldAtlasPanel as WorldAtlasPanel,
  LazyHandoutLibraryPanel as HandoutLibraryPanel,
  LazySessionDeskPanel as SessionDeskPanel,
  LazyLiveSessionBanner as LiveSessionBanner,
  LazyCharacterTransferPanel as CharacterTransferPanel
} from "./deferred-panels.js";
import { showRulebooks } from "./rulebooks-link.js";
import { DeferredPanel, LazyActorPanel as ActorPanel, LazyAudioSoundboard, LazyAiPanel, LazyCampaignMemoryPanel, LazyCompatibilityPanel, LazyCompendiumPanel, LazyContentImportPanel, LazyControlledCreaturesPanel, LazyDndCharacterReviewPanel, LazyDndCustomContentPanel, LazySdkPanel } from "./deferred-panels.js";

import type { SessionRun } from "./session-run.js";
import { useLivePlan } from "./session-plan-draft.js";
import type { PartyRollRequest } from "@open-tabletop/api-contracts";
import { sessionCheckContext } from "./session-check-navigation.js";
import { sessionReportAllowed } from "./session-report.js";
import { canPreviewPlayerScene, usePlayerPreview } from "./player-preview.js";
import { LazyPlayerPreviewPanel as PlayerPreviewPanel, LazyCampaignSearchPanel as CampaignSearchPanel } from "./deferred-panels.js";
import { beginSessionSwitch, sessionSwitchIsCurrent } from "./session-switch-guard.js";
import { errorMessage, formatNumber, recordValue, stringArrayValue, titleCaseLabel } from "./sheet-format.js";
import type { TokenDropPayload } from "./token-drag.js";
import type { TokenNoteDrafts } from "./token-notes-editor.js";
import { RetryableActionNotice, useRetryableAction } from "./retryable-action.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import { InspectorPanelContent, InterfaceSurface } from "./interface-surfaces.js";
import { clampFloatingPanel, useMovablePanel, type FloatingPanelPosition, type FloatingPanelSize } from "./movable-panel.js";
import { DiceTableStage } from "./dice-table-stage.js";
import { CommandPalette, KeyboardShortcutDialog, RealtimeSyncGuard, ToastStack } from "./tabletop-overlays.js";
import type { FirstSessionSetupStep } from "./campaign-setup-steps.js";
import { closeWorkspaceDialogState, isInspectorTabAllowed, workspaceInspectorTabs, bannerHiddenStorageKey, mapDockOpenStorageKey, quickCreateOpenStorageKey } from "./workspace-ui-constants.js";
import { initialStoredId, initialStoredPanelFlag, persistStoredId, persistStoredPanelFlag } from "./startup-state.js";
import { useAiSignIn } from "./ai-sign-in.js";
import { activityTracesFromEvents, aiAgentToolProgressText, appendAiAgentActivity, appendReasoningDelta, codexAuthPromptFromError, completedReasoningTraces, interruptedAiTurnAppliedChanges, isAbortError, isProposalNotFoundError, isSessionAuthError, reasoningTracesFromEvents, sceneIdToOpenAfterProposalApply, upsertAiAgentMessage, type AiAgentMessage, type AiAgentProviderEvent, type AiAgentRealtimeEvent, type CodexAuthStart } from "./ai-agent-event-utils.js";
import { aiAgentReadinessPresentation, useAiStudioReadiness, type AiStudioReadiness } from "./ai-readiness.js";
import { InitiativeStrip } from "./initiative-strip.js";
import { useTableCues } from "./use-table-cues.js";
import { useMomentSounds } from "./use-moment-sounds.js";
import { SceneCurtain } from "./scene-curtain.js";
import { TurnBanner } from "./turn-banner.js";
import { InspectorResizeHandle, useInspectorWidth } from "./inspector-resize.js";
import { RailResizeHandle, RailToggle, useRailLayout } from "./rail-layout.js";
import { useFocusAfterRender, useInitialControlFocus } from "./use-focus-after-render.js";
import { withDomBoardForCapture } from "./board-canvas-layers.js";
import { TableDisplayControls } from "./table-display-controls.js";
import { saveForegroundTile } from "./scene-foreground-client.js";
import { sceneLevelControls } from "./scene-level-client.js";
import { doorControls } from "./door-client.js";
import { useTokenLamp } from "./use-token-lamp.js";
import { hasLampMotion } from "./scene-motion.js";
import { cardDeckEventUpdate } from "./card-deck-actions.js";
import { LiveTableActions } from "./live-table-actions.js";
import { AreaSpellTable } from "./area-spells/table.js";
import { isTableToolsUpdate, withTableTools, type TableToolsUpdate } from "./table-tools-state.js";
import { CampaignCallControl } from "./call-panel.js";
import { NativeCallControl } from "./table-call/control.js";
import { useStatusToasts } from "./status-toasts.js";
import { mergeMapImportResult, type MapImportResult } from "./map-import-result.js";
import { compareScenesForDisplay, type ManageCategoryId, type WorkspaceMode } from "./workspace-types.js";

import { baseUrl as apiBase } from "./api.js";
import { createVaultDemoSnapshot } from "./ember-vault-demo.js";
import { VaultGuide, useVaultAdventure } from "./vault-guide.js";
import "./table-styles.css";
// Last: the built app loads the shared table styles before each control's own.
import "./map-chrome.css";
import "./live-table.css";
import { t } from "./i18n.js";
import { useAiStudio } from "./use-ai-studio.js";
import { prepareAiThreadReplay, prepareAiToolRetry } from "./ai-activity-retry.js";

export { hasUnmodeledMixedDamageType } from "./use-scene-tools.js";

type AiAgentApprovalMode = "manual" | "auto";
interface AiAgentThreadResponse {
  thread: AiThread;
  assistantMessage: string;
  events: AiAgentProviderEvent[];
}

interface AiAgentPendingAuthRequest {
  prompt: string;
  requestMessages: AiAgentMessage[];
  selectedAssetId?: string;
  approvalMode: AiAgentApprovalMode;
}

function aiAgentApprovalModeStorageKey(campaignId: string, userId: string | null): string {
  return `otte:aiAgentApprovalMode:${campaignId || "none"}:${userId ?? "anonymous"}`;
}

function initialAiAgentApprovalMode(campaignId: string, userId: string | null): AiAgentApprovalMode {
  try {
    return localStorage.getItem(aiAgentApprovalModeStorageKey(campaignId, userId)) === "auto" ? "auto" : "manual";
  } catch {
    return "manual";
  }
}

function persistAiAgentApprovalMode(campaignId: string, userId: string | null, value: AiAgentApprovalMode): void {
  try {
    localStorage.setItem(aiAgentApprovalModeStorageKey(campaignId, userId), value);
  } catch {
    // Approval mode persistence is a convenience; the UI still has an explicit selector.
  }
}

function aiAgentHistoryStorageKey(campaignId: string, userId: string | null): string {
  return `otte:aiAgentHistory:${campaignId}:${userId ?? "anonymous"}`;
}

function initialAiAgentMessages(key: string): AiAgentMessage[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .flatMap<AiAgentMessage>((value) => {
        const message = recordValue(value);
        if (Object.keys(message).length === 0) return [];
        const role: AiAgentMessage["role"] | undefined = message.role === "user" || message.role === "assistant" || message.role === "system" ? message.role : undefined;
        const content = typeof message.content === "string" ? message.content : "";
        const id = typeof message.id === "string" && message.id ? message.id : `agent-history-${Date.now()}`;
        const createdAt = typeof message.createdAt === "string" ? message.createdAt : new Date().toISOString();
        if (!role || !content) return [];
        return [{ id, role, content, createdAt, proposalIds: stringArrayValue(message.proposalIds), reasoning: stringArrayValue(message.reasoning), activity: stringArrayValue(message.activity) }];
      })
      .slice(-80);
  } catch {
    return [];
  }
}

function persistAiAgentMessages(key: string, messages: AiAgentMessage[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(messages.slice(-80)));
  } catch {
    // Chat history is useful context, not critical table state.
  }
}

function aiAgentProviderMessages(messages: AiAgentMessage[]): Array<{ role: "user" | "assistant"; content: string }> {
  return messages
    .filter((message): message is AiAgentMessage & { role: "user" | "assistant" } => (message.role === "user" || message.role === "assistant") && message.content.trim().length > 0)
    .map((message) => ({ role: message.role, content: message.content.trim() }))
    .slice(-40);
}

function isAiAgentClearCommand(prompt: string): boolean {
  return /^\/clear(?:\s+.*)?$/i.test(prompt.trim());
}

function initialAiAgentPanelSize(): FloatingPanelSize {
  return {
    width: Math.min(420, Math.max(340, window.innerWidth - 32)),
    height: Math.min(640, Math.max(460, window.innerHeight - 40))
  };
}

/** Width reserved for the inspector rail so floating utilities land on the stage, not over chat. */
function floatingPanelInspectorAllowance(): number {
  return window.innerWidth >= 1180 ? 392 : 0;
}

function initialAiAgentPanelPosition(): FloatingPanelPosition {
  const { width, height } = initialAiAgentPanelSize();
  return {
    x: clampFloatingPanel(window.innerWidth - floatingPanelInspectorAllowance() - width - 16, window.innerWidth - 48),
    y: clampFloatingPanel(window.innerHeight - height - 20, window.innerHeight - 48)
  };
}

export function App({ entry, launch }: { entry: SessionEntry; launch: SessionLaunch }) {
  boardRenderCounts.app += 1;
  const sceneMapPreparation = useSceneMapPreparation();
  const [snapshot, setSnapshot] = useState(createEmptySnapshot);
  const [currentUserId, setCurrentUserId] = useState(getSessionUserId());
  const { credentials, status, setStatus } = entry;
  const {
    sessionToken, setSessionToken, sessionTransportEpoch, syncSessionTransportState,
    sessionSwitchSeqRef, sessionSwitchAbortRef, sessionCredentialCommitQueueRef,
    invalidatePendingSessionSwitch, commitDeferredCredential
  } = credentials;
  const [loadPhase, setLoadPhase] = useState<"opening" | "switching" | "retry" | "ready">("opening");
  const snapshotReady = loadPhase === "ready";
  const [snapshotRequests] = useState(createSnapshotRequests);
  const invalidateInFlightRefreshes = snapshotRequests.invalidate;
  const [initialSelection] = useState(() => initialWorkspaceSelection(launch, {
    campaignId: initialStoredId("otte:selectedCampaignId", "camp_demo"),
    sceneId: initialStoredId("otte:selectedSceneId", "scn_vault_entry")
  }, window.location));
  const [campaignId, setCampaignId] = useState(initialSelection.campaignId);
  const [sceneSwitchTarget, setSceneSwitchTarget] = useState("");
  const sceneSwitchRef = useRef<{ sceneId: string; worldId?: string }>(undefined);
  const [sceneId, setSceneId] = useState(initialSelection.sceneId);
  const monsterPlacementAttempts = useRef<PlacementAttempts>(new Map());
  const [gridCalibrationOpen, setGridCalibrationOpen] = useState(false);
  const [tab, setTab] = useState<InspectorTab>("actors");
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("live");
  const { inspectorOpen, setInspectorOpen, prepScenePreview, setPrepScenePreview, shortPhone, showScene } = useWorkspacePanelVisibility(launch.kind === "vault");
  const [sceneManagementOpen, setSceneManagementOpen] = useState(false);
  const [worlds, setWorlds] = useState<WorldAtlasWorld[]>([]);
  const [worldsLoadState, setWorldsLoadState] = useState<LoreCollectionLoadState>("idle");
  const [worldsLoadError, setWorldsLoadError] = useState("");
  const [loreReloadVersion, setLoreReloadVersion] = useState(0);
  const loreRealtimeRefreshPendingRef = useRef(false);
  const [selectedWorldId, setSelectedWorldId] = useState<WorldAtlasFilter>("all");
  const [manageCategory, setManageCategory] = useState<ManageCategoryId>("campaign");
  const [characterTransferRevision, setCharacterTransferRevision] = useState(0);
  const [characterTransferPendingCount, setCharacterTransferPendingCount] = useState(0);
  const notifications = useStatusToasts({ status, setStatus, ready: snapshotReady, suppressedStatus: blankCanvasDemoNotice });
  const { toasts, pushToast, dismissToast, dismissActionableToasts, setQuietStatus, reportError } = notifications;
  const campaignAction = useRetryableAction(`${campaignId}:${currentUserId}`);
  const [chatUnreadCount, setChatUnreadCount] = useState(0);
  const seenChatMessageIdsRef = useRef<Set<string> | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  const [aiAgentOpen, setAiAgentOpen] = useState(false);
  const [mapDockOpen, setMapDockOpen] = useState(() => initialStoredPanelFlag(mapDockOpenStorageKey, false));
  const [tableFocusMode, setTableFocusMode] = useState(false);
  const [actionPick, setActionPick] = useState<ActionMapPick>();
  const compactMap = useMedia("(max-width: 900px)");
  const smallMap = useMedia("(max-width: 1040px)");
  const layersShown = mapDockOpen && !(tableFocusMode && smallMap);
  const inspectorVisible = inspectorOpen && !tableFocusMode && !(actionPick && compactMap);
  const liveLayout = useLiveLayout(workspaceMode === "live", tab);
  const chatPanelVisible = workspaceMode === "live" && (tab === "chat" || liveLayout.docked) && inspectorVisible;
  const [quickCreateOpen, setQuickCreateOpen] = useState(() => initialStoredPanelFlag(quickCreateOpenStorageKey, false));
  const [shortcutOverlayOpen, setShortcutOverlayOpen] = useState(false);
  const [bannerHidden, setBannerHidden] = useState(() => initialStoredPanelFlag(bannerHiddenStorageKey, false));
  const toggleBanner = () => {
    persistStoredPanelFlag(bannerHiddenStorageKey, !bannerHidden);
    setBannerHidden(!bannerHidden);
  };
  const toggleMapDock = () => {
    setMapDockOpen((open) => {
      const next = !open;
      persistStoredPanelFlag(mapDockOpenStorageKey, next);
      return next;
    });
  };
  const toggleQuickCreate = () => {
    setQuickCreateOpen((open) => {
      const next = !open;
      persistStoredPanelFlag(quickCreateOpenStorageKey, next);
      return next;
    });
  };
  const [aiAgentPrompt, setAiAgentPrompt] = useState("");
  const [storedAiAgentApprovalMode, setAiAgentApprovalModeState] = useState<AiAgentApprovalMode>(() => initialAiAgentApprovalMode(campaignId, currentUserId));
  const setAiAgentApprovalMode = (value: AiAgentApprovalMode) => {
    setAiAgentApprovalModeState(value);
    persistAiAgentApprovalMode(campaignId, currentUserId, value);
  };
  const [aiAgentHistoryKey, setAiAgentHistoryKey] = useState(() => aiAgentHistoryStorageKey(campaignId, currentUserId));
  const [aiAgentMessages, setAiAgentMessages] = useState<AiAgentMessage[]>(() => initialAiAgentMessages(aiAgentHistoryStorageKey(campaignId, currentUserId)));
  const [aiAgentBusy, setAiAgentBusy] = useState(false);
  const [automaticTurn, setAutomaticTurn] = useState<{ threadId?: string }>();
  const [aiAgentStatus, setAiAgentStatus] = useState("Agent ready");
  const [aiAgentReferenceAssetId, setAiAgentReferenceAssetId] = useState<string | undefined>(undefined);
  const [aiAgentReferenceUploadStatus, setAiAgentReferenceUploadStatus] = useState("");
  const [aiAgentCodexAuth, setAiAgentCodexAuth] = useState<CodexAuthStart | null>(null);
  const [aiAgentHiddenProposalIds, setAiAgentHiddenProposalIds] = useState<Set<string>>(() => new Set());
  const [decidingProposalIds, setDecidingProposalIds] = useState<ReadonlySet<string>>(() => new Set());
  const [proposalDecisions] = useState(() => new AiDecisions(setDecidingProposalIds));
  const [decidingMemoryIds, setDecidingMemoryIds] = useState<ReadonlySet<string>>(() => new Set());
  const [memoryDecisions] = useState(() => new AiDecisions(setDecidingMemoryIds));
  const aiAgentAbortRef = useRef<AbortController | null>(null);
  const tableFocusToggleRef = useRef<HTMLButtonElement | null>(null);
  const mapLayerToggleRef = useRef<HTMLButtonElement | null>(null);
  const tableFocusRestoreRef = useRef<HTMLElement | null>(null);
  const aiAgentToggleRef = useRef<HTMLButtonElement | null>(null);
  const workspaceModeButtonRefs = useRef<Partial<Record<WorkspaceMode, HTMLButtonElement | null>>>({});
  const blankCanvasAssetUrlsRef = useRef<Set<string>>(new Set());
  const aiAgentBusyRef = useRef(false);
  const aiAgentPendingAuthRequestRef = useRef<AiAgentPendingAuthRequest | null>(null);
  const aiAgentLiveThreadIdRef = useRef<string | null>(null);
  const aiAgentPendingAssistantIdRef = useRef<string | null>(null);
  const blankCanvasDemoOpen = launch.kind === "blank" || launch.kind === "vault";
  const [encounterBuilderOpen, setEncounterBuilderOpen] = useState(false);
  const [searchChanges, setSearchChanges] = useState(0);
  const [campaignSearchFocus, setCampaignSearchFocus] = useState<Pick<CampaignSearchResult, "type" | "title" | "target">>();
  const [universalVttImportOpen, setUniversalVttImportOpen] = useState(false);
  const encounterMonsterPlacementAttemptsRef = useRef(new Map<string, { idempotencyKey: string; input: EncounterMonsterPlacementBatchInput }>());
  const [newTokenName, setNewTokenName] = useState("");
  const [newTokenActorId, setNewTokenActorId] = useState("");
  const [newTokenDisposition, setNewTokenDisposition] = useState<Token["disposition"]>("neutral");
  const [newTokenFootprintCells, setNewTokenFootprintCells] = useState(1);
  const blankCanvasDemoIdRef = useRef(0);
  const realtimeSelectionRef = useRef({ campaignId, sceneId, userId: currentUserId });
  const realtimeSequenceRef = useRef(snapshot.eventSequence);
  const [visionStore] = useState(createVisionReconciliation);
  const visionRequestRef = useRef(0);
  const snapshotRef = useRef(snapshot);
  useLayoutEffect(() => { snapshotRef.current = snapshot; }, [snapshot]);
  realtimeSelectionRef.current = { campaignId, sceneId, userId: currentUserId };
  const [openingScope, setOpeningScope] = useState<Snapshot["membershipScope"]>();
  const restoring = launch.kind === "restore" && loadPhase === "opening";
  const canSubscribe = snapshotReady || (restoring && openingScope?.campaignId === campaignId &&
    openingScope.userId === currentUserId && openingScope.sessionEpoch === sessionTransportEpoch);
  const realtimeConnectionKey = canSubscribe ? realtimeConnectionIdentity({ blankCanvasDemoOpen, campaignId, sessionToken, userId: currentUserId, sessionEpoch: sessionTransportEpoch }) : null;

  const selectedCampaign = snapshot.campaigns.find((campaign) => campaign.id === campaignId);
  const activeOrganizationId = snapshot.session?.organization?.id ?? snapshot.session?.session?.activeOrganizationId ?? snapshot.organizations[0]?.id ?? "";
  const currentMember = snapshot.members.find((member) => member.user.id === currentUserId);
  const canManagePartyRolls = Boolean(currentMember && ["owner", "gm", "assistant_gm"].includes(currentMember.role) && currentMember.permissions.includes("combat.manage"));
  const playerPresentation = usePlayerPresentation(snapshot, campaignId, currentUserId, sessionTransportEpoch, realtimeConnectionKey);
  const hasPermission = (permission: PermissionName) => currentMember?.permissions.includes(permission) ?? false;
  // A live role change suspends auto-approval without overwriting this member's preference.
  const aiAgentApprovalMode = hasPermission("ai.applyChanges") ? storedAiAgentApprovalMode : "manual";
  const approvalModeRef = useRef(aiAgentApprovalMode);
  useLayoutEffect(() => { approvalModeRef.current = aiAgentApprovalMode; }, [aiAgentApprovalMode]);
  const requests = useWorkspaceRequests(realtimeSelectionRef, snapshotRef, refresh);
  const {
    workspaceRequestIsCurrent, currentWorkspaceRequestIdentity, workspaceIdentityIsCurrent,
    beginWorkspaceBoundRequest, workspaceBoundRequestIsCurrent, finishWorkspaceBoundRequest,
    abortWorkspaceRequests, runWorkspaceBoundAction,
    beginAppendMutation, completeAppendMutation, runSharedMutation
  } = requests;

  const orderedScenes = useMemo(() => [...snapshot.scenes].sort(compareScenesForDisplay), [snapshot.scenes]);
  const canUpdateScenes = hasPermission("scene.update");
  const accessibleScenes = useMemo(() => displayableScenes(orderedScenes, canUpdateScenes), [canUpdateScenes, orderedScenes]);
  const selectedScene = workspaceMode === "prep" && !sceneSwitchTarget
    ? selectedSceneForWorldFilter(accessibleScenes, sceneId, selectedWorldId)
    : selectedDisplayScene(accessibleScenes, sceneId);
  const waitingForSight = selectedScene && !canUpdateScenes && !blankCanvasDemoOpen && !hasSceneVision(snapshot, selectedScene.id, currentUserId);
  const playingVault = launch.kind === "vault" && workspaceMode === "live" && selectedScene?.id === blankCanvasDemoSceneId;
  const adventure = useVaultAdventure(playingVault ? selectedScene : undefined, snapshot);
  const sceneLibrary = useSceneLibrary({
    campaignId, sceneId, selectedScene, orderedScenes, accessibleScenes, workspaceMode, selectedWorldId,
    snapshotRef, requests, refresh, hasPermission, setStatus, setSceneId, selectCreatedScene
  });
  const {
    visibleScenes, selectedPrepScenes, selectedPrepSceneIds, togglePrepSceneSelection,
    resetSceneFilters, renderSceneFilters
  } = sceneLibrary;
  const canPreviewPlayer = canPreviewPlayerScene(hasPermission, currentUserId, selectedScene);
  const playerPreview = usePlayerPreview({ campaignId, sceneId: selectedScene?.id, viewerId: currentUserId, canPreview: canPreviewPlayer, members: snapshot.members, revision: snapshot });
  const liveTable = snapshotReady && !blankCanvasDemoOpen && !playerPreview.open;
  const librarySeat = snapshotReady && !blankCanvasDemoOpen ? activeTableSeat(snapshot, campaignId, currentUserId, sessionTransportEpoch) : undefined;
  const deviceSeat = liveTable ? librarySeat : undefined;
  const openPlayerPreview = librarySeat && !sceneSwitchTarget && selectedScene?.campaignId === campaignId
    && selectedScene.active && canPreviewPlayer && playerPreview.players.length > 0 ? playerPreview.show : undefined;
  const chatCorrections = useMemo(createChatCorrections, [
    campaignId, currentUserId, sessionTransportEpoch, deviceSeat?.id, deviceSeat?.createdAt,
    deviceSeat?.role, deviceSeat?.updatedAt, deviceSeat?.permissions.join(","),
  ]);
  const campaignEditor = deviceSeat?.permissions.includes("campaign.update") ? deviceSeat : undefined;
  const handouts = useMemo(() => handoutsForSeat(snapshot, librarySeat), [snapshot.handouts, snapshot.actors, librarySeat]);
  const setHandouts = (update: HandoutLibraryUpdate) => setSnapshot((current) => updateHandoutsForSeat(current, librarySeat, sessionTransportEpoch, update));
  const { sceneEditDirty, clearSceneDeleteConfirm, renderSceneEditor, duplicateSelectedScene, activateSelectedScene } = useSceneEditor({
    editingSeat: workspaceMode === "manage" && manageCategory === "scenes" ? deviceSeat : undefined,
    selectedScene, campaignId, sceneId, orderedScenes, accessibleScenes, snapshotRef, requests, refresh,
    library: sceneLibrary, blankCanvasDemoOpen, sceneMapPreparation, createDemoScene, hasPermission,
    applySceneToSnapshot, finishSceneBackgroundChange, setSceneId, setStatus,
    onGridless() {
      setGridCalibrationOpen(false);
    }
  });
  const { diceFormula, setDiceFormula, diceVisibility, setDiceVisibility } = useDiceTray(deviceSeat);
  const gridAlignment = useGridAlignment(gridCalibrationOpen && workspaceMode === "prep" && !playerPreview.open && hasPermission("scene.update")
    ? selectedScene : undefined);
  const canonicalPrepSceneId = workspaceMode === "prep"
    ? canonicalSceneIdForWorldFilter(accessibleScenes, sceneId, selectedWorldId)
    : sceneId;
  const assetPicker = useAssetPicker(snapshot.assets);
  const { campaignMapAssets, selectedCanvasAsset, setCanvasAssetId, canvasAssetDragging } = assetPicker;
  const selectedMapAsset = snapshot.assets.find((asset) => asset.id === selectedScene?.backgroundAssetId);
  const reviewer = !playerPreview.open && selectedScene?.campaignId === campaignId
    ? fireReviewer(currentMember, blankCanvasDemoOpen ? currentUserId : snapshot.session?.user.id, selectedScene, selectedMapAsset) : undefined;
  const narrow = useMedia("(max-width: 640px)");
  const {
    selectedToken, selectedTokens, selectedSceneTokens, selectedTokenId, selectedTokenIds, selectedActorId,
    selectedBoardAsset, selectedBoardAssetId, selectedOverlay, setSelectedOverlay, activeTokenLayer, setActiveTokenLayer,
    battleMapZoom, zoomBattleMap, resetBattleMapZoom, selectSingleToken, selectActor, selectCanvasToken,
    selectCanvasTokens, clearTokenSelection, selectBoardBackgroundAsset, reconcileBoardSelection, restoreSeededSelection
  } = useBoardSelection({
    campaignId, selectedScene, tokens: snapshot.tokens, assets: snapshot.assets,
    // Tapping a foe must not cover the fight with its sheet.
    keepMap: shortPhone || (narrow && snapshot.combats.some((combat) => combat.active)),
    setInspectorOpen, selectInspectorTab, setCanvasAssetId, setQuietStatus
  });
  const aiAgentSelectedAssetId = selectedToken?.imageAssetId ?? selectedBoardAsset?.id ?? selectedCanvasAsset?.id ?? selectedMapAsset?.id;
  const selectedAiAgentReferenceAsset = aiAgentReferenceAssetId ? snapshot.assets.find((asset) => asset.id === aiAgentReferenceAssetId && isUsableImageAsset(asset)) : undefined;
  const canDeleteSelectedBoardTokens = hasPermission("token.delete");
  const onlineParticipantLabel = `${formatNumber(snapshot.presences.length)} online${snapshot.presences.length > 0 ? `: ${snapshot.presences.map((presence) => presence.displayName).join(", ")}` : ""}`;
  const hasUnsavedSceneDraft = workspaceMode === "manage" && manageCategory === "scenes" && sceneEditDirty;
  const sceneDraftDirtyRef = useRef(hasUnsavedSceneDraft);
  useLayoutEffect(() => { sceneDraftDirtyRef.current = hasUnsavedSceneDraft; }, [hasUnsavedSceneDraft]);
  const activeSystemId = snapshot.systems.find((system) => system.active)?.id ?? selectedCampaign?.defaultSystemId;
  const selectedActor = actorForSelection(snapshot.actors, selectedActorId, selectedToken, activeSystemId);
  const sheetActor = selectedActor && (blankCanvasDemoOpen || (librarySeat && selectedActor.campaignId === librarySeat.campaignId &&
    canReadActorSheet(selectedActor, currentUserId, librarySeat.permissions))) ? selectedActor : undefined;
  const showCharacterChoices = workspaceMode === "live" && currentMember?.role === "player" &&
    hasPermission("actor.updateOwned") && hasPermission("actor.read") && hasPermission("scene.read") && hasPermission("token.read") &&
    !snapshot.actors.some((actor) => actor.type === "character" && actor.ownerUserId === currentUserId);
  const sheetAccess = sheetActor ? "readable" : showCharacterChoices && snapshot.actors.some((actor) => actor.characterClaimOffered)
    ? "choose" : "private";
  const palette = usePaletteLaunch(JSON.stringify([campaignId, currentUserId, sessionTransportEpoch,
    deviceSeat?.id, deviceSeat?.role, deviceSeat?.createdAt, sceneId, selectedActor?.id, selectedToken?.id]));
  const roster = useMemo(() => actorRoster(snapshot.actors, snapshot.tokens, selectedScene?.id, snapshot.assets),
    [snapshot.actors, snapshot.tokens, selectedScene?.id, snapshot.assets]);
  const { partyActors, adversaryActors } = roster;
  const personalNotes = useNotebookAccess(deviceSeat, currentUserId, sessionTransportEpoch);
  const tokenNoteDrafts = useMemo<TokenNoteDrafts>(() => new Map(), [campaignId, currentUserId, sessionTransportEpoch,
    librarySeat?.id, librarySeat?.role, librarySeat?.createdAt, librarySeat?.updatedAt]);
  const {
    journalLinkTargets, applyJournalToSnapshot, createJournal, updateJournal, deleteJournal, reviewJournalCanon, generateSessionRecap
  } = useJournalActions({
    handouts, snapshot, snapshotRef, setSnapshot, requests, invalidateInFlightRefreshes, setStatus,
    onRefreshSharedState: () => loreCallbacks.onRefreshSharedState()
  });
  const activeCombat = snapshot.combats.find((combat) => combat.active);
  const campaignSessions = snapshot.campaignSessions ?? [];
  const liveCampaignSession = campaignSessions.find((session) => session.status === "live");
  const livePlan = useLivePlan(librarySeat, liveCampaignSession, sessionTransportEpoch);
  const [sessionRun, setSessionRun] = useState<SessionRun>();
  const [deskFocus, setDeskFocus] = useState<{ sessionId: string }>();
  useEffect(() => {
    setSessionRun(undefined);
    setDeskFocus(undefined);
  }, [campaignId, currentUserId, sessionTransportEpoch, liveCampaignSession?.id]);
  const currentTurnCombatant = combatTurnCombatant(activeCombat, "current");
  const nextTurnCombatant = combatTurnCombatant(activeCombat, "next");
  const { audioSoundboardOpen, setAudioSoundboardOpen, playback, controls: soundboardControls } = useSoundboard({
    deviceSeat,
    campaignId, snapshotRef, realtimeSelectionRef, requests, refresh, setStatus: setQuietStatus,
    seat: { store: visionStore, vision: snapshot.vision, sceneId: selectedScene?.id, userId: currentUserId },
    mapScene: canUpdateScenes && hasPermission("token.reveal") && !blankCanvasDemoOpen && !playerPreview.open ? selectedScene : undefined, mapAsset: selectedMapAsset,
    canManage: canUpdateScenes && (!blankCanvasDemoOpen || playingVault), followLive: workspaceMode === "live", sceneSwitch: sceneSwitchRef, sceneDraftDirty: sceneDraftDirtyRef
  });
  const {
    uiTheme, themeTitle, themeActionLabel, toggleTheme, dice3dEnabled, dice3dActionLabel, toggleDice3d,
    interfaceSounds, toggleInterfaceSounds, playInterfaceCue, saveProfilePreferences, profileUser, playPreferences, syncPreferences
  } = useProfilePreferences({
    signedInUser: snapshot.session?.user, localDemo: blankCanvasDemoOpen,
    snapshotRef, setSnapshot, realtimeSelectionRef, runAction: campaignAction.runAction, setStatus: blankCanvasDemoOpen ? setQuietStatus : setStatus,
    sounds: {
      muted: playback.muted, masterVolume: playback.masterVolume, files: playback.files, scene: selectedScene, userId: currentUserId, combat: activeCombat, combatant: currentTurnCombatant,
      tokens: snapshot.tokens, actors: snapshot.actors
    }
  });
  const pushDevice = usePushDevice(blankCanvasDemoOpen ? undefined : profileUser?.id, sessionTransportEpoch);
  const currentTurnTokenIds = useMemo(() => currentTurnCombatant?.tokenId ? [currentTurnCombatant.tokenId] : [], [currentTurnCombatant?.tokenId]);
  const nextTurnTokenIds = useMemo(() => nextTurnCombatant?.tokenId && nextTurnCombatant.id !== currentTurnCombatant?.id ? [nextTurnCombatant.tokenId] : [], [nextTurnCombatant?.tokenId, nextTurnCombatant?.id, currentTurnCombatant?.id]);
  const recentEndedCombats = snapshot.combats.filter((combat) => !combat.active).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)).slice(0, 3);
  const activeScene = accessibleScenes.find((scene) => scene.active) ?? accessibleScenes.find((scene) => scene.occupiedLevel);
  const comparedSceneAnnotations = useMemo<SceneAnnotation[]>(() => {
    const annotations = [...(selectedScene?.annotations ?? [])];
    if (activeScene && activeScene.id !== selectedScene?.id) annotations.push(...(activeScene.annotations ?? []));
    return annotations;
  }, [activeScene?.annotations, activeScene?.id, selectedScene?.annotations, selectedScene?.id]);
  const annotationExpiryNow = useAnnotationExpiryClock(comparedSceneAnnotations);
  const selectedCurrentAnnotations = useMemo(() => activeSceneAnnotations(selectedScene?.annotations, annotationExpiryNow), [annotationExpiryNow, selectedScene?.annotations]);
  const pendingTokenArtProposalTokenIds = useMemo(() => {
    const tokenIds = new Set<string>();
    for (const proposal of snapshot.proposals) {
      if (proposal.status !== "pending" && proposal.status !== "approved") continue;
      for (const change of proposal.changesJson) {
        if (change.entity !== "token" || change.action !== "update" || typeof change.id !== "string") continue;
        if (typeof change.data.imageAssetId === "string" && change.data.imageAssetId.trim()) tokenIds.add(change.id);
      }
    }
    return tokenIds;
  }, [snapshot.proposals]);
  const selectedSceneTokensNeedingArt = selectedSceneTokens.filter((token) => !token.imageAssetId && !pendingTokenArtProposalTokenIds.has(token.id));
  const canUpdateSelectedActor = hasPermission("actor.update") || (selectedActor?.ownerUserId === currentUserId && hasPermission("actor.updateOwned"));
  const actorRecords = useActorRecords({ snapshotRef, setSnapshot, realtimeSelectionRef, invalidateInFlightRefreshes, setStatus });
  const { applyActorToSnapshot, applyItemToSnapshot, applyCombatToSnapshot, reconcileStaleWriteConflict } = actorRecords;
  const {
    reviewDialog, controlledCreatureHandoff, setControlledCreatureHandoff, lastDndRulesUndo, setLastDndRulesUndo,
    rollSystemCheck, commitActorAction, runActorAction, undoLastDndRulesMutation, endConcentration, applyTypedDamageResult, prepareAndApplyDndTypedDamage
  } = useActorActions({
    campaignId, currentUserId, selectedActor: sheetActor, diceVisibility, snapshotRef, setSnapshot, realtimeSelectionRef,
    requests, records: actorRecords, notifications, refresh, selectInspectorTab, setStatus, canManageCombat: hasPermission("combat.manage")
  });
  const {
    advancementFields, xpProgress, advancementReady, setAdvancementModalOpen, setPendingAdvancement,
    resetAdvancementCatalog, previewSelectedActorAdvancement, advanceSelectedActor, cancelSelectedActorPendingAdvancement,
    restSelectedActor, previewSelectedActorRest, renderAdvancementModal
  } = useCharacterAdvancement({
    campaignId, deviceSeat, selectedActor: sheetActor, targetSceneId: selectedScene?.id ?? sceneId, blankCanvasDemoOpen, workspaceMode,
    inspectorVisible, tab, realtimeSelectionRef, requests, refresh, applyActorToSnapshot, setStatus
  });
  const {
    importedActor, createdMonster, setCharacterCreatorOpen, setCharacterImportOpen, openCharacterCreator, planLauncher, planButton,
    createCharacterFromTemplate, createSystemMonster, renderCharacterDialogs, openArt
  } = useCharacterCreation({
    campaignId, currentUserId, deviceSeat, activeSystemId, selectActor, snapshot, realtimeSelectionRef, requests, records: actorRecords, refresh, setStatus
  });
  const {
    compendiumEntries, compendiumSearch, setCompendiumSearch, compendiumStatus,
    importCompendiumEntry, purchaseCompendiumEntry, clearCompendiumEntries
  } = useActorCompendium({
    campaignId, selectedActor: sheetActor, blankCanvasDemoOpen, tab, realtimeSelectionRef,
    runWorkspaceBoundAction, refresh, reconcileStaleWriteConflict, setStatus
  });
  const {
    combatSetupOpen, closeCombatSetup, openCombatSetup, openEncounterCombatSetup, startCombat,
    advanceCombatTurn, endTurn, setMonsterPilot, updateCombatant, addCombatantToActiveCombat, removeCombatantFromActiveCombat,
    spendLegendaryAction, endCombat, confirmCombatAction, rejectCombatAction, defendCombatAction, awardPartyXp, awardPartyGold, recordCombatLoot
  } = useCombatSession({
    activeCombat, selectedScene, snapshotRef, setSnapshot, realtimeSelectionRef, requests, records: actorRecords,
    refresh, invalidateInFlightRefreshes, hasPermission, selectSingleToken,
    // The map carries the fight on a phone. Covering it with the tracker would hide both.
    showCombatTracker: () => { if (selectWorkspaceMode("live") && !compactMap) selectInspectorTab("combat"); },
    setLastDndRulesUndo, setStatus, reportError
  });
  // A fight on a phone gets the whole screen. The sheet is a tap away.
  const clearedFights = useRef(new Set<string>());
  const clearForFight = useEffectEvent(() => {
    // A refresh that was already on its way can drop a new fight for a moment. It has still begun only once.
    if (!activeCombat || clearedFights.current.has(activeCombat.id)) return;
    clearedFights.current.add(activeCombat.id);
    if (narrow) setInspectorOpen(false);
  });
  // Only as it begins. Turning the phone must not close what someone is working on.
  useEffect(() => clearForFight(), [activeCombat?.id]);
  const activeOrganization = snapshot.organizations.find((organization) => organization.id === activeOrganizationId);
  const {
    canManageActiveOrganization, canManageCampaignSettings, canManagePeople, canManageScenes, canManageArchives,
    canUsePrepWorkspace, canUseAiStudioWorkspace, canUseAiAgent
  } = workspaceAccess(hasPermission, activeOrganization?.role);
  const workspaceReady = snapshotReady && canOpenWorkspace(workspaceMode, { canUsePrepWorkspace, canUseAiStudioWorkspace });

  useEffect(() => {
    setSelectedOverlay(null);
    closeCombatSetup();
    setGridCalibrationOpen(false);
  }, [selectedScene?.id]);

  function blockUnsavedSceneDraft(action: string): boolean {
    if (!hasUnsavedSceneDraft) return false;
    setStatus(t("Save or discard scene changes before {0}", action));
    return true;
  }

  function selectInspectorTab(nextTab: InspectorTab) {
    setTab(nextTab);
    setInspectorOpen(true);
    if (tableFocusMode) exitTableFocusMode();
  }

  function toggleInspector() {
    if (tableFocusMode) {
      setInspectorOpen(true);
      exitTableFocusMode();
      return;
    }
    liveLayout.setFullPanel(false);
    setInspectorOpen((open) => !open);
  }

  function resetWorkspaceNavigation(mode: WorkspaceMode = "live", nextTab: InspectorTab = "actors") {
    setWorkspaceMode(mode);
    selectInspectorTab(nextTab);
    setManageCategory("campaign");
    setTableFocusMode(false);
    setCommandPaletteOpen(false);
  }

  function openFirstSessionSetupStep(step: FirstSessionSetupStep["id"]) {
    if (step === "invitation") { setManageCategory("people"); setWorkspaceMode("manage"); return; }
    if (step === "scene") { setManageCategory("scenes"); setWorkspaceMode("manage"); return; }
    if (step === "encounter") { resetWorkspaceNavigation("prep", "content"); setEncounterBuilderOpen(true); return; }
    if (step === "character" && hasPermission("actor.create")) void openCharacterCreator();
    resetWorkspaceNavigation(step === "play" ? "live" : "prep", "actors");
  }

  function revokeBlankCanvasAssetUrls() {
    for (const url of blankCanvasAssetUrlsRef.current) URL.revokeObjectURL(url);
    blankCanvasAssetUrlsRef.current.clear();
  }

  function openAiAgent() { if (canUseAiAgent) setAiAgentOpen(true); }

  function closeAiAgent() {
    setAiAgentOpen(false);
    window.requestAnimationFrame(() => aiAgentToggleRef.current?.focus());
  }

  function cancelAiAgentForWorkspaceChange() {
    aiAgentPendingAuthRequestRef.current = null;
    aiAgentLiveThreadIdRef.current = null;
    aiAgentPendingAssistantIdRef.current = null;
    const abortController = aiAgentAbortRef.current;
    aiAgentAbortRef.current = null;
    aiAgentBusyRef.current = false;
    abortController?.abort();
    setAiAgentBusy(false);
    setAutomaticTurn(undefined);
    setAiAgentCodexAuth(null);
    setAiAgentStatus(t("Agent ready"));
  }

  function cancelWorkspaceBoundRequestsForChange() {
    abortWorkspaceRequests();
    clearActorQueues();
    clearTokenQueues();
    sceneSwitchRef.current = undefined; setSceneSwitchTarget("");
    boardSync.reset();
    monsterPlacementAttempts.current.clear();
    boardHistory.clear();
    aiStudio.reset();
    setAiAgentReferenceAssetId(undefined);
    setAiAgentReferenceUploadStatus("");
    clearAdminState();
    tableAssets.reset();
  }

  function closeWorkspaceDialogs() { closeWorkspaceDialogState(() => setControlledCreatureHandoff(undefined), setCharacterCreatorOpen, setCharacterImportOpen, setUniversalVttImportOpen, setAdvancementModalOpen, setEncounterBuilderOpen, closeCombatSetup, setCommandPaletteOpen, setShortcutOverlayOpen, setAudioSoundboardOpen); }

  function clearLoreWorkspaceState() {
    loreRealtimeRefreshPendingRef.current = false;
    setWorlds([]);
    setWorldsLoadState("idle");
    setWorldsLoadError("");
    setSelectedWorldId("all");
  }

  function selectWorkspaceContext(nextCampaignId: string, nextSceneId = "", nextUserId = currentUserId, options: { preserveCampaignSetup?: boolean } = {}) {
    const current = realtimeSelectionRef.current;
    // Switching organizations can take us from one empty workspace to another.
    if (!nextCampaignId || current.campaignId !== nextCampaignId || current.userId !== nextUserId) {
      setLastDndRulesUndo(undefined); dismissActionableToasts();
      setPendingAdvancement(undefined);
      playerPreview.close();
      cancelInviteAcceptance();
      snapshotRequests.cancel();
      invalidatePendingSessionSwitch();
      cancelAiAgentForWorkspaceChange();
      cancelWorkspaceBoundRequestsForChange();
      closeWorkspaceDialogs();
      clearLoreWorkspaceState();
      clearAccountSecurityState();
      if (!options.preserveCampaignSetup) leaveCampaignSetup();
      clearInviteLink();
      if (!blankCanvasDemoOpen) {
        // A loading screen alone would still let effects query this campaign
        // with the prior table's actors, scenes, permissions and device keys.
        setLoadPhase("switching");
        setSnapshot(createEmptySnapshot());
      }
    }
    realtimeSelectionRef.current = { campaignId: nextCampaignId, sceneId: nextSceneId, userId: nextUserId };
    setCampaignId(nextCampaignId);
    setSceneId(nextSceneId);
    if (nextUserId !== currentUserId) setCurrentUserId(nextUserId);
  }

  async function refresh(nextCampaignId = campaignId, nextSceneId = sceneId, options: WorkspaceRefreshOptions = {}) {
    if (blankCanvasDemoOpen) {
      setLoadPhase("ready");
      if (options.syncStatus !== false) setStatus(blankCanvasDemoNotice);
      return snapshot;
    }
    // Use the newest refresh when reconnect, explicit refresh, and realtime reconciliation overlap.
    const requestUserId = getSessionUserId();
    if (!workspaceRequestIsCurrent(nextCampaignId, requestUserId)) return snapshotRef.current;
    const read = snapshotRequests.start();
    const stillHere = () => workspaceRequestIsCurrent(nextCampaignId, requestUserId) && getSessionUserId() === requestUserId;
    const targetScene = () => options.selectSceneOnLoad ? nextSceneId : realtimeSelectionRef.current.sceneId;
    const canContinue = (loaded?: Snapshot) => stillHere() && options.selectSceneOnLoad?.(loaded) !== false;
    let next: Snapshot;
    try {
      for (;;) {
        try {
          next = await loadSnapshot(nextCampaignId, nextSceneId, restoring ? scope => {
            if (read.current() && stillHere()) setOpeningScope(scope);
          } : undefined);
          if (read.current() && canContinue(next)) {
            next = await matchPlayerVision(next, targetScene(), async activeId => {
              if (!read.current() || !canContinue(next)) throw new DOMException("Superseded scene read", "AbortError");
              return loadSnapshot(nextCampaignId, activeId);
            });
            if (options.selectSceneOnLoad) await preloadWorkspaceScene(next, nextSceneId);
          }
        } catch (error) {
          if (!stillHere()) return snapshotRef.current;
          if (read.current()) {
            if (restoring) setOpeningScope(undefined);
            setLoadPhase(phase => phase === "switching" ? "retry" : phase);
            throw error;
          }
          if (await read.retryAfterWrite(canContinue)) continue;
          return snapshotRef.current;
        }
        const merged = read.mergeHistory(snapshotRef.current, next, realtimeSequenceRef.current);
        if (merged) {
          next = merged;
          break;
        }
        if (!await read.retryAfterWrite(canContinue)) return next;
      }
    } finally {
      read.finish();
    }
    if (!canContinue(next)) return next;
    visionRequestRef.current += 1;
    // A bounded read can skip corrections to older records before the socket delivers them.
    if (next.eventSequence > realtimeSequenceRef.current) chatCorrections.invalidate();
    realtimeSequenceRef.current = next.eventSequence;
    snapshotRef.current = next;
    setSnapshot(next);
    syncSessionTransportState();
    const campaign = next.campaigns.find((item) => item.id === nextCampaignId) ?? next.campaigns[0];
    const scene = workspaceScene(next, targetScene());
    const resolvedCampaignId = next.campaigns.some((item) => item.id === realtimeSelectionRef.current.campaignId) ? realtimeSelectionRef.current.campaignId : campaign?.id ?? "";
    const resolvedSceneId = scene?.id ?? "";
    if (resolvedCampaignId !== realtimeSelectionRef.current.campaignId) {
      cancelAiAgentForWorkspaceChange();
      cancelWorkspaceBoundRequestsForChange();
      closeWorkspaceDialogs();
      clearLoreWorkspaceState();
    }
    realtimeSelectionRef.current = { campaignId: resolvedCampaignId, sceneId: resolvedSceneId, userId: requestUserId };
    setCampaignId(resolvedCampaignId);
    setSceneId(resolvedSceneId);
    if (options.sceneWorldId) setSelectedWorldId(options.sceneWorldId);
    // Selection belongs to the user, not the snapshot: keep it as long as the
    // tokens still exist, auto-select only on the very first load.
    const playerEntering = !snapshotReady && next.members.some((member) => member.user.id === requestUserId && member.role === "player");
    const ownedCharacter = playerEntering ? next.tokens.find((item) => item.sceneId === resolvedSceneId && !item.hidden && (item.layer ?? "player") === "player" && next.actors.some((actor) => actor.id === item.actorId && actor.type === "character" && actor.ownerUserId === requestUserId)) : undefined;
    const firstLoadToken = !snapshotReady && scene ? ownedCharacter ?? next.tokens.find((item) => item.sceneId === scene.id) : undefined;
    reconcileBoardSelection(next.tokens, ownedCharacter, firstLoadToken);
    if (restoring) setOpeningScope(undefined);
    setLoadPhase("ready");
    if (options.syncStatus !== false) setStatus(t("Synced"));
    return next;
  }

  // Ordinary navigation is reversible. After a server mutation (such as
  // deletion or changing organizations) only retry reading the destination.
  function switchCampaign(next: string) {
    if (blankCanvasDemoOpen || next === campaignId) return;
    const name = snapshot.campaigns.find(campaign => campaign.id === next)?.name ?? "campaign";
    selectWorkspaceContext(next);
    void refresh(next, "").catch(async error => {
      if (!workspaceRequestIsCurrent(next, currentUserId)) return;
      selectWorkspaceContext(campaignId, sceneId);
      try {
        await refresh(campaignId, sceneId);
        if (workspaceRequestIsCurrent(campaignId, currentUserId)) {
          setStatus(t("Could not load {0}: {1}. Select the campaign again to retry.", name, errorMessage(error)));
        }
      } catch {
        if (workspaceRequestIsCurrent(campaignId, currentUserId)) setStatus(t("Could not reopen the previous campaign."));
      }
    });
  }

  // Apply the mutation response immediately. Realtime reconciles derived vision in the background.
  function applySceneToSnapshot(scene: SceneCreationReceipt) {
    if (scene.campaignId !== realtimeSelectionRef.current.campaignId) return;
    invalidateInFlightRefreshes();
    setSnapshot(current => applySceneResponse(current, scene));
  }

  function applyTokenScene(scene: Scene) {
    if (scene.campaignId !== realtimeSelectionRef.current.campaignId) return;
    setSnapshot(current => {
      const scenes = tokenSceneReceipt(current.scenes, scene);
      return scenes === current.scenes ? current : { ...current, scenes };
    });
  }

  function applyEncounterToSnapshot(encounter: Encounter) {
    if (encounter.campaignId !== realtimeSelectionRef.current.campaignId) return;
    invalidateInFlightRefreshes();
    setSnapshot((current) => ({
      ...current,
      encounters: current.encounters.some((item) => item.id === encounter.id)
        ? current.encounters.map((item) => (item.id === encounter.id ? encounter : item))
        : [...current.encounters, encounter]
    }));
  }

  function applyTableTools(update: TableToolsUpdate) {
    if (!workspaceRequestIsCurrent(update.campaignId, currentUserId)) return;
    invalidateInFlightRefreshes();
    setSnapshot((current) => withTableTools(current, update, currentUserId));
  }

  function removeEncounterFromSnapshot(encounter: Encounter) {
    if (encounter.campaignId !== realtimeSelectionRef.current.campaignId) return;
    invalidateInFlightRefreshes();
    setSnapshot((current) => ({
      ...current,
      encounters: current.encounters.filter((item) => item.id !== encounter.id)
    }));
  }

  function requireInteractiveSignIn(message: string) {
    invalidateCampaignSetupProgress();
    resetCampaignSetupDraft();
    invalidatePendingSessionSwitch();
    cancelWorkspaceBoundRequestsForChange();
    clearAccountSecurityState(); dismissActionableToasts(); setLastDndRulesUndo(undefined);
    clearSession();
    setSessionToken("");
    setAuthMode("login");
    setAuthRequired(true);
    setLoadPhase("opening");
    setStatus(t("Sign in required"));
    setAuthStatus(message);
  }

  const refreshLiveTable = async () => {
    const selection = realtimeSelectionRef.current;
    const next = await refresh(selection.campaignId, selection.sceneId, { syncStatus: false });
    if (loreRealtimeRefreshPendingRef.current) {
      loreRealtimeRefreshPendingRef.current = false;
      setLoreReloadVersion((version) => version + 1);
    }
    return next;
  };
  const reconcileLiveTable = async (scopes: RealtimeReconcileScope[]) => {
    if (scopes.includes("snapshot")) return refreshLiveTable();
    const selection = { ...realtimeSelectionRef.current };
    const visionSceneId = scopes.includes("vision") && snapshotRef.current.scenes.some((scene) => scene.id === selection.sceneId) ? selection.sceneId : undefined;
    const visionBase = snapshotRef.current.vision;
    const visionRequest = visionSceneId ? ++visionRequestRef.current : undefined;
    const filterTokens = hasPermission("token.read") && !(hasPermission("token.update") || hasPermission("scene.update"));
    const [vision, lore] = await loadRealtimeWorkspaceChanges(selection.campaignId, visionSceneId, scopes.includes("lore"), filterTokens);
    if (!workspaceRequestIsCurrent(selection.campaignId, selection.userId) || realtimeSelectionRef.current.sceneId !== selection.sceneId) return undefined;
    if (vision && visionRequest === visionRequestRef.current && visionBase === snapshotRef.current.vision && vision.sceneId === selection.sceneId && vision.userId === selection.userId) {
      if (vision.visibleTokens || !hasPermission("token.read")) setSnapshot((current) => applySceneVision(current, vision));
      else if (visionBase?.sceneId === vision.sceneId && visionBase.userId === vision.userId) visionStore.publish(visionBase, vision);
      else startTransition(() => setSnapshot((current) => sameSnapshotValue(current.vision, vision) ? current : { ...current, vision }));
    }
    if (lore) {
      const [nextWorlds, worldRecords, worldRelations] = lore;
      loreRealtimeRefreshPendingRef.current = false;
      setWorlds([...nextWorlds].sort((left, right) => left.name.localeCompare(right.name)));
      setWorldsLoadState("ready");
      setSnapshot((current) => ({ ...current, worldRecords, worldRelations }));
    }
    return undefined;
  };
  const applyAiAgentRealtimeEvent = (event: AiAgentRealtimeEvent) => {
    if (!aiAgentBusyRef.current || event.actorUserId !== currentUserId) return false;
    if (event.type !== "ai.message.delta" && event.type !== "ai.message.completed" && event.type !== "ai.reasoning.delta" && event.type !== "ai.reasoning.completed" && event.type !== "ai.activity.reported" && event.type !== "ai.tool.started" && event.type !== "ai.tool.completed") return false;
    const payload = event.payload;
    const threadId = typeof payload?.threadId === "string" && payload.threadId.trim() ? payload.threadId : event.targetId;
    if (!threadId) return false;
    const activeThreadId = aiAgentLiveThreadIdRef.current;
    if (activeThreadId && activeThreadId !== threadId) return false;
    if (!activeThreadId) {
      aiAgentLiveThreadIdRef.current = threadId;
      setAutomaticTurn((turn) => turn && { threadId });
    }
    const now = new Date().toISOString();
    setAiAgentMessages((messages) => {
      const pendingAssistantId = aiAgentPendingAssistantIdRef.current;
      const existing = messages.find((message) => message.id === threadId) ?? (pendingAssistantId ? messages.find((message) => message.id === pendingAssistantId) : undefined);
      const base: AiAgentMessage = existing ? { ...existing, id: threadId } : { id: threadId, role: "assistant", content: "", createdAt: now, reasoning: [], streaming: true };
      let next: AiAgentMessage = { ...base, streaming: event.type !== "ai.message.completed" };
      if (event.type === "ai.message.delta") {
        const delta = typeof payload?.delta === "string" ? payload.delta : "";
        const streamedContent = typeof payload?.content === "string" ? payload.content : `${base.content}${delta}`;
        next = { ...next, content: streamedContent };
      }
      if (event.type === "ai.message.completed" && typeof payload?.content === "string") {
        next = { ...next, content: payload.content, streaming: false };
      }
      if (event.type === "ai.reasoning.delta" && typeof payload?.delta === "string") {
        const summaryIndex = typeof payload.summaryIndex === "number" && Number.isFinite(payload.summaryIndex) ? payload.summaryIndex : 0;
        next = { ...next, reasoning: appendReasoningDelta(base.reasoning, summaryIndex, payload.delta), streaming: true };
      }
      if (event.type === "ai.reasoning.completed" && typeof payload?.content === "string") {
        next = { ...next, reasoning: completedReasoningTraces(base.reasoning, payload.content), streaming: true };
      }
      if (event.type === "ai.activity.reported" && typeof payload?.message === "string") {
        next = { ...next, activity: appendAiAgentActivity(base.activity, payload.message), streaming: true };
      }
      const progress = aiAgentToolProgressText(event);
      if (progress) next = { ...next, progress, activity: appendAiAgentActivity(next.activity ?? base.activity, progress), streaming: true };
      const mergedMessages = pendingAssistantId && pendingAssistantId !== threadId ? messages.filter((message) => message.id !== pendingAssistantId) : messages;
      aiAgentPendingAssistantIdRef.current = null;
      return upsertAiAgentMessage(mergedMessages, next);
    });
    return true;
  };
  const applyRealtimeEvent = (data: unknown): RealtimeApplyResult => {
    let event: AiAgentRealtimeEvent;
    try {
      event = typeof data === "string" ? JSON.parse(data) : (data as typeof event);
    } catch {
      return "ignored";
    }
    if (!event || typeof event.type !== "string" || event.campaignId !== campaignId) return "ignored";
    // Live edits and deletions can retire a search result without a full read.
    if (tab === "search" && (event.type.endsWith(".deleted") || event.type === "chat.message.updated" ||
      event.type === "journal.updated" || event.payload?.refreshRequired === true)) {
      setSearchChanges(count => count + 1);
    }
    if (event.type === "detection.updated") {
      window.dispatchEvent(new CustomEvent("otte:detection", { detail: campaignId }));
      if (deviceSeat && ["owner", "gm", "assistant_gm"].includes(deviceSeat.role) && typeof event.payload?.playerCheck === "string") {
        setStatus(event.payload.playerCheck + " made a private check. Select their token to review Hide & Search.");
      }
      return event.payload?.refreshSheet === true ? "snapshot" : "applied";
    }
    if (event.type === "scene.doors.changed") return "vision";
    const payload = event.payload;
    if (event.type === "character.plan.updated" && deviceSeat) {
      if (payload?.notice === "plan") setStatus(t("A player sent a plan. Search for Review character plans."));
      if (payload?.notice === "feedback") setStatus(t("Your GM requested changes. Open Plan a character to read the note."));
    }
    if (invalidatesEarlierHistory(event.type, payload?.refreshRequired === true)) chatCorrections.invalidate();
    if (payload?.refreshRequired === true) {
      invalidateInFlightRefreshes();
      return "snapshot";
    }
    const transferNotice = characterTransferNotice(event, currentUserId);
    if (transferNotice) {
      setCharacterTransferRevision((revision) => revision + 1);
      setStatus(transferNotice);
      // Resolution can change ownership, private sheets and other shared records.
      return "snapshot";
    }
    if (event.type.startsWith("handout.")) {
      const update = handoutEventUpdate(handouts, event.type, payload);
      if (!update) return "snapshot";
      setHandouts(update);
      return "applied";
    }
    if (event.type.startsWith("world.")) loreRealtimeRefreshPendingRef.current = true;
    const records = cascadeRefresh(event.type);
    if (records) return records;
    if (event.type === "tableTools.updated" && isTableToolsUpdate(payload)) {
      applyTableTools(payload);
      return "applied";
    }
    if (event.type.startsWith("cardDeck.")) {
      const update = cardDeckEventUpdate(event, currentUserId);
      if (!update) return "snapshot";
      invalidateInFlightRefreshes();
      setSnapshot(update);
      return "applied";
    }
    if (event.type === "partyRoll.updated" && payload && typeof payload.id === "string" && Array.isArray(payload.recipients)) {
      invalidateInFlightRefreshes();
      setSnapshot((current) => ({ ...current, partyRollRequests: upsertNewestRealtimeRecord(current.partyRollRequests ?? [], payload as unknown as PartyRollRequest) }));
      return "applied";
    }
    if (applyAiAgentRealtimeEvent(event)) return "applied";
    if ((event.type === "actor.created" || event.type === "actor.updated") && payload && payload.redacted !== true && typeof payload.id === "string" && payload.data && typeof payload.data === "object") {
      applyActorToSnapshot(payload as unknown as Actor);
      return "vision";
    }
    if ((event.type === "token.created" || event.type === "token.updated" || event.type === "token.moved") && payload && payload.redacted !== true && typeof payload.id === "string" && typeof payload.sceneId === "string") {
      applyTokensToSnapshot([payload as unknown as Token]);
      // Placing a piece can grant the player access to previously private art.
      if (typeof payload.imageAssetId === "string" && !snapshotRef.current.assets.some((asset) => asset.id === payload.imageAssetId)) return "snapshot";
      return "vision";
    }
    if (event.type === "token.moved.batch") { const batch = recordValue(payload), tokenIds = new Set<string>(); if (batch.redacted === true || typeof batch.sceneId !== "string" || typeof batch.movedAt !== "string" || !Array.isArray(batch.tokens) || batch.tokens.length === 0 || !batch.tokens.every((candidate) => { const token = recordValue(candidate); if (typeof token.id !== "string" || token.sceneId !== batch.sceneId || tokenIds.has(token.id)) return false; tokenIds.add(token.id); return true; })) return "snapshot"; applyTokensToSnapshot(batch.tokens as unknown as Token[]); return "vision"; }
    if (event.type === "token.deleted") {
      const tokenId = typeof payload?.id === "string" ? (payload.id as string) : event.targetId;
      if (!tokenId) return "snapshot";
      invalidateInFlightRefreshes();
      setSnapshot((current) => ({ ...current, tokens: current.tokens.filter((token) => token.id !== tokenId) }));
      // Token deletion can also detach encounter/combat references, so retain a
      // full reconciliation for this uncommon destructive operation.
      return "snapshot";
    }
    if ((event.type === "scene.activated" || event.type === "scene.updated") && payload && typeof payload.id === "string" && payload.campaignId === campaignId) {
      const scene = payload as unknown as Scene;
      if (needsPlayerSceneSnapshot(snapshotRef.current.scenes, scene, canUpdateScenes)) {
        invalidateInFlightRefreshes();
        return "snapshot";
      }
      applySceneToSnapshot(scene);
      if (event.type === "scene.activated") return "snapshot";
      return payload.id === realtimeSelectionRef.current.sceneId ? "vision" : "applied";
    }
    const change = historyChange(event, campaignId);
    if (change) {
      chatCorrections.publish(change);
      setSnapshot(current => applyHistoryChange(current, change));
      // Linked deletes can revoke private roll access. Heroic Inspiration
      // also revises a previous roll that is absent from the event.
      if ((change.kind === "delete" && change.rollId) || (change.kind === "roll" && change.roll.heroicInspiration)) {
        invalidateInFlightRefreshes();
        return "snapshot";
      }
      snapshotRequests.recordHistory(change, recordValue(event).sequence);
      return "applied";
    }
    if (event.type === "item.created" || event.type === "item.updated") {
      if (!payload || typeof payload.id !== "string" || payload.campaignId !== campaignId) return "snapshot";
      applyItemToSnapshot(payload as unknown as Item);
      return "applied";
    }
    if (event.type === "item.deleted") {
      const itemId = typeof payload?.id === "string" ? payload.id : event.targetId;
      if (!itemId) return "snapshot";
      invalidateInFlightRefreshes();
      setSnapshot((current) => ({ ...current, items: removeRealtimeRecord(current.items, itemId) }));
      return "applied";
    }
    if (event.type.startsWith("combat.") && payload && typeof payload.id === "string" && payload.campaignId === campaignId) {
      applyCombatToSnapshot(payload as unknown as Combat);
      return "applied";
    }
    if ((event.type === "encounter.created" || event.type === "encounter.updated") && payload && typeof payload.id === "string" && payload.campaignId === campaignId) {
      applyEncounterToSnapshot(payload as unknown as Encounter);
      return "applied";
    }
    if (event.type === "journal.created" || event.type === "journal.updated") {
      if (!payload || typeof payload.id !== "string" || payload.campaignId !== campaignId) return "snapshot";
      invalidateInFlightRefreshes();
      setSnapshot((current) => ({ ...current, journals: upsertRealtimeRecord(current.journals, payload as unknown as JournalEntry) }));
      return "applied";
    }
    if (event.type === "journal.deleted") {
      const journalId = typeof payload?.id === "string" ? payload.id : event.targetId;
      if (!journalId) return "snapshot";
      invalidateInFlightRefreshes();
      setSnapshot((current) => ({ ...current, journals: removeRealtimeRecord(current.journals, journalId) }));
      return "applied";
    }
    return "snapshot";
  };

  const { inviteToken, showSetupInvite, clearInviteLink, renderCampaignPeople, pendingInviteCount } = useCampaignPeople({
    seat: deviceSeat,
    campaignId, currentUserId, canManageActiveOrganization, manageCategory, workspaceMode,
    snapshot, snapshotRef, setSnapshot, realtimeSelectionRef, requests, refresh, setStatus,
    reportError: (error) => reportError(error)
  });

  const {
    isCreatingCampaignSetup, campaignSetupRecoveryPending,
    blockCampaignSetupNavigation, invalidateCampaignSetupProgress, resetCampaignSetupDraft,
    leaveCampaignSetup, renderCampaignSetup
  } = useCampaignSetup({
    entryRequest: !entry.authRequired && !blankCanvasDemoOpen ? launch.setup : undefined, canManageCampaignSettings,
    campaignId, currentUserId, activeOrganizationId, snapshotReady, snapshot,
    setStatus, refresh, invalidateInFlightRefreshes, selectWorkspaceContext, resetWorkspaceNavigation,
    setManageCategory, setWorkspaceMode, showSetupInvite,
    workspaceButton: (mode) => workspaceModeButtonRefs.current[mode],
    selectStarterScene: (sceneId) => {
      realtimeSelectionRef.current = { ...realtimeSelectionRef.current, sceneId };
      setSceneId(sceneId);
    }
  });

  useEffect(() => {
    if (!snapshotReady || blankCanvasDemoOpen) return;
    persistStoredId("otte:selectedCampaignId", campaignId);
    persistStoredId("otte:selectedSceneId", sceneId);
  }, [blankCanvasDemoOpen, campaignId, sceneId, snapshotReady]);

  const { renderArchivesPanel, renderFirstArchiveImport, archiveReportReady } = useCampaignArchives({
    snapshotRef, snapshotReady, campaignId, selectedCampaign, canManageArchives,
    worlds, blankCanvasDemoOpen, setStatus, realtimeSelectionRef, refresh, selectWorkspaceContext,
    openFirstMap: () => resetWorkspaceNavigation("live")
  });

  useEffect(() => {
    if (!snapshotReady || blankCanvasDemoOpen || !campaignId) {
      setWorlds([]);
      setWorldsLoadState("idle");
      setWorldsLoadError("");
      setSelectedWorldId("all");
      return;
    }
    const loreRequest = { campaignId, userId: currentUserId };
    const controller = new AbortController();
    const loreRequestIsCurrent = () =>
      !controller.signal.aborted && workspaceRequestIsCurrent(loreRequest.campaignId, loreRequest.userId);
    setWorldsLoadState("loading");
    setWorldsLoadError("");
    void settleWorkspaceLoreLoad(
      apiGet<WorldAtlasWorld[]>(`/api/v1/campaigns/${loreRequest.campaignId}/worlds`, { signal: controller.signal }),
      loreRequestIsCurrent,
      (nextWorlds) => {
        setWorlds([...nextWorlds].sort((left, right) => left.name.localeCompare(right.name)));
        setWorldsLoadState("ready");
      },
      (error) => {
        setWorldsLoadError(`Worlds could not be loaded: ${errorMessage(error)}`);
        setWorldsLoadState("error");
      }
    );
    return () => controller.abort();
  }, [blankCanvasDemoOpen, campaignId, currentUserId, loreReloadVersion, snapshotReady]);

  useEffect(() => {
    if (blankCanvasDemoOpen) return;
    const nextKey = aiAgentHistoryStorageKey(campaignId, currentUserId);
    setAiAgentHistoryKey(nextKey);
    setAiAgentMessages(initialAiAgentMessages(nextKey));
    setAiAgentApprovalModeState(initialAiAgentApprovalMode(campaignId, currentUserId));
    setAiAgentHiddenProposalIds(new Set());
  }, [blankCanvasDemoOpen, campaignId, currentUserId]);

  useEffect(() => {
    if (blankCanvasDemoOpen) return;
    persistAiAgentMessages(aiAgentHistoryKey, aiAgentMessages);
  }, [blankCanvasDemoOpen, aiAgentHistoryKey, aiAgentMessages]);

  useEffect(() => () => {
    aiAgentAbortRef.current?.abort();
    revokeBlankCanvasAssetUrls();
    snapshotRequests.cancel();
    abortWorkspaceRequests();
  }, []);

  const {
    authRequired, setAuthRequired, setAuthMode, setAuthStatus, setBootstrapRequired, publicRegistration,
    ssoEnabled, startSso, cancelInviteAcceptance, screen: sessionEntry, renderJoinDrawer
  } = entry;

  // A single transition for sign-in, invitation, recovery and returning players.
  // Live scene and identity changes go through the normal workspace selectors.
  useLayoutEffect(() => {
    if (launch.kind === "blank" || launch.kind === "vault") {
      startBlankCanvasDemo();
      return;
    }
    const nextCampaign = launch.campaignId ?? campaignId;
    const nextScene = launch.sceneId ?? sceneId;
    const userId = getSessionUserId();
    if (launch.kind !== "restore") {
      setLoadPhase("opening");
      if (launch.kind === "bootstrap") resetWorkspaceNavigation("prep", "content");
      else resetWorkspaceNavigation();
      if (launch.kind === "demo") {
        restoreSeededSelection();
      }
    }
    selectWorkspaceContext(nextCampaign, nextScene, userId);
    let cancelled = false;
    void refresh(nextCampaign, nextScene).catch((error) => {
      if (cancelled || !workspaceRequestIsCurrent(nextCampaign, userId)) return;
      if (isSessionAuthError(error)) {
        requireInteractiveSignIn(publicRegistration ? "Session expired - sign in again to continue." : "Session expired - use an invite link or sign in to continue.");
        return;
      }
      const message = errorMessage(error);
      if (launch.kind === "restore") setStatus(apiOfflineStatus(message));
      else setStatus(t("Campaign load failed: {0}", message));
    });
    return () => { cancelled = true; };
  }, [launch]);

  const { realtimeUiState, tableSignals, callLink } = useLiveConnection({
    connectionKey: realtimeConnectionKey, snapshotReady, apiBase, campaignId, userId: currentUserId, sessionToken,
    selection: realtimeSelectionRef, sequence: realtimeSequenceRef, presentation: playerPresentation,
    setSnapshot, setStatus, reconcile: reconcileLiveTable,
    refresh: () => {
      chatCorrections.invalidate();
      return refreshLiveTable();
    },
    handleBoardCaptureEvent: handleBoardCaptureRealtimeEvent, applyRealtimeEvent
  });
  const sessionPulseStatus = realtimeUiLabel(realtimeUiState);
  useMomentSounds(tableSignals, selectedScene, playInterfaceCue);

  const { adminPanel, adminSynced, registryRevision, clearAdminState, clearAdminSnapshot } = useWorkspaceAdmin({
    snapshot, snapshotRef, setSnapshot, requests, realtimeSelectionRef, refresh, invalidateInFlightRefreshes,
    campaignId, currentUserId, manageCategory, workspaceMode, blankCanvasDemoOpen
  });
  const { installPlugin, syncPluginRegistries, installSystem, runPluginCommand } = campaignPluginActions({
    registryRevision, requests, realtimeSelectionRef, refresh, setStatus
  });

  useEffect(() => {
    if (workspaceMode === "live" && !isInspectorTabAllowed("live", tab)) setTab("actors");
    if (workspaceMode === "prep" && !isInspectorTabAllowed("prep", tab)) setTab("content");
    if (workspaceMode === "manage" && !isInspectorTabAllowed("manage", tab)) setTab("actors");
  }, [tab, workspaceMode]);

  useEffect(() => {
    if (!workspaceReady || workspaceMode !== "prep" || canonicalPrepSceneId === sceneId || sceneSwitchRef.current) return;
    // Keep prep selection scoped even when a scene list is being reconciled.
    if (accessibleScenes.some((scene) => scene.campaignId !== campaignId)) return;
    const request = { campaignId, userId: currentUserId };
    realtimeSelectionRef.current = { ...realtimeSelectionRef.current, sceneId: canonicalPrepSceneId };
    setSceneId(canonicalPrepSceneId);
    void refresh(request.campaignId, canonicalPrepSceneId, { syncStatus: false }).catch((syncError) => {
      if (workspaceRequestIsCurrent(request.campaignId, request.userId)) {
        setStatus(t("Scene selection changed; refresh failed: {0}", errorMessage(syncError)));
      }
    });
  }, [campaignId, canonicalPrepSceneId, currentUserId, sceneId, sceneSwitchTarget, workspaceReady, workspaceMode]);

  useEffect(() => {
    if (workspaceMode !== "live" && workspaceMode !== "prep") setTableFocusMode(false);
  }, [workspaceMode]);

  useEffect(() => {
    setTableFocusMode(false);
    setInspectorOpen(launch.kind !== "vault" || !shortPhone);
    setPrepScenePreview(false);
    setSceneManagementOpen(false);
  }, [campaignId, currentUserId]);

  useEffect(() => {
    // A pending campaign has no permissions yet. Only dismiss open tools once the seat is known.
    if (!snapshotReady) return;
    if (!workspaceReady) setWorkspaceMode("live");
    if (!canUseAiAgent && aiAgentOpen) setAiAgentOpen(false);
  }, [aiAgentOpen, canUseAiAgent, snapshotReady, workspaceReady]);

  useEffect(() => {
    if (!aiAgentOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      closeAiAgent();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [aiAgentOpen]);

  useEffect(() => {
    if (workspaceMode !== "manage") return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || activeShortcutModal()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (blockCampaignSetupNavigation("leaving campaign setup")) return;
      if (blockUnsavedSceneDraft("leaving Scene Manager")) return;
      setWorkspaceMode("live");
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [manageCategory, sceneEditDirty, workspaceMode]);

  useEffect(() => {
    if (!hasUnsavedSceneDraft && !isCreatingCampaignSetup && !campaignSetupRecoveryPending) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [campaignSetupRecoveryPending, hasUnsavedSceneDraft, isCreatingCampaignSetup]);

  // Let the command palette restore its opener first. A later animation
  // frame could take focus away from the next token the player selects.
  useEffect(() => {
    if (tableFocusMode) tableFocusToggleRef.current?.focus({ preventScroll: true });
  }, [tableFocusMode]);
  const restorePanelFocus = useFocusAfterRender();

  function enterTableFocusMode() {
    tableFocusRestoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setTableFocusMode(true);
  }

  function exitTableFocusMode() {
    const restoreTarget = tableFocusRestoreRef.current;
    tableFocusRestoreRef.current = null;
    setTableFocusMode(false);
    if (commandPaletteOpen) return; // The destination owns focus.
    restorePanelFocus(() => restoreTarget?.isConnected && restoreTarget.offsetParent !== null
      ? restoreTarget : tableFocusToggleRef.current);
  }

  function toggleTableFocusMode() {
    if (tableFocusMode) exitTableFocusMode();
    else enterTableFocusMode();
  }

  const inspectorWidth = useInspectorWidth();
  const railLayout = useRailLayout();
  const dungeon = useDungeonBuilder(`dungeon:${campaignId}:${currentUserId}:${getSessionTransportEpoch()}`,
    selectedCampaign && !playerPreview.open && hasPermission("scene.create") ? {
      campaign: selectedCampaign, disabled: sceneEditDirty, local: blankCanvasDemoOpen,
      canWriteKey: roomKeyPermissions.every(hasPermission),
      onCreated(result, localKey) {
        if (result.scene.campaignId !== realtimeSelectionRef.current.campaignId) return;
        if (blankCanvasDemoOpen) {
          blankCanvasAssetUrlsRef.current.add(result.asset.url);
          if (localKey) setSnapshot((current) => ({ ...current, journals: [...current.journals, localKey] }));
        }
        setSceneManagementOpen(false);
        finishMapImport(result);
        setStatus(`${result.scene.name} ready in Prep${result.scene.mapPins?.length ? " · Private room key saved" : ""}`);
        if (!blankCanvasDemoOpen) void refresh(campaignId, result.scene.id, { syncStatus: false }).catch(reportError);
      },
    } : undefined);
  const lampTools = useTokenLamp({
    scene: selectedScene, userId: currentUserId, tokens: selectedSceneTokens, actors: snapshot.actors, requests, refresh,
    hasPermission, currentSceneId: () => realtimeSelectionRef.current.sceneId, setQuietStatus,
    disabled: playerPreview.open || blankCanvasDemoOpen,
  });
  function applyMapEdit(scene: Scene) {
    if (!blankCanvasDemoOpen && !currentMapResult({ mapSeat: deviceSeat, snapshot, snapshotRef, currentUserId, realtimeSelectionRef }, scene, "scene.update")) {
      throw new Error("The map changed while saving. Check the latest scene.");
    }
    applySceneToSnapshot(scene);
  }
  const geometry = useSceneGeometry({
    seat: deviceSeat,
    canManageDoors: hasPermission("token.reveal") && !blankCanvasDemoOpen,
    scene: selectedScene, asset: selectedMapAsset, tokens: snapshot.tokens, userId: currentUserId, live: workspaceMode === "live",
    canEdit: hasPermission("scene.update") && !playerPreview.open, disabled: sceneEditDirty, local: blankCanvasDemoOpen,
    selected: selectedOverlay, clearSelection: () => setSelectedOverlay(null), applySceneToSnapshot: applyMapEdit, runWorkspaceBoundAction, setStatus
  });
  const {
    objects: sceneObjects, fogBrushMode, setFogBrushMode, annotationTool, setAnnotationTool, setAnnotationPanelOpen, drawing, canSketch, openTerrain,
    visibleAnnotationLayers, templateShape, templateBrush, setAnnotationLayerVisible, toggleAnnotationTool, createSceneAnnotation,
    deleteLatestAnnotation, deleteSceneAnnotation, moveSceneAnnotation, toggleFogBrush, paintFogStroke,
    revealFog, hideFog, revealFogPolygon, undoFog, undoSceneEdit, showFogHistory, openMapMemory, sampleVisionPoint,
    openFogPresets, renderFogPanel, renderAnnotationPanel
  } = useSceneTools({
    mapSeat: deviceSeat,
    selectedScene, selectedToken, selectedCurrentAnnotations, campaignId, sceneId, currentUserId,
    localGeometry: geometry.localGeometry,
    disableMapMemory: playerPreview.open || blankCanvasDemoOpen,
    reviewer,
    sketchTable: workspaceMode === "live" && !playerPreview.open && !blankCanvasDemoOpen && (selectedScene?.active || selectedScene?.occupiedLevel)
      && hasPermission("scene.read") && hasPermission("chat.write") && hasPermission("chat.read") ? tableSignals : undefined,
    snapshotRef, snapshot, realtimeSelectionRef, requests, refresh, hasPermission, applySceneToSnapshot,
    setQuietStatus, setStatus, reportError,
    closeCalibration() { setGridCalibrationOpen(false); }
  });
  const {
    currentSceneForMutation, patchSceneChildMutation, deleteSceneWall, deleteSceneLight, toggleScenePortal, setSceneLightAnimation
  } = sceneObjects;
  const {
    applyTokensToSnapshot, latestAuthoritativeToken, clearTokenQueues, forgetToken,
    updateSelectedTokenVision, updateSelectedToken, cycleTokenLayer, setTokenTarget, setTokenTargets
  } = useTokenMutations({
    selectedToken, targetSceneId: selectedScene?.id ?? sceneId, currentUserId, blankCanvasDemoOpen,
    snapshotRef, setSnapshot, realtimeSelectionRef, requests, refresh, invalidateInFlightRefreshes,
    setStatus, setQuietStatus, setActiveTokenLayer, selectSingleToken
  });
  const boardSync = useBoardSync({
    campaignId, currentUserId, blankCanvasDemoOpen, snapshotRef, setSnapshot, realtimeSelectionRef,
    requests, refresh, latestAuthoritativeToken, applyTokensToSnapshot, applySceneToSnapshot: applyTokenScene, reportError
  });
  const { persistSceneCanvasTokenResize } = boardSync;
  const boardHistory = useBoardHistory({
    sync: boardSync, snapshotRef, setSnapshot, status, setStatus, setQuietStatus, selectCanvasTokens,
    clearTokenSelection, invalidateInFlightRefreshes,
    changePlacement: (action, direction): Promise<boolean> => monsterPlacement.change(action, direction)
  });
  const { pushBoardHistoryAction, persistSceneCanvasTokenMove, recordTokenResizeAction } = boardHistory;

  async function deleteSelectedToken() {
    if (selectedToken) await boardHistory.deleteTokens([selectedToken], "Token deleted");
  }

  const handleBoardKeyboard = useEffectEvent((event: KeyboardEvent) => {
    const modal = activeShortcutModal();
    if (actionPick && !modal) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        actionPick.finish();
      }
      return;
    }
    const action = tableShortcut(event, {
      previewOpen: playerPreview.open, modal, workspaceMode, commandPaletteOpen,
      canReadScene: hasPermission("scene.read"), canUpdateScene: hasPermission("scene.update"), canSketch
    });
    if (action === "escape") {
      if (shortcutOverlayOpen) setShortcutOverlayOpen(false);
      else if (tableFocusMode) exitTableFocusMode();
      else if ((workspaceMode === "live" || workspaceMode === "prep") && (annotationTool || fogBrushMode)) selectCanvasTool();
      return;
    }
    if (action) {
      event.preventDefault();
      if (action === "palette") setCommandPaletteOpen((open) => !open);
      else if (action === "help") setShortcutOverlayOpen((open) => !open);
      else if (action === "sidebar") railLayout.toggle();
      else if (action === "inspector") toggleInspector();
      else {
        if (workspaceMode === "prep" || shortPhone) showScene();
        if (action === "focus") toggleTableFocusMode();
        else if (action === "select") selectCanvasTool();
        else toggleAnnotationTool(action);
      }
      return;
    }

    const canCreate = hasPermission("token.create");
    dispatchBoardShortcut(event, {
      previewOpen: playerPreview.open, modalOpen: Boolean(modal), selectedCount: selectedTokens.length,
      canDelete: canDeleteSelectedBoardTokens, canCopy: selectedTokens.length > 0,
      ...boardHistory.shortcuts(canCreate)
    }, {
      "delete-selected": () => boardHistory.deleteTokens(selectedTokens),
      undo: boardHistory.undo,
      redo: boardHistory.redo,
      copy: () => boardHistory.copy(selectedTokens),
      paste: () => boardHistory.paste(selectedScene, canCreate),
      deleteOverlay: selectedOverlay ? async () => {
        if (selectedOverlay.type === "wall") await deleteSceneWall(selectedOverlay.id);
        else if (selectedOverlay.type === "light") await deleteSceneLight(selectedOverlay.id);
        else {
          const annotation = selectedCurrentAnnotations.find((item) => item.id === selectedOverlay.id);
          if (annotation) await deleteSceneAnnotation(annotation);
        }
        setSelectedOverlay(null);
      } : undefined
    }).catch(reportError);
  });
  useEffect(() => {
    window.addEventListener("keydown", handleBoardKeyboard);
    return () => window.removeEventListener("keydown", handleBoardKeyboard);
  }, []);

  const {
    clearActorQueues, adjustActorHp, updateActorHp, updateActorData, awardActorXp,
    toggleActorCondition, adjustCombatVitals, deleteActor
  } = useActorSheet({
    localDemo: blankCanvasDemoOpen,
    snapshotRef, realtimeSelectionRef, requests, records: actorRecords, refresh, selectedActor,
    nextLevelXp: xpProgress?.nextLevelXp, setLastDndRulesUndo, setStatus, reportError,
    onDeleted: (nextActorId) => selectSingleToken("", nextActorId)
  });
  const inventory = useInventoryActions({
    snapshot, snapshotRef, selectedActor, canUpdateSelectedActor, hasPermission,
    runWorkspaceBoundAction, records: actorRecords, setStatus, reportError
  });

  const { updateItemData, changeActorAttunement, assignItemToActor } = inventory;
  const refreshTable = (syncStatus = false) => refresh(campaignId, realtimeSelectionRef.current.sceneId, { syncStatus });
  const outbox = useTableOutbox({
    campaignId, seat: deviceSeat, userId: currentUserId, epoch: sessionTransportEpoch, setStatus,
    ready: snapshotReady && !blankCanvasDemoOpen && currentMember?.campaignId === campaignId && snapshot.session?.user.id === currentUserId,
    connected: realtimeUiState === "connected",
    isCurrent: () => workspaceRequestIsCurrent(campaignId, currentUserId),
    refresh: refreshTable,
  });
  const { activeDiceCasts, concealedRollIds, setRollStatusAfterDiceReveal } = useDiceReveal({
    identity: JSON.stringify([campaignId, currentUserId, sessionTransportEpoch]),
    rolls: snapshot.rolls, ready: snapshotReady, enabled: dice3dEnabled,
    reducedMotion: playPreferences.reducedMotion,
    canReadGmRolls: hasPermission("chat.moderate") || hasPermission("journal.readSecret") || hasPermission("ai.readGmMemory"),
    isCurrent: () => workspaceRequestIsCurrent(campaignId, currentUserId),
    playCue: (highlight) => playInterfaceCue(highlight === "crit" ? "critical" : highlight ?? "dice"), setStatus, setQuietStatus,
  });
  const reviewCombat = () => { selectInspectorTab("combat"); palette.request("combat-review"); };
  useTableCues({
    seat: snapshotReady && workspaceMode === "live" && !playerPreview.open ? campaignId + ":" + currentUserId : "", viewerId: currentUserId,
    seesAll: hasPermission("token.reveal"), seesVitals: hasPermission("combat.manage"),
    scene: selectedScene, tokens: selectedSceneTokens, actors: snapshot.actors, items: snapshot.items, combat: activeCombat,
    rolls: snapshot.rolls, tumbling: concealedRollIds, handouts,
    doors: snapshot.vision?.sceneId === selectedScene?.id ? snapshot.vision?.doorOffers : undefined,
  }, tableSignals, playInterfaceCue);
  const rollDamage = useRollDamage({
    enabled: snapshotReady && !blankCanvasDemoOpen && !playerPreview.open,
    campaignId, currentUserId, sceneId: selectedScene?.id, sessionTransportEpoch, snapshot,
    tokens: selectedSceneTokens, concealedRollIds, onApplied: applyTypedDamageResult, onEndConcentration: endConcentration
  });
  const macroDesk = useDiceMacros({
    enabled: liveTable,
    campaignId, userId: currentUserId, snapshot, selectedActorId: selectedActor?.id, diceFormula, diceVisibility,
    outbox, workspaceRequestIsCurrent, beginAppendMutation, completeAppendMutation, runWorkspaceBoundAction,
    setStatus, setRollStatusAfterDiceReveal,
    refresh: refreshTable,
  });
  const { rail: chatActions, rollDice, resetComposer, exportChatHistory, beginChatDraft } = useTableChat({
    campaignId, currentUserId, messages: snapshot.chat, actors: snapshot.actors, members: snapshot.members, tableSources: snapshot, deviceSeat, diceFormula, diceVisibility, requests,
    snapshotRef, setSnapshot, outbox, macroDesk, refreshTable, invalidateInFlightRefreshes,
    demo: blankCanvasDemoOpen ? { sceneId: selectedScene?.id, nextId: nextBlankCanvasDemoId } : undefined,
    setStatus, setRollStatusAfterDiceReveal
  });
  const { savedDiceFormulas, onTableMutation: mutateRollableTable } = chatActions;

  useEffect(() => {
    if (!snapshotReady) return;
    if (!seenChatMessageIdsRef.current) {
      seenChatMessageIdsRef.current = new Set(snapshot.chat.map((message) => message.id));
      return;
    }
    const seen = seenChatMessageIdsRef.current;
    const fresh = snapshot.chat.filter((message) => !seen.has(message.id));
    for (const message of fresh) seen.add(message.id);
    if (fresh.length === 0 || chatPanelVisible) return;
    const preferences = playPreferences;
    if (preferences.chatNotifications === "none") return;
    const displayName = snapshot.session?.user.displayName.toLowerCase() ?? "";
    const firstName = displayName.split(/\s+/)[0] ?? "";
    const alertable = fresh.filter((message) => {
      if (message.userId === currentUserId) return false;
      if (preferences.chatNotifications === "all") return true;
      if (message.visibility === "whisper" && message.recipientUserIds.includes(currentUserId)) return true;
      const body = message.body.toLowerCase();
      return Boolean(displayName && body.includes(`@${displayName}`)) || Boolean(firstName && body.includes(`@${firstName}`));
    });
    if (alertable.length === 0) return;
    setChatUnreadCount((count) => count + alertable.length);
    const latest = alertable[alertable.length - 1]!;
    const author = snapshot.members.find((member) => member.user.id === latest.userId)?.user.displayName ?? "A campaign member";
    pushToast(`${author}: ${latest.body.slice(0, 96)}`, "info", 6000);
  }, [chatPanelVisible, currentUserId, snapshot.chat, snapshot.members, snapshot.session?.user, snapshotReady, playPreferences.chatNotifications]);

  useEffect(() => {
    if (chatPanelVisible) setChatUnreadCount(0);
  }, [chatPanelVisible]);

  useEffect(() => {
    seenChatMessageIdsRef.current = null;
    setChatUnreadCount(0);
  }, [campaignId, currentUserId]);

  useEffect(() => {
    if (!snapshot.session) return;
    if (manageCategory === "campaign" && !canManageCampaignSettings) setManageCategory("account");
    if (manageCategory === "people" && !canManagePeople) setManageCategory("account");
    if (manageCategory === "scenes" && !canManageScenes) setManageCategory("account");
    if (manageCategory === "archives" && !canManageArchives) setManageCategory("account");
    if (manageCategory === "serverAdmin" && !snapshot.session.serverAdmin) setManageCategory("account");
  }, [canManageArchives, canManageCampaignSettings, canManagePeople, canManageScenes, manageCategory, snapshot.session?.serverAdmin, snapshot.session?.user.id]);

  const { renderCampaignSettings } = useCampaignSettings({
    seat: campaignEditor,
    openEncounter: openSavedEncounter, demoAssets: blankCanvasDemoOpen ? blankCanvasAssetUrlsRef.current : undefined,
    selectedCampaign, sceneId, snapshotRef, setSnapshot, realtimeSelectionRef, runSharedMutation,
    refresh, selectWorkspaceContext, setWorkspaceMode, selectInspectorTab, setStatus: blankCanvasDemoOpen ? setQuietStatus : setStatus
  });

  function selectCreatedScene(scene: SceneCreationReceipt) {
    if (!workspaceRequestIsCurrent(scene.campaignId, currentUserId)) return false;
    // The URL follows the rendered scene. Selecting an unknown id first would
    // bookmark the previously active scene until the next snapshot arrives.
    if (scene.campaignUpdatedAt || !snapshotRef.current.scenes.some((item) => item.id === scene.id)) applySceneToSnapshot(scene);
    if (realtimeSelectionRef.current.sceneId !== sceneId || sceneSwitchRef.current || sceneDraftDirtyRef.current) return false;
    realtimeSelectionRef.current = { ...realtimeSelectionRef.current, sceneId: scene.id };
    setSceneId(scene.id);
    setSelectedWorldId((world) => worldFilterMatchesScene(scene, world) ? world : "all");
    return true;
  }

  const { createScene, renderSceneCreation } = useSceneCreation({
    selectedCampaignId: selectedCampaign?.id, seat: deviceSeat, sceneId, orderedScenes, snapshotRef, sceneEditDirty,
    requests, refresh, blankCanvasDemoOpen, createDemoScene, setStatus,
    onCreated(scene) {
      if (selectCreatedScene(scene) && (workspaceMode === "prep" || shortPhone)) showScene();
    }
  });

  const { clearAccountSecurityState, renderAccountSettings } = useAccountSettings({
    credentials, requests, snapshot, authRequired, blankCanvasDemoOpen, sceneId,
    campaignId, accountOpen: snapshotReady && workspaceMode === "manage" && manageCategory === "account" && !sessionEntry && snapshot.session?.user.id === currentUserId,
    setStatus, refresh, selectWorkspaceContext, blockCampaignSetupNavigation, blockUnsavedSceneDraft, cancelInviteAcceptance
  });

  async function switchSession(userId: string) {
    if (blockCampaignSetupNavigation("switching sessions")) return;
    if (blockUnsavedSceneDraft("switching sessions")) return;
    cancelInviteAcceptance();
    sessionSwitchAbortRef.current?.abort();
    sessionSwitchAbortRef.current = undefined;
    const requestId = beginSessionSwitch(sessionSwitchSeqRef, realtimeSelectionRef.current.userId, userId);
    if (requestId === undefined) return;
    const credentialTicket = sessionCredentialCommitQueueRef.current.begin();
    const controller = new AbortController();
    sessionSwitchAbortRef.current = controller;
    const requestedSelection = { ...realtimeSelectionRef.current };
    const requestIsCurrent = () => {
      const currentSelection = realtimeSelectionRef.current;
      return !controller.signal.aborted && sessionSwitchIsCurrent(sessionSwitchSeqRef, requestId) &&
        currentSelection.campaignId === requestedSelection.campaignId &&
        currentSelection.sceneId === requestedSelection.sceneId &&
        currentSelection.userId === requestedSelection.userId;
    };
    const login = await loginSession(userId, { persist: false, signal: controller.signal }).catch((error: unknown) => {
      if (!requestIsCurrent()) return undefined;
      throw error;
    });
    if (!login || !requestIsCurrent()) return;
    if (login.user.id !== userId) throw new Error("Session login returned a different user.");
    const committed = await commitDeferredCredential(login, credentialTicket, requestIsCurrent, () => {
      selectWorkspaceContext(requestedSelection.campaignId, requestedSelection.sceneId, login.user.id);
      setAuthRequired(false);
      setLoadPhase("switching");
      setStatus(t("Switching session"));
    });
    if (!committed) return;
    await refresh(requestedSelection.campaignId, requestedSelection.sceneId);
    if (sessionSwitchAbortRef.current === controller) sessionSwitchAbortRef.current = undefined;
  }

  function nextBlankCanvasDemoId(prefix: string): string {
    blankCanvasDemoIdRef.current += 1;
    return `${prefix}_${blankCanvasDemoIdRef.current}`;
  }

  function startBlankCanvasDemo() {
    revokeBlankCanvasAssetUrls();
    const trial = launch.kind === "vault";
    const snapshot = trial ? createVaultDemoSnapshot() : createBlankCanvasDemoSnapshot();
    blankCanvasDemoIdRef.current = 0;
    setStatelessDemoApiMode(true);
    setSnapshot(snapshot);
    setSessionToken("");
    setLoadPhase("ready");
    selectWorkspaceContext(blankCanvasDemoCampaignId, blankCanvasDemoSceneId, blankCanvasDemoUserId);
    clearTokenSelection();
    boardHistory.clear();
    setActiveTokenLayer("player");
    resetBattleMapZoom();
    setFogBrushMode(null);
    setAnnotationTool(null);
    if (trial) {
      resetWorkspaceNavigation();
      const lead = snapshot.tokens[0]!;
      selectSingleToken(lead.id, lead.actorId);
    } else {
      resetWorkspaceNavigation("prep", "content");
    }
    clearCompendiumEntries();
    resetAdvancementCatalog();
    setAiAgentOpen(false);
    setAiAgentApprovalModeState("manual");
    setAiAgentMessages([]);
    setAiAgentHiddenProposalIds(new Set());
    setAiAgentHistoryKey(aiAgentHistoryStorageKey(blankCanvasDemoCampaignId, blankCanvasDemoUserId));
    resetComposer();
    setAuthRequired(false);
    setBootstrapRequired(false);
    setStatus(blankCanvasDemoNotice);
    setAuthStatus(trial ? t("Ember Vault demo") : t("Blank canvas demo"));
  }

  function exitBlankCanvasDemo() {
    setStatelessDemoApiMode(false);
    entry.leaveLocalDemo();
  }

  function hostVault() {
    setStatelessDemoApiMode(false);
    entry.leaveLocalDemo("ember-vault");
  }

  async function submitLogout() {
    invalidateCampaignSetupProgress();
    cancelInviteAcceptance();
    invalidatePendingSessionSwitch();
    cancelAiAgentForWorkspaceChange();
    cancelWorkspaceBoundRequestsForChange();
    clearAccountSecurityState(); dismissActionableToasts(); setLastDndRulesUndo(undefined);
    const credentialTicket = sessionCredentialCommitQueueRef.current.begin();
    await sessionCredentialCommitQueueRef.current.run(credentialTicket, async (credentialIsCurrent) => {
      let remoteLogoutFailed = false;
      let blocked = { offline: false, outbox: false };
      try {
        await logoutSession(result => { blocked = result; });
      } catch {
        remoteLogoutFailed = true;
      }
      if (!credentialIsCurrent()) return;
      setSessionToken("");
      setAuthRequired(true);
      setLoadPhase("opening");
      clearInviteLink();
      resetWorkspaceNavigation();
      setSnapshot((current) => ({ ...current, session: undefined }));
      clearAdminSnapshot();
      const message = remoteLogoutFailed ? "Signed out locally. The server could not be reached" : "Signed out";
      setStatus(message);
      const warnings = [];
      if (blocked.offline) warnings.push("Your browser couldn’t confirm it cleared offline access. Restore storage access and remove any My notes shortcut or saved sheet before sharing this device.");
      if (blocked.outbox) warnings.push("Queued messages or rolls may remain in this tab and send when you sign back in. Close this tab before sharing this device.");
      setAuthStatus(warnings.length ? `${message}. ${warnings.join(" ")}` : message);
    });
  }

  async function chooseCharacter(option: CharacterClaimOption, idempotencyKey: string, managing: boolean) {
    await runWorkspaceBoundAction((request) => submitCharacterChoice(request.campaignId, option, managing, idempotencyKey, request.controller.signal), async (claim, request) => {
      await refresh(request.campaignId, claim?.sceneId ?? realtimeSelectionRef.current.sceneId, { syncStatus: false, selectSceneOnLoad: claim ? () => workspaceBoundRequestIsCurrent(request) : undefined });
      if (!workspaceBoundRequestIsCurrent(request)) return;
      if (claim && realtimeSelectionRef.current.sceneId === claim.sceneId && snapshotRef.current.tokens.some((token) => token.id === claim.tokenId && token.actorId === claim.actorId && token.ownerUserIds?.includes(request.userId))) {
        setActiveTokenLayer("player");
        selectSingleToken(claim.tokenId, claim.actorId);
        resetWorkspaceNavigation("live", "actors");
        setInspectorOpen(true);
        setStatus(t("Joined the table as {0}", option.name));
      } else if (!claim) setStatus(`${option.name} ${option.offered ? "withdrawn" : "offered to players"}`);
    });
  }

  function createDemoScene(input: DemoSceneInput): Scene {
    const timestamp = new Date().toISOString();
    return { ...input, id: nextBlankCanvasDemoId("scn_demo"), campaignId, sortOrder: input.sortOrder ?? (Math.max(0, ...snapshotRef.current.scenes.map((scene) => scene.sortOrder)) + 1), walls: [], lights: [], fog: [], annotations: [], createdAt: timestamp, updatedAt: timestamp };
  }

  function finishMapImport(result: MapImportResult) {
    if (result.scene.campaignId !== realtimeSelectionRef.current.campaignId || result.asset.campaignId !== result.scene.campaignId) return;
    invalidateInFlightRefreshes();
    setSnapshot((current) => ({ ...current, ...mergeMapImportResult(current, result) }));
    setUniversalVttImportOpen(false);
    resetSceneFilters();
    setSelectedWorldId("all");
    realtimeSelectionRef.current = { ...realtimeSelectionRef.current, sceneId: result.scene.id };
    setSceneId(result.scene.id);
    setWorkspaceMode("prep");
    showScene();
    setStatus(`${result.scene.name} ${result.deduplicated ? "import confirmed" : "imported"} · Ready in Prep${result.warnings?.length ? ` · ${result.warnings.length} import notes reviewed` : ""}`);
  }

  async function applySceneGridCalibration(calibration: GridApproval): Promise<void> {
    if (!selectedScene) throw new Error("Select a scene before calibrating its grid.");
    const targetScene = currentSceneForMutation(selectedScene);
    if (targetScene.gridType === "gridless" || !hasPermission("scene.update")) throw new Error("This scene cannot be calibrated.");
    if (sceneEditDirty) throw new Error("Save or discard the scene changes before calibrating.");
    if (calibration.source !== alignmentSource(targetScene)) throw new Error("This map or grid changed. Check the new alignment before applying.");
    await runWorkspaceBoundAction(
      (request) => {
        const payload = {
          gridType: calibration.gridType,
          gridSize: calibration.gridSize,
          gridOrigin: calibration.gridOrigin,
          metadata: {
            ...targetScene.metadata,
            gridOverlayVisible: calibration.overlay,
            mapCalibrationComplete: Boolean(targetScene.backgroundAssetId),
            mapCalibrationCompletedAt: new Date().toISOString()
          },
          expectedUpdatedAt: targetScene.updatedAt
        };
        if (blankCanvasDemoOpen) {
          const { expectedUpdatedAt: _revision, ...updates } = payload;
          return Promise.resolve({ ...targetScene, ...updates, updatedAt: new Date().toISOString() });
        }
        return apiPatch<Scene>(`/api/v1/scenes/${targetScene.id}`, payload, { signal: request.controller.signal, idempotencyKey: sharedMutationIdempotencyKey(`scene:grid-calibration:${targetScene.id}`, targetScene.updatedAt, payload) });
      },
      (scene) => {
        applyMapEdit(scene);
        if (realtimeSelectionRef.current.sceneId !== scene.id) return;
        setGridCalibrationOpen(false);
        setStatus(t("{0} grid calibrated to {1} px at {2}, {3}", scene.name, formatNumber(scene.gridSize), formatNumber(calibration.gridOrigin.x), formatNumber(calibration.gridOrigin.y)));
      }
    );
  }

  function openSceneDeleteReview(targetScene: Scene) {
    if (accessibleScenes.length <= 1) {
      setStatus(t("Keep at least one scene in the campaign"));
      return;
    }
    if (sceneEditDirty) {
      setStatus(t("Save or discard scene changes before reviewing a deletion"));
      return;
    }
    setSceneId(targetScene.id);
    clearSceneDeleteConfirm();
    setManageCategory("scenes");
    setWorkspaceMode("manage");
    setStatus(t("Review {0} before deleting it", targetScene.name));
  }
  async function createToken(options: Partial<TokenDropPayload> & { x?: number; y?: number; width?: number; height?: number; idempotencyKey?: string; targetSceneRevision?: Scene; onSceneRevision?(scene: Scene): void } = {}, existingRequest?: WorkspaceBoundRequest): Promise<Token | undefined> {
    if (!selectedScene && !options.targetSceneRevision) return;
    const targetScene = options.targetSceneRevision ?? snapshotRef.current.scenes.find((scene) => scene.id === selectedScene?.id) ?? selectedScene!;
    const actorId = (options.actorId ?? (options.imageAssetId ? undefined : newTokenActorId)) || undefined;
    const actor = actorId ? snapshot.actors.find((item) => item.id === actorId) : undefined;
    const imageAssetId = options.imageAssetId;
    const footprintCells = Math.max(1, newTokenFootprintCells || 1);
    const width = options.width ?? targetScene.gridSize * footprintCells;
    const height = options.height ?? targetScene.gridSize * footprintCells;
    const centerX = options.x ?? targetScene.width / 2;
    const centerY = options.y ?? targetScene.height / 2;
    const position = tokenCoordinatesFromCenter(targetScene, width, height, centerX, centerY);
    const layer = options.layer ?? activeTokenLayer;
    const tokenName = options.name?.trim() || actor?.name || newTokenName.trim() || "New Token";
    const disposition = options.disposition ?? (actor ? "friendly" : newTokenDisposition);
    if (blankCanvasDemoOpen) {
      const timestamp = new Date().toISOString();
      const token: Token = {
        id: nextBlankCanvasDemoId("tok_demo"),
        sceneId: targetScene.id,
        actorId,
        imageAssetId,
        name: tokenName,
        x: position.x,
        y: position.y,
        width,
        height,
        rotation: 0,
        elevation: 0,
        layer,
        hidden: false,
        locked: false,
        visionEnabled: false,
        visionRadius: 0,
        disposition,
        ownerUserIds: [],
        metadata: { demo: true },
        createdAt: timestamp,
        updatedAt: timestamp
      };
      setSnapshot((current) => ({ ...current, tokens: [...current.tokens, token] }));
      pushBoardHistoryAction({ kind: "tokens.create", tokens: [token] });
      setActiveTokenLayer(layer);
      selectSingleToken(token.id);
      setNewTokenName("");
      setNewTokenActorId("");
      setStatus(`${token.name} ${options.x !== undefined || options.y !== undefined ? "placed on scene" : "created"} for this demo tab`);
      return token;
    }
    const createPayload = {
        actorId,
        imageAssetId,
        name: tokenName,
        x: position.x,
        y: position.y,
        width,
        height,
        layer,
        disposition,
        expectedUpdatedAt: targetScene.updatedAt
      };
    const create = async (request: WorkspaceBoundRequest) => {
      const token = await apiPost<Token>(`/api/v1/scenes/${targetScene.id}/tokens`, createPayload, { signal: request.controller.signal, idempotencyKey: options.idempotencyKey ?? sharedMutationIdempotencyKey(`token:create:${targetScene.id}`, targetScene.updatedAt, createPayload) });
      const scene = await apiGet<Scene>(`/api/v1/scenes/${targetScene.id}`, { signal: request.controller.signal });
      return { token, scene };
    };
    let created: Token | undefined;
    const applyCreatedToken = ({ token, scene }: { token: Token; scene: Scene }, request: WorkspaceBoundRequest) => {
      if (!workspaceBoundRequestIsCurrent(request)) return;
      options.onSceneRevision?.(scene);
      applyTokenScene(scene);
      applyTokensToSnapshot([token]);
      created = token;
      pushBoardHistoryAction({ kind: "tokens.create", tokens: [token] });
      setActiveTokenLayer(layer);
      selectSingleToken(token.id);
      setNewTokenName("");
      setNewTokenActorId("");
      setStatus(`${token.name} ${options.x !== undefined || options.y !== undefined ? "placed on scene" : "created"}`);
    };
    if (existingRequest) {
      if (!workspaceBoundRequestIsCurrent(existingRequest)) return;
      applyCreatedToken(await create(existingRequest), existingRequest);
    } else {
      await runWorkspaceBoundAction(create, applyCreatedToken);
    }
    return created;
  }

  const monsterPlacement = compendiumPlacementActions({
    attempts: monsterPlacementAttempts.current,
    scene: selectedScene, canPlace: !blankCanvasDemoOpen && hasPermission("actor.create") && hasPermission("token.create"),
    currentScene: () => snapshotRef.current.scenes.find((scene) => scene.id === realtimeSelectionRef.current.sceneId),
    run: runWorkspaceBoundAction, applyScene: applySceneToSnapshot, status: setStatus,
    reconcile: (scene) => refresh(scene.campaignId, scene.id, { syncStatus: false }),
    applyPair: (actor, token) => {
      applyActorToSnapshot(actor);
      applyTokensToSnapshot([token]);
      setActiveTokenLayer("player");
      selectSingleToken(token.id, actor.id);
    },
    removePair: (actorId, tokenId) => {
      actorRecords.forgetActor(actorId);
      forgetToken(tokenId);
      setSnapshot((current) => ({ ...current, actors: current.actors.filter((actor) => actor.id !== actorId), tokens: current.tokens.filter((token) => token.id !== tokenId) }));
      selectSingleToken("");
    },
    remember: boardHistory.rememberPlacement,
  });

  async function createTokenFromDrop(payload: TokenDropPayload, point: VisionPoint) {
    if (payload.type === "asset") {
      const asset = snapshotRef.current.assets.find((item) => item.id === payload.id && isUsableImageAsset(item));
      if (!asset) throw new Error("This image is no longer available in Assets.");
      return placeCanvasAssetTokens(asset, 1, { center: point });
    }
    if (payload.type === "monster" && payload.attemptId) return monsterPlacement.place(payload.id, payload.attemptId, point);
    await createToken({
      actorId: payload.actorId,
      imageAssetId: payload.imageAssetId,
      name: payload.name,
      layer: payload.layer ?? activeTokenLayer,
      disposition: payload.disposition,
      x: point.x,
      y: point.y
    });
  }
  async function placeActorOnSelectedScene(actor: Actor, placementAttemptId: string): Promise<void> {
    if (!selectedScene) throw new Error("Select a scene before placing an actor.");
    const existingToken = snapshot.tokens.find((token) => token.sceneId === selectedScene.id && token.actorId === actor.id && tokenLayer(token) !== "map");
    if (existingToken) {
      setActiveTokenLayer(tokenLayer(existingToken));
      selectSingleToken(existingToken.id);
      setStatus(t("{0} is already on {1}", actor.name, selectedScene.name));
      return;
    }
    const partyTokenCount = snapshot.tokens.filter((token) => token.sceneId === selectedScene.id && token.disposition === "friendly" && tokenLayer(token) !== "map").length;
    const spacing = Math.max(24, selectedScene.gridSize || 50);
    const column = partyTokenCount % 4;
    const row = Math.floor(partyTokenCount / 4) % 3;
    const token = await createToken({
      actorId: actor.id,
      name: actor.name,
      disposition: "friendly",
      layer: "player",
      x: selectedScene.width * 0.35 + column * spacing,
      y: selectedScene.height * 0.65 + row * spacing,
      idempotencyKey: `actor-place:${placementAttemptId}`
    });
    if (!token) throw new Error(`${actor.name} could not be placed on the selected scene.`);
  }

  function handleBoardCaptureRealtimeEvent(data: unknown): boolean {
    const decision = boardCaptureRequestDecision(data, selectedScene?.id);
    const requestId = decision.requestId;
    if (!decision.handled || !requestId) return false;
    captureAgentBoard({ ...decision, requestId }).catch((error) => setAiAgentStatus(t("Board capture failed: {0}", errorMessage(error))));
    return true;
  }

  async function captureAgentBoard(payload: BoardCaptureRequestDecision & { requestId: string }) {
    const requestId = payload.requestId;
    if (!requestId) return;
    const targetSceneId = payload.sceneId ?? selectedScene?.id;
    if (payload.error) {
      await runWorkspaceBoundAction(
        (request) => apiPost(`/api/v1/agent/board-captures/${requestId}`, { error: payload.error, sceneId: targetSceneId }, { signal: request.controller.signal }),
        () => setAiAgentStatus(t("Board capture unavailable"))
      );
      return;
    }
    const board = document.querySelector<HTMLElement>('[data-agent-board-root="true"]') ?? document.querySelector<HTMLElement>(".scene-board");
    if (!board) {
      await runWorkspaceBoundAction(
        (request) => apiPost(`/api/v1/agent/board-captures/${requestId}`, { error: "No board element is mounted in the current web client.", sceneId: targetSceneId }, { signal: request.controller.signal }),
        () => setAiAgentStatus(t("Board capture unavailable"))
      );
      return;
    }
    await runWorkspaceBoundAction(
      async (request) => {
        setAiAgentStatus(t("Capturing board view"));
        try {
          const { toPng } = await import("html-to-image");
          const pixelRatio = boundedBoardCapturePixelRatio(board.offsetWidth, board.offsetHeight, window.devicePixelRatio || 1);
          const dataUrl = await withDomBoardForCapture(board, (filter) => toPng(board, { cacheBust: false, pixelRatio, backgroundColor: "#060a0f", filter }));
          if (!workspaceBoundRequestIsCurrent(request)) return "stale" as const;
          await apiPost(`/api/v1/agent/board-captures/${requestId}`, {
            dataUrl,
            sceneId: targetSceneId,
            width: Math.round(board.offsetWidth),
            height: Math.round(board.offsetHeight)
          }, { signal: request.controller.signal });
          return "sent" as const;
        } catch (error) {
          if (!workspaceBoundRequestIsCurrent(request)) return "stale" as const;
          await apiPost(`/api/v1/agent/board-captures/${requestId}`, { error: errorMessage(error), sceneId: targetSceneId }, { signal: request.controller.signal });
          return "failed" as const;
        }
      },
      (result) => {
        if (result === "sent") setAiAgentStatus(t("Board capture sent"));
        if (result === "failed") setAiAgentStatus(t("Board capture failed"));
      }
    );
  }

  const placeCanvasAssetTokens = boardArtPlacement({
    scene: selectedScene, canPlace: !playerPreview.open && hasPermission("token.create"),
    footprint: newTokenFootprintCells, requests, currentSceneForMutation,
    activeSceneId: () => realtimeSelectionRef.current.sceneId,
    localId: blankCanvasDemoOpen ? () => nextBlankCanvasDemoId("tok_demo") : undefined,
    applySceneToSnapshot: applyTokenScene, applyTokensToSnapshot, pushBoardHistoryAction, setActiveTokenLayer, selectCanvasTokens, setStatus
  });

  function finishSceneBackgroundChange(scene: Scene, assetName: string, options: { navigateToPrep?: boolean; selected?: boolean } = {}) {
    applySceneToSnapshot(scene);
    const plan = sceneBackgroundChangePlan(scene, assetName, { selected: options.selected ?? realtimeSelectionRef.current.sceneId === scene.id, navigateToPrep: options.navigateToPrep });
    if (plan.calibrationOpen !== undefined) setGridCalibrationOpen(plan.calibrationOpen);
    if (plan.navigateToPrep) { setFogBrushMode(null); setAnnotationTool(null); setAnnotationPanelOpen(false); setWorkspaceMode("prep"); }
    setStatus(plan.status);
  }

  const tableAssets = useTableAssets({
    campaignId, currentUserId, sceneId, selectedScene, selectedToken, active: !!selectedCampaign,
    requests, refresh, snapshotRef, setSnapshot, realtimeSelectionRef, blankCanvasDemoOpen,
    localUrls: blankCanvasAssetUrlsRef.current, nextBlankCanvasDemoId, createDemoScene, hasPermission,
    currentSceneForMutation, finishSceneBackgroundChange, setSceneId, setStatus, setCanvasAssetId,
    sceneMapPreparation, applyTokensToSnapshot
  });
  const boardImages = useBoardImages({
    scene: selectedScene, session: JSON.stringify([currentUserId, sessionTransportEpoch]), local: blankCanvasDemoOpen,
    enabled: !!selectedCampaign && !playerPreview.open && hasPermission("scene.create"),
    canPlace: hasPermission("token.create"), canUpdateScene: hasPermission("scene.update"),
    save: tableAssets.uploadAssetToLibrary, place: placeCanvasAssetTokens, status: setStatus,
    runAction: campaignAction.runAction
  });

  async function uploadAiAgentReferenceAsset(file: File, input?: HTMLInputElement) {
    if (!selectedCampaign) return;
    if (!file.type.startsWith("image/")) {
      setAiAgentReferenceUploadStatus(t("Reference upload failed: choose an image file."));
      if (input) input.value = "";
      return;
    }
    const targetSceneId = selectedScene?.id ?? sceneId;
    const uploadScope = "asset-agent-reference";
    const uploadAttempt = beginAppendMutation(uploadScope, { campaignId, sceneId: targetSceneId, name: file.name, size: file.size, type: file.type, lastModified: file.lastModified });
    if (input) input.value = "";
    setAiAgentReferenceUploadStatus(t("Uploading {0}...", file.name));
    try {
      await runWorkspaceBoundAction(
        (request) => apiUploadAsset({
          campaignId: request.campaignId,
          sceneId: targetSceneId,
          file,
          folder: "ai/references",
          tags: ["ai", "reference"]
        }, { signal: request.controller.signal, idempotencyKey: uploadAttempt.idempotencyKey }),
        async (result, request) => {
          completeAppendMutation(uploadScope, uploadAttempt);
          setAiAgentReferenceAssetId(result.asset.id);
          setAiAgentReferenceUploadStatus("");
          await refresh(request.campaignId, targetSceneId);
        }
      );
    } catch (error) {
      setAiAgentReferenceUploadStatus(t("Reference upload failed: {0}", errorMessage(error)));
    }
  }

  function clearAiAgentReferenceAsset() {
    setAiAgentReferenceAssetId(undefined);
    setAiAgentReferenceUploadStatus("");
  }

  function selectCanvasTool() {
    setFogBrushMode(null);
    setAnnotationTool(null);
    setAnnotationPanelOpen(false);
    setQuietStatus(t("Select tool active"));
  }

  function selectTokenLayer(layer: TokenLayer) {
    setActiveTokenLayer(layer);
    setFogBrushMode(null);
    setAnnotationTool(null);
    setAnnotationPanelOpen(false);
    setQuietStatus(t("{0} active", tokenLayerLabel(layer)));
  }

  const canOpenSetup = !blankCanvasDemoOpen && Boolean(selectedCampaign) && selectedCampaign?.id === campaignId && hasPermission("campaign.update");
  const setup = useSetupWizard({ campaignId, userId: currentUserId, launch, ready: canOpenSetup });
  const openSetup = canOpenSetup ? () => setup.setStep("ai") : undefined;
  const { signIn: aiSignIn, dialog: aiSignInDialog } = useAiSignIn(campaignId, currentUserId, () => setStatus(t("Signed in to OpenAI")));

  function refreshInterruptedAiTurn(error: unknown, requestCampaignId: string) {
    if (!interruptedAiTurnAppliedChanges(error)) return;
    void refresh(requestCampaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false }).catch(reportError);
    return t("AI stopped after saving some changes. See Activity in AI Studio for details.");
  }

  async function runWorkspaceBoundAiRequest<T>(label: string, task: (request: WorkspaceBoundRequest) => Promise<T>, successMessage: (result: T) => string) {
    const request = beginWorkspaceBoundRequest();
    try {
      const result = await task(request);
      if (!workspaceBoundRequestIsCurrent(request)) return;
      setStatus(successMessage(result));
      await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
    } catch (error) {
      if (!workspaceBoundRequestIsCurrent(request)) return;
      if (aiSignIn.handle(error, () => {
        if (workspaceBoundRequestIsCurrent(request) && sessionTransportEpoch === getSessionTransportEpoch()) {
          void runWorkspaceBoundAiRequest(label, task, successMessage);
        }
      })) setStatus(t("Sign in to OpenAI to continue"));
      else setStatus(refreshInterruptedAiTurn(error, request.campaignId) ?? t("{0} failed: {1}", label, errorMessage(error)));
    } finally {
      finishWorkspaceBoundRequest(request);
    }
  }

  const aiWork = {
    aiSignIn, announce: setStatus, begin: beginWorkspaceBoundRequest, finish: finishWorkspaceBoundRequest, isCurrent: workspaceBoundRequestIsCurrent,
    reload: (id: string) => refresh(id, realtimeSelectionRef.current.sceneId, { syncStatus: false }),
  };
  const aiStudio = useAiStudio({ ...aiWork, autoApprove: aiAgentApprovalMode === "auto", snapshotRef, approveAndApply });
  const aiResults = aiResultsForReview(snapshot, aiStudio.runs, automaticTurn?.threadId, decidingProposalIds);
  const characterArt = { ...aiWork, assets: snapshot.assets, canPaint: hasPermission("ai.proposeChanges") && hasPermission("ai.applyChanges") && hasPermission("token.update") };

  async function retryAiAgentPendingAuthRequest() {
    const pending = aiAgentPendingAuthRequestRef.current;
    if (!pending) return;
    await submitAiAgentTurn(pending, { authRetry: true });
  }

  function clearPendingAiAgentAssistantMessage() {
    const pendingAssistantId = aiAgentPendingAssistantIdRef.current;
    if (!pendingAssistantId) return;
    aiAgentPendingAssistantIdRef.current = null;
    setAiAgentMessages((messages) => messages.filter((message) => message.id !== pendingAssistantId));
  }

  function startNewAiAgentChat() {
    if (aiAgentBusyRef.current) return;
    aiAgentPendingAuthRequestRef.current = null;
    aiAgentLiveThreadIdRef.current = null;
    aiAgentPendingAssistantIdRef.current = null;
    setAiAgentCodexAuth(null);
    proposalDecisions.resetChat();
    setAiAgentHiddenProposalIds(new Set());
    setAiAgentMessages([]);
    persistAiAgentMessages(aiAgentHistoryKey, []);
    setAiAgentPrompt("");
    setAiAgentStatus(t("New agent chat started"));
  }

  async function sendAiAgentMessage() {
    const prompt = aiAgentPrompt.trim();
    if (!prompt) return;
    if (isAiAgentClearCommand(prompt)) {
      startNewAiAgentChat();
      return;
    }
    if (aiAgentBusyRef.current) return;
    const attachedReferenceAssetId = selectedAiAgentReferenceAsset?.id;
    const selectedAssetId = attachedReferenceAssetId ?? aiAgentSelectedAssetId;
    const userMessage: AiAgentMessage = { id: `agent-user-${Date.now()}`, role: "user", content: prompt, createdAt: new Date().toISOString() };
    const requestMessages = [...aiAgentMessages, userMessage];
    aiAgentPendingAuthRequestRef.current = null;
    setAiAgentMessages((messages) => [...messages, userMessage]);
    setAiAgentPrompt("");
    try {
      await submitAiAgentTurn({ prompt, requestMessages, selectedAssetId, approvalMode: aiAgentApprovalMode });
    } finally {
      if (attachedReferenceAssetId) clearAiAgentReferenceAsset();
    }
  }

  function createBlankCanvasDemoAiProposal(prompt: string): Proposal {
    const timestamp = new Date().toISOString();
    const proposalId = nextBlankCanvasDemoId("prop_demo");
    const journalId = nextBlankCanvasDemoId("jrnl_demo");
    const title = prompt.split(/\s+/).filter(Boolean).slice(0, 6).join(" ") || "AI Agent Demo Note";
    return {
      id: proposalId,
      campaignId,
      createdByUserId: currentUserId,
      createdByType: "ai",
      sourceId: "blank-canvas-demo-agent",
      title: `Demo proposal: ${title}`,
      summary: "Local demo proposal from the AI Agent. It can be reviewed and applied without saving to the server.",
      status: "pending",
      changesJson: [
        {
          entity: "journal",
          action: "create",
          id: journalId,
          data: {
            id: journalId,
            campaignId,
            title: `AI Agent: ${title}`,
            body: `Demo prompt:\n\n${prompt}\n\nThis proposal is local to this browser tab and resets when the demo is left or refreshed.`,
            visibility: "gm_only",
            visibleToUserIds: [],
            visibleToActorIds: [],
            tags: ["demo", "ai-agent"],
            createdBy: currentUserId,
            updatedBy: currentUserId,
            createdAt: timestamp,
            updatedAt: timestamp
          }
        }
      ],
      diffJson: { demo: true, source: "blank-canvas-demo-agent" },
      approvalRequired: true,
      history: [
        {
          action: "created",
          status: "pending",
          at: timestamp,
          actorType: "ai",
          note: "Created by the local stateless demo agent."
        }
      ],
      createdAt: timestamp,
      updatedAt: timestamp
    };
  }

  async function submitBlankCanvasDemoAiAgentTurn({ prompt }: AiAgentPendingAuthRequest, options: { authRetry?: boolean } = {}) {
    if (aiAgentBusyRef.current && !options.authRetry) return;
    const requestCampaignId = campaignId;
    const requestUserId = currentUserId;
    aiAgentBusyRef.current = true;
    setAiAgentBusy(true);
    setAiAgentStatus(t("Agent working locally"));
    setAiAgentCodexAuth(null);
    try {
      const proposal = createBlankCanvasDemoAiProposal(prompt);
      const assistantMessage: AiAgentMessage = {
        id: nextBlankCanvasDemoId("agent_demo"),
        role: "assistant",
        content: aiAgentApprovalMode === "auto"
          ? "This demo change stays in this tab and resets when you leave or refresh."
          : "I drafted a local proposal for the blank-canvas demo. Review it here, or apply it to this tab only.",
        createdAt: proposal.updatedAt,
        proposalIds: [proposal.id],
        reasoning: ["Demo mode keeps the AI Agent local so it does not save campaign state or consume server AI usage."]
      };
      const sourceSnapshot = { ...snapshot, proposals: [...snapshot.proposals, proposal] };
      setSnapshot((current) => ({ ...current, proposals: [...current.proposals, proposal] }));
      setAiAgentMessages((messages) => [...messages, assistantMessage]);
      setAiAgentStatus(t("Agent drafted 1 local proposal"));
      if (aiAgentApprovalMode === "auto") await autoApplyAiAgentProposals([proposal.id], sourceSnapshot, { campaignId: requestCampaignId, userId: requestUserId, sourceId: proposal.sourceId! });
    } finally {
      if (workspaceRequestIsCurrent(requestCampaignId, requestUserId)) {
        aiAgentBusyRef.current = false;
        setAiAgentBusy(false);
      }
    }
  }

  async function submitAiAgentTurn(request: AiAgentPendingAuthRequest, options: { authRetry?: boolean } = {}) {
    if (blankCanvasDemoOpen) {
      await submitBlankCanvasDemoAiAgentTurn(request, options);
      return;
    }
    if (aiAgentBusyRef.current && !options.authRetry) return;
    const { prompt, requestMessages, selectedAssetId } = request;
    // A resumed turn requires both the original choice and current permission to auto-apply.
    const approvalMode = request.approvalMode === "auto" && approvalModeRef.current === "auto" ? "auto" : "manual";
    const requestCampaignId = campaignId;
    const requestUserId = currentUserId;
    aiAgentBusyRef.current = true;
    setAiAgentBusy(true);
    setAiAgentStatus(options.authRetry ? t("Retrying agent request after sign-in") : t("Agent working"));
    setAutomaticTurn(approvalMode === "auto" ? {} : undefined);
    setAiAgentCodexAuth(null);
    aiAgentLiveThreadIdRef.current = null;
    const pendingAssistantId = `agent-live-${Date.now()}`;
    aiAgentPendingAssistantIdRef.current = pendingAssistantId;
    setAiAgentMessages((messages) =>
      upsertAiAgentMessage(messages, {
        id: pendingAssistantId,
        role: "assistant",
        content: "",
        createdAt: new Date().toISOString(),
        progress: options.authRetry ? "Retrying agent turn..." : "Starting agent turn...",
        streaming: true
      })
    );
    const abortController = new AbortController();
    aiAgentAbortRef.current = abortController;
    const requestSelectedAssetId = selectedAssetId ?? selectedAiAgentReferenceAsset?.id ?? aiAgentSelectedAssetId;
    try {
      const requestCampaignUpdatedAt = snapshotRef.current.campaigns.find((candidate) => candidate.id === requestCampaignId)?.updatedAt;
      if (!requestCampaignUpdatedAt) throw new Error("Reload the campaign before starting an AI turn.");
      const result = await apiPost<AiAgentThreadResponse>(`/api/v1/campaigns/${requestCampaignId}/ai/threads`, {
        prompt,
        expectedUpdatedAt: requestCampaignUpdatedAt,
        surface: "agent_panel",
        approvalMode,
        selectedSceneId: selectedScene?.id,
        selectedAssetId: requestSelectedAssetId,
        selectedTokenIds,
        messages: aiAgentProviderMessages(requestMessages)
      }, { signal: abortController.signal, idempotencyKey: `ai-thread:${browserUuid()}` });
      if (!workspaceRequestIsCurrent(requestCampaignId, requestUserId)) return;
      if (approvalMode === "auto") setAutomaticTurn({ threadId: result.thread.id });
      const proposalIds = result.events.filter((event) => event.type === "proposal.created").map((event) => event.proposalId).filter((proposalId): proposalId is string => Boolean(proposalId));
      const appliedProposalIds = result.events.filter((event) => event.type === "proposal.applied").map((event) => event.proposalId).filter((proposalId): proposalId is string => Boolean(proposalId));
      const reasoning = reasoningTracesFromEvents(result.events);
      const activity = activityTracesFromEvents(result.events);
      const assistantMessage: AiAgentMessage = {
        id: result.thread.id,
        role: "assistant",
        content: result.assistantMessage || "Done.",
        createdAt: result.thread.updatedAt,
        proposalIds,
        ...(reasoning.length > 0 ? { reasoning } : {}),
        ...(activity.length > 0 ? { activity } : {}),
        streaming: false
      };
      aiAgentPendingAuthRequestRef.current = null;
      setAiAgentMessages((messages) => {
        const pendingAssistantId = aiAgentPendingAssistantIdRef.current;
        aiAgentPendingAssistantIdRef.current = null;
        const mergedMessages = pendingAssistantId ? messages.filter((message) => message.id !== pendingAssistantId) : messages;
        return upsertAiAgentMessage(mergedMessages, assistantMessage);
      });
      setAiAgentStatus(
        appliedProposalIds.length > 0
          ? `Agent auto-applied ${appliedProposalIds.length} proposal${appliedProposalIds.length === 1 ? "" : "s"}`
          : proposalIds.length > 0
            ? `Agent drafted ${proposalIds.length} proposal${proposalIds.length === 1 ? "" : "s"}`
            : t("Agent ready")
      );
      const refreshedSnapshot = await refresh(requestCampaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
      if (!workspaceRequestIsCurrent(requestCampaignId, requestUserId)) return;
      const appliedProposalIdSet = new Set(appliedProposalIds);
      const pendingProposalIds = proposalIds.filter((proposalId) => !appliedProposalIdSet.has(proposalId));
      if (approvalMode === "auto" && approvalModeRef.current === "auto" && pendingProposalIds.length > 0) {
        await autoApplyAiAgentProposals(pendingProposalIds, refreshedSnapshot, { campaignId: requestCampaignId, userId: requestUserId, sourceId: result.thread.id });
      }
    } catch (error) {
      if (!workspaceRequestIsCurrent(requestCampaignId, requestUserId)) return;
      if (isAbortError(error) || abortController.signal.aborted) {
        const message = "Agent turn stopped.";
        aiAgentPendingAuthRequestRef.current = null;
        clearPendingAiAgentAssistantMessage();
        setAiAgentMessages((messages) => [...messages, { id: `agent-stop-${Date.now()}`, role: "system", content: message, createdAt: new Date().toISOString() }]);
        setAiAgentStatus(t("Agent stopped"));
        return;
      }
      const codexAuth = codexAuthPromptFromError(error);
      if (codexAuth) {
        aiAgentPendingAuthRequestRef.current = { prompt, requestMessages, selectedAssetId: requestSelectedAssetId, approvalMode };
        setAiAgentCodexAuth(codexAuth);
        clearPendingAiAgentAssistantMessage();
        setAiAgentStatus(t("Waiting for ChatGPT sign-in"));
        aiSignIn.open(codexAuth, () => void retryAiAgentPendingAuthRequest().catch(reportError));
        return;
      }
      const saved = refreshInterruptedAiTurn(error, requestCampaignId);
      if (!saved && isSessionAuthError(error)) {
        const message = errorMessage(error);
        aiAgentPendingAuthRequestRef.current = null;
        requireInteractiveSignIn(`Sign in required. ${message}`);
        clearPendingAiAgentAssistantMessage();
        setAiAgentMessages((messages) => [...messages, { id: `agent-auth-session-${Date.now()}`, role: "system", content: message, createdAt: new Date().toISOString() }]);
        setAiAgentStatus(t("Sign in required"));
        return;
      }
      const message = saved ?? errorMessage(error);
      aiAgentPendingAuthRequestRef.current = null;
      clearPendingAiAgentAssistantMessage();
      setAiAgentMessages((messages) => [...messages, { id: `agent-error-${Date.now()}`, role: "system", content: message, createdAt: new Date().toISOString() }]);
      setAiAgentStatus(saved ?? t("Agent failed: {0}", message));
    } finally {
      if (aiAgentAbortRef.current === abortController) {
        aiAgentAbortRef.current = null;
        aiAgentLiveThreadIdRef.current = null;
        setAutomaticTurn(undefined);
        aiAgentBusyRef.current = false;
        setAiAgentBusy(false);
      }
    }
  }

  function stopAiAgentTurn() {
    if (!aiAgentAbortRef.current && !aiAgentPendingAuthRequestRef.current) return;
    aiSignIn.close();
    aiAgentPendingAuthRequestRef.current = null;
    setAiAgentStatus(t("Stopping agent turn"));
    setAutomaticTurn(undefined);
    aiAgentLiveThreadIdRef.current = null;
    aiAgentBusyRef.current = false;
    clearPendingAiAgentAssistantMessage();
    aiAgentAbortRef.current?.abort();
  }

  async function replayAiThread(thread: AiThread) {
    const replay = prepareAiThreadReplay(thread, { snapshotRef, approvalModeRef });
    if (replay) await runWorkspaceBoundAiRequest("AI thread replay", replay, () => t("AI thread replayed"));
  }

  async function retryAiToolCall(toolCall: AiToolCall) {
    const retry = prepareAiToolRetry(toolCall, { snapshotRef, approvalModeRef });
    await runWorkspaceBoundAiRequest("AI tool retry", retry, (result) => result.completed
      ? t("{0} completed.", toolCall.toolName)
      : result.failed ? t("{0} failed again.", toolCall.toolName) : t("No work was repeated."));
  }

  // The server has committed the decision. A failed refresh cannot undo it.
  async function refreshAiDecision(item: Proposal | AiMemoryFact, message: string, targetSceneId: string, decision?: AiDecision) {
    const canReport = () => decision ? decision.canReport() : workspaceRequestIsCurrent(item.campaignId, currentUserId);
    if (canReport()) setStatus(message);
    try {
      await refresh(item.campaignId, targetSceneId, { syncStatus: false });
    } catch (error) {
      if (canReport()) setStatus(t("{0}; background refresh failed: {1}. Reload to reconcile the workspace.", message, errorMessage(error)));
    }
  }

  async function approveAndApply(proposal: Proposal, decision?: AiDecision) {
    if (proposal.changesJson.some((change) => change.entity === "scene") && blockUnsavedSceneDraft("applying a scene proposal")) {
      throw new Error("Save or discard scene changes before applying a scene proposal");
    }
    if (blankCanvasDemoOpen) return applyBlankCanvasDemoProposal(proposal, Boolean(decision));
    const current = decision?.inWorkspace ?? (() => workspaceRequestIsCurrent(proposal.campaignId, currentUserId));
    if (!current()) return undefined;
    const steps = proposalReviewSteps(proposal);
    if (!steps.includes("apply")) throw new Error(`Proposal is ${proposal.status} and cannot be applied.`);
    let expectedUpdatedAt = proposal.updatedAt;
    if (steps.includes("approve")) {
      const approvePayload = { expectedUpdatedAt };
      const approved = await apiPost<Proposal>(`/api/v1/proposals/${proposal.id}/approve`, approvePayload, {
        idempotencyKey: sharedMutationIdempotencyKey(`proposal:approve:${proposal.id}`, expectedUpdatedAt, approvePayload)
      });
      if (!current()) return undefined;
      // Keep the approved revision if the apply request and the recovery read both fail.
      invalidateInFlightRefreshes();
      setSnapshot((snapshot) => recordProposalDecision(snapshot, approved));
      expectedUpdatedAt = approved.updatedAt;
    }
    const applyPayload = { expectedUpdatedAt };
    const applied = await apiPost<Proposal>(`/api/v1/proposals/${proposal.id}/apply`, applyPayload, {
      idempotencyKey: sharedMutationIdempotencyKey(`proposal:apply:${proposal.id}`, expectedUpdatedAt, applyPayload)
    });
    if (!current()) return undefined;
    const receipt = proposalApplicationState(snapshotRef.current, applied);
    if (receipt === "reverted" || receipt === "superseded") {
      const message = receipt === "reverted" ? t("Proposal changes reverted") : t("No work was repeated.");
      if (decision?.inChat()) setAiAgentStatus(message);
      if (!decision || decision.origin === "studio") setStatus(message);
      return undefined;
    }
    setSnapshot((current) => applyProposalChangesToSnapshot(current, applied));
    if (proposalChangesExternalLore(applied)) setLoreReloadVersion((version) => version + 1);
    // Only an explicit decision can open a scene. Automatic Studio and Agent
    // work can finish while the GM is using a different map.
    const appliedSceneId = decision && (sceneIdToOpenAfterProposalApply(applied) ?? sceneIdToOpenAfterProposalApply(proposal));
    if (appliedSceneId) {
      setSceneId(appliedSceneId);
      await refreshAiDecision(proposal, t("Proposal applied; opened scene"), appliedSceneId, decision);
      return { applied, openedSceneId: appliedSceneId };
    }
    await refreshAiDecision(proposal, t("Proposal applied"), realtimeSelectionRef.current.sceneId, decision);
    return { applied };
  }

  function applyBlankCanvasDemoProposal(proposal: Proposal, openScene: boolean): { applied: Proposal; openedSceneId?: string } {
    const timestamp = new Date().toISOString();
    const history: NonNullable<Proposal["history"]> = [...(proposal.history ?? [])];
    if (proposal.status === "pending") {
      history.push({
        action: "approved",
        status: "approved",
        previousStatus: "pending",
        at: timestamp,
        actorUserId: currentUserId,
        actorType: "user",
        note: "Approved in stateless demo mode."
      });
    }
    history.push({
      action: "applied",
      status: "applied",
      previousStatus: proposal.status === "pending" ? "approved" : proposal.status,
      at: timestamp,
      actorUserId: currentUserId,
      actorType: "user",
      note: "Applied to local demo state only."
    });
    const applied: Proposal = {
      ...proposal,
      status: "applied",
      approvedByUserId: proposal.approvedByUserId ?? currentUserId,
      history,
      updatedAt: timestamp
    };
    setSnapshot((current) => applyProposalChangesToSnapshot(current, applied));
    const openedSceneId = openScene ? sceneIdToOpenAfterProposalApply(applied) : undefined;
    if (openedSceneId) setSceneId(openedSceneId);
    setStatus(openedSceneId ? t("Demo proposal applied; opened scene") : t("Demo proposal applied locally"));
    return openedSceneId ? { applied, openedSceneId } : { applied };
  }

  async function autoApplyAiAgentProposals(proposalIds: string[], sourceSnapshot: Snapshot, request: { campaignId: string; userId: string; sourceId: string }) {
    if (!workspaceRequestIsCurrent(request.campaignId, request.userId)) return;
    if (!hasPermission("ai.applyChanges")) {
      const message = "Auto approve needs AI apply permission; proposals are waiting for review.";
      setAiAgentStatus(t("Auto approve unavailable"));
      setAiAgentMessages((messages) => [...messages, { id: `agent-auto-apply-permission-${Date.now()}`, role: "system", content: message, createdAt: new Date().toISOString() }]);
      return;
    }

    const proposalsToApply = proposalIds
      .map((proposalId) => sourceSnapshot.proposals.find((proposal) => proposal.id === proposalId))
      .filter((proposal): proposal is Proposal => Boolean(proposal))
      // Only proposals this AI turn created; ids echoed in provider output must not approve anything else.
      .filter((proposal) => (proposal.status === "pending" || proposal.status === "approved") && proposal.createdByType === "ai" && proposal.sourceId === request.sourceId);
    if (proposalsToApply.length === 0) return;

    setAiAgentStatus(`Auto-approving ${proposalsToApply.length} proposal${proposalsToApply.length === 1 ? "" : "s"}`);
    let appliedCount = 0;
    let failedCount = 0;
    for (const proposal of proposalsToApply) {
      if (!workspaceRequestIsCurrent(request.campaignId, request.userId) || approvalModeRef.current !== "auto") return;
      hideAiAgentProposal(proposal.id);
      try {
        const result = await approveAndApply(proposal);
        if (!workspaceRequestIsCurrent(request.campaignId, request.userId)) return;
        if (result) appliedCount += 1;
      } catch (error) {
        if (!workspaceRequestIsCurrent(request.campaignId, request.userId)) return;
        failedCount += 1;
        const message = errorMessage(error);
        if (isProposalNotFoundError(error)) {
          setSnapshot((current) => ({ ...current, proposals: current.proposals.filter((item) => item.id !== proposal.id) }));
        } else {
          showAiAgentProposal(proposal.id);
        }
        setAiAgentMessages((messages) => [...messages, { id: `agent-auto-apply-error-${proposal.id}-${Date.now()}`, role: "system", content: `Auto approve failed for ${proposal.id}: ${message}`, createdAt: new Date().toISOString() }]);
      }
    }

    if (failedCount > 0) {
      await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false }).catch(() => undefined);
      if (!workspaceRequestIsCurrent(request.campaignId, request.userId)) return;
    }

    const message =
      failedCount > 0
        ? `Auto-approved ${appliedCount} proposal${appliedCount === 1 ? "" : "s"}; ${failedCount} failed.`
        : `Auto-approved and applied ${appliedCount} proposal${appliedCount === 1 ? "" : "s"}.`;
    setAiAgentStatus(message);
    setAiAgentMessages((messages) => [...messages, { id: `agent-auto-apply-${Date.now()}`, role: "system", content: message, createdAt: new Date().toISOString() }]);
  }

  function beginAiDecision(decisions: AiDecisions, item: Proposal | AiMemoryFact, origin: "agent" | "studio") {
    const request = beginWorkspaceBoundRequest();
    const decision = decisions.begin(item.id, () =>
      request.campaignId === item.campaignId && request.userId === currentUserId
      && workspaceBoundRequestIsCurrent(request) && sessionTransportEpoch === getSessionTransportEpoch(), origin);
    if (!decision) {
      finishWorkspaceBoundRequest(request);
      return;
    }
    return { ...decision, finish() { decision.finish(); finishWorkspaceBoundRequest(request); } };
  }

  async function decideProposal(proposal: Proposal, action: "apply" | "reject", origin: "agent" | "studio") {
    const decision = beginAiDecision(proposalDecisions, proposal, origin);
    if (!decision) return;
    if (origin === "agent") setAiAgentStatus(action === "reject" ? t("Rejecting proposal")
      : proposal.status === "pending" ? t("Approving and applying proposal") : t("Applying proposal"));
    try {
      let message = "Proposal rejected";
      if (action === "apply") {
        const result = await approveAndApply(proposal, decision);
        if (!result) return;
        message = result.openedSceneId ? "Proposal applied; opened scene" : "Proposal applied";
      } else {
        await rejectProposalReview(proposal, decision);
      }
      if (!decision.inChat()) return;
      setAiAgentStatus(message);
      setAiAgentMessages((messages) => [...messages, { id: `agent-${action}-${Date.now()}`, role: "system", content: message, createdAt: new Date().toISOString() }]);
    } catch (error) {
      if (!decision.inWorkspace()) return;
      const missing = isProposalNotFoundError(error);
      if (missing) setSnapshot((current) => ({ ...current, proposals: current.proposals.filter((item) => item.id !== proposal.id) }));
      if (!isSessionAuthError(error)) refresh(proposal.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false }).catch(() => undefined);
      if (!decision.canReport()) return;
      const message = errorMessage(error);
      if (isSessionAuthError(error)) {
        requireInteractiveSignIn(`Sign in required. ${message}`);
        if (origin === "agent") setAiAgentStatus(t("Sign in required"));
        return;
      }
      const failure = missing ? t("Proposal no longer exists")
        : action === "apply" ? t("Apply failed: {0}", message) : t("Reject failed: {0}", message);
      if (origin === "studio") {
        setStatus(failure);
        return failure;
      }
      setAiAgentStatus(failure);
      setAiAgentMessages((messages) => [...messages, {
        id: `agent-${action}-${missing ? "missing" : "error"}-${Date.now()}`, role: "system",
        content: missing ? `Proposal ${proposal.id} no longer exists.` : message, createdAt: new Date().toISOString()
      }]);
    } finally {
      decision.finish();
    }
  }

  function hideAiAgentProposal(proposalId: string) {
    setAiAgentHiddenProposalIds((proposalIds) => setProposalHidden(proposalIds, proposalId, true));
  }

  function showAiAgentProposal(proposalId: string) {
    setAiAgentHiddenProposalIds((proposalIds) => setProposalHidden(proposalIds, proposalId, false));
  }

  async function rejectProposalReview(proposal: Proposal, decision?: AiDecision) {
    if (blankCanvasDemoOpen) {
      const timestamp = new Date().toISOString();
      const history: NonNullable<Proposal["history"]> = [
        ...(proposal.history ?? []),
        {
          action: "rejected",
          status: "rejected",
          previousStatus: proposal.status,
          at: timestamp,
          actorUserId: currentUserId,
          actorType: "user",
          note: "Rejected in stateless demo mode."
        }
      ];
      const rejected: Proposal = {
        ...proposal,
        status: "rejected",
        history,
        updatedAt: timestamp
      };
      setSnapshot((current) => ({ ...current, proposals: current.proposals.map((item) => (item.id === proposal.id ? rejected : item)) }));
      setStatus(t("Demo proposal rejected locally"));
      return;
    }
    const current = decision?.inWorkspace ?? (() => workspaceRequestIsCurrent(proposal.campaignId, currentUserId));
    if (!current()) return;
    const rejectPayload = { expectedUpdatedAt: proposal.updatedAt };
    const rejected = await apiPost<Proposal>(`/api/v1/proposals/${proposal.id}/reject`, rejectPayload, {
      idempotencyKey: sharedMutationIdempotencyKey(`proposal:reject:${proposal.id}`, proposal.updatedAt, rejectPayload)
    });
    if (!current()) return;
    setSnapshot((snapshot) => recordProposalDecision(snapshot, rejected));
    await refreshAiDecision(proposal, t("Proposal rejected"), sceneId, decision);
  }

  async function revertProposalReview(proposal: Proposal) {
    if (proposal.status !== "applied") {
      setStatus(t("Proposal is {0} and cannot be reverted", proposal.status));
      return;
    }
    if (blankCanvasDemoOpen) {
      setStatus(t("Proposal revert requires a persisted campaign"));
      return;
    }
    if (proposal.changesJson.some((change) => change.entity === "scene") && blockUnsavedSceneDraft("reverting a scene proposal")) return;
    const request = { campaignId: proposal.campaignId, userId: currentUserId };
    if (!workspaceRequestIsCurrent(request.campaignId, request.userId)) return;
    let reverted: Proposal;
    try {
      const revertPayload = { expectedUpdatedAt: proposal.updatedAt };
      reverted = await apiPost<Proposal>(`/api/v1/proposals/${proposal.id}/revert`, revertPayload, {
        idempotencyKey: sharedMutationIdempotencyKey(`proposal:revert:${proposal.id}`, proposal.updatedAt, revertPayload)
      });
    } catch (revertError) {
      await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false }).catch(() => undefined);
      if (workspaceRequestIsCurrent(request.campaignId, request.userId)) setStatus(t("Revert blocked: {0}", errorMessage(revertError)));
      return;
    }
    if (!workspaceRequestIsCurrent(request.campaignId, request.userId)) return;
    setSnapshot((current) => ({ ...current, proposals: current.proposals.map((item) => item.id === reverted.id ? reverted : item) }));
    if (proposalChangesExternalLore(reverted)) setLoreReloadVersion((version) => version + 1);
    setStatus(t("Proposal changes reverted"));
    try {
      await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
    } catch (refreshError) {
      if (workspaceRequestIsCurrent(request.campaignId, request.userId)) setStatus(t("Proposal changes reverted; background refresh failed: {0}. Reload to reconcile the workspace.", errorMessage(refreshError)));
    }
  }

  function beginMemoryDecision(fact: AiMemoryFact) {
    if (hasPermission("ai.applyChanges")) return beginAiDecision(memoryDecisions, fact, "studio");
  }

  async function decideMemory(fact: AiMemoryFact, action: "approve" | "delete") {
    const decision = beginMemoryDecision(fact);
    if (!decision) return;
    try {
      const payload = { expectedUpdatedAt: fact.updatedAt };
      const options = { idempotencyKey: sharedMutationIdempotencyKey(`ai-memory:${action}:${fact.id}`, fact.updatedAt, action === "approve" ? payload : {}) };
      const saved = action === "approve"
        ? await apiPost<AiMemoryFact>(`/api/v1/ai/memory/${fact.id}/approve`, payload, options)
        : await apiDelete<AiMemoryFact>(`/api/v1/ai/memory/${fact.id}?expectedUpdatedAt=${encodeURIComponent(fact.updatedAt)}`, options);
      if (!decision.inWorkspace()) return;
      invalidateInFlightRefreshes();
      setSnapshot((current) => ({ ...current, memory: recordMemoryDecision(current.memory, fact, action === "approve" ? saved : null) }));
      await refreshAiDecision(fact, action === "approve" ? t("Memory approved") : t("Memory deleted"), realtimeSelectionRef.current.sceneId, decision);
    } catch (error) {
      if (!decision.inWorkspace()) return;
      if (isSessionAuthError(error)) {
        requireInteractiveSignIn(`Sign in required. ${errorMessage(error)}`);
        return;
      }
      const failure = action === "approve" ? t("Could not approve this memory: {0}", errorMessage(error)) : t("Could not delete this memory: {0}", errorMessage(error));
      setStatus(failure);
      refresh(fact.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false }).catch(() => undefined);
      return failure;
    } finally {
      decision.finish();
    }
  }

  function updateCampaignSessions(nextSessions: CampaignSessionInfo[]) {
    setSnapshot((current) => ({ ...current, campaignSessions: nextSessions }));
  }

  async function completeLiveCampaignSession(session: CampaignSessionInfo) {
    const request = currentWorkspaceRequestIdentity();
    const idempotencyKey = `campaign-session:complete:${session.id}:${session.updatedAt}`;
    try {
      const updated = await apiPost<CampaignSessionInfo>(`/api/v1/campaign-sessions/${session.id}/complete`, { notes: session.notes, expectedUpdatedAt: session.updatedAt }, { idempotencyKey });
      if (!workspaceIdentityIsCurrent(request)) return;
      setSnapshot((current) => ({
        ...current,
        campaignSessions: (current.campaignSessions ?? []).map((item) => item.id === updated.id ? updated : item)
      }));
      setStatus(t("{0} completed", updated.title));
    } catch (error) {
      if (!workspaceIdentityIsCurrent(request)) return;
      if (error instanceof ApiError && error.status === 409) {
        await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
        setStatus(t("Session changed elsewhere. The latest revision is loaded; review it in Session Desk before retrying completion."));
        return;
      }
      setStatus(t("Session completion failed: {0}", errorMessage(error)));
    }
  }

  function planSystemEncounter() {
    setCampaignSearchFocus(undefined);
    setEncounterBuilderOpen(true);
  }

  const placementScope = (id: string) => `encounter-monster-placement:${currentUserId}:${getSessionTransportEpoch()}:${campaignId}:${selectedScene?.id}:${id}`;

  async function createEncounterThreatTokens(plan: EncounterStagingPlan, signal: AbortSignal): Promise<Token[]> {
    if (!selectedScene || plan.sceneId !== selectedScene.id || realtimeSelectionRef.current.sceneId !== plan.sceneId) {
      throw new Error("Select the reviewed scene before placing encounter monsters.");
    }
    const targetScene = selectedScene;
    const scope = placementScope(plan.input.encounterId);
    const attempt = beginAppendMutation(scope, plan.input);
    encounterMonsterPlacementAttemptsRef.current.set(scope, { idempotencyKey: attempt.idempotencyKey, input: plan.input });
    const finish = () => {
      if (encounterMonsterPlacementAttemptsRef.current.get(scope)?.idempotencyKey === attempt.idempotencyKey) {
        encounterMonsterPlacementAttemptsRef.current.delete(scope);
      }
      completeAppendMutation(scope, attempt);
    };
    let placedTokens: Token[] = [];
    await runWorkspaceBoundAction(
      async (request) => {
        const cancelFromDialog = () => request.controller.abort();
        if (signal.aborted) cancelFromDialog();
        else signal.addEventListener("abort", cancelFromDialog, { once: true });
        try {
          return await apiPost<EncounterMonsterPlacementBatchResult>(
            `/api/v1/scenes/${targetScene.id}/encounter-monster-placements`,
            plan.input, { signal: request.controller.signal, idempotencyKey: attempt.idempotencyKey },
          );
        } catch (error) {
          if (error instanceof ApiError && error.status >= 400 && error.status < 500) finish();
          throw error;
        } finally {
          signal.removeEventListener("abort", cancelFromDialog);
        }
      },
      async (result) => {
        const createdTokens = result.placements.map((placement) => placement.sceneToken);
        placedTokens = createdTokens;
        finish();
        if (plan.recovering || realtimeSelectionRef.current.sceneId !== targetScene.id) {
          // A replay may predate later edits to these tokens. Read their current state.
          await refresh(targetScene.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
          return;
        }
        applySceneToSnapshot(result.scene);
        applyEncounterToSnapshot(result.encounter);
        const linkedSession = result.campaignSession;
        if (linkedSession) {
          setSnapshot((current) => ({
            ...current,
            campaignSessions: (current.campaignSessions ?? []).map((session) => session.id === linkedSession.id ? linkedSession : session)
          }));
        }
        for (const placement of result.placements) applyActorToSnapshot(placement.actor);
        applyTokensToSnapshot(createdTokens);
        pushBoardHistoryAction({ kind: "tokens.create", tokens: createdTokens });
        const lastToken = createdTokens.at(-1);
        if (lastToken) selectSingleToken(lastToken.id);
        setStatus(`Placed ${formatNumber(createdTokens.length)} encounter monster${createdTokens.length === 1 ? "" : "s"} on ${targetScene.name}`);
      }
    );
    return placedTokens;
  }

  async function spawnEncounterThreatTokens(plan: EncounterStagingPlan, signal: AbortSignal) {
    await createEncounterThreatTokens(plan, signal);
  }

  async function launchEncounterThreatTokens(plan: EncounterStagingPlan, partyActorIds: string[], signal: AbortSignal) {
    const { encounterId } = plan.input;
    if (activeCombat) throw new Error("End the active combat before launching another encounter.");
    if (!selectedScene) throw new Error("Select a scene before launching an encounter.");
    const partyTokens = partyActorIds.map((actorId) => selectedSceneTokens.find((token) => token.actorId === actorId && tokenLayer(token) !== "map"));
    const missingPartyActorIds = partyActorIds.filter((_actorId, index) => !partyTokens[index]);
    if (missingPartyActorIds.length > 0) {
      const missingNames = missingPartyActorIds.map((actorId) => snapshot.actors.find((actor) => actor.id === actorId)?.name ?? actorId);
      throw new Error(`Place selected party tokens before combat review: ${missingNames.join(", ")}.`);
    }
    const encounter = snapshot.encounters.find((entry) => entry.id === encounterId);
    if (!encounter || encounter.updatedAt !== plan.input.expectedEncounterUpdatedAt || plan.sceneId !== selectedScene.id) throw new Error("Reopen this encounter on the selected map before launching combat.");
    const request = currentWorkspaceRequestIdentity();
    const sceneId = selectedScene.id;
    const stillCurrent = () => !signal.aborted && workspaceIdentityIsCurrent(request) && realtimeSelectionRef.current.sceneId === sceneId;
    const placedTokens = await prepareEncounterCombatants(plan, () => createEncounterThreatTokens(plan, signal), stillCurrent);
    if (!placedTokens || !stillCurrent()) return;
    if (placedTokens.length === 0) throw new Error("No encounter combatants were placed.");
    const tokenIds = [...new Set([...partyTokens.flatMap((token) => token ? [token.id] : []), ...placedTokens.map((token) => token.id)])];
    selectCanvasTokens(tokenIds);
    setEncounterBuilderOpen(false);
    openEncounterCombatSetup(encounterId);
    setStatus(t("Prepared {0} combatants ({1} party, {2} hostile); review initiative to start.", formatNumber(tokenIds.length), formatNumber(partyTokens.length), formatNumber(placedTokens.length)));
  }

  const loreIsCurrent = () => sessionTransportEpoch === getSessionTransportEpoch() && workspaceRequestIsCurrent(campaignId, currentUserId);
  function applyWorldCampaignRevision(updatedAt: string) {
    if (!loreIsCurrent() || !snapshotRef.current.campaigns.some(item => item.id === campaignId && item.updatedAt < updatedAt)) return;
    invalidateInFlightRefreshes();
    setSnapshot(current => ({
      ...current,
      campaigns: current.campaigns.map(item => item.id === campaignId && item.updatedAt < updatedAt ? { ...item, updatedAt } : item)
    }));
  }
  const loreCallbacks = workspaceLoreCallbacks({
    current: loreIsCurrent,
    refresh: () => refresh(campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false }),
    reload: () => setLoreReloadVersion((version) => version + 1),
    status: setStatus,
  });
  const { selectedJournalId, selectJournal, selectedHandoutId, selectHandout } = useWorkspaceHistory({
    handouts,
    ready: workspaceReady && !sessionEntry && !blankCanvasDemoOpen, signedOut: authRequired && !blankCanvasDemoOpen,
    snapshot, currentUserId, campaignId, workspace: workspaceMode, sceneId: selectedScene?.id ?? "", sceneSwitchTarget,
    actorId: selectedActor?.id === selectedActorId ? selectedActorId : undefined, tab, inspectorVisible,
    accessibleScenes, canUsePrepWorkspace, canUseAiStudioWorkspace,
    // Same-document Back and Forward skip the notebook's beforeunload warning.
    blocked: () => Boolean(document.querySelector("dialog[open][data-unsaved-notebook]"))
      || blockCampaignSetupNavigation("following a link") || blockUnsavedSceneDraft("following a link"),
    denied: () => pushToast("This link is unavailable or you don’t have access.", "error"),
    selectCampaign: switchCampaign,
    selectScene(id) { resetSceneFilters(); selectScene(id, "all"); },
    openRoute({ workspace, target }, restoring) {
      playerPreview.close();
      setWorkspaceMode(workspace);
      if (workspace !== "live" && workspace !== "prep") return;
      if (target?.kind === "actor") selectActor(target.id);
      else if (target) selectInspectorTab(target.kind === "panel" ? target.id : target.kind === "handout" ? "handouts" : "journal");
      else {
        if (restoring && selectedActorId) selectSingleToken("");
        liveLayout.setFullPanel(false);
        setTab("actors");
        if (workspace === "prep" || shortPhone) showScene();
      }
    }
  });
  if (sessionEntry) return sessionEntry;
  if (loadPhase === "retry") return <WorkspaceLoading status={status} onRetry={() => {
    setLoadPhase("switching");
    setStatus(t("Loading campaign"));
    void refresh().catch(() => setStatus(t("Could not reach the campaign. Check your connection and try again.")));
  }} />;
  if (loadPhase === "switching") return <WorkspaceLoading status="Opening the selected table" />;
  if (!workspaceReady) return <WorkspaceLoading status={status} />;

  const characterTransferPanel = workspaceMode === "manage" && deviceSeat?.permissions.includes("actor.read") && (
    <DeferredPanel label={t("character transfers")}>
      <CharacterTransferPanel
        key={JSON.stringify([sessionTransportEpoch, campaignId, currentUserId, deviceSeat.id, deviceSeat.role, deviceSeat.createdAt, hasPermission("actor.update")])}
        campaignId={campaignId}
        currentUserId={currentUserId}
        actors={snapshot.actors}
        members={snapshot.members}
        canTransferCharacters={hasPermission("actor.update") || hasPermission("actor.updateOwned")}
        canShareCharacters={hasPermission("actor.update")}
        refreshSignal={characterTransferRevision}
        onActorUpdated={applyActorToSnapshot}
        onPendingCount={setCharacterTransferPendingCount}
      />
    </DeferredPanel>
  );
  const manageCategories = [
    { id: "account", label: blankCanvasDemoOpen ? t("Preferences") : t("Account"), description: blankCanvasDemoOpen ? t("Name, theme, dice and sound in this tab") : t("Profile, preferences, security, and character transfers"), icon: <UserCog size={16} />, badge: characterTransferPendingCount > 0 ? `${formatNumber(characterTransferPendingCount)} transfer` : snapshot.organizations.length > 0 ? formatNumber(snapshot.organizations.length) : undefined },
    { id: "campaign", label: t("Campaign"), description: blankCanvasDemoOpen ? t("Edit and download your table") : t("Create, edit, archive, and permissions"), icon: <Shield size={16} />, visible: canManageCampaignSettings, badge: selectedCampaign?.archivedAt ? "archived" : "active" },
    { id: "people", label: t("People"), description: t("Members, invites, and table joining"), icon: <UserPlus size={16} />, visible: canManagePeople && !blankCanvasDemoOpen, badge: formatNumber(campaignPeopleCount(snapshot.members)) },
    { id: "scenes", label: t("Scenes"), description: t("Scene creation, ordering, maps, and activation"), icon: <MapPin size={16} />, visible: canManageScenes, badge: formatNumber(accessibleScenes.length) },
    { id: "archives", label: t("Archives"), description: t("Portable exports, imports, and recovery"), icon: <Download size={16} />, visible: canManageArchives && !blankCanvasDemoOpen, badge: archiveReportReady ? "ready" : undefined },
    { id: "serverAdmin", label: t("Server Admin"), description: t("Operational admin tools"), icon: <UserCog size={16} />, visible: Boolean(snapshot.session?.serverAdmin), badge: adminSynced ? "synced" : undefined }
  ] satisfies Array<{ id: ManageCategoryId; label: string; description: string; icon: React.ReactNode; badge?: string; visible?: boolean }>;
  const visibleManageCategories = manageCategories.filter((category) => category.visible !== false);
  const activeManageCategory = visibleManageCategories.some((category) => category.id === manageCategory) ? manageCategory : (visibleManageCategories[0]?.id ?? "account");
  const accountOnlyManageMode = visibleManageCategories.length === 1 && visibleManageCategories[0]?.id === "account";
  const manageWorkspaceEyebrow = accountOnlyManageMode ? t("Account") : t("Manage");
  const manageWorkspaceHeading = accountOnlyManageMode ? (snapshot.session?.user.displayName ?? t("Account settings")) : (selectedCampaign?.name ?? t("Workspace settings"));
  const workspaceModeOptions = [
    { id: "live", label: t("Live Table"), icon: <Eye size={15} /> },
    ...(canUsePrepWorkspace ? [{ id: "prep" as const, label: t("Prep"), icon: <MapPin size={15} /> }] : []),
    ...(canUseAiStudioWorkspace ? [{ id: "ai" as const, label: t("AI Studio"), icon: <Sparkles size={15} /> }] : []),
    { id: "manage", label: accountOnlyManageMode ? t("Account") : t("Manage"), icon: accountOnlyManageMode ? <UserCog size={15} /> : <Boxes size={15} /> }
  ] satisfies Array<{ id: WorkspaceMode; label: string; icon: React.ReactNode }>;
  const sceneEditorNavigationBlocked = () => {
    return blockUnsavedSceneDraft("leaving Scene Manager");
  };
  const selectWorkspaceMode = (mode: WorkspaceMode) => {
    if (blockCampaignSetupNavigation("leaving campaign setup")) return false;
    if (mode !== "manage" && sceneEditorNavigationBlocked()) return false;
    setWorkspaceMode(mode);
    if (mode === "prep") setInspectorOpen(true);
    return true;
  };
  const selectManageCategory = (category: ManageCategoryId) => {
    if (blockCampaignSetupNavigation("leaving campaign setup")) return false;
    if (category !== "scenes" && sceneEditorNavigationBlocked()) return false;
    setManageCategory(category);
    return true;
  };
  const selectScene = (nextSceneId: string, worldId?: string) => {
    if (blockCampaignSetupNavigation("leaving campaign setup")) return false;
    const pending = sceneSwitchRef.current;
    if (pending?.sceneId === nextSceneId && pending.worldId === worldId) return true;
    if (nextSceneId !== sceneId && sceneEditorNavigationBlocked()) {
      setStatus(t("Save or discard scene changes before switching scenes"));
      return false;
    }
    if (blankCanvasDemoOpen || nextSceneId === sceneId) {
      sceneSwitchRef.current = undefined;
      setSceneSwitchTarget("");
      setSceneId(nextSceneId);
      if (worldId) setSelectedWorldId(worldId);
    } else {
      const intent = { sceneId: nextSceneId, worldId };
      sceneSwitchRef.current = intent;
      setSceneSwitchTarget(nextSceneId);
      const isCurrent = () => sceneSwitchRef.current === intent && workspaceRequestIsCurrent(campaignId, currentUserId);
      const canSelect = () => canCommitSceneSwitch(isCurrent() && realtimeSelectionRef.current.sceneId === sceneId, sceneDraftDirtyRef.current);
      void retrySceneSwitch(canSelect, () => refresh(campaignId, nextSceneId, { syncStatus: false, selectSceneOnLoad: canSelect, sceneWorldId: worldId }))
        .catch((error) => { if (isCurrent()) reportError(error); })
        .finally(() => { if (isCurrent()) { sceneSwitchRef.current = undefined; setSceneSwitchTarget(""); } });
    }
    if (workspaceMode === "prep" || shortPhone) showScene();
    return true;
  };
  function openSavedEncounter(id: string, stayLive = false) {
    const encounter = snapshot.encounters.find((entry) => entry.id === id && entry.campaignId === selectedCampaign?.id);
    if (!encounter) {
      setStatus(t("This encounter is no longer available. Refresh the campaign and choose a current encounter."));
      return;
    }
    setCampaignSearchFocus({ type: "encounter", title: encounter.name, target: { type: "encounter", id, systemId: encounter.systemId, sourceKind: "campaign" } });
    if (!stayLive && canUsePrepWorkspace) setWorkspaceMode("prep");
    setEncounterBuilderOpen(true);
    setStatus(t("Opening {0} in Encounter Builder", encounter.name));
  }

  function runSession(run: SessionRun) {
    if (!selectWorkspaceMode("live")) return;
    liveLayout.setFullPanel(false);
    if (liveLayout.phone) setInspectorOpen(false);
    showScene();
    setSessionRun(run);
  }

  const openCampaignSearchResult = (result: CampaignSearchResult) => {
    if (blockCampaignSetupNavigation("opening a search result") || sceneEditorNavigationBlocked()) return;
    const item = result.type === "item" ? snapshot.items.find((candidate) => candidate.id === result.target.id) : undefined;
    if (result.type === "item" && !item) {
      setStatus(t("{0} is no longer available. Campaign search has refreshed; choose a current result.", result.title));
      return;
    }
    const itemActorId = item?.actorId ?? result.target.actorId;
    if (result.type === "encounter") {
      openSavedEncounter(result.target.id);
      return;
    }
    const destination = campaignSearchDestination(result.type);
    if (destination.workspace === "prep" && !canUsePrepWorkspace && (result.type === "world" || result.type === "memory")) {
      setStatus(t("{0} is visible in search; its full workspace requires prep access", result.title));
      return;
    }
    const workspace = destination.workspace === "prep" && !canUsePrepWorkspace ? "live" : destination.workspace;
    if (!selectWorkspaceMode(workspace)) return;
    setCampaignSearchFocus(result);
    if (result.type === "world") {
      if (!worlds.some((world) => world.id === result.target.id)) {
        setCampaignSearchFocus(undefined);
        setStatus(t("{0} is no longer available. Refresh campaign search and try again.", result.title));
        return;
      }
      setSelectedWorldId(result.id);
      setSceneId(accessibleScenes.find((scene) => scene.worldId === result.id)?.id ?? "");
    } else if (result.type === "scene") {
      if (!accessibleScenes.some((scene) => scene.id === result.target.id)) {
        setCampaignSearchFocus(undefined);
        setStatus(t("{0} is no longer available to this seat. Campaign search has refreshed.", result.title));
        return;
      }
      if (!selectScene(result.id, result.worldId)) return;
    } else if (result.type === "actor") {
      if (!snapshot.actors.some((actor) => actor.id === result.target.id)) {
        setCampaignSearchFocus(undefined);
        setStatus(t("{0} is no longer available to this seat. Campaign search has refreshed.", result.title));
        return;
      }
      selectActor(result.id);
    } else if (result.type === "item") {
      const targetActor = itemActorId ? snapshot.actors.find((actor) => actor.id === itemActorId) : selectedActor ?? snapshot.actors[0];
      if (!targetActor) {
        setCampaignSearchFocus(undefined);
        setStatus(t("{0} is a loose campaign item, but no visible actor loadout is available for assignment.", result.title));
        return;
      }
      selectActor(targetActor.id);
    } else if (result.type === "handout") {
      if (!handouts.some((handout) => handout.id === result.id)) {
        setCampaignSearchFocus(undefined);
        setStatus(t("This handout is no longer available to this seat."));
        return;
      }
      selectHandout(result.id);
    } else if (result.type === "journal") {
      selectJournal(result.id);
    } else if (result.type === "compendium") {
      setCompendiumSearch(result.title);
    }

    selectInspectorTab(destination.tab);
    if (campaignSearchTypeHasRenderedAnchor(result.type)) {
      const request = currentWorkspaceRequestIdentity();
      setStatus(t("Opening {0} from campaign search", result.title));
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
        if (!workspaceIdentityIsCurrent(request)) return;
        const anchor = document.getElementById(campaignSearchAnchorId(result.type, result.id));
        if (!anchor) {
          setStatus(t("Opened {0} for {1}; the record is hidden by the current panel filters", destination.tab, result.title));
          return;
        }
        if (result.type === "handout" && anchor instanceof HTMLButtonElement) anchor.click();
        anchor.focus({ preventScroll: true });
        anchor.scrollIntoView({ block: "nearest" });
        setStatus(t("Opened {0} from campaign search", result.title));
      }));
      return;
    }
    setStatus(result.type === "item" && !itemActorId ? t("Opened loose item {0} in the loadout assignment control", result.title) : t("Opened {0} from campaign search", result.title));
  };
  const rollAudience = hasPermission("dice.roll") && diceVisibility !== "whisper"
    ? diceVisibility === "public" ? "Public" : "GM only" : undefined;
  const openMapTool = (open?: () => void) => open && (() => {
    if (workspaceMode !== "live" && workspaceMode !== "prep" && !selectWorkspaceMode("prep")) return;
    showScene();
    open();
  });
  function buildPaletteCommands() {
    const commands = workspaceCommands({
      mode: workspaceMode, prep: canUsePrepWorkspace, local: blankCanvasDemoOpen, hasPermission, campaignId, snapshot,
      scenes: accessibleScenes, workspaces: workspaceModeOptions, switchMode: selectWorkspaceMode,
      themeActionLabel, toggleTheme, dice3dActionLabel, toggleDice3d, focused: tableFocusMode,
      sidebar: smallMap || tableFocusMode ? undefined : railLayout,
      focus: workspaceMode === "live" && selectedScene ? toggleTableFocusMode : undefined,
      shortcuts: () => setShortcutOverlayOpen(true), soundboard: () => setAudioSoundboardOpen(true),
      tableCall: !playerPreview.open && hasPermission("chat.read") && hasPermission("chat.write") && callLink.snapshot().available ? callLink.open : undefined,
      dungeon: dungeon.open, geometry: openMapTool(geometry.open), mapMemory: openMapTool(openMapMemory), fogPresets: openMapTool(openFogPresets),
      createCharacter: () => void openCharacterCreator(), characterPlans: planLauncher,
      importCharacter: supportsCharacterFiles(activeSystemId) ? () => setCharacterImportOpen(true) : undefined,
      importMap: () => setUniversalVttImportOpen(true),
      macros: macroDesk.palette, formulas: savedDiceFormulas, rollAudience,
      destinations: paletteDestinations({
        mode: workspaceMode, seat: deviceSeat, snapshot, actor: selectedActor, token: selectedToken, scene: sceneSwitchTarget ? undefined : selectedScene, map: selectedMapAsset,
        prep: canUsePrepWorkspace, editing: sceneEditDirty, canPreview: canPreviewPlayer, canManagePartyRolls, openSetupWizard: openSetup, openPlayerPreview,
        open(target, { mode, tab }) {
          if (workspaceMode !== mode && !selectWorkspaceMode(mode)) return;
          if (mode === "manage" && !selectManageCategory("account")) return;
          if (tableFocusMode && !tab) exitTableFocusMode();
          liveLayout.setFullPanel(Boolean(tab && window.matchMedia("(max-width: 640px)").matches));
          if (tab) selectInspectorTab(tab);
          else if (mode !== "manage") showScene();
          palette.request(target);
        },
      }),
      runMacro: (id) => void macroDesk.runPalette(id).catch(reportError),
      showPanel(mode, next) {
        if (workspaceMode !== mode && !selectWorkspaceMode(mode)) return;
        liveLayout.setFullPanel(false);
        selectInspectorTab(next);
      },
      openScene(id) {
        const destination = sceneSelectionDestination(workspaceMode, canManageScenes);
        const filtered = !visibleScenes.some((scene) => scene.id === id);
        if (!selectScene(id, filtered ? "all" : undefined)) return;
        if (filtered) resetSceneFilters();
        if (!destination.manageCategory) liveLayout.setFullPanel(false);
        if (destination.manageCategory) setManageCategory(destination.manageCategory);
        if (destination.workspaceMode !== workspaceMode) selectWorkspaceMode(destination.workspaceMode);
      },
      switchCampaign,
      openActor(id) {
        if (workspaceMode !== "live" && workspaceMode !== "prep") setWorkspaceMode("live");
        selectActor(id);
      },
      openJournal(id) {
        setWorkspaceMode(canUsePrepWorkspace ? "prep" : "live");
        selectJournal(id);
        selectInspectorTab("journal");
      },
      openEncounter() {
        if (canUsePrepWorkspace) setWorkspaceMode("prep");
        setCampaignSearchFocus(undefined);
        setEncounterBuilderOpen(true);
      },
    });
    if (canUseAiAgent) commands.push({ id: "action:ai-agent", label: aiAgentOpen ? t("Close AI Agent") : t("Open AI Agent"), section: "Actions", keywords: "assistant bot help", open: () => setAiAgentOpen((open) => !open) });
    return commands;
  }
  const paletteCommands = commandPaletteOpen ? buildPaletteCommands() : [];
  const runPaletteCommand = (command: PaletteCommand) => {
    setCommandPaletteOpen(false);
    if (blockCampaignSetupNavigation("using another workspace command") || (command.navigates && sceneEditorNavigationBlocked())) return;
    if (rollAudience && command.formula) {
      setDiceFormula(command.formula);
      void rollDice(command.formula).catch(reportError);
    } else command.open?.();
  };
  const campaignSystemName = snapshot.systems.find((system) => system.id === selectedCampaign?.defaultSystemId)?.name ?? (selectedCampaign ? titleCaseLabel(selectedCampaign.defaultSystemId) : "No system");
  const showTableWorkspace = workspaceMode === "live" || workspaceMode === "prep";
  const contentWorkspace = workspaceMode === "prep" && ["sessions", "worlds", "handouts", "journal", "memory", "search", "compendium", "plugins"].includes(tab);
  const phonePanel = liveLayout.panelOnly && workspaceModeOptions.length === 2 && inspectorVisible;
  const splitPhone = liveLayout.phone && !shortPhone && workspaceMode === "live" && workspaceModeOptions.length === 2 && inspectorVisible;
  const sceneWorkspaceHidden = showTableWorkspace && ((contentWorkspace && !prepScenePreview) || shortPhone || phonePanel) && inspectorVisible;
  // The banner gives its room to the map, so it stays put wherever the map isn't showing.
  const bannerMinimized = bannerHidden && workspaceMode === "live" && showTableWorkspace && !sceneWorkspaceHidden;
  const showSceneTabs = workspaceMode !== "manage" && (workspaceMode !== "ai" || accessibleScenes.length > 1) && !sceneWorkspaceHidden && !(playingVault && accessibleScenes.length === 1);
  const showScenePrepControls = workspaceMode === "prep" && !sceneWorkspaceHidden;
  const canWorkOnCopy = showScenePrepControls && librarySeat && !sceneSwitchTarget && selectedScene?.campaignId === campaignId
    && selectedScene.active && canUpdateScenes && hasPermission("scene.create")
    && (hasPermission("scene.read") || selectedScene.permissions?.[currentUserId]?.includes("scene.read"));
  const canJumpToMap = showTableWorkspace && !sceneWorkspaceHidden && Boolean(selectedScene);
  const selectionStatus = selectedTokens.length > 1 && <MapSelectionStatus selectedCount={selectedTokens.length} onClear={clearTokenSelection} />;
  const inspectorTabId = "inspector-tab-" + tab;
  const prepOnMap = workspaceMode === "prep" && !sceneWorkspaceHidden && selectedScene;
  const workspaceEyebrow = workspaceMode === "ai" ? t("AI Studio") : workspaceMode === "manage" ? manageWorkspaceEyebrow
    : workspaceMode === "prep" ? [t("Prep"), prepOnMap ? inspectorVisible && t(inspectorPanelNames[tab]) : selectedScene?.name].filter(Boolean).join(" · ") : campaignSystemName;
  const workspaceHeading = workspaceMode === "manage" ? (visibleManageCategories.find((category) => category.id === activeManageCategory)?.label ?? manageWorkspaceHeading)
    : workspaceMode === "ai" ? t("AI Studio") : workspaceMode === "live" ? selectedScene?.name ?? t("Your live table")
    : prepOnMap ? prepOnMap.name : t(inspectorPanelNames[tab]);
  const rosterControls = {
    roster, inventory, selectActor, selectedId: selectedActor?.id, turnActorId: currentTurnCombatant?.actorId, viewerId: currentUserId,
    manageCombat: hasPermission("combat.manage"),
    allowPlacement: Boolean(selectedScene && !sceneWorkspaceHidden && !playerPreview.open && !gridCalibrationOpen && !annotationTool && !fogBrushMode && hasPermission("token.create")),
  };
  const showSceneSelectionControls = (workspaceMode === "prep" && sceneManagementOpen) || (workspaceMode === "manage" && activeManageCategory === "scenes");
  const canSelectPrepScenes = showSceneSelectionControls && hasPermission("scene.update");
  const canQuickCreateScene = workspaceMode === "prep" && hasPermission("scene.create");
  const canQuickDeleteScenes = workspaceMode === "prep" && sceneManagementOpen && hasPermission("scene.delete") && accessibleScenes.length > 1;
  const showQuickCreate = showTableWorkspace && !sceneWorkspaceHidden && hasPermission("token.create");
  const encounterBuilderSystem = snapshot.systems.find((item) => campaignSearchFocus?.type === "encounter" && item.id === campaignSearchFocus.target.systemId) ?? snapshot.systems.find((item) => item.active) ?? snapshot.systems[0];
  const inspectorTabs = workspaceInspectorTabs[workspaceMode === "ai" ? "manage" : workspaceMode];
  const liveMember = !blankCanvasDemoOpen && !playerPreview.open && currentMember?.campaignId === campaignId &&
    snapshot.session?.user.id === currentUserId ? currentMember : undefined;
  const chatElement = <ChatRail {...chatActions}
    localDemo={blankCanvasDemoOpen}
    outbox={liveMember ? outbox : undefined}
    onExportHistory={liveMember?.permissions.includes("chat.read") ? exportChatHistory : undefined}
    cardDecks={liveMember ? snapshot.cardDecks : undefined}
    macroTools={macroDesk.controls}
    docked={liveLayout.docked} onDamageRoll={rollDamage.open}
    onPin={liveLayout.canPin ? () => {
      liveLayout.togglePin();
      selectInspectorTab(liveLayout.docked ? "chat" : "actors");
      window.requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".chat-pin:not([inert] *)")?.focus());
    } : undefined}
    campaignId={campaignId} currentUserId={currentUserId} messages={snapshot.chat} rolls={snapshot.rolls} concealedRollIds={concealedRollIds}
    members={snapshot.members} presences={snapshot.presences} scenes={snapshot.scenes}
    diceFormula={diceFormula} setDiceFormula={setDiceFormula} diceVisibility={diceVisibility} setDiceVisibility={setDiceVisibility}
    tables={blankCanvasDemoOpen || currentMember?.campaignId !== campaignId || snapshot.session?.user.id !== currentUserId ? undefined : snapshot.rollableTables}
    canManageTables={hasPermission("campaign.update")} canAuditDice={Boolean(liveMember) && canManagePartyRolls && hasPermission("actor.readPrivate")} canWrite={hasPermission("chat.write")} canModerate={hasPermission("chat.moderate")} canRollDice={hasPermission("dice.roll")}
    dice3dEnabled={dice3dEnabled} onToggleDice3d={toggleDice3d} notificationPreference={playPreferences.chatNotifications}
    connectionState={realtimeUiState} />
  const aiPanelElement = (
    <DeferredPanel label={t("AI Studio")}><LazyAiPanel
      campaignId={blankCanvasDemoOpen ? undefined : selectedCampaign?.id}
      onSignIn={blankCanvasDemoOpen ? exitBlankCanvasDemo : undefined}
      onSetUp={openSetup}
      canManagePolicy={hasPermission("campaign.update")}
      campaignUpdatedAt={selectedCampaign?.updatedAt}
      onModelChanged={() => { setStatus(t("AI model changed")); refresh(campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false }).catch(reportError); }}
      approvalMode={aiAgentApprovalMode}
      setApprovalMode={setAiAgentApprovalMode}
      studio={aiStudio}
      playback={playback}
      scene={selectedScene}
      selectedToken={selectedToken}
      tokens={selectedSceneTokens}
      tokensWithoutArt={selectedSceneTokensNeedingArt}
      selectToken={selectSingleToken}
      party={partyActors}
      openScene={(id) => {
        // Another GM can undo the encounter while Studio is still applying its artwork.
        if (!snapshotRef.current.scenes.some((scene) => scene.id === id)) return;
        if (selectWorkspaceMode(canUsePrepWorkspace ? "prep" : "live") && selectScene(id, "all")) showScene();
      }}
      replayAiThread={replayAiThread}
      retryAiToolCall={retryAiToolCall}
      proposals={aiResults.proposals}
      records={snapshot}
      accessibleScenes={accessibleScenes}
      memory={aiResults.memory}
      aiThreads={snapshot.aiThreads}
      aiUsage={snapshot.aiUsage}
      aiToolCalls={snapshot.aiToolCalls}
      decideResult={(proposal, action) => decideProposal(proposal, action, "studio")}
      savingResult={snapshot.proposals.some((proposal) => decidingProposalIds.has(proposal.id) && (proposal.status === "pending" || proposal.status === "approved"))}
      revertProposal={revertProposalReview}
      decideMemory={decideMemory}
      decidingMemoryIds={decidingMemoryIds}
      can={{
        encounter: (["ai.proposeChanges", "combat.manage", "scene.create", "actor.create", "token.create"] as const).every(hasPermission),
        map: (["ai.proposeChanges", "scene.create", "scene.update"] as const).every(hasPermission),
        token: (["ai.proposeChanges", "scene.create", "token.update"] as const).every(hasPermission),
        sound: (["ai.use", "ai.proposeChanges", "scene.create"] as const).every(hasPermission),
        recap: hasPermission("ai.proposeChanges") && hasPermission("journal.create"),
        memory: hasPermission("ai.proposeChanges"),
      }}
      canPropose={hasPermission("ai.proposeChanges")}
      canApply={hasPermission("ai.applyChanges")}
      canRevert={!blankCanvasDemoOpen && hasPermission("ai.applyChanges")}
    /></DeferredPanel>
  );



  const accountOpen = workspaceMode === "manage" && activeManageCategory === "account";
  const demoSessionPicker = import.meta.env.DEV && snapshot.members.some((member) => member.user.id.startsWith("usr_demo_")) && (
    <label className="session-switcher">
      <span>{t("Session user")}</span>
      <select aria-label={t("Session user")} value={currentUserId} disabled={blankCanvasDemoOpen} onChange={(event) => switchSession(event.target.value).catch(reportError)}>
        {snapshot.members.map((member) => (
          <option key={member.id} value={member.user.id}>
            {member.user.displayName} - {member.role}
          </option>
        ))}
      </select>
    </label>
  );
  const quickActions = (
    <div className="rail-quick-actions">
      {snapshot.session?.user && <button className="icon-button" type="button" aria-label={interfaceSounds.enabled ? t("Mute interface sounds") : t("Unmute interface sounds")} aria-pressed={interfaceSounds.enabled} onClick={toggleInterfaceSounds}><Music size={15} aria-hidden="true" /></button>}
      <button className="icon-button" type="button" title={themeTitle} aria-label={t("Switch color theme")} onClick={toggleTheme}>
        {uiTheme === "midnight" ? <Moon size={15} /> : <Flame size={15} />}
      </button>
      <button className="command-palette-trigger" type="button" title={t("Find tools and records (Ctrl+K)")} aria-label={t("Open command palette · Find tools")}
        aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k" onClick={() => setCommandPaletteOpen(true)}>
        <Search size={15} aria-hidden="true" /><span>{t("Find tools")}</span><kbd aria-hidden="true">{t("Ctrl K")}</kbd>
      </button>
    </div>
  );

  return (
    <PaletteLaunch.Provider value={palette.current}>
    <ChatCorrections.Provider value={chatCorrections.subscribe}>
    <AreaSpellTable seat={workspaceMode === "live" && !waitingForSight && !sceneSwitchTarget ? deviceSeat : undefined}
      epoch={sessionTransportEpoch} scene={selectedScene} selectedTokenId={selectedTokenId} snapshot={snapshot}
      visionStore={visionStore} refresh={refreshTable} onUndo={setLastDndRulesUndo}>
    {rollDamage.dialog}
    {reviewDialog}
    {boardImages.dialog}
    {sceneMapPreparation.dialog}
    {playerPresentation.dialog}
    {lampTools.dialog}
    <RetryableActionNotice
      operation={campaignAction.operation}
      onRetry={campaignAction.retryAction ? () => void campaignAction.retryAction?.() : undefined}
      onDismiss={campaignAction.clearAction}
      className="global-action-failure"
    />
    {aiSignInDialog}
    {setup.step && selectedCampaign && <DeferredPanel label={t("setup wizard")}><LazySetupWizard key={campaignId} campaignId={campaignId} campaignName={selectedCampaign.name}
      admin={Boolean(snapshot.session?.serverAdmin)} quiet={!interfaceSounds.enabled} step={setup.step} onStep={setup.setStep} onClose={() => setup.setStep("")} /></DeferredPanel>}
    <main className="shell" aria-label={t("OpenTabletop workspace")} aria-busy={realtimeUiState === "syncing"} inert={realtimeUiState === "syncing" ? true : undefined} data-table-focus={tableFocusMode ? "true" : undefined} {...railLayout.shellProps}
      data-vault-guide={adventure ? adventure.collapsed ? "collapsed" : "expanded" : undefined}
      data-vault-hidden={adventure && sceneWorkspaceHidden ? "true" : undefined}>
      {showTableWorkspace && inspectorVisible && <TableSkipLink targetId={inspectorTabId}>{t("Skip to inspector")}</TableSkipLink>}
      {canJumpToMap && <TableSkipLink targetId="table-battle-map">{t("Skip to map")}</TableSkipLink>}
      {!tableFocusMode && <RailResizeHandle layout={railLayout} />}
      <aside id="workspace-sidebar" className={`rail rail-${workspaceMode}${workspaceMode === "manage" ? "" : " rail-play"}`}>
        <div className="brand-block">
          <div>
            <div className="brand">{t("OpenTabletop")}</div>
          </div>
          {quickActions}
          <RailToggle layout={railLayout} />
        </div>
        {blankCanvasDemoOpen && (
          <section className="demo-mode-banner" aria-label={t("Demo mode")}>
            <span>{t(blankCanvasDemoNotice)}</span>
            <button className="ghost-button small" type="button" onClick={exitBlankCanvasDemo}>
              {t("Exit")}
            </button>
          </section>
        )}
        <WorkspaceCampaignSwitcher
          campaigns={snapshot.campaigns}
          campaignId={campaignId}
          onSelectCampaign={(campaign) => {
            if (blockCampaignSetupNavigation("switching campaigns")) return;
            if (sceneEditorNavigationBlocked()) return;
            switchCampaign(campaign.id);
          }}
        />
        {!accountOpen && demoSessionPicker}
        <div className="rail-mode workspace-mode-switcher" role="group" aria-label={t("Workspace mode")}>
          {workspaceModeOptions.map((mode) => (
            <button ref={(element) => { workspaceModeButtonRefs.current[mode.id] = element; }} className={workspaceMode === mode.id ? "ghost-button active" : "ghost-button"} key={mode.id} type="button" aria-label={mode.label} aria-pressed={workspaceMode === mode.id} title={mode.label} onClick={() => selectWorkspaceMode(mode.id)}>
              {mode.icon}
              {(mode.id === "live" || mode.id === "ai") ? <>
                <span className="rail-utility-label-full">{mode.label}</span>
                <span className="rail-utility-label-compact" aria-hidden="true">{mode.id === "live" ? t("Live") : t("AI")}</span>
              </> : mode.label}
            </button>
          ))}
          {workspaceMode === "live" && workspaceModeOptions.length === 2 && (
            <PhonePanels current={inspectorVisible ? tab : undefined} short={shortPhone}
              choose={(next) => { liveLayout.setFullPanel(true); selectInspectorTab(next); }} />
          )}
        </div>
        <div className="rail-utilities-heading" aria-hidden="true">{t("Utilities")}</div>
        {(!blankCanvasDemoOpen || playingVault) && <RailUtilityButton label={playingVault ? t("Hero voices") : canUpdateScenes ? t("Soundboard") : t("Table audio")} compact="Audio" icon={<Music size={16} />} open={audioSoundboardOpen}
          title={playback.muted ? t("Audio muted on this device") : undefined} onClick={() => setAudioSoundboardOpen((open) => !open)} />}
        <RailTools quickActions={quickActions}>
          {window.otteDesktop && <DeferredPanel label={t("desktop host")} compact>
            <LazyDesktopHost desktop={window.otteDesktop} inviteToken={inviteToken} onStatus={setStatus} onError={reportError} />
          </DeferredPanel>}
          {canUseAiAgent && (
            <button ref={aiAgentToggleRef} className={aiAgentOpen ? "ai-agent-toggle active" : "ai-agent-toggle"} type="button" onClick={() => aiAgentOpen ? closeAiAgent() : openAiAgent()} aria-label={t("AI Agent")} title={t("AI Agent")} aria-expanded={aiAgentOpen}>
              <Bot size={16} />
              <span className="ai-agent-toggle-label ai-agent-toggle-label-full">{t("AI Agent")}</span>
              <span className="ai-agent-toggle-label ai-agent-toggle-label-compact" aria-hidden="true">
                {t("AI")}
              </span>
            </button>
          )}
          {!blankCanvasDemoOpen && canPreviewPlayer && hasPermission("scene.update") && (
            <TableDisplayControls campaignId={campaignId} viewerId={currentUserId} revision={snapshot} visible={showTableWorkspace && !playerPreview.open} />
          )}
          <CampaignCallControl key={`${campaignId}:${currentUserId}:${sessionTransportEpoch}`} campaignId={campaignId} />
          {liveMember && hasPermission("chat.read") && hasPermission("chat.write") && (
            <NativeCallControl key={JSON.stringify(["native", campaignId, currentUserId, sessionTransportEpoch, liveMember.id, liveMember.role, liveMember.createdAt])}
              seat={liveMember} link={callLink} campaign={selectedCampaign?.name ?? "This table"} />
          )}
          {!tableFocusMode && lastDndRulesUndo && (
            <button className="ghost-button small" type="button" onClick={() => void undoLastDndRulesMutation()}>
              <RotateCcw size={14} /> {t("Undo last D&D rules change")}
            </button>
          )}
        </RailTools>
        {showTableWorkspace && <>
        <section className="party-rail" aria-label={t("Party")}>
          <div className="operator-heading">
            <div className="section-title">{t("Party")}</div>
            {planButton}
            {!blankCanvasDemoOpen && supportsCharacterFiles(activeSystemId) && hasPermission("actor.read") && (
              <button className="icon-button" type="button" aria-label={t("Import character")} title={t("Import character")} onClick={() => setCharacterImportOpen(true)}><Upload size={14} /></button>
            )}
            {hasPermission("actor.create") ? (
              <button className="icon-button" type="button" aria-label={t("Open character creator")} title={t("Create a character")} onClick={() => void openCharacterCreator()}>
                <UserPlus size={14} />
              </button>
            ) : !planButton && (
              <span>{t("{0} actors", formatNumber(partyActors.length))}</span>
            )}
          </div>
          <ActorRailList {...rosterControls}>
            <div className="party-empty-state">
              <p className="account-summary">{t("No party actors yet.")}</p>
              {hasPermission("actor.create") && (
                <button className="ghost-button small" type="button" aria-label={t("Open character creator from party rail")} onClick={() => void openCharacterCreator()}>
                  <UserPlus size={14} /> {t("Open character creator")}
                </button>
              )}
            </div>
          </ActorRailList>
        </section>
        <section className="party-rail adversary-rail" aria-label={t("Adversaries")}>
          <div className="operator-heading">
            <div className="section-title">{t("Adversaries")}</div>
            <span>{t("{0} actors", formatNumber(adversaryActors.length))}</span>
          </div>
          <ActorRailList {...rosterControls} adversaries>
            <EmptyState icon={<Swords size={17} />} text={hasPermission("actor.create") ? "No adversaries yet." : "No visible adversaries."} action={hasPermission("actor.create") ? { label: "Add from compendium", run: () => selectInspectorTab("compendium") } : undefined} />
          </ActorRailList>
        </section>
        </>}
        <section className="rail-admin" hidden={workspaceMode !== "manage"} aria-label={t("Manage workspace panel")}>
          <div className="manage-drawer-heading">
            <div>
              <div className="section-title">{manageWorkspaceEyebrow}</div>
              <strong>{manageWorkspaceHeading}</strong>
            </div>
            <button className="ghost-button manage-drawer-close" type="button" onClick={() => selectWorkspaceMode("live")}>
              <X size={16} /> {t("Close")}
            </button>
          </div>
          <nav className="manage-category-list" aria-label={t("Manage sections")}>
            {visibleManageCategories.map((category) => (
              <button
                className={category.id === activeManageCategory ? "manage-category-button active" : "manage-category-button"}
                key={category.id}
                type="button"
                aria-current={category.id === activeManageCategory ? "page" : undefined}
                title={category.description}
                onClick={() => selectManageCategory(category.id)}
              >
                {category.icon}
                <span>
                  <strong>{category.label}</strong>
                  <small>{category.description}</small>
                </span>
                {category.badge && <em>{category.badge}</em>}
              </button>
            ))}
          </nav>
          <div className="manage-category-content">
            {profileUser && <TextSizePreference key={profileUser.id} user={profileUser} localDemo={blankCanvasDemoOpen} visible={accountOpen} />}
            {activeManageCategory === "account" && (
              <div className="manage-card-grid">
                {accountOpen && demoSessionPicker}
                {accountOpen && !blankCanvasDemoOpen && !canManagePeople && renderJoinDrawer(reportError, personalNotes.temporaryNotebook)}
                {profileUser && <DeferredPanel label={t("preferences")}><ProfilePreferences key={profileUser.id} user={profileUser} sync={syncPreferences} localDemo={blankCanvasDemoOpen} onSave={saveProfilePreferences} /></DeferredPanel>}
                {profileUser && !blankCanvasDemoOpen && <PushNotifications key={"push:" + profileUser.id} push={pushDevice} />}
                {deviceSeat && <DeferredPanel label={t("device storage")}>
                  <LazyDeviceStoragePanel key={JSON.stringify([campaignId, currentUserId, deviceSeat.id, deviceSeat.role, deviceSeat.createdAt])}
                    seat={deviceSeat} apiBase={apiBase} campaignName={selectedCampaign?.name ?? "this campaign"} />
                </DeferredPanel>}
                {!blankCanvasDemoOpen && characterTransferPanel}
                {!blankCanvasDemoOpen && renderAccountSettings({
                  currentUserId, activeOrganizationId, activeOrganization, submitLogout,
                  temporaryNotebook: personalNotes.temporaryNotebook,
                  onSso: ssoEnabled ? () => startSso().catch(reportError) : undefined
                })}
                {selectedCampaign && !canManageCampaignSettings && <DeferredPanel label={t("first session checklist")}><LazyFirstSessionSetupChecklist actors={snapshot.actors} currentUserId={currentUserId} canManage={false} canCreateCharacter={hasPermission("actor.create")} memberCount={snapshot.members.length} pendingInviteCount={0} scenes={snapshot.scenes} tokens={snapshot.tokens} encounterCount={snapshot.encounters.length} onOpen={openFirstSessionSetupStep} /></DeferredPanel>}
              </div>
            )}
            {activeManageCategory === "campaign" && (
              <div className="manage-card-grid manage-campaign-grid">
                {!selectedCampaign && !blankCanvasDemoOpen && renderFirstArchiveImport()}
                {!blankCanvasDemoOpen && renderCampaignSetup(selectedCampaign, reportError)}
                {selectedCampaign && !blankCanvasDemoOpen && <DeferredPanel label={t("first session checklist")}><LazyFirstSessionSetupChecklist actors={snapshot.actors} currentUserId={currentUserId} canManage canCreateCharacter={hasPermission("actor.create")} memberCount={snapshot.members.length} pendingInviteCount={pendingInviteCount} scenes={snapshot.scenes} tokens={snapshot.tokens} encounterCount={snapshot.encounters.length} onOpen={openFirstSessionSetupStep} /></DeferredPanel>}
                {renderCampaignSettings({ currentUserId, snapshot, hasPermission, campaignAction, reportError })}
              </div>
            )}
            {activeManageCategory === "people" && (
              <div className="manage-card-grid manage-people-grid">
                {renderCampaignPeople({ selectedCampaign, hasPermission })}
                {currentMember && ["owner", "gm", "assistant_gm"].includes(currentMember.role) && hasPermission("actor.update") && hasPermission("token.update") && <CharacterClaimPanel key={campaignId + currentUserId} campaignId={campaignId} managing snapshot={snapshot} onChoose={(option, key) => chooseCharacter(option, key, true)} />}
                {characterTransferPanel}
                {workspaceMode === "manage" && renderJoinDrawer(reportError, personalNotes.temporaryNotebook)}
              </div>
            )}
            {activeManageCategory === "scenes" && (
              <div className="manage-scene-grid"><div className="manage-scene-layout">
                {renderSceneFilters({
                  mode: "manage", sceneEditDirty, reportError, selectScene, canSelectPrepScenes,
                  assets: snapshot.assets, importMap: blankCanvasDemoOpen ? undefined : () => setUniversalVttImportOpen(true),
                  creation: hasPermission("scene.create") && renderSceneCreation(campaignMapAssets, reportError, dungeon.button)
                })}
                <div className="manage-scene-side">
                {renderSceneEditor({ snapshot, activeScene, selectedMapAsset, campaignMapAssets, annotationExpiryNow, reportError, upload: <SceneMapUpload selectedScene={selectedScene} hasPermission={hasPermission} uploadMap={tableAssets.uploadMap} setStatus={setStatus} /> })}
                {!blankCanvasDemoOpen && selectedScene && hasPermission("scene.update") && (
                  <DeferredPanel label={t("scene access")}>
                    <LazySceneDelegationPanel
                      key={`scene-delegation:${selectedScene.id}:${currentUserId}`}
                      scene={selectedScene}
                      members={snapshot.members}
                      currentUserId={currentUserId}
                      onSceneChange={applySceneToSnapshot}
                      onStatus={setStatus}
                    />
                  </DeferredPanel>
                )}
                </div></div>
              </div>
            )}
            {activeManageCategory === "archives" && (
              <div className="manage-card-grid">
                {renderArchivesPanel({ snapshot, handouts, reportError })}
              </div>
            )}
            {activeManageCategory === "serverAdmin" && (
              <div className="manage-admin-panel">
                {adminPanel}
              </div>
            )}
          </div>
        </section>
        {!tableFocusMode && <div className="status" role="status" aria-live="polite" aria-atomic="true">{t(status)}</div>}
      </aside>

      {tableFocusMode && <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{t(status)}</div>}

      <section className="workspace">
        <header className="topbar" data-minimized={bannerMinimized || undefined}>
          <WorkspaceHeading
            campaignName={selectedCampaign?.name}
            workspaceEyebrow={workspaceEyebrow}
            heading={workspaceHeading}
            realtimeUiState={realtimeUiState}
            sessionPulseStatus={sessionPulseStatus}
            onlineParticipantLabel={onlineParticipantLabel}
            onlineCount={snapshot.presences.length}
            localDemo={blankCanvasDemoOpen}
            sceneActive={(canManageScenes || openPlayerPreview) && selectedScene && showTableWorkspace && !sceneWorkspaceHidden ? selectedScene.active : undefined}
            onViewAsPlayer={openPlayerPreview}
            onWorkOnCopy={canWorkOnCopy ? () => void duplicateSelectedScene().catch(reportError) : undefined}
            copyDisabled={sceneEditDirty || sceneLibrary.sceneDuplicationBusy || playerPreview.open}
          />
          {workspaceMode === "live" && liveMember && <LiveTableActions
            onReviewCombat={reviewCombat}
            catchUp={{ epoch: sessionTransportEpoch, connected: realtimeUiState === "connected", concealedRollIds, selectInspectorTab, selectJournal, selectHandout, selectScene }}
            key={`${campaignId}:${currentUserId}:${liveMember.role}`}
            member={liveMember} snapshot={snapshot} canManage={canManagePartyRolls}
            table={tableSignals} sceneId={selectedScene?.id} showMap={sceneWorkspaceHidden ? toggleInspector : undefined}
            canRoll={hasPermission("dice.roll") && hasPermission("actor.read")}
            onUpdate={applyTableTools}
            onRefresh={async () => { if (workspaceRequestIsCurrent(campaignId, currentUserId)) await refresh(campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false }); }}
          />}
          {showTableWorkspace && <WorkspaceViewControls
            shortPhone={shortPhone}
            contentWorkspace={contentWorkspace}
            inspectorVisible={inspectorVisible}
            prepScenePreview={prepScenePreview}
            chatUnreadCount={chatUnreadCount}
            onToggleScenePreview={() => setPrepScenePreview((shown) => !shown)}
            onToggleInspector={toggleInspector}
            banner={workspaceMode === "live" && !sceneWorkspaceHidden ? { hidden: bannerMinimized, toggle: toggleBanner } : undefined}
          />}
          <div className="workspace-scene-tools" hidden={!showScenePrepControls}>
            <div className="button-row prep-primary-actions" aria-label={t("Primary preparation actions")} inert={Boolean(sceneSwitchTarget)}>
              {showScenePrepControls && !blankCanvasDemoOpen && hasPermission("scene.create") && <button className="ghost-button" type="button" disabled={sceneEditDirty} onClick={() => setUniversalVttImportOpen(true)}><Upload size={14} aria-hidden="true" /> {t("Import map")}</button>}
              {/* Photo and tracing controls also own palette actions and open editors. */}
              {!blankCanvasDemoOpen && !playerPreview.open && selectedCampaign && hasPermission("scene.create") &&
                <PhotoMapLauncher key={`${campaignId}:${currentUserId}:${getSessionTransportEpoch()}`} disabled={sceneEditDirty} campaignId={campaignId}
                  campaignUpdatedAt={selectedCampaign.updatedAt} onImported={finishMapImport} refresh={async () => { await refresh(); }} />}
              {showScenePrepControls && hasPermission("combat.manage") && (
                <button className="ghost-button" type="button" onClick={planSystemEncounter}>
                  <Swords size={14} /> {t("Encounters")}
                </button>
              )}
              {showScenePrepControls && <ScenePartyPlacementControl scene={selectedScene} partyActors={partyActors} tokens={snapshot.tokens} canCreateToken={hasPermission("token.create")} busy={campaignAction.operation?.kind === "pending"} onPlaceMissingParty={(placementAttemptId) => { if (!selectedScene) return; showScene(); const current = snapshotRef.current; const targetScene = current.scenes.find((scene) => scene.id === selectedScene.id) ?? selectedScene; void campaignAction.runAction(`Place missing party on ${targetScene.name}`, () => runWorkspaceBoundAction((request) => placeMissingPartyTokens({ scene: targetScene, partyActors: campaignParty(current.actors, current.tokens), tokens: current.tokens, placementAttemptId, createToken: (options) => createToken(options, request) }), ({ placed, sceneName }) => setStatus(placed === 0 ? t("Every party actor already has a token on {0}", sceneName) : `Placed ${placed} missing party ${placed === 1 ? "token" : "tokens"} on ${sceneName}`))); }} />}
              {showScenePrepControls && selectedScene && selectedScene.gridType !== "gridless" && hasPermission("scene.update") && (
                <button className={gridCalibrationOpen ? "ghost-button active" : "ghost-button"} type="button" aria-expanded={gridCalibrationOpen} onClick={() => { const next = !gridCalibrationOpen; setGridCalibrationOpen(next); if (next) { showScene(); setFogBrushMode(null); setAnnotationTool(null); setAnnotationPanelOpen(false); } }}>
                  <Crosshair size={14} /> {t("Calibrate grid")}
                </button>
              )}
              {geometry.controls}
            </div>
            {showScenePrepControls && <details className="scene-management-disclosure" open={sceneManagementOpen} onToggle={(event) => setSceneManagementOpen(event.currentTarget.open)}>
              <summary aria-controls="scene-management-tools">
                <Layers size={14} aria-hidden="true" /> {t("Manage scenes")}
                {selectedPrepScenes.length > 0 && <span>{t("{0} selected", formatNumber(selectedPrepScenes.length))}</span>}
                {visibleScenes.length < accessibleScenes.length && <span>{t("{0} shown", formatNumber(visibleScenes.length))}</span>}
                <ChevronDown size={14} aria-hidden="true" />
              </summary>
              {dungeon.button}
              {renderSceneFilters({ mode: "prep", sceneEditDirty, reportError })}
            </details>}
          </div>
          {showSceneTabs && <WorkspaceSceneTabs
            visibleScenes={visibleScenes}
            assets={snapshot.assets}
            sceneId={sceneId}
            selectedPrepSceneIds={selectedPrepSceneIds}
            accessibleSceneCount={accessibleScenes.length}
            canSelectPrepScenes={canSelectPrepScenes}
            canQuickCreateScene={canQuickCreateScene}
            canQuickDeleteScenes={canQuickDeleteScenes}
            onSelectScene={selectScene}
            onToggleSceneSelection={togglePrepSceneSelection}
            onDeleteScene={openSceneDeleteReview}
            onCreateScene={(scene) => { void createScene({ insertBeforeScene: scene, active: false, source: "prep" }).catch((error) => reportError(error)); }}
          />}
          {showQuickCreate && !quickCreateOpen && (
            <button className="ghost-button quick-create-toggle" type="button" aria-expanded={false} onClick={toggleQuickCreate}>
              <Plus size={15} /> <span>{t("Token")}</span> <ChevronDown size={14} aria-hidden="true" />
            </button>
          )}
          {showQuickCreate && quickCreateOpen && <form
            className="quick-create-form"
            onSubmit={(event) => {
              event.preventDefault();
              createToken().catch((error) => reportError(error));
            }}
          >
            <input aria-label={t("Token name")} value={newTokenName} placeholder={t("Token name")} onChange={(event) => setNewTokenName(event.target.value)} />
            <select aria-label={t("Token actor")} value={newTokenActorId} onChange={(event) => setNewTokenActorId(event.target.value)}>
              <option value="">{t("No actor")}</option>
              {snapshot.actors.map((actor) => (
                <option key={actor.id} value={actor.id}>
                  {actor.name}
                </option>
              ))}
            </select>
            <select aria-label={t("Token disposition")} value={newTokenDisposition} onChange={(event) => setNewTokenDisposition(event.target.value as Token["disposition"])}>
              <option value="friendly">{t("Friendly")}</option>
              <option value="neutral">{t("Neutral")}</option>
              <option value="hostile">{t("Hostile")}</option>
            </select>
            <select aria-label={t("Token footprint")} value={newTokenFootprintCells} onChange={(event) => setNewTokenFootprintCells(Math.max(1, Number(event.target.value) || 1))}>
              <option value={1}>1x1</option>
              <option value={2}>2x2</option>
              <option value={3}>3x3</option>
              <option value={4}>4x4</option>
            </select>
            <button className="primary-button" type="submit" disabled={!hasPermission("token.create")} title={hasPermission("token.create") ? t("Create token") : t("Requires token.create")}>
              <Plus size={16} /> {t("Token")}
            </button>
            <button className="icon-button quick-create-close" type="button" aria-label={t("Collapse token creation")} title={t("Collapse token creation")} onClick={toggleQuickCreate}>
              <X size={15} />
            </button>
          </form>}
        </header>

        {liveCampaignSession && workspaceMode !== "manage" && !playerPreview.open && !tableFocusMode && (
          <div className="session-strip"><DeferredPanel label={t("live session")}>
            <LiveSessionBanner
              session={liveCampaignSession}
              livePlan={livePlan}
              sceneName={activeScene?.name}
              canComplete={hasPermission("campaign.update")}
              canOpen={canUsePrepWorkspace}
              tools={deviceSeat && hasPermission("campaign.update") && workspaceMode === "live" ? {
                member: deviceSeat, snapshot, handouts, run: sessionRun, scenes: accessibleScenes, sceneId: selectedScene?.id,
                canRequestRoll: canManagePartyRolls, dnd: activeSystemId === "dnd-5e-srd",
                onRun: runSession, onChange: setSessionRun,
                onScene: (id) => { if (selectScene(id, "all")) showScene(); },
                onActivate: !sceneSwitchTarget && !sceneEditDirty && hasPermission("scene.update") && hasPermission("scene.activate") ? activateSelectedScene : undefined,
                onEncounter: (id) => openSavedEncounter(id, true),
                onCombat: () => selectInspectorTab("combat"), onCharacters: () => selectInspectorTab("actors"), onShowActor: selectActor,
                onHandout: (id) => { if (selectWorkspaceMode("prep")) { selectHandout(id); selectInspectorTab("handouts"); } },
                onRefresh: async () => { if (loreIsCurrent()) await refresh(campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false }); },
                onCreateRecap: sessionReportAllowed(hasPermission) ? createJournal : undefined,
                onStudio: canUseAiStudioWorkspace && hasPermission("ai.proposeChanges") ? (task) => {
                  if (selectWorkspaceMode("ai")) aiStudio.editDraft({ task, recapTarget: task === "recap" ? { id: liveCampaignSession.id, title: liveCampaignSession.title } : undefined });
                } : undefined,
              } : undefined}
              onOpen={() => {
                if (!selectWorkspaceMode("prep")) return;
                setDeskFocus({ sessionId: liveCampaignSession.id });
                setPrepScenePreview(false);
                selectInspectorTab("sessions");
              }}
              onComplete={() => completeLiveCampaignSession(liveCampaignSession).catch((error) => setStatus(t("Session completion failed: {0}", errorMessage(error))))}
            />
          </DeferredPanel></div>
        )}

        {playerPreview.open && <DeferredPanel label={t("player preview")}><PlayerPreviewPanel preview={playerPreview} members={snapshot.members} /></DeferredPanel>}

        {showTableWorkspace ? (
        <div className={`table-grid workspace-${workspaceMode}`} data-phone-panel={phonePanel || undefined}
          data-phone-sheet={(splitPhone && !phonePanel && tab === "actors") || undefined} data-short-phone={shortPhone ? "true" : undefined} data-content-workspace={contentWorkspace ? "true" : undefined} data-scene-preview={contentWorkspace && prepScenePreview ? "true" : undefined} data-inspector-open={inspectorVisible ? "true" : "false"} {...inspectorWidth.layoutProps}>
          <section id="scene-workspace" className={`table-area scene-workspace ${canvasAssetDragging ? "canvas-asset-dragging" : ""}`} hidden={sceneWorkspaceHidden}>
            {showCharacterChoices && (
              <CharacterClaimPanel key={campaignId + currentUserId} campaignId={campaignId} snapshot={snapshot} onChoose={(option, key) => chooseCharacter(option, key, false)} onPlan={!planLauncher?.gm ? planLauncher?.open : undefined} />
            )}
            {sceneSwitchTarget && <progress aria-label={t("Loading selected scene")} className="scene-switch-progress" />}
            {geometry.dialog}
            <Toolbar key={`${workspaceMode}-${tab}`} onSelectTool={selectCanvasTool} onCreateToken={async () => { await createToken(); }} onStartCombat={openCombatSetup} onRevealFog={revealFog} onHideFog={hideFog} onRevealFogPolygon={revealFogPolygon} onToggleFogBrush={toggleFogBrush} onToggleAnnotationTool={toggleAnnotationTool} onDeleteLatestAnnotation={deleteLatestAnnotation} onUndoScene={undoSceneEdit} onUndoFog={undoFog} onShowFogHistory={showFogHistory} onMapMemory={openMapMemory} onSampleVisionPoint={sampleVisionPoint} onFogPresets={openFogPresets} onCyclePlayerVisionPreview={playerPreview.show} onEditGeometry={geometry.open} onActionError={(error) => reportError(error)} canCreateToken={hasPermission("token.create")} canManageCombat={hasPermission("combat.manage")} canRevealFog={hasPermission("token.reveal")} canPreviewPlayerVision={Boolean(selectedScene && canPreviewPlayer && playerPreview.players.length > 0)} playerVisionPreviewLabel={playerPreview.open ? playerPreview.playerName : undefined} activeFogBrushMode={hasPermission("token.reveal") ? fogBrushMode : null} activeAnnotationTool={annotationTool} canUpdateScene={hasPermission("scene.update")} canAnnotate={hasPermission("scene.read")} canSketch={canSketch} />
            <div className="map-play-surface">
              {activeCombat && selectedScene && <InitiativeStrip combat={activeCombat} tokens={snapshot.tokens} actors={snapshot.actors} assets={snapshot.assets} currentCombatantId={currentTurnCombatant?.id} nextCombatantId={nextTurnCombatant?.id} canAdvance={hasPermission("combat.manage")} onFocusCombatant={(combatant) => selectSingleToken(combatant.tokenId)} onNextTurn={(combat) => advanceCombatTurn(combat, 1)} onOpenTracker={() => selectInspectorTab("combat")} onError={reportError} />}
              <TurnBanner combat={activeCombat} combatant={currentTurnCombatant} tokens={snapshot.tokens} actors={snapshot.actors} assets={snapshot.assets} viewerId={currentUserId} scope={snapshotReady && selectedScene ? selectedScene.id + ":" + currentUserId : ""} />
              <SceneCurtain scene={snapshotReady ? selectedScene : undefined} folder={selectedScene?.folder} scope={campaignId + ":" + currentUserId} quiet={workspaceMode !== "live"} />
              {canJumpToMap && inspectorVisible && <TableSkipLink targetId={inspectorTabId}>{t("Back to inspector")}</TableSkipLink>}
              {waitingForSight ? (
                <div className="empty-state empty-state-action">
                  <span role="status">{t("Waiting for your view of the map")}</span>
                  <button className="ghost-button small" type="button" onClick={() => refreshLiveTable().catch(reportError)}>{t("Reload map")}</button>
                </div>
              ) : selectedScene ? <LiveSceneCanvas
                actionPick={actionPick}
                {...lampTools.props} boardOverlay={adventure?.overlay} boardFrame={adventure?.frame}
                showGeometry={geometry.shown}
                drawing={annotationTool === "drawing" ? drawing : undefined} onEraseDrawing={deleteSceneAnnotation}
                canShareRuler={canSketch}
                combatActive={Boolean(activeCombat)} combatZones={playerPreview.open || blankCanvasDemoOpen ? undefined : snapshot.combatZones}
                tableSignals={workspaceMode === "live" && !sceneWorkspaceHidden && liveMember?.permissions.includes("chat.read") ? tableSignals : undefined}
                {...(!blankCanvasDemoOpen && !playerPreview.open && sceneLevelControls({
                  requests, refresh, selectScene, createScene, hasPermission, scenes: orderedScenes,
                  currentSceneId: () => realtimeSelectionRef.current.sceneId,
                  sceneSwitch: sceneSwitchRef, sceneDraftDirty: sceneDraftDirtyRef
                }))}
                {...(!blankCanvasDemoOpen && !playerPreview.open && doorControls({ requests, refresh, hasPermission, currentSceneId: () => realtimeSelectionRef.current.sceneId }))}
                onSaveForeground={hasPermission("campaign.update") && hasPermission("scene.update") && hasPermission("token.reveal") && !blankCanvasDemoOpen && !playerPreview.open
                  ? async (scene, foregroundTile) => {
                    applyMapEdit(await runSharedMutation(() => saveForegroundTile(scene, foregroundTile), scene.campaignId, scene.id));
                  }
                  : undefined}
                presentationMembers={blankCanvasDemoOpen ? undefined : snapshot.members} canPresentJournalPin={hasPermission("campaign.update") && hasPermission("journal.update")} canPresentHandoutPin={hasPermission("campaign.update") && hasPermission("handout.update")} pinJournals={snapshot.journals} pinHandouts={handouts}
                onSavePin={hasPermission("campaign.update") && hasPermission("scene.update") && hasPermission("token.reveal") ? async (scene, mapPin) => {
                  if (blankCanvasDemoOpen) {
                    applySceneToSnapshot(editBlankCanvasPin(selectedScene, scene, mapPin));
                    return;
                  }
                  applyMapEdit(await runSharedMutation(() => saveScenePin(scene, mapPin), scene.campaignId, scene.id));
                } : undefined}
                templateBrush={templateBrush}
                deviceSeat={deviceSeat}
                visionStore={visionStore} scene={selectedScene} zoom={battleMapZoom} backgroundAsset={selectedMapAsset} selectedAssetId={selectedBoardAssetId} assets={snapshot.assets} tokens={snapshot.tokens} actors={snapshot.actors} boardCurrentUserId={currentUserId} canSeeAllVitals={hasPermission("combat.manage")} currentTurnTokenIds={currentTurnTokenIds} nextTurnTokenIds={nextTurnTokenIds} vision={snapshot.vision} selectedTokenId={selectedTokenId} selectedTokenIds={selectedTokenIds} activeTokenLayer={activeTokenLayer} fogBrushMode={hasPermission("token.reveal") ? fogBrushMode : null} annotationTool={annotationTool} calibration={gridAlignment} templateShape={templateShape} visibleAnnotationLayers={visibleAnnotationLayers} canDropToken={hasPermission("token.create")} canMoveToken={hasPermission("token.move")} canUpdateAnnotations={hasPermission("scene.update")} canResizeToken={hasPermission("token.update")} canUpdateTokenLayer={hasPermission("token.update")} onSelect={selectCanvasToken} onInspectToken={(tokenId) => { selectCanvasToken(tokenId); selectInspectorTab("actors"); }} onSelectMany={selectCanvasTokens} onSelectBackgroundAsset={selectBoardBackgroundAsset} onClearSelection={clearTokenSelection} onMoved={async () => undefined} onTokenMovePersist={persistSceneCanvasTokenMove} onTokenResizePersist={persistSceneCanvasTokenResize} onTokenResizeCommit={recordTokenResizeAction} onTokenLayerCycle={cycleTokenLayer} onTokenDrop={createTokenFromDrop} onBoardImages={boardImages.open} onFogStroke={paintFogStroke} onAnnotationCreate={createSceneAnnotation} onAnnotationMove={moveSceneAnnotation} onTogglePortal={toggleScenePortal} onSetLightAnimation={setSceneLightAnimation} selectedOverlay={selectedOverlay} onSelectOverlay={setSelectedOverlay} onZoomBy={zoomBattleMap} onTokenTarget={setTokenTarget} /> : (
                <div className="empty-state empty-state-action">
                  {!selectedCampaign ? <>
                    <h2>{t("Start your first table")}</h2>
                    <p>{t("Create a campaign to prepare a map and invite your players.")}</p>
                    {canManageCampaignSettings ? <button className="ghost-button" type="button" onClick={() => { setManageCategory("campaign"); setWorkspaceMode("manage"); }}><Plus size={16} /> {t("Create campaign")}</button> : <button className="ghost-button" type="button" onClick={() => { setManageCategory("account"); setWorkspaceMode("manage"); }}>{t("Create a workspace")}</button>}
                    <p>{t("Joining a game? Open the invitation link from your GM.")}</p>
                  </> : <>
                    <span>{t("Create a scene to open the tabletop.")}</span>
                    {hasPermission("scene.create") && (
                      <button className="ghost-button small" type="button" aria-label={t("Create scene from empty board")} onClick={() => createScene().catch((error) => reportError(error))}>
                        <Plus size={14} /> {t("Create scene")}
                      </button>
                    )}
                  </>}
                </div>
              )}
              {adventure && (
                <VaultGuide adventure={adventure} snapshot={snapshot} select={selectSingleToken} roll={rollDice} move={persistSceneCanvasTokenMove}
                  runWithFriends={entry.canHost ? hostVault : undefined}
                  openDoor={toggleScenePortal} reset={entry.restartVault} showLog={() => selectInspectorTab("chat")} reportError={reportError} />
              )}
              {workspaceMode === "live" && !sceneWorkspaceHidden && !playerPreview.open && !blankCanvasDemoOpen && activeCombat && selectedScene?.campaignId === campaignId && currentMember?.campaignId === campaignId &&
                <Suspense fallback={null}><LazyCombatDock key={`${campaignId}:${currentUserId}`} combat={activeCombat} scene={selectedScene} zones={snapshot.combatZones} tokens={snapshot.tokens} actors={snapshot.actors} items={snapshot.items} assets={snapshot.assets} vision={snapshot.vision}
                  userId={currentUserId} permissions={currentMember.permissions} selectedTokenId={selectedTokenId} onSelectToken={selectSingleToken} onOpenActor={selectActor} onOpenTracker={reviewCombat}
                  onMove={persistSceneCanvasTokenMove} onAct={runActorAction} onEndTurn={endTurn} onPilot={setMonsterPilot} onConfirm={confirmCombatAction} onReject={rejectCombatAction} onError={reportError} /></Suspense>}
              {workspaceMode === "live" && !sceneWorkspaceHidden && !playerPreview.open && !blankCanvasDemoOpen && selectedScene?.campaignId === campaignId && currentMember?.campaignId === campaignId && snapshot.session?.user.id === currentUserId &&
                <PersonalHotbar key={hotbarStoragePrefix(apiBase, currentUserId, campaignId)} storagePrefix={hotbarStoragePrefix(apiBase, currentUserId, campaignId)} campaignId={campaignId} userId={currentUserId}
                  actors={snapshot.actors} selectedActorId={selectedActor?.id} sceneId={selectedScene.id} tokens={snapshot.tokens} selectedTokenId={selectedToken?.id} items={snapshot.items} assets={snapshot.assets} permissions={currentMember.permissions} savedFormulas={savedDiceFormulas} tables={snapshot.rollableTables ?? []} onDrawTable={(tableId, visibility) => mutateRollableTable({ kind: "draw", tableId, visibility })}
                  macroTools={macroDesk.controls} onOpenActor={selectActor} onSelectToken={selectSingleToken}
                  onDraftChat={(mode) => { if (!chatPanelVisible) selectInspectorTab("chat"); beginChatDraft(mode); }}
                  onDiceRoll={rollDice} onActorRoll={commitActorAction} onError={reportError} onDeclarativeRoll={(sheet, rollId) => runWorkspaceBoundAction(
                    (request) => rollDeclarativeActor(prepareDeclarativeRoll(request.campaignId, sheet, rollId, browserUuid()), request.controller.signal),
                    (result) => { applyActorToSnapshot(result.actor); setStatus(`${result.quickRoll.label}: ${result.roll.total}`); })} />}
            </div>
            {gridAlignment && selectedScene && (
              <GridCalibrationPanel key={gridAlignment.source}
                scene={selectedScene}
                asset={selectedMapAsset}
                alignment={gridAlignment}
                onApply={applySceneGridCalibration}
                onClose={() => setGridCalibrationOpen(false)}
              />
            )}
            <div className="map-layer-dock" aria-label={t("Map controls and layers")} data-collapsed={layersShown ? undefined : "true"}>
              <div className="map-motion-controls">
                {selectedScene && <SceneAtmosphere key={`${currentUserId}:${selectedScene.id}`} userId={currentUserId} scene={selectedScene} asset={selectedMapAsset}
                  switching={Boolean(sceneSwitchTarget)}
                  lampMotion={snapshot.vision?.sceneId === selectedScene.id && hasLampMotion(snapshot.vision.polygons)}
                  canSetDaylight={hasPermission("token.reveal") && !playerPreview.open}
                  onSave={hasPermission("scene.update") ? async (weather, daylight) => {
                    const next = blankCanvasDemoOpen
                      ? { ...selectedScene, weather, daylight, updatedAt: new Date().toISOString() }
                      : await patchSceneChildMutation(selectedScene, `/api/v1/scenes/${selectedScene.id}`, {
                          weather: weather ?? null, ...(daylight !== selectedScene.daylight && { daylight: daylight ?? null }),
                        }, "scene:weather");
                    applyMapEdit(next);
                  } : undefined} />}
                <MapZoomControls zoom={battleMapZoom} onZoomOut={() => zoomBattleMap(-battleMapZoomStep)} onZoomIn={() => zoomBattleMap(battleMapZoomStep)} onReset={resetBattleMapZoom} />
              </div>
              <button
                ref={tableFocusToggleRef}
                className="ghost-button workspace-focus-toggle"
                type="button"
                aria-label={tableFocusMode ? t("Exit map focus mode") : t("Enter map focus mode")}
                aria-pressed={tableFocusMode}
                title={`${tableFocusMode ? "Show navigation and inspector" : "Hide navigation and inspector"} (F)`}
                onClick={toggleTableFocusMode}
              >
                {tableFocusMode ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
                <span>{tableFocusMode ? t("Show panels") : t("Focus map")}</span>
                <kbd aria-hidden="true">F</kbd>
              </button>
              {(!compactMap || !layersShown) && selectionStatus}
              <button ref={mapLayerToggleRef} className="ghost-button map-layer-dock-toggle" type="button" aria-expanded={layersShown} aria-label={layersShown ? t("Collapse layer panel") : t("Expand layer panel")} onClick={toggleMapDock}>
                <Layers size={15} />
                <span>{t("Layers")}</span>
                {layersShown ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
              </button>
              {layersShown && <div className="map-layer-content">
                {compactMap && selectionStatus}
                <LiveMapLayerStack visionStore={visionStore} vision={snapshot.vision} userId={currentUserId} scene={selectedScene} tokens={snapshot.tokens} activeTokenLayer={activeTokenLayer} visibleAnnotationLayers={visibleAnnotationLayers} onSelectTokenLayer={selectTokenLayer} onToggleAnnotationLayer={setAnnotationLayerVisible}
                  showGeometry={geometry.shown} onToggleGeometry={geometry.toggle} onEditGeometry={geometry.open} />
                {selectedScene && <DeferredPanel label={t("Map tools")} compact>
                  <LazyTacticalMapAids key={`tactical:${selectedScene.id}`} scene={selectedScene} tokens={snapshot.tokens}
                    reviewer={reviewer} selected={selectedToken?.id}
                    canManage={hasPermission("scene.update")} canMoveTokens={hasPermission("token.move")} local={blankCanvasDemoOpen}
                    onPaintTerrain={() => { toggleMapDock(); openTerrain(mapLayerToggleRef.current); }} combat={activeCombat} onSceneChange={applySceneToSnapshot}
                    onTokenChange={(token) => applyTokensToSnapshot([token])} onStatus={setStatus} />
                </DeferredPanel>}
              </div>}
            </div>
            {hasPermission("token.reveal") && renderFogPanel()}
            {renderAnnotationPanel({ selectedOverlay, setTokenTargets, templateOptions: {
              campaignId, sceneId: selectedScene?.id ?? sceneId, currentUserId, diceVisibility,
              snapshotRef, realtimeSelectionRef, requests, refresh, hasPermission, setStatus, setRollStatusAfterDiceReveal,
              applyActorToSnapshot, applyTokensToSnapshot, prepareAndApplyDndTypedDamage
            } })}
            {workspaceMode === "prep" && !fogBrushMode && tab === "content" && (
              <CanvasAssetDock picker={assetPicker} onBoardImages={boardImages.open} selectedScene={selectedScene} hasPermission={hasPermission}
                runAction={campaignAction.runAction} onPlace={placeCanvasAssetTokens} onBackground={tableAssets.setSceneBackgroundFromAsset} />
            )}
          </section>

          {inspectorVisible && <InspectorResizeHandle inspectorId="workspace-inspector" onResize={inspectorWidth.setWidth} />}
          <aside id="workspace-inspector" className="inspector" aria-label={t("Inspector")} hidden={!inspectorVisible} inert={Boolean(actionPick)} {...liveLayout.inspectorProps}>
            {canJumpToMap && inspectorVisible && <TableSkipLink targetId="table-battle-map">{t("Back to map")}</TableSkipLink>}
            <WorkspaceInspectorTabs inspectorTabs={liveLayout.docked ? inspectorTabs.filter((item) => item !== "chat") : inspectorTabs} tab={tab} chatUnreadCount={chatUnreadCount} onSelectTab={selectInspectorTab}
              panelSize={splitPhone && <PhonePanelSize tab={tab} full={phonePanel} toggle={() => liveLayout.setFullPanel(!phonePanel)} />} />
            <InspectorPanelContent key={`${campaignId}:${currentUserId}:${sessionTransportEpoch}`} tab={tab}>
            <DeferredPanel label={t("{0} panel", tab)}>
            {tab === "actors" && <ActorPanel {...lampTools.props} onCharacterChange={refreshTable} onShowCharacter={selectActor}
              onPlanCharacter={!planLauncher?.gm ? planLauncher?.open : undefined}
              onCreateCharacter={deviceSeat && hasPermission("actor.create") && snapshot.characterTemplates.length ? () => void openCharacterCreator() : undefined}
              setActionPick={inspectorOpen && !tableFocusMode && !playerPreview.open && !blankCanvasDemoOpen &&
                !gridAlignment && !annotationTool && !fogBrushMode && activeTokenLayer === "player" &&
                hasPermission("token.read") && hasPermission("scene.read") ? setActionPick : undefined}
              deviceSeat={deviceSeat} tokenNoteDrafts={tokenNoteDrafts} tokenFaceSets={playerPreview.open ? undefined : snapshot.tokenFaceSets} onFaceChange={boardHistory.changeTokenFace} onEditArt={blankCanvasDemoOpen ? undefined : openArt} onDemoCheck={blankCanvasDemoOpen ? rollDice : undefined} sheetAccess={sheetAccess} key={`actor-panel:${campaignId}:${currentUserId}:${sessionTransportEpoch}:${Boolean(sheetActor)}:${selectedActor?.id ?? "none"}:${selectedScene?.id ?? "none"}:${activeCombat?.id ?? "none"}`} campaignId={campaignId} actor={selectedActor} token={selectedToken} systemLabel={snapshot.systems.find((system) => system.id === selectedActor?.systemId)?.name ?? selectedActor?.systemId} scene={selectedScene} currentUserId={currentUserId} actors={snapshot.actors} tokens={snapshot.tokens} combat={activeCombat} members={snapshot.members} assets={snapshot.assets} items={snapshot.items} focusItemId={campaignSearchFocus?.type === "item" ? campaignSearchFocus.target.id : undefined} compendiumEntries={compendiumEntries} compendiumSearch={compendiumSearch} setCompendiumSearch={setCompendiumSearch} compendiumStatus={compendiumStatus} updateActorHp={updateActorHp} adjustActorHp={adjustActorHp} awardActorXp={awardActorXp} xpProgress={xpProgress} advancementReady={canUpdateSelectedActor && advancementReady} onLevelUp={(intent) => setAdvancementModalOpen(intent ?? true)} onPreviewRestActor={previewSelectedActorRest} onRestActor={restSelectedActor} onTypedDamageApplied={applyTypedDamageResult} onEndConcentration={endConcentration} updateActorData={updateActorData} onActorUpdated={applyActorToSnapshot} toggleActorCondition={toggleActorCondition} updateItemData={updateItemData} changeActorAttunement={changeActorAttunement} assignItemToActor={assignItemToActor} onSpellPreparationApplied={actorRecords.applyPreparedSpells} updateToken={updateSelectedToken} onUploadTokenImage={tableAssets.uploadSelectedTokenImage} targetToken={setTokenTarget} targetTokens={setTokenTargets} deleteToken={deleteSelectedToken} deleteActor={deleteActor} updateTokenVision={updateSelectedTokenVision} useActorAction={commitActorAction} onImportCompendiumEntry={importCompendiumEntry} onPurchaseCompendiumEntry={purchaseCompendiumEntry} onPlaceActor={placeActorOnSelectedScene} canCreateToken={hasPermission("token.create")} canUpdateActor={canUpdateSelectedActor} canAwardActorXp={hasPermission("actor.update")} canRestActor={canUpdateSelectedActor} canUpdateToken={hasPermission("token.update")} canDeleteToken={hasPermission("token.delete")} canDeleteActor={!blankCanvasDemoOpen && hasPermission("actor.delete")} canUseAction={canUpdateSelectedActor && hasPermission("dice.roll")} />}
            {tab === "compendium" && (
              <>
                <LazyCompendiumPanel
                key={`compendium:${campaignId}:${currentUserId}`}
                sceneId={selectedScene?.id} initialActorId={selectedActor?.id}
                onPlaceMonster={!blankCanvasDemoOpen && hasPermission("actor.create") && hasPermission("token.create") ? monsterPlacement.place : undefined}
                campaignId={campaignId}
                systems={snapshot.systems}
                actors={snapshot.actors}
                items={snapshot.items}
                initialSystemId={campaignSearchFocus?.type === "compendium" ? campaignSearchFocus.target.systemId : selectedActor?.systemId ?? selectedCampaign?.defaultSystemId}
                initialSearch={campaignSearchFocus?.type === "compendium" ? campaignSearchFocus.title : undefined}
                initialEntryId={campaignSearchFocus?.type === "compendium" ? campaignSearchFocus.target.id : undefined}
                canUpdateActor={(actor) => hasPermission("actor.update") || (actor.ownerUserId === currentUserId && hasPermission("actor.updateOwned"))}
                onMutation={({ actor, item }) => {
                  setSnapshot((current) => ({
                    ...current,
                    actors: current.actors.map((candidate) => candidate.id === actor.id ? actor : candidate),
                    items: item
                      ? current.items.some((candidate) => candidate.id === item.id)
                        ? current.items.map((candidate) => candidate.id === item.id ? item : candidate)
                        : [...current.items, item]
                      : current.items
                  }));
                }}
                onStatus={setStatus}
                onAddRulebook={selectedCampaign && hasPermission("campaign.update") ? showRulebooks : undefined}
                />
                {snapshot.systems.some((system) => system.id === "dnd-5e-srd") && (
                  <>
                    <LazyDndCharacterReviewPanel
                      key={`character-review:${campaignId}:${currentUserId}`}
                      campaignId={campaignId}
                      currentUserId={currentUserId}
                      canManage={hasPermission("campaign.update")}
                      canSubmit={(actor) => hasPermission("actor.update") || (actor.ownerUserId === currentUserId && hasPermission("actor.updateOwned"))}
                      onChanged={() => { void refresh(campaignId, sceneId, { syncStatus: false }); }}
                      onStatus={setStatus}
                    />
                    <LazyControlledCreaturesPanel
                      key={`controlled-creatures:${campaignId}:${currentUserId}`}
                      campaignId={campaignId}
                      currentUserId={currentUserId}
                      actors={snapshot.actors}
                      items={snapshot.items}
                      scenes={accessibleScenes}
                      combats={snapshot.combats} tokens={snapshot.tokens}
                      canPlace={hasPermission("actor.create") && hasPermission("token.create") && hasPermission("scene.update")}
                      canManageCombat={hasPermission("combat.manage")}
                      onDraftRequest={hasPermission("chat.write") ? (body) => {
                        if (!beginChatDraft("gm", body)) return false;
                        if (!chatPanelVisible) selectInspectorTab("chat");
                        return true;
                      } : undefined}
                      canPrepare={hasPermission("actor.create") || hasPermission("actor.update") || hasPermission("actor.updateOwned")} handoff={controlledCreatureHandoff} onHandoffConsumed={() => setControlledCreatureHandoff(undefined)}
                      onChanged={() => { void refresh(campaignId, sceneId, { syncStatus: false }); }}
                      onStatus={setStatus}
                    />
                  </>
                )}
                {selectedCampaign && hasPermission("campaign.update") && (
                  <LazyDndCustomContentPanel
                    key={JSON.stringify([campaignId, currentUserId, campaignEditor?.id, campaignEditor?.role, campaignEditor?.createdAt])}
                    seat={campaignEditor}
                    campaignId={campaignId}
                    campaignUpdatedAt={selectedCampaign.updatedAt}
                    aiSignIn={aiSignIn}
                    workshop={{
                      actors: snapshot.actors, members: snapshot.members,
                      refresh: () => { if (workspaceRequestIsCurrent(campaignId, currentUserId)) void refresh(campaignId, sceneId, { syncStatus: false }).catch(reportError); },
                      openActor: selectActor
                    }}
                    onMutation={({ item, deletedItemId, campaignUpdatedAt }) => {
                      if (!workspaceRequestIsCurrent(campaignId, currentUserId)) return;
                      setSnapshot((current) => ({
                        ...current,
                        campaigns: campaignUpdatedAt
                          ? current.campaigns.map((campaign) => campaign.id === campaignId ? { ...campaign, updatedAt: campaignUpdatedAt } : campaign)
                          : current.campaigns,
                        items: deletedItemId
                          ? current.items.filter((candidate) => candidate.id !== deletedItemId)
                          : item
                            ? current.items.some((candidate) => candidate.id === item.id)
                              ? current.items.map((candidate) => candidate.id === item.id ? item : candidate)
                              : [...current.items, item]
                            : current.items
                      }));
                    }}
                    onStatus={setStatus}
                  />
                )}
                {hasPermission("campaign.update") && (
                  <LazyCompatibilityPanel key={`compatibility:${campaignId}:${currentUserId}`} campaignId={campaignId} />
                )}
              </>
            )}
            {tab === "sessions" && <SessionDeskPanel focus={deskFocus} livePlan={livePlan} handouts={handouts} canRequestRoll={canManagePartyRolls}
              onRun={deviceSeat && hasPermission("campaign.update") ? runSession : undefined} tableCheck={sessionCheckContext({ snapshot, campaignId, currentUserId, blankCanvasDemoOpen, hasPermission, selectWorkspaceMode, selectManageCategory, selectScene, selectInspectorTab, selectActor, selectTokenLayer, selectSingleToken, setAssetSearch: tableAssets.library.setAssetSearch })} recapSource={snapshot} onCreateRecap={createJournal} tools={snapshot.tableTools} onToolsUpdate={applyTableTools} members={snapshot.members} key={`sessions:${campaignId}:${currentUserId}`} campaignId={campaignId} currentUserId={currentUserId} sessions={campaignSessions} scenes={accessibleScenes} encounters={snapshot.encounters} canManage={hasPermission("campaign.update")} canStart={hasPermission("scene.activate")} canCreateReport={sessionReportAllowed(hasPermission)} onSessionsChange={(sessions) => { if (workspaceRequestIsCurrent(campaignId, currentUserId)) updateCampaignSessions(sessions); }} onSceneActivated={(nextSceneId) => { if (!workspaceRequestIsCurrent(campaignId, currentUserId)) return; realtimeSelectionRef.current = { ...realtimeSelectionRef.current, sceneId: nextSceneId }; invalidateInFlightRefreshes(); setSnapshot((current) => ({ ...current, scenes: applyActiveSceneIdentity(current.scenes, campaignId, nextSceneId) })); setSceneId(nextSceneId); void refresh(campaignId, nextSceneId, { syncStatus: false }); }} onJournalCreated={applyJournalToSnapshot} {...loreCallbacks} />}
            {tab === "worlds" && <WorldAtlasPanel seat={deviceSeat} key={`worlds:${campaignId}:${currentUserId}`} campaignId={campaignId} campaignUpdatedAt={selectedCampaign?.updatedAt ?? ""} worlds={worlds} worldRecords={snapshot.worldRecords} worldRelations={snapshot.worldRelations} scenes={accessibleScenes} selectedWorldId={selectedWorldId} canCreate={hasPermission("world.create")} canUpdateWorld={hasPermission("world.update")} canAssignScenes={hasPermission("scene.update")} canDelete={hasPermission("world.delete")} loadState={worldsLoadState} loadError={worldsLoadError} onRetryLoad={() => setLoreReloadVersion((version) => version + 1)} onCampaignRevision={applyWorldCampaignRevision} onWorldsChange={(nextWorlds) => { if (loreIsCurrent()) setWorlds(nextWorlds); }} onWorldRecordsChange={(worldRecords) => { if (loreIsCurrent()) setSnapshot((current) => ({ ...current, worldRecords })); }} onWorldRelationsChange={(worldRelations) => { if (loreIsCurrent()) setSnapshot((current) => ({ ...current, worldRelations })); }} onSelectWorld={(worldId) => { if (!loreIsCurrent()) return; setSelectedWorldId(worldId); const nextScene = accessibleScenes.find((scene) => worldFilterMatchesScene(scene, worldId)); setSceneId(nextScene?.id ?? ""); }} onSceneUpdated={applySceneToSnapshot} {...loreCallbacks} />}
            {tab === "handouts" && <HandoutLibraryPanel pageClipAccess={{
              scene: !blankCanvasDemoOpen && hasPermission("scene.create"),
              handout: !blankCanvasDemoOpen && hasPermission("scene.create") && hasPermission("handout.create") && hasPermission("handout.readSecret"),
            }} key={`handouts:${campaignId}:${currentUserId}`} campaignId={campaignId} campaignUpdatedAt={selectedCampaign?.updatedAt ?? ""} currentUserId={currentUserId} handouts={handouts} worlds={worlds} members={snapshot.members} actors={partyActors} assets={snapshot.assets} canPresent={hasPermission("campaign.update") && hasPermission("handout.update")} canCreate={hasPermission("handout.create")} canUpdate={hasPermission("handout.update")} canDelete={hasPermission("handout.delete")} selectedHandoutId={selectedHandoutId} onSelectHandout={(id) => { if (loreIsCurrent()) selectHandout(id); }}
              loadState={snapshot.handouts || blankCanvasDemoOpen ? "ready" : "error"}
              onRetryLoad={() => void refreshLiveTable().catch(reportError)}
              onHandoutsChange={(update) => { if (loreIsCurrent()) setHandouts(update); }} {...loreCallbacks} />}
            {tab === "journal" && (
              <JournalPanel
                notebookNeedsRefresh={personalNotes.needsRefresh}
                notebook={personalNotes.session ? {
                  session: personalNotes.session, scenes: accessibleScenes,
                  openScene: (id) => { if (selectScene(id) && sceneWorkspaceHidden) toggleInspector(); },
                  openActor: (id) => { selectActor(id); selectInspectorTab("actors"); }
                } : undefined}
                recapSource={snapshot}
                key={`journal:${campaignId}:${currentUserId}`}
                campaignId={campaignId}
                activeJournalId={selectedJournalId}
                onOpenJournal={blankCanvasDemoOpen ? undefined : selectJournal}
                currentUserId={currentUserId}
                journals={snapshot.journals}
                members={snapshot.members}
                actors={partyActors}
                sessions={campaignSessions}
                linkTargets={journalLinkTargets}
                onCreate={createJournal}
                onUpdate={updateJournal}
                onDelete={deleteJournal}
                onGenerateRecap={generateSessionRecap}
                onCanonReview={reviewJournalCanon}
                canCreate={hasPermission("journal.create")}
                canUpdate={hasPermission("journal.update")}
                canDelete={hasPermission("journal.delete")}
                canReadHistory={hasPermission("journal.readSecret")}
                canCanonReview={hasPermission("campaign.update")}
              />
            )}
            {tab === "memory" && <LazyCampaignMemoryPanel key={`memory:${campaignId}:${currentUserId}`} campaignId={campaignId} campaignUpdatedAt={selectedCampaign?.updatedAt ?? ""}
              facts={aiResults.memory} canCreate={hasPermission("ai.proposeChanges")} canReview={hasPermission("ai.applyChanges")}
              decidingIds={decidingMemoryIds} beginDecision={beginMemoryDecision}
              onFactsChange={(update) => {
                if (!workspaceRequestIsCurrent(campaignId, currentUserId)) return;
                invalidateInFlightRefreshes();
                setSnapshot((current) => ({ ...current, memory: update(current.memory) }));
              }}
              onExtract={() => aiStudio.extractMemory("")} onStatus={(message) => { if (workspaceRequestIsCurrent(campaignId, currentUserId)) setStatus(message); }} />}
            {tab === "search" && <CampaignSearchPanel key={`search:${campaignId}:${currentUserId}`} campaignId={campaignId} worlds={worlds} revision={snapshot.eventSequence + "/" + searchChanges} storageKey={`otte:campaign-search:${campaignId}:${currentUserId}`} onOpenResult={openCampaignSearchResult} />}
            {tab === "chat" && chatElement}
            {tab === "combat" && <CombatPanel dndSeat={activeSystemId === "dnd-5e-srd" ? deviceSeat : undefined} onShowRewardActor={selectActor} campaignId={campaignId} currentUserId={currentUserId} sceneId={selectedScene?.id} combat={activeCombat} recentCombats={recentEndedCombats} auditLogs={snapshot.combatAudit} actors={snapshot.actors} tokens={selectedSceneTokens} portraits={roster.portraits} onFocusCombatant={(combatant) => selectSingleToken(combatant.tokenId)} onStart={openCombatSetup} onPlanEncounter={planSystemEncounter} onNext={(combat) => advanceCombatTurn(combat, 1)} onPrevious={(combat) => advanceCombatTurn(combat, -1)} onEnd={endCombat} onAwardPartyXp={awardPartyXp} onAwardPartyGold={awardPartyGold} onRecordLoot={recordCombatLoot} canAwardRewards={hasPermission("combat.manage") && hasPermission("actor.update")} onUpdateCombatant={updateCombatant} onConfirmAction={confirmCombatAction} onRejectAction={rejectCombatAction} onDefendAction={defendCombatAction} onCombatUpdated={(combat) => setSnapshot((current) => ({ ...current, combats: current.combats.map((candidate) => candidate.id === combat.id ? combat : candidate) }))} onRefresh={async () => { await refresh(campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false }); }} onStatus={setStatus} onRulesMutationApplied={setLastDndRulesUndo} onTypedDamageApplied={applyTypedDamageResult} onEndConcentration={endConcentration} onAdjustVitals={adjustCombatVitals} onAddCombatant={addCombatantToActiveCombat} onRemoveCombatant={removeCombatantFromActiveCombat} onSpendLegendaryAction={spendLegendaryAction} onPilot={setMonsterPilot} canManage={hasPermission("combat.manage")} canManageEffects={hasPermission("combat.manage") && hasPermission("actor.update")} canPreviewEffects={hasPermission("actor.readPrivate")} canAdjustVitals={hasPermission("combat.manage") && hasPermission("actor.update")} vitalsDisabledReason={hasPermission("combat.manage") ? "Requires actor.update permission" : "Requires combat.manage permission"} canManageRoster={hasPermission("combat.manage")} rosterDisabledReason="Requires combat.manage permission" canManageLegendaryActions={hasPermission("combat.manage") && hasPermission("actor.update")} legendaryActionsDisabledReason={hasPermission("combat.manage") ? "Requires actor.update permission" : "Requires combat.manage permission"} />}
            {tab === "content" && <LazyContentImportPanel
              key={JSON.stringify([campaignId, currentUserId, sessionTransportEpoch, deviceSeat?.id, deviceSeat?.role, deviceSeat?.createdAt, hasPermission("campaign.update")])}
              context={{ campaignId, currentUserId, sessionTransportEpoch, seat: deviceSeat, snapshotRef, realtimeSelectionRef, requests, refresh, setStatus, aiSignIn }}
              worldImportContext={{ campaignId, snapshot }} assets={snapshot.assets} assetStorage={snapshot.assetStorage} selectedScene={selectedScene}
              {...tableAssets.library} onPlaceAssetToken={placeCanvasAssetTokens} imports={snapshot.contentImports}
              canManage={hasPermission("campaign.update")} canProposeAiChanges={hasPermission("ai.proposeChanges")} canCreateAsset={hasPermission("scene.create")} canUpdateScene={hasPermission("scene.update")} canCreateToken={hasPermission("token.create")} />}
            {tab === "plugins" && <LazySdkPanel systemManagement={selectedCampaign ? { campaign: selectedCampaign, currentUserId, members: snapshot.members, seat: deviceSeat, canRegisterSystem: Boolean(snapshot.session?.serverAdmin) && hasPermission("campaign.update"), onChanged: async (actor) => { if (actor) applyActorToSnapshot(actor); await refresh(campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false }); }, onOpenActorSheet: (actor) => selectActor(actor.id) } : undefined} plugins={snapshot.plugins} systems={snapshot.systems} characterTemplates={snapshot.characterTemplates} actor={sheetActor} {...advancementFields} importedActor={importedActor} createdMonster={createdMonster} onSyncPluginRegistries={syncPluginRegistries} onInstallPlugin={installPlugin} onInstallSystem={installSystem} onCreateCharacter={createCharacterFromTemplate} onOpenCharacterCreator={() => void openCharacterCreator()} onImportCharacter={() => setCharacterImportOpen(true)} onCreateMonster={createSystemMonster} onPreviewActor={previewSelectedActorAdvancement} onAdvanceActor={advanceSelectedActor} onCancelPendingAdvancement={cancelSelectedActorPendingAdvancement} onPreviewRestActor={previewSelectedActorRest} onRestActor={restSelectedActor} onRunCommand={runPluginCommand} onSystemRoll={rollSystemCheck} canInstall={hasPermission("plugin.install")} canSyncRegistries={Boolean(snapshot.session?.serverAdmin) && hasPermission("plugin.install")} canInstallSystem={hasPermission("campaign.update")} canCreateActor={hasPermission("actor.create")} canImportActor={!blankCanvasDemoOpen && supportsCharacterFiles(activeSystemId) && hasPermission("actor.read")} canAdvanceActor={canUpdateSelectedActor} canRestActor={canUpdateSelectedActor} canRollSystem={hasPermission("dice.roll")} />}
            </DeferredPanel>
            </InspectorPanelContent>
            {liveLayout.docked && <>
              <ChatSplitter share={liveLayout.share} resize={liveLayout.resize} />
              <div id="table-chat-dock" key={campaignId + ":" + currentUserId + ":" + sessionTransportEpoch}>{chatElement}</div>
            </>}
          </aside>
        </div>
        ) : workspaceMode === "ai" ? (
          <section className="ai-studio-stage" aria-label={t("AI Studio workspace")}>
            {aiPanelElement}
          </section>
        ) : (
          <section className="manage-workspace-stage" aria-label={t("Manage workspace")}>
            <div className="operator-section manage-stage-card">
              <div className="operator-heading">
                <div>
                  <div className="section-title">{t("Manage")}</div>
                  <h2>{selectedCampaign?.name ?? t("Workspace settings")}</h2>
                </div>
                <UserCog size={18} />
              </div>
              <p className="account-summary">{t("Use the Manage drawer on the left for account, campaign, people, scenes, archives, and server-admin operations.")}</p>
              <div className="metric-grid">
                <MetricTile label={t("Campaigns")} value={formatNumber(snapshot.campaigns.length)} />
                <MetricTile label={t("Scenes")} value={formatNumber(accessibleScenes.length)} />
                <MetricTile label={t("Invites")} value={formatNumber(snapshot.organizationInvites.filter((invite) => invite.status === "pending").length)} />
              </div>
            </div>
          </section>
        )}

      </section>
      {canUseAiAgent && aiAgentOpen && (
        <AiAgentPanel
          campaignId={campaignId}
          onSetUp={openSetup}
          localDemo={blankCanvasDemoOpen}
          messages={aiAgentMessages}
          prompt={aiAgentPrompt}
          status={aiAgentStatus}
          busy={aiAgentBusy}
          codexAuth={aiAgentCodexAuth}
          referenceAsset={selectedAiAgentReferenceAsset}
          referenceUploadStatus={aiAgentReferenceUploadStatus}
          proposals={aiResults.proposals}
          hiddenProposalIds={aiAgentHiddenProposalIds}
          canApply={hasPermission("ai.applyChanges")}
          approvalMode={aiAgentApprovalMode}
          onApprovalModeChange={setAiAgentApprovalMode}
          onPromptChange={setAiAgentPrompt}
          onSend={() => sendAiAgentMessage().catch((error) => setAiAgentStatus(errorMessage(error)))}
          onNewChat={startNewAiAgentChat}
          onStop={stopAiAgentTurn}
          onUploadReference={uploadAiAgentReferenceAsset}
          onClearReference={clearAiAgentReferenceAsset}
          onStartCodexAuth={() => void retryAiAgentPendingAuthRequest().catch(reportError)}
          onClose={closeAiAgent}
          onApply={(proposal) => decideProposal(proposal, "apply", "agent")}
          onReject={(proposal) => decideProposal(proposal, "reject", "agent")}
        />
      )}
      <DiceTableStage boardId={showTableWorkspace && !sceneWorkspaceHidden ? selectedScene?.id : undefined} casts={activeDiceCasts.filter((cast) => snapshot.rolls.some((roll) => roll.id === cast.rollId))} />
      {(playingVault || (!blankCanvasDemoOpen && snapshotReady && currentMember?.campaignId === campaignId && snapshot.session?.user.id === currentUserId)) && <>
        <AudioPlaybackLayer key={playback.keyScope} tracks={snapshot.audioTracks} {...playback} panelOpen={audioSoundboardOpen} onToggleMuted={soundboardControls.onToggleMuted} />
        <InterfaceSurface key={`audio:${campaignId}:${currentUserId}:${canUpdateScenes}`} open={audioSoundboardOpen} render={(closing) => (
          <DeferredPanel label={t("table audio")}>
            <LazyAudioSoundboard closing={closing} privateVoices={playingVault} assets={snapshot.assets} tracks={snapshot.audioTracks} scenes={accessibleScenes} canManage={canUpdateScenes} canActivate={hasPermission("scene.activate")} {...playback} {...soundboardControls} />
          </DeferredPanel>
        )} />
      </>}
      {encounterBuilderOpen && selectedCampaign && encounterBuilderSystem && (
        <DeferredPanel label={t("encounter builder")}>
          <EncounterBuilderDialog
            key={`encounter-builder:${selectedCampaign.id}:${currentUserId}:${encounterBuilderSystem.id}`}
            seat={deviceSeat}
            campaignId={selectedCampaign.id}
            campaignUpdatedAt={selectedCampaign.updatedAt}
            systemId={encounterBuilderSystem.id}
            systemName={encounterBuilderSystem.name}
            partyActors={partyActors}
            actors={snapshot.actors}
            pendingPlacement={(id) => encounterMonsterPlacementAttemptsRef.current.get(placementScope(id))?.input}
            sceneTokens={selectedSceneTokens}
            savedEncounters={snapshot.encounters}
            initialEncounterId={campaignSearchFocus?.type === "encounter" ? campaignSearchFocus.target.id : undefined}
            activeScene={selectedScene}
            canSave={hasPermission("combat.manage")}
            canSpawn={Boolean(selectedScene && hasPermission("token.create") && hasPermission("actor.create") && hasPermission("combat.manage") &&
              hasPermission("actor.readPrivate") && hasPermission("actor.read") && hasPermission("token.read") && (hasPermission("token.update") || hasPermission("scene.update")))}
            canLaunch={Boolean(selectedScene && !activeCombat && hasPermission("token.create") && hasPermission("actor.create") && hasPermission("combat.manage"))}
            onClose={() => setEncounterBuilderOpen(false)}
            onEncounterSaved={applyEncounterToSnapshot}
            onEncounterDeleted={removeEncounterFromSnapshot}
            onRefreshSharedState={async () => { await refresh(selectedCampaign.id, realtimeSelectionRef.current.sceneId, { syncStatus: false }); }}
            onSpawnThreats={spawnEncounterThreatTokens}
            onPlacePartyActor={(actor) => placeActorOnSelectedScene(actor, browserUuid())}
            onLaunchThreats={launchEncounterThreatTokens}
            onStatus={(message) => {
              if (realtimeSelectionRef.current.campaignId === selectedCampaign.id) setStatus(message);
            }}
          />
        </DeferredPanel>
      )}
      {macroDesk.panel}
      {dungeon.dialog}
      <CommandPalette open={commandPaletteOpen} rollAudience={rollAudience} pinKey={palettePinKey(campaignId, currentUserId)} commands={paletteCommands} onRun={runPaletteCommand} onClose={() => setCommandPaletteOpen(false)} />
      {renderAdvancementModal(canUpdateSelectedActor)}
      {combatSetupOpen && selectedScene && !activeCombat && (
        <DeferredPanel label={t("combat setup")}>
          <LazyCombatSetupDialog
            key={`combat-setup:${campaignId}:${selectedScene.id}:${currentUserId}`}
            seat={deviceSeat}
            sceneName={selectedScene.name}
            tokens={selectedSceneTokens.filter((token) => tokenLayer(token) !== "map")}
            actors={snapshot.actors}
            assets={snapshot.assets} initialSelectedTokenIds={selectedTokenIds}
            surpriseEnabled={selectedCampaign ? campaignSurpriseEnabled(selectedCampaign) : false}
            canRunMonsters={activeSystemId === "dnd-5e-srd" && (["combat.manage", "actor.update", "actor.readPrivate", "token.move", "dice.roll", "chat.write"] as const).every(hasPermission)}
            onConfirm={startCombat}
            onClose={closeCombatSetup}
          />
        </DeferredPanel>
      )}
      {renderCharacterDialogs(blankCanvasDemoOpen ? undefined : characterArt)}
      {universalVttImportOpen && selectedCampaign && (
        <DeferredPanel label={t("map import")}>
          <LazyUniversalVttImportPanel
            key={`universal-vtt:${campaignId}:${currentUserId}:${getSessionTransportEpoch()}`}
            campaignId={campaignId}
            campaignName={selectedCampaign.name}
            campaignUpdatedAt={selectedCampaign.updatedAt}
            canImport={!blankCanvasDemoOpen && hasPermission("scene.create")}
            onClose={() => setUniversalVttImportOpen(false)}
            onImported={finishMapImport}
          />
        </DeferredPanel>
      )}
      <KeyboardShortcutDialog open={shortcutOverlayOpen} onClose={() => setShortcutOverlayOpen(false)} />
      <ToastStack key={`${campaignId}:${currentUserId}`} toasts={toasts} onDismiss={dismissToast} />
    </main>
    {realtimeUiState === "syncing" && <RealtimeSyncGuard />}
    </AreaSpellTable>
    </ChatCorrections.Provider>
    </PaletteLaunch.Provider>
  );
}

function AiAgentPanel(props: {
  campaignId?: string;
  onSetUp?(): void;
  localDemo: boolean;
  messages: AiAgentMessage[];
  prompt: string;
  status: string;
  busy: boolean;
  codexAuth: CodexAuthStart | null;
  referenceAsset?: MapAsset;
  referenceUploadStatus: string;
  proposals: Proposal[];
  hiddenProposalIds: ReadonlySet<string>;
  canApply: boolean;
  approvalMode: AiAgentApprovalMode;
  onApprovalModeChange(value: AiAgentApprovalMode): void;
  onPromptChange(value: string): void;
  onSend(): void;
  onNewChat(): void;
  onStop(): void;
  onUploadReference(file: File, input?: HTMLInputElement): Promise<void>;
  onClearReference(): void;
  onStartCodexAuth(): void;
  onClose(): void;
  onApply(proposal: Proposal): void;
  onReject(proposal: Proposal): void;
}) {
  const agentProposals = visibleAiAgentProposals(props.proposals, props.messages, props.hiddenProposalIds);
  const providerReadiness = useAiStudioReadiness(props.localDemo ? undefined : props.campaignId);
  const readiness: AiStudioReadiness = props.localDemo
    ? { providerBackedActionsAvailable: true, label: "Local demo agent", detail: "This demo drafts proposals locally without calling an AI provider.", statusClass: "completed" }
    : providerReadiness;
  const readinessPresentation = aiAgentReadinessPresentation(readiness, props.busy, agentProposals.length, props.status);
  const agentPanel = useMovablePanel(initialAiAgentPanelPosition, initialAiAgentPanelSize, { minWidth: 340, minHeight: 420 });
  const feedRef = useRef<HTMLElement | null>(null);
  const promptRef = useInitialControlFocus<HTMLTextAreaElement>(!readinessPresentation.composerDisabled);
  const [referenceDragActive, setReferenceDragActive] = useState(false);
  const hasStreamingAssistant = props.messages.some((message) => message.role === "assistant" && message.streaming);
  useEffect(() => {
    const feed = feedRef.current;
    if (!feed) return;
    feed.scrollTop = feed.scrollHeight;
  }, [props.busy, props.messages]);
  const dragHasFiles = (event: ReactDragEvent<HTMLElement>): boolean => Array.from(event.dataTransfer.types).includes("Files");
  const draggedImageFile = (event: ReactDragEvent<HTMLElement>): File | undefined => Array.from(event.dataTransfer.files).find((file) => file.type.startsWith("image/"));
  const handleReferenceDragEnter = (event: ReactDragEvent<HTMLFormElement>) => {
    if (!dragHasFiles(event)) return;
    event.preventDefault();
    if (readinessPresentation.composerDisabled) return;
    setReferenceDragActive(true);
  };
  const handleReferenceDragOver = (event: ReactDragEvent<HTMLFormElement>) => {
    if (!dragHasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = readinessPresentation.composerDisabled ? "none" : "copy";
    if (readinessPresentation.composerDisabled) return;
    setReferenceDragActive(true);
  };
  const handleReferenceDragLeave = (event: ReactDragEvent<HTMLFormElement>) => {
    const relatedTarget = event.relatedTarget instanceof Node ? event.relatedTarget : null;
    if (relatedTarget && event.currentTarget.contains(relatedTarget)) return;
    setReferenceDragActive(false);
  };
  const handleReferenceDrop = (event: ReactDragEvent<HTMLFormElement>) => {
    if (!dragHasFiles(event)) return;
    event.preventDefault();
    setReferenceDragActive(false);
    if (readinessPresentation.composerDisabled) return;
    const file = draggedImageFile(event);
    if (file) void props.onUploadReference(file);
  };
  const handleAiAgentPromptKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (!readinessPresentation.composerDisabled && props.prompt.trim()) props.onSend();
    }
  };
  return (
    <aside className="ai-agent-popout movable-panel" aria-label={t("AI Agent")} style={agentPanel.style} {...agentPanel.panelProps}>
      <header className="ai-agent-header floating-panel-header" title={t("Drag panel")} {...agentPanel.dragHandleProps}>
        <Hand className="floating-panel-drag-icon" size={14} aria-hidden="true" />
        <div className="ai-agent-title-block">
          <span className="section-title">{t("AI Agent")}</span>
          <strong>{readinessPresentation.headerStatus}</strong>
        </div>
        <span className="ai-agent-status-pill">{readinessPresentation.pillLabel}</span>
        <button className="icon-button" type="button" aria-label={t("Close AI Agent")} title={t("Close")} onClick={props.onClose}>
          <X size={17} />
        </button>
      </header>
      <div className="ai-agent-body">
        <div className="ai-agent-utility-bar ai-agent-controls">
          <label>
            <span>{t("Approval")}</span>
            <select
              aria-label={t("AI Agent approval mode")}
              value={props.canApply ? props.approvalMode : "manual"}
              onChange={(event) => props.onApprovalModeChange(event.target.value as AiAgentApprovalMode)}
              disabled={!props.canApply}
            >
              <option value="manual">{t("Ask before applying")}</option>
              <option value="auto">{t("Auto approve and apply")}</option>
            </select>
          </label>
          <button className="ghost-button ai-agent-new-chat-button" type="button" onClick={props.onNewChat} disabled={props.busy} aria-label={t("Start new AI Agent chat")} title={t("Start new chat")}>
            <Plus size={14} /> {t("New chat")}
          </button>
          {!readiness.providerBackedActionsAvailable && (
            <div className={`ai-trust-note ai-agent-readiness ai-availability-${readiness.statusClass}`} role="status" aria-label={t("AI Agent availability")}>
              <Shield size={15} />
              <span><strong>{readiness.label}.</strong> {readiness.detail}</span>
              {readiness.needsSetup && props.onSetUp && <button className="primary-button" type="button" onClick={props.onSetUp}>{t("Set up AI")}</button>}
            </div>
          )}
        </div>
        <section className="ai-agent-feed" aria-label={t("AI Agent messages")} ref={feedRef}>
          {props.messages.length === 0 ? (
            <div className="empty-state compact">{t("Ask for table prep, board edits, proposal review, or rules-supported actions.")}</div>
          ) : (
            props.messages.map((message) => (
              <article className={`ai-agent-message ${message.role}`} key={message.id}>
                <span>{message.role === "assistant" ? t("Agent") : message.role === "system" ? t("System") : t("You")}</span>
                {message.progress && message.streaming && <p className="ai-agent-progress">{message.progress}</p>}
                {message.activity && message.activity.length > 0 && (
                  <div className="ai-agent-activity" aria-label={t("Agent activity")}>
                    {message.activity.map((entry, index) => (
                      <p key={`${message.id}-activity-${index}`}>{entry}</p>
                    ))}
                  </div>
                )}
                {message.content.trim() && <p>{message.content}</p>}
                {message.reasoning && message.reasoning.length > 0 && message.streaming && (
                  <div className="ai-agent-reasoning live" aria-label={t("Reasoning summary")}>
                    <span>{t("Reasoning summary")}</span>
                    {message.reasoning.map((trace, index) => (
                      <p key={`${message.id}-reasoning-${index}`}>{trace}</p>
                    ))}
                  </div>
                )}
                {message.reasoning && message.reasoning.length > 0 && !message.streaming && (
                  <details className="ai-agent-reasoning">
                    <summary>{t("Reasoning summary")}</summary>
                    {message.reasoning.map((trace, index) => (
                      <p key={`${message.id}-reasoning-${index}`}>{trace}</p>
                    ))}
                  </details>
                )}
              </article>
            ))
          )}
          {props.busy && !hasStreamingAssistant && (
            <article className="ai-agent-working" aria-live="polite">
              <Bot className="ai-agent-working-bot" size={24} />
              <div>
                <span>{t("Agent working")}</span>
                <div className="ai-agent-working-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            </article>
          )}
        </section>
        {props.codexAuth && (
          <section className="ai-agent-auth-callout" aria-label={t("OpenAI sign-in")}>
            <div>
              <strong>{t("ChatGPT sign-in required")}</strong>
              <p>{t("Your request is waiting. Sign in to carry on with it.")}</p>
            </div>
            <button className="primary-button ai-agent-auth-link" type="button" onClick={props.onStartCodexAuth}>
              <KeyRound size={16} /> {t("Sign in to OpenAI")}
            </button>
          </section>
        )}
        {agentProposals.length > 0 && (
          <section className="ai-agent-proposal-list ai-agent-proposals" aria-label={t("AI Agent proposals")}>
            {agentProposals.map((proposal) => (
              <div className="ai-agent-proposal-row" key={proposal.id}>
                <span className={`status-pill ${proposal.status}`}>{proposal.status}</span>
                <strong>{proposal.title}</strong>
                <small>{t("{0} changes", formatNumber(proposal.changesJson.length))}</small>
                <p>{proposal.summary}</p>
                <details className="ai-agent-proposal-detail">
                  <summary>{t("Review proposed changes")}</summary>
                  <ul>
                    {proposal.changesJson.slice(0, 8).map((change, index) => (
                      <li key={`${change.entity}:${change.action}:${change.id ?? index}`}>
                        <strong>{titleCaseLabel(change.action)}</strong>
                        <span>{titleCaseLabel(change.entity)}{change.id ? ` · ${change.id}` : ""}</span>
                      </li>
                    ))}
                  </ul>
                  {proposal.changesJson.length > 8 && <small>{t("+{0} more changes", formatNumber(proposal.changesJson.length - 8))}</small>}
                </details>
                {(proposal.status === "pending" || proposal.status === "approved") && (
                  <div>
                    <button className="ghost-button" type="button" disabled={!props.canApply} onClick={() => props.onApply(proposal)}>
                      <Check size={14} /> {proposalReviewActionLabel(proposal)}
                    </button>
                    <button className="ghost-button" type="button" disabled={!props.canApply} onClick={() => props.onReject(proposal)}>
                      <X size={14} /> {t("Reject")}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </section>
        )}
      </div>
      <form
        className={referenceDragActive ? "ai-agent-composer drag-active" : "ai-agent-composer"}
        onDragEnter={handleReferenceDragEnter}
        onDragOver={handleReferenceDragOver}
        onDragLeave={handleReferenceDragLeave}
        onDrop={handleReferenceDrop}
        onSubmit={(event) => {
          event.preventDefault();
          if (!readinessPresentation.composerDisabled) props.onSend();
        }}
      >
        {props.referenceAsset && (
          <div className="ai-agent-composer-attachment">
            <span className="ai-agent-reference-thumb">
              <img src={assetBlobUrl(props.referenceAsset)} alt="" />
            </span>
            <span className="ai-agent-reference-name">{props.referenceAsset.name}</span>
            <button className="icon-button ai-agent-attachment-clear" type="button" aria-label={t("Clear attached image reference")} onClick={props.onClearReference} disabled={props.busy}>
              <X size={14} />
            </button>
          </div>
        )}
        {props.referenceUploadStatus && <span className="ai-agent-composer-status">{props.referenceUploadStatus}</span>}
        <textarea ref={promptRef} aria-label={t("AI Agent prompt")} value={props.prompt} placeholder={readiness.providerBackedActionsAvailable ? t("Ask the agent...") : readiness.label} onChange={(event) => props.onPromptChange(event.target.value)} onKeyDown={handleAiAgentPromptKeyDown} disabled={readinessPresentation.composerDisabled} />
        <div className="ai-agent-composer-actions">
          <label className="icon-button ai-agent-attach-button" title={t("Attach image reference")}>
            <input
              className="ai-agent-reference-input"
              type="file"
              accept="image/*"
              aria-label={t("Attach image reference")}
              disabled={readinessPresentation.composerDisabled}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) void props.onUploadReference(file, event.currentTarget);
              }}
            />
            <ImageIcon size={16} />
          </label>
          {props.busy ? (
            <button className="ghost-button ai-agent-stop-button" type="button" onClick={props.onStop}>
              <X size={16} /> {t("Stop")}
            </button>
          ) : (
            <button className="primary-button" type="submit" disabled={readinessPresentation.composerDisabled || !props.prompt.trim()}>
              <Send size={16} /> {t("Send")}
            </button>
          )}
        </div>
      </form>
      <button className="floating-panel-resize-handle" type="button" aria-label={t("Resize AI Agent panel")} title={t("Resize panel")} {...agentPanel.resizeHandleProps}>
        <Grip size={13} aria-hidden="true" />
      </button>
    </aside>
  );
}
