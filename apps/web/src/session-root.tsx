import { lazy, Suspense, useEffect } from "react";
import { getSessionToken } from "./api.js";
import { DeferredPanelErrorBoundary } from "./deferred-panel-boundary.js";
import { initialResetMode } from "./startup-state.js";
import { useSessionEntry } from "./use-session-entry.js";
import { WorkspaceLoading } from "./workspace-states.js";
import { t } from "./i18n.js";

const loadWorkspace = () => import("./App.js");
const Workspace = lazy(async () => ({ default: (await loadWorkspace()).App }));

export function SessionRoot() {
  const entry = useSessionEntry();
  useEffect(() => {
    // Returning players can fetch the board while the server checks their session.
    // The boundary below handles a failed import when the workspace is requested.
    if (getSessionToken() && !initialResetMode()) void loadWorkspace().catch(() => {});
  }, []);

  if (!entry.launch) return entry.screen ?? <WorkspaceLoading status={entry.status} />;
  return (
    <DeferredPanelErrorBoundary label={t("table")}>
      <Suspense fallback={<WorkspaceLoading status="Opening table" />}>
        {/* A trial has its own undo stack, object URLs, sheet drafts and request queues. */}
        <Workspace key={entry.localRun} entry={entry} launch={entry.launch} />
      </Suspense>
    </DeferredPanelErrorBoundary>
  );
}
