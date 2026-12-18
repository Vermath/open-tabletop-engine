import type { TableDisplayResponse } from "@open-tabletop/api-contracts";
import { Monitor } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { apiGet, getSessionTransportEpoch, type Snapshot } from "./api.js";
import { DeferredPanel, LazyTableDisplayPanel } from "./deferred-panels.js";
import { usePaletteTarget } from "./palette-launch.js";
import { createTableDisplayFeed, openTableDisplay, type DisplayLink } from "./table-display-link.js";
import { initialDisplayView, viewForScene, type DisplayState, type DisplayViewport } from "./table-display.js";
import "./table-display-controls.css";

interface ControlsProps {
  campaignId: string;
  viewerId: string;
  visible: boolean;
  /** Changes invalidate the feed. The workspace snapshot itself must never be posted to the display. */
  revision: Pick<Snapshot, "scenes" | "tokens" | "assets" | "combats" | "actors" | "journals">;
}

export function TableDisplayControls(props: ControlsProps) {
  const identity = JSON.stringify([props.campaignId, props.viewerId, getSessionTransportEpoch()]);
  return <DisplaySession key={identity} {...props} />;
}

function DisplaySession({ campaignId, visible, revision }: ControlsProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const link = useRef<DisplayLink | undefined>(undefined);
  const feed = useRef<ReturnType<typeof createTableDisplayFeed> | undefined>(undefined);
  const [panelOpen, setPanelOpen] = useState(false);
  const [state, setState] = useState<DisplayState>({ status: "closed" });
  const [view, setView] = useState(initialDisplayView);
  const [viewport, setViewport] = useState<DisplayViewport>();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string>();
  const lastScene = useRef<string | undefined>(undefined);
  const activeId = revision.scenes.find((scene) => scene.campaignId === campaignId && scene.active)?.id;
  const running = state.status !== "closed";

  useLayoutEffect(() => () => link.current?.close(), []);
  useLayoutEffect(() => {
    const display = link.current;
    if (!ready || !display) return;
    const publish = (state: DisplayState) => {
      if (link.current !== display) return;
      if (state.board) {
        const scene = state.board.scene;
        const key = JSON.stringify([scene.id, scene.gridType]);
        if (lastScene.current !== key) setView((current) => viewForScene(current, scene));
        lastScene.current = key;
      }
      setState(state);
      display.send({ type: "state", state });
    };
    publish({ status: "loading" });
    const path = `/api/v1/campaigns/${encodeURIComponent(campaignId)}/table-display`;
    const source = createTableDisplayFeed(campaignId, (signal) => apiGet<TableDisplayResponse>(path, { signal }), publish);
    feed.current = source;
    return () => { source.dispose(); feed.current = undefined; };
  }, [ready, campaignId, activeId]);

  useEffect(() => {
    feed.current?.refresh();
  }, [ready, activeId, revision.scenes, revision.tokens, revision.assets, revision.combats, revision.actors, revision.journals]);
  useLayoutEffect(() => {
    if (ready) link.current?.send({ type: "view", view });
  }, [ready, view]);

  function stop(error?: string) {
    link.current?.close();
    link.current = undefined;
    lastScene.current = undefined;
    setReady(false);
    setViewport(undefined);
    setState({ status: "closed" });
    setError(error);
  }
  function start() {
    if (link.current) return;
    setError(undefined);
    setView(initialDisplayView());
    const target = openTableDisplay({ ready: () => setReady(true), viewport: setViewport, disconnected: stop });
    if (!target) { setError("Allow pop-ups for this site, then choose Open display again."); return; }
    link.current = target;
    setState({ status: "loading" });
  }
  function closePanel() {
    setPanelOpen(false);
    trigger.current?.focus();
  }

  usePaletteTarget("table-display", visible, () => setPanelOpen(true));
  if (!visible) return null;
  return <>
    <button ref={trigger} type="button" className={`ai-agent-toggle table-display-launcher${panelOpen ? " active" : ""}`}
      aria-label="Table display" title={running ? "Control table display" : "Table display"} aria-expanded={panelOpen}
      data-connected={running || undefined} onClick={() => setPanelOpen(!panelOpen)}>
      <Monitor size={16} aria-hidden="true" />
      <span className="ai-agent-toggle-label-full">Table display</span>
      <span className="ai-agent-toggle-label-compact" aria-hidden="true">TV</span>
    </button>
    {panelOpen && createPortal(
      <DeferredPanel label="table display controls">
        <LazyTableDisplayPanel state={state} view={view} viewport={viewport} error={error}
          onChange={setView} onStart={start} onStop={() => stop()} onDismiss={closePanel}
          onRetry={() => feed.current?.refresh()} onFocus={() => link.current?.focus()} />
      </DeferredPanel>, document.body)}
  </>;
}
