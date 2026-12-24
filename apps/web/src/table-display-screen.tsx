import { ChevronRight, Compass, Maximize2, Minimize2, Swords } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TableDisplayBoard } from "@open-tabletop/api-contracts";
import { SceneCurtain } from "./scene-curtain.js";
import { ReadOnlyBoard } from "./table-display-board.js";
import { defaultDisplayView, displayFrame, displayReady, type DisplayMessage, type DisplayReport, type DisplayState, type DisplayView, type DisplayViewport } from "./table-display.js";
import "./table-styles.css";
import "./table-display-screen.css";

function viewport(): DisplayViewport {
  return { width: window.innerWidth, height: window.innerHeight, fullscreen: Boolean(document.fullscreenElement) };
}

/** The display never initializes a workspace, subscribes to campaign events or fetches GM snapshots. */
export function TableDisplayScreen() {
  const [state, setState] = useState<DisplayState>({ status: "loading" });
  const [view, setView] = useState<DisplayView>(defaultDisplayView);
  const [size, setSize] = useState(viewport);
  const [controls, setControls] = useState(true);
  const [fullscreenError, setFullscreenError] = useState(false);
  const dismiss = useRef<number | undefined>(undefined);

  function showControls() {
    setControls(true);
    window.clearTimeout(dismiss.current);
    dismiss.current = window.setTimeout(() => setControls(false), 2800);
  }
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
      setFullscreenError(false);
      setControls(false);
    } catch { setFullscreenError(true); }
  }

  useEffect(() => {
    document.title = "Table display · OpenTabletop";
    const host = window.opener as Window | null;
    if (!host) { setState({ status: "closed" }); return; }
    const { port1, port2 } = new MessageChannel();
    let stale: number;
    function watchFeed() {
      window.clearTimeout(stale);
      // If the GM window crashes or loses the network, clear the last board.
      stale = window.setTimeout(() => setState({ status: "offline" }), 15_000);
    }
    port1.onmessage = ({ data }: MessageEvent<DisplayMessage>) => {
      if (data.type === "view") {
        if (data.view.reduceMotion) document.documentElement.dataset.reducedMotion = "true";
        else delete document.documentElement.dataset.reducedMotion;
        setView(data.view);
      } else if (data.type === "state") {
        watchFeed();
        setState(data.state);
      }
    };
    host.postMessage(displayReady, window.location.origin, [port2]);
    window.opener = null;
    const resize = () => {
      const size = viewport();
      setSize(size);
      port1.postMessage({ type: "viewport", size } satisfies DisplayReport);
    };
    const end = () => {
      window.clearTimeout(stale);
      port1.postMessage({ type: "closed" } satisfies DisplayReport);
      port1.close();
      setState({ status: "closed" });
    };
    const keydown = (event: KeyboardEvent) => {
      if (!event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        void fullscreen();
      }
    };
    resize();
    watchFeed();
    showControls();
    window.addEventListener("pagehide", end);
    window.addEventListener("resize", resize);
    window.addEventListener("keydown", keydown);
    document.addEventListener("fullscreenchange", resize);
    return () => {
      window.removeEventListener("pagehide", end);
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", keydown);
      document.removeEventListener("fullscreenchange", resize);
      window.clearTimeout(dismiss.current);
      window.clearTimeout(stale);
      port1.close();
    };
  }, []);

  return <main className="table-display-screen" aria-label="Table display" data-controls={controls}
    onPointerMove={showControls} onPointerDown={showControls} onDoubleClick={() => void fullscreen()}>
    {view.curtain && state.status !== "closed"
      ? <DisplayNotice title="Intermission" />
      : state.board
        ? <DisplayMap key={state.board.scene.id} board={state.board} size={size} view={view} />
        : <DisplayNotice title={state.status === "waiting" ? "Waiting for a scene" :
          state.status === "closed" ? "Display disconnected" : state.status === "offline" ? "Reconnecting…" : "Connecting…"}
          detail={state.status === "closed" ? "Open Table display from the GM window." : undefined} />}
    {!view.curtain && <SceneCurtain scene={state.board?.scene} scope="display" />}
    {state.status !== "closed" && <button className="ghost-button table-display-fullscreen" type="button"
      aria-keyshortcuts="F" onDoubleClick={(event) => event.stopPropagation()} onClick={() => void fullscreen()}>
      {size.fullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
      {fullscreenError ? "Use browser full screen" : size.fullscreen ? "Exit full screen" : "Full screen"} <kbd>F</kbd>
    </button>}
  </main>;
}

function DisplayNotice({ title, detail }: { title: string; detail?: string }) {
  return <div className="table-display-notice" role="status">
    <Compass size={48} strokeWidth={1.2} aria-hidden="true" />
    <h1>{title}</h1>{detail && <p>{detail}</p>}
  </div>;
}

export function DisplayMap({ board, size, view }: { board: TableDisplayBoard; size: DisplayViewport; view: DisplayView }) {
  const container = useRef<HTMLDivElement>(null);
  const { scene, tokens, vision, assets } = board;
  const frame = displayFrame(scene, size, view);
  const dimensions = useMemo(() => ({ width: frame.width, height: frame.height }), [frame.width, frame.height]);
  const turn = view.turns ? board.turn : undefined;
  const current = tokens.find((token) => token.id === turn?.currentTokenId);
  const next = tokens.find((token) => token.id === turn?.nextTokenId);
  const physical = view.zoom === "inch" && view.hidePieces;
  const pieces = useMemo(() => physical ? tokens.filter((token) => token.layer === "map") : tokens, [tokens, physical]);
  // A pan only changes the scroll offset. Avoid rebuilding the whole map on every pointer event.
  const canvas = useMemo(() => <ReadOnlyBoard scene={scene} assets={assets} tokens={pieces} vision={vision} actors={[]}
    boardCurrentUserId={vision.userId} zoom={frame.zoom} displayDimensions={dimensions}
    currentTurnTokenIds={current ? [current.id] : []} nextTurnTokenIds={next ? [next.id] : []} />,
  [scene, assets, pieces, vision, frame.zoom, dimensions, current, next]);

  useLayoutEffect(() => {
    const viewport = container.current?.querySelector<HTMLElement>(".scene-viewport");
    if (!viewport) return;
    viewport.scrollLeft = frame.left * frame.width;
    viewport.scrollTop = frame.top * frame.height;
  }, [frame.left, frame.top, frame.width, frame.height]);

  return <>
    <p className="sr-only">{scene.name}. {pieces.map((token) => token.name).join(", ")}</p>
    <div ref={container} className="table-display-map" inert>{canvas}</div>
    {turn && (current || next) && <section className="table-display-turn" role="status" aria-label="Combat turn">
      <Swords size={24} aria-hidden="true" />
      <span><small>Round</small><strong>{turn.round}</strong></span>
      {current && <span><small>Now</small><strong>{current.name}</strong></span>}
      {next && <><ChevronRight size={18} aria-hidden="true" /><span><small>Next</small><strong>{next.name}</strong></span></>}
    </section>}
    {view.ruler && <div className="table-display-ruler" role="status">
      <div className="table-display-inch" style={{ width: view.pixelsPerInch }} />
      <strong>1 inch · 25.4 mm</strong>
    </div>}
  </>;
}
