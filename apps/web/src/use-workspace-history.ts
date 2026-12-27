import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { Snapshot } from "./api.js";
import type { InspectorTab } from "./workspace-navigation.js";
import { isWorkspaceAddress, parseWorkspaceHash, resolveWorkspaceRoute, workspaceHash, type WorkspaceRoute } from "./workspace-route.js";
import { isInspectorTabAllowed } from "./workspace-ui-constants.js";
import { relayMount, tableMount, tableRoot } from "./table-path.js";

interface WorkspaceHistoryOptions {
  ready: boolean;
  signedOut: boolean;
  snapshot: Snapshot;
  handouts: NonNullable<Snapshot["handouts"]>;
  campaignId: string;
  currentUserId: string;
  workspace: WorkspaceRoute["workspace"];
  sceneId: string;
  sceneSwitchTarget: string;
  accessibleScenes: Snapshot["scenes"];
  actorId?: string;
  tab: InspectorTab;
  inspectorVisible: boolean;
  canUsePrepWorkspace: boolean;
  canUseAiStudioWorkspace: boolean;
  blocked(): boolean;
  selectCampaign(campaignId: string): void;
  selectScene(sceneId: string): void;
  openRoute(route: WorkspaceRoute, restoring: boolean): void;
  denied(): void;
}

interface Destination {
  route?: WorkspaceRoute;
  phase?: "campaign" | "scene";
}

/** Each explicit visit can reveal a filtered record, even at the same URL. */
export interface JournalVisit { id: string }

function destination(): Destination | undefined {
  if (!isWorkspaceAddress(window.location) || !window.location.hash) return;
  return { route: parseWorkspaceHash(window.location.hash) };
}

function position(): number | undefined {
  const value: unknown = window.history.state?.ottePosition;
  if (typeof value === "number" && Number.isSafeInteger(value)) return value;
}

function writeAddress(hash: string, index: number, replace: boolean) {
  try {
    window.history[replace ? "replaceState" : "pushState"]({ ottePosition: index }, "", tableRoot + hash);
  } catch {
    // Embedded browsers and private windows may prohibit writes. The board remains usable.
  }
}

/** Observe settled selections. Back, Forward and bookmarked links re-enter the normal selection path. */
export function useWorkspaceHistory(options: WorkspaceHistoryOptions) {
  const { snapshot, campaignId, currentUserId, workspace, sceneId, tab, sceneSwitchTarget } = options;
  const [pending, setPending] = useState(destination);
  const [requestedJournal, setRequestedJournal] = useState<JournalVisit>();
  const selectJournal = useCallback((id: string) => setRequestedJournal(id ? { id } : undefined), []);
  const [handoutId, selectHandout] = useState("");
  const committed = useRef<{ hash: string; userId: string; index: number } | undefined>(undefined);
  const replace = useRef(true);
  const seen = useRef(window.location.hash);
  const journalVisit = requestedJournal && tab === "journal" && snapshot.journals.some((entry) =>
    entry.campaignId === campaignId && entry.id === requestedJournal.id) ? requestedJournal : undefined;
  const selectedHandoutId = tab === "handouts" && options.handouts.some((entry) =>
    entry.campaignId === campaignId && entry.id === handoutId) ? handoutId : "";

  useLayoutEffect(() => {
    // Traversing fragments fires both events in many browsers. Process each address once.
    function readAddress() {
      if (seen.current === window.location.hash) return;
      seen.current = window.location.hash;
      replace.current = true;
      setPending(destination());
    }
    window.addEventListener("popstate", readAddress);
    window.addEventListener("hashchange", readAddress);
    return () => {
      window.removeEventListener("popstate", readAddress);
      window.removeEventListener("hashchange", readAddress);
    };
  }, []);

  useLayoutEffect(() => {
    const previous = committed.current;
    if (relayMount(window.location.pathname) !== tableMount) return;
    if (options.signedOut && previous) {
      if (isWorkspaceAddress(window.location)) writeAddress("", 0, true);
      committed.current = undefined;
      seen.current = window.location.hash;
      setPending(undefined);
      selectJournal("");
      selectHandout("");
      return;
    }
    if (!options.ready || !isWorkspaceAddress(window.location) || snapshot.session?.user.id !== currentUserId) return;
    // Only record a route for a snapshot verified against this campaign and user.
    if (snapshot.campaigns.length && (snapshot.membershipScope?.campaignId !== campaignId
      || snapshot.membershipScope.userId !== currentUserId)) return;
    if (previous && previous.userId !== currentUserId) {
      committed.current = undefined;
      setPending(undefined);
      selectJournal("");
      selectHandout("");
      replace.current = true;
    } else if (pending) {
      const { route, phase } = pending;
      if (options.blocked()) {
        // Return to the original entry without erasing the requested destination or losing the draft.
        const index = position();
        if (previous && index !== undefined && index !== previous.index) {
          window.history.go(previous.index - index);
        } else if (previous) {
          writeAddress(previous.hash, previous.index, true);
        }
        seen.current = previous?.hash ?? "";
        replace.current = false;
        setPending(undefined);
        return;
      }
      const action = route && resolveWorkspaceRoute(route, {
        campaignId, accessibleScenes: options.accessibleScenes, campaigns: snapshot.campaigns,
        actors: snapshot.actors, journals: snapshot.journals, handouts: options.handouts,
        canUsePrepWorkspace: options.canUsePrepWorkspace, canUseAiStudioWorkspace: options.canUseAiStudioWorkspace
      });
      if (route && action === "campaign" && !phase) {
        setPending({ route, phase: "campaign" });
        options.selectCampaign(route.campaignId);
        return;
      }
      if (route && action === "open") {
        const target = route.sceneId ?? sceneId;
        if (phase === "scene" && sceneSwitchTarget === target) return;
        if (phase !== "scene" && (sceneSwitchTarget || target !== sceneId)) {
          setPending({ route, phase: "scene" });
          options.selectScene(target);
          return;
        }
        if (target === sceneId) {
          selectJournal(route.target?.kind === "journal" ? route.target.id : "");
          selectHandout(route.target?.kind === "handout" ? route.target.id : "");
          options.openRoute(route, Boolean(previous));
          setPending(undefined);
          return;
        }
      }
      options.denied();
      setPending(undefined);
      return;
    }

    if (requestedJournal && !journalVisit) selectJournal("");
    if (handoutId && !selectedHandoutId) selectHandout("");
    if (sceneSwitchTarget) return;
    const route: WorkspaceRoute = { campaignId, workspace, sceneId };
    if ((workspace === "live" || workspace === "prep") && options.inspectorVisible) {
      if (!isInspectorTabAllowed(workspace, tab)) return; // The shell will choose its fallback tab.
      if (tab === "actors") {
        if (options.actorId) route.target = { kind: "actor", id: options.actorId };
      } else if (journalVisit) {
        route.target = { kind: "journal", id: journalVisit.id };
      } else if (selectedHandoutId) {
        route.target = { kind: "handout", id: selectedHandoutId };
      } else {
        route.target = { kind: "panel", id: tab };
      }
    }
    const hash = workspaceHash(route);
    if (!replace.current && previous?.hash === hash) return;
    const replacing = replace.current || !previous || previous.userId !== currentUserId;
    const index = replacing ? position() ?? 0 : previous.index + 1;
    writeAddress(hash, index, replacing);
    committed.current = { hash, userId: currentUserId, index };
    seen.current = window.location.hash;
    replace.current = false;
  });

  return { journalVisit, selectJournal, selectedHandoutId, selectHandout };
}
