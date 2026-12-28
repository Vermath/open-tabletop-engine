import { RefreshCw } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useState, type ComponentProps } from "react";
import { t } from "./i18n.js";
import type { CampaignMemberInfo } from "./api.js";
import { watchNotebookSession } from "./notebook-session.js";
import { canUseNotebook } from "./offline-notebook.js";
import { DeferredPanelErrorBoundary, type DeferredPanelBoundaryProps } from "./deferred-panel-boundary.js";
import { useInitialFocusRequest } from "./use-focus-after-render.js";

/**
 * Explicit importers make direct-navigation coverage possible without eagerly
 * pulling every operator tool into the initial tabletop bundle.
 */
export const deferredPanelImporters = {
  campaignCall: () => import("./call-panel.js"),
  chat: () => import("./chat-rail.js"),
  desktopHost: () => import("./desktop-host.js"),
  tactical: () => import("./tactical-map-aids.js"),
  search: () => import("./campaign-search-panel.js"),
  preview: () => import("./player-preview-panel.js"),
  soundboard: () => import("./audio-soundboard.js"),
  campaignSetup: () => import("./campaign-setup-steps.js"),
  campaignRules: () => import("./campaign-rules-profile.js"),
  campaignPeople: () => import("./campaign-people-panels.js"),
  sceneDelegation: () => import("./scene-delegation-panel.js"),
  setupWizard: () => import("./setup-wizard.js"),
  agent: () => import("./ai-agent-panel.js"),
  gridCalibration: () => import("./grid-calibration.js"),
  combatDock: () => import("./combat-dock.js"),
  combatSetup: () => import("./combat-setup-dialog.js"),
  encounters: () => import("./encounter-builder.js"),
  combat: () => import("./combat-panel.js"),
  typedDamage: () => import("./typed-damage-card.js"),
  journal: () => import("./journal-panel.js"),
  notebook: () => import("./personal-notebook-panel.js"),
  worlds: () => import("./world-atlas-panel.js"),
  handouts: () => import("./handout-library-panel.js"),
  sessions: () => import("./session-desk-panel.js"),
  mcp: () => import("./mcp-panel.js"),
  deviceStorage: () => import("./device-storage-panel.js"),
  transfers: () => import("./character-transfer-panel.js"),
  archives: () => import("./archive-wizards.js"),
  partyRolls: () => import("./party-roll-panel.js"),
  tableDisplay: () => import("./table-display-panel.js"),
  tableTools: () => import("./table-tools-panel.js"),
  levels: () => import("./scene-level-editor.js"),
  mapMemory: () => import("./scene-memory-dialog.js"),
  annotationSettings: () => import("./annotation-settings.js"),
  sceneComparison: () => import("./scene-comparison-panel.js"),
  fogPresets: () => import("./fog-presets.js"),
  lamp: () => import("./token-lamp-dialog.js"),
  movement: () => import("./movement-planner.js"),
  tableSchedule: () => import("./table-schedule-planner.js"),
  sessionReplay: () => import("./session-replay-panel.js"),
  sessionCheck: () => import("./session-check-panel.js"),
  diceMacros: () => import("./dice-macro-panel.js"),
  admin: () => import("./admin-panel.js"),
  ai: () => import("./ai-panel.js"),
  actor: () => import("./actor-panel.js"),
  campaignMemory: () => import("./campaign-memory-panel.js"),
  campaignWebhooks: () => import("./campaign-webhooks-panel.js"),
  compendium: () => import("./compendium-panel.js"),
  compatibility: () => import("./compatibility-panel.js"),
  contentImport: () => import("./content-import-workspace.js"),
  universalVttImport: () => import("./universal-vtt-import-panel.js"),
  controlledCreatures: () => import("./controlled-creatures-panel.js"),
  characterImport: () => import("./character-import-dialog.js"),
  characterCreator: () => import("./character-creator-dialog.js"),
  characterArt: () => import("./character-art.js"),
  profile: () => import("./profile-preferences-form.js"),
  advancement: () => import("./advancement-flow.js"),
  dndCharacterReview: () => import("./dnd-character-review-panel.js"),
  dndCustomContent: () => import("./dnd-custom-content-panel.js"),
  dndInventoryCommerce: () => import("./dnd-inventory-commerce-panel.js"),
  sdk: () => import("./sdk-panel.js")
} as const;

/** Backward-compatible name for direct-navigation tests and consumers. */
export const nonAiPanelImporters = deferredPanelImporters;

/** Fetch offline-capable controls while online, even when their tab is closed.
 * These imports only load code. They do not read, write or sync player data. */
export function usePreparePanel(enabled: boolean, load: () => Promise<unknown>) {
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    function prepare() {
      void load().catch(() => {
        if (!disposed) window.addEventListener("online", prepare, { once: true });
      });
    }
    prepare();
    return () => {
      disposed = true;
      window.removeEventListener("online", prepare);
    };
  }, [enabled, load]);
}

const prepareNotebook = () => Promise.all([deferredPanelImporters.journal(), deferredPanelImporters.notebook()]);

/** Load just the code while the host is reachable. Opening a journal or
 * downloading a draft in this tab must still work after sharing stops.
 * Don't inspect device writing or opt anyone into an offline shortcut. */
export function useNotebookAccess(seat: CampaignMemberInfo | undefined, userId: string, epoch: number) {
  const writing = useMemo(() => new Map<string, string>(), [userId, epoch]);
  const [endedEpoch, setEndedEpoch] = useState<number>();
  const eligible = Boolean(seat && seat.userId === userId && canUseNotebook(seat));
  const enabled = eligible && endedEpoch !== epoch;
  useEffect(() => {
    if (!userId || endedEpoch === epoch) return;
    return watchNotebookSession(userId, writing, () => setEndedEpoch(epoch));
  }, [userId, writing, epoch, endedEpoch]);
  usePreparePanel(enabled, prepareNotebook);
  // A password change or sign-out ends the whole session, including any
  // temporary writing left at a different table. Never read the entries here.
  return { session: enabled ? writing : undefined, needsRefresh: eligible && !enabled, temporaryNotebook: writing.size > 0 };
}

export const LazyTacticalMapAids = lazy(async () => ({ default: (await deferredPanelImporters.tactical()).TacticalMapAids }));
export const LazyDesktopHost = lazy(async () => ({ default: (await deferredPanelImporters.desktopHost()).DesktopHost }));
export const LazyPersonalNotebook = lazy(deferredPanelImporters.notebook);
export const LazyAudioSoundboard = lazy(async () => ({ default: (await deferredPanelImporters.soundboard()).AudioSoundboard }));
export const LazyCampaignSetupSteps = lazy(async () => ({ default: (await deferredPanelImporters.campaignSetup()).CampaignSetupSteps }));
export const LazyFirstSessionSetupChecklist = lazy(async () => ({ default: (await deferredPanelImporters.campaignSetup()).FirstSessionSetupChecklist }));
export const LazyCampaignRulesProfilePanel = lazy(async () => ({ default: (await deferredPanelImporters.campaignRules()).CampaignRulesProfilePanel }));
export const LazyCampaignMembersPanel = lazy(async () => ({ default: (await deferredPanelImporters.campaignPeople()).CampaignMembersPanel }));
export const LazyCampaignOwnershipTransfer = lazy(async () => ({ default: (await deferredPanelImporters.campaignPeople()).CampaignOwnershipTransfer }));
export const LazyOrganizationInviteRoster = lazy(async () => ({ default: (await deferredPanelImporters.campaignPeople()).OrganizationInviteRoster }));
export const LazySceneComparisonPanel = lazy(async () => ({ default: (await deferredPanelImporters.sceneComparison()).SceneComparisonPanel }));
export const LazySceneDelegationPanel = lazy(async () => ({ default: (await deferredPanelImporters.sceneDelegation()).SceneDelegationPanel }));
export const LazySetupWizard = lazy(deferredPanelImporters.setupWizard);
export const LazyCombatDock = lazy(deferredPanelImporters.combatDock);
export const LazyCombatSetupDialog = lazy(async () => ({ default: (await deferredPanelImporters.combatSetup()).CombatSetupDialog }));
export const LazyMcpPanel = lazy(async () => ({ default: (await deferredPanelImporters.mcp()).McpPanel }));
export const LazyDeviceStoragePanel = lazy(async () => ({ default: (await deferredPanelImporters.deviceStorage()).DeviceStoragePanel }));
export const LazyEncounterBuilderDialog = lazy(async () => ({ default: (await deferredPanelImporters.encounters()).EncounterBuilderDialog }));
export const LazyChatRail = lazy(async () => ({ default: (await deferredPanelImporters.chat()).MemoizedChatRail }));
export const LazyCombatPanel = lazy(async () => ({ default: (await deferredPanelImporters.combat()).CombatPanel }));
export const LazyTypedDamageCard = lazy(async () => ({ default: (await deferredPanelImporters.typedDamage()).TypedDamageCard }));
export const LazyJournalPanel = lazy(async () => ({ default: (await deferredPanelImporters.journal()).JournalPanel }));
export const LazyWorldAtlasPanel = lazy(async () => ({ default: (await deferredPanelImporters.worlds()).WorldAtlasPanel }));
export const LazyHandoutLibraryPanel = lazy(async () => ({ default: (await deferredPanelImporters.handouts()).HandoutLibraryPanel }));
export const LazySessionDeskPanel = lazy(async () => ({ default: (await deferredPanelImporters.sessions()).SessionDeskPanel }));
export const LazyLiveSessionBanner = lazy(async () => ({ default: (await deferredPanelImporters.sessions()).LiveSessionBanner }));
export const LazyCharacterTransferPanel = lazy(async () => ({ default: (await deferredPanelImporters.transfers()).CharacterTransferPanel }));
export const LazyMovementPlanner = lazy(deferredPanelImporters.movement);
export const LazyArchiveImportWizard = lazy(async () => ({ default: (await deferredPanelImporters.archives()).ArchiveImportWizard }));
export const LazyArchiveExportWizard = lazy(async () => ({ default: (await deferredPanelImporters.archives()).ArchiveExportWizard }));
export const LazyPartyRollPanel = lazy(async () => ({ default: (await deferredPanelImporters.partyRolls()).PartyRollPanel }));
export const LazyTableDisplayPanel = lazy(async () => ({ default: (await deferredPanelImporters.tableDisplay()).DisplayPanel }));
export const LazyTableToolsPanel = lazy(async () => ({ default: (await deferredPanelImporters.tableTools()).TableToolsPanel }));
export const LazyTableSchedulePlanner = lazy(async () => ({ default: (await deferredPanelImporters.tableSchedule()).TableSchedulePlanner }));
export const LazySessionReplayEditor = lazy(async () => ({ default: (await deferredPanelImporters.sessionReplay()).SessionReplayEditor }));
export const LazySessionReplayViewer = lazy(async () => ({ default: (await deferredPanelImporters.sessionReplay()).SessionReplayViewer }));
export const LazySessionCheckPanel = lazy(async () => ({ default: (await deferredPanelImporters.sessionCheck()).SessionCheckPanel }));
export const LazyDiceMacroPanel = lazy(async () => ({ default: (await deferredPanelImporters.diceMacros()).DiceMacroPanel }));
export const LazyAdminPanel = lazy(async () => ({ default: (await deferredPanelImporters.admin()).AdminPanel }));
export const LazyAiPanel = lazy(async () => ({ default: (await deferredPanelImporters.ai()).AiPanel }));
export const LazyActorPanel = lazy(async () => ({ default: (await deferredPanelImporters.actor()).LiveActorPanel }));
export const LazyCampaignMemoryPanel = lazy(async () => ({ default: (await deferredPanelImporters.campaignMemory()).CampaignMemoryPanel }));
export const LazyCampaignWebhooksPanel = lazy(async () => ({ default: (await deferredPanelImporters.campaignWebhooks()).CampaignWebhooksPanel }));
export const LazyCompendiumPanel = lazy(async () => ({ default: (await deferredPanelImporters.compendium()).CompendiumPanel }));
export const LazyCompatibilityPanel = lazy(async () => ({ default: (await deferredPanelImporters.compatibility()).CompatibilityPanel }));
export const LazyContentImportPanel = lazy(async () => ({ default: (await deferredPanelImporters.contentImport()).ContentImportWorkspace }));
export const LazyUniversalVttImportPanel = lazy(async () => ({ default: (await deferredPanelImporters.universalVttImport()).UniversalVttImportPanel }));
export const LazyControlledCreaturesPanel = lazy(async () => ({ default: (await deferredPanelImporters.controlledCreatures()).ControlledCreaturesPanel }));
export const LazyCharacterImportDialog = lazy(async () => ({ default: (await deferredPanelImporters.characterImport()).CharacterImportDialog }));
export const LazyCharacterCreatorDialog = lazy(async () => ({ default: (await deferredPanelImporters.characterCreator()).CharacterCreatorDialog }));
export const LazyCampaignCall = lazy(async () => ({ default: (await deferredPanelImporters.campaignCall()).CampaignCallPanel }));
export const LazyCharacterArtDialog = lazy(async () => ({ default: (await deferredPanelImporters.characterArt()).CharacterArtDialog }));
export const LazyProfilePreferences = lazy(async () => ({ default: (await deferredPanelImporters.profile()).ProfilePreferences }));
export const LazyAdvancementFlow = lazy(async () => ({ default: (await deferredPanelImporters.advancement()).AdvancementFlow }));
export const LazyDndCharacterReviewPanel = lazy(async () => ({ default: (await deferredPanelImporters.dndCharacterReview()).DndCharacterReviewPanel }));
export const LazyDndCustomContentPanel = lazy(async () => ({ default: (await deferredPanelImporters.dndCustomContent()).DndCustomContentPanel }));
export const LazyDndInventoryCommercePanel = lazy(async () => ({ default: (await deferredPanelImporters.dndInventoryCommerce()).DndInventoryCommercePanel }));
export const LazyCampaignSearchPanel = lazy(async () => ({ default: (await deferredPanelImporters.search()).CampaignSearchPanel }));
export const LazyPlayerPreviewPanel = lazy(async () => ({ default: (await deferredPanelImporters.preview()).PlayerPreviewPanel }));
export const LazySdkPanel = lazy(async () => ({ default: (await deferredPanelImporters.sdk()).SdkPanel }));

// The local demo can continue without a network. Only warm these tools there.
export const prepareLocalTools = () => Promise.all([deferredPanelImporters.agent(), deferredPanelImporters.gridCalibration()]);

// React.lazy caches rejected imports. Keep its identity for one open panel
// so reopening after a connection failure retries without reloading the table.
export function LazyAiAgentPanel(props: Omit<ComponentProps<typeof import("./ai-agent-panel.js").default>, "initialFocus">) {
  const [Panel] = useState(() => lazy(deferredPanelImporters.agent));
  const initialFocus = useInitialFocusRequest();
  return <DeferredPanel label={t("AI Agent")} onDismiss={props.onClose}><Panel {...props} initialFocus={initialFocus} /></DeferredPanel>;
}

export function LazyGridCalibrationPanel(props: ComponentProps<typeof import("./grid-calibration.js").GridCalibrationPanel>) {
  const [Panel] = useState(() => lazy(async () => ({ default: (await deferredPanelImporters.gridCalibration()).GridCalibrationPanel })));
  return <DeferredPanel label={t("Calibrate grid")} onDismiss={props.onClose}><Panel {...props} /></DeferredPanel>;
}

export function DeferredPanel({ label, children, compact, onDismiss }: DeferredPanelBoundaryProps & { compact?: boolean }) {
  return (
    <DeferredPanelErrorBoundary label={label} onDismiss={onDismiss}>
      <Suspense fallback={
        <div className="deferred-panel-fallback" role="status" aria-live="polite">
          <RefreshCw className="spin" size={16} aria-hidden="true" /> <span className={compact ? "sr-only" : undefined}>Loading {label}...</span>
        </div>
      }>
        {children}
      </Suspense>
    </DeferredPanelErrorBoundary>
  );
}
