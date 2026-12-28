import { lazy, Suspense, useEffect } from "react";
import { getSessionToken } from "./api.js";
import { DeferredPanelErrorBoundary } from "./deferred-panel-boundary.js";
import { initialResetMode } from "./startup-state.js";
import { useSessionEntry } from "./use-session-entry.js";
import { WorkspaceLoading } from "./workspace-states.js";
import { t } from "./i18n.js";

const loadWorkspace = () => import("./App.js");
const AgentConsent = lazy(async () => ({ default: (await import("./mcp-consent.js")).McpConsent }));
const Workspace = lazy(async () => ({ default: (await loadWorkspace()).App }));

export function SessionRoot() {
  const entry = useSessionEntry();
  const { connectingAgent } = entry;
  useEffect(() => {
    // Returning players can fetch the board while the server checks their session.
    // The boundary below handles a failed import when the workspace is requested.
    if (!connectingAgent && getSessionToken() && !initialResetMode()) void loadWorkspace().catch(() => {});
  }, [connectingAgent]);

  if (!entry.launch) return entry.screen ?? <WorkspaceLoading status={entry.status} />;
  if (connectingAgent && !["blank", "vault"].includes(entry.launch.kind)) {
    return <DeferredPanelErrorBoundary label="Agent connection">
      <Suspense fallback={<WorkspaceLoading status="Checking the connection" />}>
        <AgentConsent signIn={entry.leaveLocalDemo} />
      </Suspense>
    </DeferredPanelErrorBoundary>;
  }
  return (
    <DeferredPanelErrorBoundary label={t("table")}>
      <Suspense fallback={<WorkspaceLoading status="Opening table" />}>
        {/* A trial has its own undo stack, object URLs, sheet drafts and request queues. */}
        <Workspace key={entry.localRun} entry={entry} launch={entry.launch} />
      </Suspense>
    </DeferredPanelErrorBoundary>
  );
}
