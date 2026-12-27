import { shortLandscape, useMedia } from "./use-media.js";
import type { Campaign, MapAsset, Scene } from "@open-tabletop/core";
import { BookOpen, Boxes, Brain, ChevronDown, ChevronUp, Copy, Eye, FileText, Globe2, Map as MapIcon, MessageSquare, PanelRightClose, PanelRightOpen, PencilLine, Plus, ScrollText, Search, Shield, Swords, Timer, Trash2, Upload, Users } from "lucide-react";
import { Fragment, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { MapThumbnail } from "./animated-map.js";
import { useBoardDisclosure } from "./board-actions.js";
import { isMapBackground } from "./map-media.js";
import { memoWithEventProps } from "./memo-with-event-props.js";
import { TabButton } from "./scene-canvas.js";
import { sceneQuickCreateIndex, sceneTabWrapClass, showTrailingSceneCreate } from "./scene-tabs.js";
import { ActionMenu } from "./action-menu.js";
import { WorkspaceLinkButton } from "./workspace-link.js";
import "./inspector-tabs.css";
import { formatNumber } from "./sheet-format.js";

import type { InspectorTab } from "./workspace-ui-constants.js";
import { t } from "./i18n.js";
export type { InspectorTab } from "./workspace-ui-constants.js";
export const inspectorPanelNames: Record<InspectorTab, string> = {
  actors: "Actors", compendium: "Compendium", sessions: "Sessions", worlds: "Worlds", handouts: "Handouts", journal: "Journal", memory: "Canon", search: "Search", chat: "Chat", combat: "Combat", content: "Assets", plugins: "Plugins"
};

/** Preserves the current editor while small phones show one workspace surface at a time. */
export function useWorkspacePanelVisibility(guided = false) {
  // The guided adventure also needs its roll and movement controls on the map.
  const shortPhoneWorkspaceQuery = guided ? "(max-width: 900px)" : "(max-width: 640px) and (max-height: 680px), " + shortLandscape;
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [prepScenePreview, setPrepScenePreview] = useState(false);
  const shortPhone = useMedia(shortPhoneWorkspaceQuery);

  const showScene = () => {
    setPrepScenePreview(true);
    if (window.matchMedia(shortPhoneWorkspaceQuery).matches) setInspectorOpen(false);
  };

  return { inspectorOpen, setInspectorOpen, prepScenePreview, setPrepScenePreview, shortPhone, showScene };
}

interface WorkspaceCampaignSwitcherProps {
  campaigns: Campaign[];
  campaignId: string;
  onSelectCampaign: (campaign: Campaign) => void;
}

export function WorkspaceCampaignSwitcher({ campaigns, campaignId, onSelectCampaign }: WorkspaceCampaignSwitcherProps) {
  const selectedCampaign = campaigns.find((campaign) => campaign.id === campaignId);
  const switcher = useBoardDisclosure<HTMLDetailsElement>();
  const campaignNavigation = (
    <nav className="campaign-list" aria-label={t("Campaigns")}>
      {campaigns.map((campaign) => (
        <button
          className={campaign.id === campaignId ? "nav-item active" : "nav-item"}
          key={campaign.id}
          type="button"
          aria-pressed={campaign.id === campaignId}
          onClick={() => { switcher.close(true); onSelectCampaign(campaign); }}
        >
          <Shield size={16} />
          <span>{campaign.name}</span>
        </button>
      ))}
    </nav>
  );
  return (
    campaigns.length > 1 ? (
      <details className="campaign-switcher" ref={switcher.ref}>
        <summary aria-label={`Switch campaign: ${selectedCampaign?.name ?? "Choose campaign"}`} title={selectedCampaign?.name}>
          <Shield size={16} aria-hidden="true" />
          <span><small>{t("Campaign")}</small><strong>{selectedCampaign?.name ?? t("Choose campaign")}</strong></span>
          <ChevronDown size={15} aria-hidden="true" />
        </summary>
        {campaignNavigation}
      </details>
    ) : campaignNavigation
  );
}

interface WorkspaceSceneTabsProps {
  visibleScenes: Scene[];
  assets: MapAsset[];
  sceneId: string;
  selectedPrepSceneIds: string[];
  accessibleSceneCount: number;
  canSelectPrepScenes: boolean;
  canQuickCreateScene: boolean;
  canQuickDeleteScenes: boolean;
  onSelectScene: (sceneId: string) => unknown;
  onToggleSceneSelection: (sceneId: string, selected: boolean) => void;
  onCreateScene: (beforeScene?: Scene) => void;
  onDeleteScene: (scene: Scene) => void;
}

function focusAdjacentScene(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const strip = event.currentTarget.closest(".scene-tabs");
  const buttons = Array.from(strip?.querySelectorAll<HTMLButtonElement>("button.scene-tab") ?? []);
  const current = buttons.indexOf(event.currentTarget);
  if (current < 0) return;
  event.preventDefault();
  event.stopPropagation();
  // Moving focus must never start loading a scene. Enter or Space selects it.
  const destination = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
    : (current + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
  buttons[destination]?.focus();
}

function SceneTabs({
  visibleScenes, assets, sceneId, selectedPrepSceneIds, accessibleSceneCount,
  canSelectPrepScenes, canQuickCreateScene, canQuickDeleteScenes,
  onSelectScene, onToggleSceneSelection, onCreateScene, onDeleteScene
}: WorkspaceSceneTabsProps) {
  const quickCreateSceneIndex = sceneQuickCreateIndex(visibleScenes.length);
  const showTrailingSceneCreateButton = showTrailingSceneCreate(visibleScenes.length);
  const assetsById = useMemo(() => new Map(assets.map((asset) => [asset.id, asset])), [assets]);
  const selectedIds = useMemo(() => new Set(selectedPrepSceneIds), [selectedPrepSceneIds]);
  const activeButton = useRef<HTMLButtonElement>(null);
  const activeIndex = visibleScenes.findIndex((scene) => scene.id === sceneId);
  useLayoutEffect(() => {
    // Back and Forward change the scene without clicking a tab. Follow that
    // selection only if the user was already working in the scene strip.
    const button = activeButton.current;
    if (button?.closest(".scene-tabs")?.contains(button.ownerDocument.activeElement)) {
      button.focus({ preventScroll: true });
    }
  }, [sceneId]);
  useLayoutEffect(() => {
    const button = activeButton.current;
    const strip = button?.closest<HTMLElement>(".scene-tabs");
    if (!button || !strip) return;
    // Only scroll this strip. A deep link must not move the board or the page.
    const reveal = () => {
      if (!strip.clientWidth || strip.scrollWidth <= strip.clientWidth) return;
      // Keyboard navigation moves focus without changing scenes. A late
      // measurement must keep that control in view until focus leaves the strip.
      const focused = strip.ownerDocument.activeElement;
      const target = focused && strip.contains(focused) ? focused : button;
      const viewport = strip.getBoundingClientRect();
      const selected = target.getBoundingClientRect();
      const link = target === button ? strip.querySelector(".workspace-link")?.getBoundingClientRect() : undefined;
      const end = link && link.right - selected.left <= viewport.width ? link.right : selected.right;
      // Scroll offsets are rounded to device pixels. Round outward so a fractional edge isn't left clipped.
      if (selected.left < viewport.left) strip.scrollLeft += Math.floor(selected.left - viewport.left);
      else if (end > viewport.right) strip.scrollLeft += Math.ceil(end - viewport.right);
    };
    reveal();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [sceneId, activeIndex, visibleScenes.length, canSelectPrepScenes, canQuickDeleteScenes]);
  return (
    <div className="scene-tabs" role="group" aria-label={t("Scene navigation")}>
      {visibleScenes.map((scene, index) => {
        const backgroundAsset = scene.backgroundAssetId ? assetsById.get(scene.backgroundAssetId) : undefined;
        const sceneSelected = canSelectPrepScenes && selectedIds.has(scene.id);
        return (
          <Fragment key={scene.id}>
            {canQuickCreateScene && index === quickCreateSceneIndex && (
              <button className="icon-button scene-tab-add" type="button" aria-label={t("Add draft scene before {0}", scene.name)} title={t("Add draft scene before {0}", scene.name)} onClick={() => onCreateScene(scene)}>
                <Plus size={16} />
              </button>
            )}
            <div className={sceneTabWrapClass(canSelectPrepScenes, sceneSelected, canQuickDeleteScenes)}>
              {canSelectPrepScenes && (
                <input
                  aria-label={t("Select scene {0}", scene.name)}
                  checked={sceneSelected}
                  className="scene-tab-select"
                  type="checkbox"
                  onChange={(event) => onToggleSceneSelection(scene.id, event.target.checked)}
                />
              )}
              <button className={scene.id === sceneId ? "scene-tab active" : "scene-tab"} type="button"
                ref={scene.id === sceneId ? activeButton : undefined} aria-pressed={scene.id === sceneId}
                title={[scene.name, scene.folder].filter(Boolean).join(" · ")}
                aria-keyshortcuts="ArrowLeft ArrowRight Home End" onKeyDown={focusAdjacentScene} onClick={() => onSelectScene(scene.id)}>
                <span className="scene-tab-thumb">{backgroundAsset && isMapBackground(backgroundAsset) ? <MapThumbnail asset={backgroundAsset} lazy /> : scene.active ? <Eye size={14} /> : <FileText size={14} />}</span>
                <span>{scene.name}</span>
                {scene.folder && <small>{scene.folder}</small>}
              </button>
              {canQuickDeleteScenes && (
                <button className="icon-button scene-tab-delete" type="button" aria-label={t("Review deletion for scene {0}", scene.name)} title={t("Review deletion for {0}", scene.name)} onClick={() => onDeleteScene(scene)}>
                  <Trash2 size={14} />
                </button>
              )}
            </div>
            {scene.id === sceneId && <WorkspaceLinkButton campaignId={scene.campaignId} kind="scene" id={scene.id} label={t("Copy scene link")} />}
          </Fragment>
        );
      })}
      {canQuickCreateScene && showTrailingSceneCreateButton && (
        <button className="icon-button scene-tab-add" type="button" aria-label={t("Add draft scene after newest scene")} title={t("Add draft scene after newest scene")} onClick={() => onCreateScene()}>
          <Plus size={16} /><span className="scene-add-label" aria-hidden="true">{t("Scene")}</span>
        </button>
      )}
      {visibleScenes.length === 0 && accessibleSceneCount === 0 && canQuickCreateScene && (
        <button className="icon-button scene-tab-add" type="button" aria-label={t("Add draft scene")} title={t("Add draft scene")} onClick={() => onCreateScene()}>
          <Plus size={16} />
        </button>
      )}
      {visibleScenes.length === 0 && <span className="empty-state compact">{t("No scenes match filters.")}</span>}
    </div>
  );
}

export const WorkspaceSceneTabs = memoWithEventProps(SceneTabs, [
  "onSelectScene", "onToggleSceneSelection", "onCreateScene", "onDeleteScene"
]);

interface WorkspaceViewControlsProps {
  shortPhone: boolean;
  contentWorkspace: boolean;
  inspectorVisible: boolean;
  prepScenePreview: boolean;
  chatUnreadCount: number;
  onToggleScenePreview: () => void;
  onToggleInspector: () => void;
  banner?: { hidden: boolean; toggle: () => void };
}

export function WorkspaceViewControls({
  shortPhone, contentWorkspace, inspectorVisible, prepScenePreview, chatUnreadCount,
  onToggleScenePreview, onToggleInspector, banner
}: WorkspaceViewControlsProps) {
  const viewAction = inspectorVisible ? (shortPhone ? t("Show scene") : t("Hide inspector")) : t("Show inspector");
  const targetsScene = shortPhone && inspectorVisible;
  return (
    <div className="workspace-view-actions" aria-label={t("Workspace view")}>
      {contentWorkspace && inspectorVisible && !shortPhone && (
        <button className={prepScenePreview ? "ghost-button active" : "ghost-button"} type="button" aria-controls="scene-workspace" aria-expanded={prepScenePreview} onClick={onToggleScenePreview}>
          <MapIcon size={15} /> {prepScenePreview ? t("Hide scene") : t("Show scene")}
        </button>
      )}
      <button className="ghost-button inspector-toggle" type="button" aria-label={viewAction} title={viewAction} aria-controls={targetsScene ? "scene-workspace" : "workspace-inspector"} aria-expanded={targetsScene ? false : inspectorVisible} aria-describedby={!inspectorVisible && chatUnreadCount > 0 ? "inspector-chat-unread" : undefined} onClick={onToggleInspector}>
        {targetsScene ? <MapIcon size={17} /> : inspectorVisible ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}
        <span className="inspector-toggle-label">{viewAction}</span>
        {!inspectorVisible && chatUnreadCount > 0 && <>
          <span className="inspector-unread-badge" aria-hidden="true">{t("Chat {0}", formatNumber(chatUnreadCount))}</span>
          <span id="inspector-chat-unread" className="sr-only">{formatNumber(chatUnreadCount)} unread chat {chatUnreadCount === 1 ? t("message") : t("messages")}</span>
        </>}
      </button>
      {banner && <button className="ghost-button banner-toggle" type="button" aria-expanded={!banner.hidden} aria-label={banner.hidden ? t("Show banner") : t("Hide banner")}
        title={banner.hidden ? t("Show banner") : t("Hide banner")} onClick={banner.toggle}>
        {banner.hidden ? <ChevronDown size={17} aria-hidden="true" /> : <ChevronUp size={17} aria-hidden="true" />}
      </button>}
    </div>
  );
}

interface WorkspaceInspectorTabsProps {
  inspectorTabs: readonly InspectorTab[];
  tab: InspectorTab;
  chatUnreadCount: number;
  onSelectTab: (tab: InspectorTab) => void;
  panelSize?: ReactNode;
}

const inspectorIcons = {
  actors: Users, compendium: BookOpen, sessions: Timer, worlds: Globe2, handouts: BookOpen, journal: ScrollText,
  memory: Brain, search: Search, chat: MessageSquare, combat: Swords, content: Upload, plugins: Boxes,
} satisfies Record<InspectorTab, typeof Users>;
const inspectorMoreClassName = "ghost-button small inspector-tab-more";

export function WorkspaceInspectorTabs({ inspectorTabs, tab, chatUnreadCount, onSelectTab, panelSize }: WorkspaceInspectorTabsProps) {
  const ordered = (Object.keys(inspectorPanelNames) as InspectorTab[]).filter((item) => inspectorTabs.includes(item));
  const row = useRef<HTMLDivElement>(null);
  const sizeControl = useRef<HTMLDivElement>(null);
  const measurement = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState<number | undefined>(undefined);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [remembered, setRemembered] = useState<InspectorTab>();
  const labels = (item: InspectorTab) => item === "chat" && chatUnreadCount ? `${t("Chat")} (${formatNumber(chatUnreadCount)})` : t(inspectorPanelNames[item]);
  const choicesKey = ordered.join(":");
  useLayoutEffect(() => {
    if (!row.current || !measurement.current) return;
    const measure = () => {
      setAvailable((row.current?.clientWidth ?? 0) - (sizeControl.current ? sizeControl.current.offsetWidth + 4 : 0));
      setWidths(Object.fromEntries(Array.from(measurement.current?.querySelectorAll<HTMLElement>("[data-measure]") ?? []).map((element) => [element.dataset.measure!, element.getBoundingClientRect().width])));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(row.current);
    if (sizeControl.current) observer.observe(sizeControl.current);
    // The measuring strip is capped to the panel width. Its labels can still
    // grow or shrink when the user changes text size or a font finishes loading.
    measurement.current.querySelectorAll("[data-measure]").forEach(label => observer.observe(label));
    measure();
    return () => observer.disconnect();
  }, [choicesKey, chatUnreadCount, Boolean(panelSize)]);

  const visibleIds = new Set(ordered);
  if (available !== undefined && ordered.every((item) => widths[item] !== undefined)) {
    const fitsAll = ordered.reduce((sum, item) => sum + widths[item]! + 4, 16) <= available;
    if (!fitsAll) {
      visibleIds.clear();
      let remaining = available - (widths.more ?? 64) - 24;
      for (const item of new Set([tab, remembered, "actors", "chat", "combat", ...ordered] as const)) {
        if (!item || !ordered.includes(item)) continue;
        const width = widths[item]! + 4;
        if (item === tab || width <= remaining) {
          visibleIds.add(item);
          remaining -= width;
        }
      }
    }
  }
  const overflow = ordered.filter((item) => !visibleIds.has(item));
  const activateAndFocus = (item: InspectorTab) => {
    onSelectTab(item);
    requestAnimationFrame(() => document.getElementById("inspector-tab-" + item)?.focus());
  };
  return (
    <div className="inspector-tab-bar" ref={row}>
      <div className="tabs inspector-tabs" role="tablist" aria-label={t("Inspector panels")} onKeyDownCapture={(event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        const focused = (event.target as HTMLElement).closest("[role='tab']");
        const index = ordered.findIndex((item) => focused?.id === "inspector-tab-" + item);
        if (index < 0) return;
        event.preventDefault();
        event.stopPropagation();
        const next = event.key === "Home" ? 0 : event.key === "End" ? ordered.length - 1
          : (index + (event.key === "ArrowRight" ? 1 : -1) + ordered.length) % ordered.length;
        activateAndFocus(ordered[next]!);
      }}>
        {ordered.filter((item) => visibleIds.has(item)).map((item) => {
          const Icon = inspectorIcons[item];
          return <TabButton key={item} active={tab === item} icon={<Icon size={15} />} label={labels(item)} tabId={"inspector-tab-" + item} panelId={"inspector-panel-" + item} onClick={() => onSelectTab(item)} />;
        })}
      </div>
      {overflow.length > 0 && (
        <ActionMenu label={t("More inspector panels")} className={inspectorMoreClassName} trigger={<>{t("More")} <ChevronDown size={12} /></>}>
          {(close) => overflow.map((item) => {
            const Icon = inspectorIcons[item];
            return <button className="ghost-button small" type="button" role="menuitem" key={item} onClick={() => {
              close();
              setRemembered(item);
              activateAndFocus(item);
            }}><Icon size={15} aria-hidden="true" /> {labels(item)}</button>;
          })}
        </ActionMenu>
      )}
      {panelSize && <div ref={sizeControl}>{panelSize}</div>}
      <div className="inspector-tab-measure" aria-hidden="true" ref={measurement}>
        {ordered.map((item) => {
          const Icon = inspectorIcons[item];
          return <span key={item} data-measure={item}><Icon size={15} /> {labels(item)}</span>;
        })}
        <span className={inspectorMoreClassName} data-measure="more">{t("More")} <ChevronDown size={12} /></span>
      </div>
    </div>
  );
}

interface WorkspaceHeadingProps {
  live?: boolean;
  singleScene?: Pick<Scene, "campaignId" | "id">;
  campaignName?: string;
  workspaceEyebrow: string;
  heading: string;
  realtimeUiState: string;
  sessionPulseStatus: string;
  onlineParticipantLabel: string;
  onlineCount: number;
  localDemo?: boolean;
  sceneActive?: boolean;
  onViewAsPlayer?(): void;
  onWorkOnCopy?(): void;
  copyDisabled?: boolean;
}

export function WorkspaceHeading({
  live, singleScene, campaignName, workspaceEyebrow, heading, realtimeUiState,
  sessionPulseStatus, onlineParticipantLabel, onlineCount, sceneActive, localDemo, onViewAsPlayer, onWorkOnCopy, copyDisabled
}: WorkspaceHeadingProps) {
  const sharedTitle = campaignName === heading;
  const detailsId = useId();
  const details = useRef<HTMLDivElement>(null);
  const campaign = <span aria-label={t("Current campaign")}>{campaignName ?? t("No campaign selected")}</span>;
  return (
    <div className="workspace-heading">
      <div className="eyebrow" title={sharedTitle ? workspaceEyebrow : [campaignName, workspaceEyebrow].filter(Boolean).join(" · ")}>
        {!sharedTitle && <>{campaign}{workspaceEyebrow && <span aria-hidden="true"> · </span>}</>}{workspaceEyebrow}
      </div>
      <h1 title={heading} aria-label={live || sharedTitle ? heading : undefined}>
        {live ? <button type="button" className="table-heading-button" popoverTarget={detailsId}
          aria-label={t("Table details for {0}", heading)}>
          <span>{sharedTitle ? campaign : heading}</span><ChevronDown size={14} aria-hidden="true" />
        </button> : sharedTitle ? campaign : heading}
      </h1>
      {live && <div className="table-heading-details" ref={details} id={detailsId} popover="auto">
        <small>{campaignName}</small>
        <strong>{heading}</strong>
        <span>{workspaceEyebrow}</span>
        {!localDemo && <span>{t("{0} · {1} online", sessionPulseStatus, formatNumber(onlineCount))}</span>}
        {!localDemo && sceneActive !== undefined && <span>{sceneActive ? t("Live to players") : t("Draft preview")}</span>}
        {singleScene && <WorkspaceLinkButton key={singleScene.id} campaignId={singleScene.campaignId}
          kind="scene" id={singleScene.id} label={t("Copy scene link")} showLabel />}
        {!localDemo && sceneActive && onViewAsPlayer && <button type="button" className="ghost-button" onClick={() => {
          details.current?.hidePopover();
          onViewAsPlayer();
        }}><Eye size={16} aria-hidden="true" /> {t("View as player")}</button>}
      </div>}
      {localDemo ? <div className="session-pulse" role="status">{t("Local demo · Only in this tab")}</div> :
      <div className="session-pulse" data-connection-state={realtimeUiState} role="status" aria-live="polite" aria-atomic="true" aria-label={t("Session connection: {0}; {1}", sessionPulseStatus, onlineParticipantLabel)}>
        <span aria-hidden="true" />
        <b>{t("{0} · {1} online", sessionPulseStatus, formatNumber(onlineCount))}</b>
        {live && <small aria-hidden="true">{realtimeUiState === "connected" ? t("{0} online", formatNumber(onlineCount)) : sessionPulseStatus}</small>}
      </div>}
      {!localDemo && sceneActive !== undefined && (sceneActive ? <>
        {onViewAsPlayer ? (
          <button className="scene-visibility-badge live" type="button" aria-haspopup="dialog"
            aria-label={t("Live to players · View as player")} title={t("View as player")} onClick={onViewAsPlayer}>
            <Eye size={15} aria-hidden="true" /> <span>{t("Live to players")}</span>
          </button>
        ) : <div className="scene-visibility-badge live" role="status"><Eye size={13} aria-hidden="true" /> <span>{t("Live to players")}</span></div>}
        {onWorkOnCopy && <button type="button" className="ghost-button small work-on-copy" onClick={onWorkOnCopy} disabled={copyDisabled}
          title={t("Create a draft and leave the live scene unchanged")}>
          <Copy size={14} aria-hidden="true" /> {t("Work on a copy")}
        </button>}
      </> : <div className="scene-visibility-badge draft" role="status" aria-label={t("Draft preview")}>
        <PencilLine size={14} aria-hidden="true" />
        <span>{t("Draft preview")}</span>
        <small aria-hidden="true">{t("Draft")}</small>
      </div>)}
    </div>
  );
}
