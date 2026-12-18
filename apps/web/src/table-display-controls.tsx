import { usePaletteTarget } from "./palette-launch.js";
import type { TableDisplayBoard, TableDisplayResponse } from "@open-tabletop/api-contracts";
import { Check, Crosshair, Eye, EyeOff, Focus, GripVertical, Maximize, Minus, Monitor, Plus, Ruler, Square, X } from "lucide-react";
import { memo, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { apiGet, assetBlobUrl, getSessionTransportEpoch, type Snapshot } from "./api.js";
import { BoardVisionMaskLayer, BoardWallLayer } from "./board-layers.js";
import { useMovablePanel } from "./movable-panel.js";
import { createTableDisplayFeed, openTableDisplay, type DisplayLink } from "./table-display-link.js";
import { calibrationKey, displayFrame, fitDisplay, initialDisplayView, maximumPpi, maximumZoom, minimumPpi, viewForScene, zoomDisplay, type DisplayState, type DisplayView, type DisplayViewport } from "./table-display.js";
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
    {panelOpen && createPortal(<DisplayPanel state={state} view={view} viewport={viewport} error={error}
      onChange={setView} onStart={start} onStop={() => stop()} onDismiss={closePanel}
      onRetry={() => feed.current?.refresh()} onFocus={() => link.current?.focus()} />, document.body)}
  </>;
}

interface RemoteProps {
  board: TableDisplayBoard;
  view: DisplayView;
  viewport: DisplayViewport;
  onChange(view: DisplayView): void;
}

function DisplayPanel(props: {
  state: DisplayState;
  view: DisplayView;
  viewport?: DisplayViewport;
  error?: string;
  onChange(view: DisplayView): void;
  onStart(): void;
  onStop(): void;
  onDismiss(): void;
  onFocus(): void;
  onRetry(): void;
}) {
  const panel = useMovablePanel(() => ({ x: window.innerWidth < 700 ? 8 : 244, y: 72 }));
  const start = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const { state, view, viewport, onChange } = props;
  const { board } = state;
  useEffect(() => { (start.current ?? close.current)?.focus(); }, []);
  return <aside className="table-display-panel movable-panel" aria-label="Table display controls" style={panel.style} {...panel.panelProps}
    onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Escape") props.onDismiss(); }}>
    <header className="floating-panel-header" {...panel.dragHandleProps} title="Drag to move. Double-click to minimize.">
      <GripVertical size={16} aria-hidden="true" />
      <strong>Table display</strong>
      {state.status !== "closed" && <button type="button" className="icon-button" aria-label="Focus display window" title="Focus display window" onClick={props.onFocus}><Focus size={16} /></button>}
      <button ref={close} className="icon-button" type="button" aria-label="Close display controls" onClick={props.onDismiss}><X size={16} /></button>
    </header>
    <div className="table-display-panel-body">
      {state.status === "closed" ? <>
        <div className="table-display-intro">
          <Monitor size={30} strokeWidth={1.5} aria-hidden="true" />
          <strong>Play on a second screen</strong>
          <p>Show the active map with shared vision. Private notes, sheets and chat stay off the screen.</p>
        </div>
        <button ref={start} type="button" className="primary-button" onClick={props.onStart}>Open display</button>
        <p>Move the new window to your TV or projector. Press <kbd>F</kbd> there for full screen.</p>
        {props.error && <p role="alert">{props.error}</p>}
      </> : <>
        <div className="table-display-status" role="status">
          <strong>{state.status === "offline" ? "Connection lost" : state.status === "waiting" ? "Activate a scene to begin" :
            state.status === "loading" ? "Connecting…" : board?.scene.name}</strong>
          {viewport && <small>{viewport.width} × {viewport.height}{viewport.fullscreen ? " · Full screen" : ""}</small>}
        </div>
        {state.status === "offline" && <><p>The map is hidden while reconnecting. Check your session and permissions.</p>
          <button className="ghost-button" type="button" onClick={props.onRetry}>Try again</button></>}
        {board && viewport && <CameraControls board={board} view={view} viewport={viewport} onChange={onChange} />}
        {viewport && !viewport.fullscreen && <p><Maximize size={13} aria-hidden="true" /> Press <kbd>F</kbd> in the display window for full screen.</p>}
        <footer>
          <button className={view.curtain ? "primary-button" : "ghost-button"} type="button" aria-pressed={view.curtain}
            onClick={() => onChange({ ...view, curtain: !view.curtain, ruler: false })}>
            {view.curtain ? <Eye size={15} /> : <EyeOff size={15} />} {view.curtain ? "Show map" : "Hide map"}
          </button>
          <button className="ghost-button" type="button" onClick={props.onStop}><Square size={13} /> Stop display</button>
        </footer>
      </>}
    </div>
  </aside>;
}

function CameraControls({ board, view, viewport, onChange }: RemoteProps) {
  const { scene, tokens, turn } = board;
  const frame = displayFrame(scene, viewport, view);
  const current = tokens.find((token) => token.id === turn?.currentTokenId);
  const aim = (x: number, y: number) => {
    const center = (value: number) => Math.max(0, Math.min(1, value));
    onChange({ ...view, x: center(x), y: center(y), zoom: view.zoom === 1 ? 2 : view.zoom });
  };
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    aim((event.clientX - left) / width, (event.clientY - top) / height);
  };
  const keydown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const dx = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const dy = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    aim(frame.left + frame.visibleWidth * (0.5 + dx / 5), frame.top + frame.visibleHeight * (0.5 + dy / 5));
  };
  const inch = view.zoom === "inch";
  return <>
    {scene.visibilityMode === "dynamic" && <p role="status">Dynamic sight needs an owned token. This shared screen has none, so the scene stays dark.</p>}
    <div className="table-display-aim">
      <button className="table-display-navigator" type="button" aria-label="Pan display camera" aria-describedby="table-display-pan-help"
        aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight" style={{ aspectRatio: `${scene.width}/${scene.height}`, width: `min(100%, ${148 * scene.width / scene.height}px)` }}
        onPointerDown={(event) => { if (event.button === 0) { event.currentTarget.setPointerCapture(event.pointerId); move(event); } }}
        onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) move(event); }}
        onKeyDown={keydown} onClick={(event) => { if (event.detail === 0) aim(0.5, 0.5); }}>
        <CameraOverview board={board} />
        <span className="table-display-frame" aria-hidden="true" style={{
          width: `${frame.visibleWidth * 100}%`, height: `${frame.visibleHeight * 100}%`, left: `${frame.left * 100}%`, top: `${frame.top * 100}%`,
        }}><Crosshair size={15} /></span>
      </button>
    </div>
    <p id="table-display-pan-help">Drag or use arrow keys to aim the camera.</p>
    <div className="table-display-zoom">
      <button type="button" className="icon-button" aria-label="Zoom out display" disabled={frame.zoom <= 1}
        onClick={() => onChange(zoomDisplay(view, frame.zoom / 1.25))}><Minus size={16} /></button>
      <output aria-label="Display zoom">{Math.round(frame.zoom * 100)}%</output>
      <button type="button" className="icon-button" aria-label="Zoom in display" disabled={frame.zoom >= maximumZoom}
        onClick={() => onChange(zoomDisplay(view, frame.zoom * 1.25))}><Plus size={16} /></button>
      <button type="button" className="ghost-button" onClick={() => onChange({ ...view, ...fitDisplay })}>Fit</button>
      <button type="button" className="ghost-button" aria-pressed={inch} disabled={scene.gridType === "gridless" || view.curtain}
        title={scene.gridType === "gridless" ? "Choose a scene with a grid" : "Calibrate for physical miniatures"}
        onClick={() => onChange({ ...view, zoom: "inch", ruler: true })}><Ruler size={15} /> 1-inch grid</button>
    </div>
    {view.ruler && <DisplayCalibration view={view} onChange={onChange} />}
    <div className="table-display-options">
      <label><input type="checkbox" checked={view.turns} onChange={() => onChange({ ...view, turns: !view.turns })} /> Combat turns</label>
      <label><input type="checkbox" checked={view.reduceMotion} onChange={() => onChange({ ...view, reduceMotion: !view.reduceMotion })} /> Reduce motion</label>
      {inch && <label><input type="checkbox" checked={view.hidePieces} onChange={() => onChange({ ...view, hidePieces: !view.hidePieces })} /> Hide digital tokens at 1 inch</label>}
    </div>
    {current && <button className="ghost-button" type="button" onClick={() => aim((current.x + current.width / 2) / scene.width, (current.y + current.height / 2) / scene.height)}>
      <Crosshair size={15} /> Center on current turn
    </button>}
  </>;
}

/** Keep the navigator light. It tracks shared sight without playing a second video. */
const CameraOverview = memo(function CameraOverview({ board }: Pick<RemoteProps, "board">) {
  const maskId = useId();
  const { scene, tokens, vision } = board;
  const background = board.assets.find((asset) => asset.id === scene.backgroundAssetId && asset.mimeType.startsWith("image/") && !asset.image?.animated);
  const fog = vision.polygons.filter((polygon) => polygon.source === "fog" && polygon.points.length > 2);
  return <>
    {background && <img src={assetBlobUrl(background)} alt="" draggable={false} />}
    <BoardWallLayer width={scene.width} height={scene.height} walls={scene.walls} />
    {scene.foregroundTiles?.filter((tile) => !vision.foreground?.raisedTileIds.includes(tile.id)).map((tile) =>
      <span key={tile.id} aria-hidden="true" className="table-display-roof" style={{
        left: `${tile.x / scene.width * 100}%`, top: `${tile.y / scene.height * 100}%`,
        width: `${tile.width / scene.width * 100}%`, height: `${tile.height / scene.height * 100}%`,
        borderRadius: tile.shape === "ellipse" ? "50%" : undefined, backgroundColor: tile.tint,
      }} />)}
    {vision.fogActive && <BoardVisionMaskLayer width={scene.width} height={scene.height} maskId={maskId}
      revealed={scene.visibilityMode === "dynamic" ? [] : fog.filter((polygon) => polygon.mode !== "hide")}
      hidden={fog.filter((polygon) => polygon.mode === "hide")} />}
    {tokens.map((token) => <span aria-hidden="true" className={`table-display-dot ${token.disposition}`} key={token.id}
      style={{ left: `${(token.x + token.width / 2) / scene.width * 100}%`, top: `${(token.y + token.height / 2) / scene.height * 100}%` }} />)}
  </>;
});

function DisplayCalibration({ view, onChange }: Pick<RemoteProps, "view" | "onChange">) {
  const [value, setValue] = useState(String(view.pixelsPerInch));
  function adjust(input: string) {
    setValue(input);
    const ppi = Number(input);
    if (Number.isFinite(ppi) && ppi >= minimumPpi && ppi <= maximumPpi) onChange({ ...view, pixelsPerInch: ppi });
  }
  function confirm() {
    try { window.localStorage.setItem(calibrationKey, String(view.pixelsPerInch)); } catch { /* Keep the session value. */ }
    onChange({ ...view, ruler: false });
  }
  return <div className="table-display-calibration">
    <p>Use a real ruler on the TV. Adjust until the gold line measures one inch.</p>
    <input aria-label="Adjust display scale" type="range" min={minimumPpi} max={maximumPpi} step={0.5}
      value={view.pixelsPerInch} onChange={(event) => adjust(event.target.value)} />
    <label>Pixels per inch <input type="number" min={minimumPpi} max={maximumPpi} step="any" value={value}
      onChange={(event) => adjust(event.target.value)} onBlur={() => setValue(String(view.pixelsPerInch))} /></label>
    <button type="button" className="primary-button" onClick={confirm}><Check size={15} /> Set scale</button>
  </div>;
}
