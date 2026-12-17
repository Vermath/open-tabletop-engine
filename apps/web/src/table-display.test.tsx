import type { TableDisplayBoard, TableDisplayResponse } from "@open-tabletop/api-contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTableDisplayFeed, openTableDisplay } from "./table-display-link.js";
import { DisplayMap } from "./table-display-screen.js";
import { calibrationKey, displayFrame, displayReady, fitDisplay, initialDisplayView, maximumZoom, tableDisplayState, viewForScene, zoomDisplay, type DisplayState } from "./table-display.js";

const campaignId = "campaign";
const timestamps = { createdAt: "2026-09-05T00:00:00.000Z", updatedAt: "2026-09-05T00:00:00.000Z" };
const size = { width: 1000, height: 750, fullscreen: false };
function board(): TableDisplayBoard {
  return {
    scene: {
      ...timestamps, active: true, sortOrder: 0, id: "scene", campaignId, name: "The Keep", width: 800, height: 600,
      gridSize: 50, gridType: "square", walls: [], lights: [], annotations: [], metadata: {}, fog: [],
    },
    vision: { sceneId: "scene", userId: "table-display", fogActive: false, polygons: [] },
    tokens: ["Scout", "Hawk"].map((name, index) => ({
      ...timestamps, name, hidden: false, locked: true, visionEnabled: false, visionRadius: 0, id: "t" + index,
      sceneId: "scene", x: 100 + index * 100, y: 100, width: 50, height: 50, rotation: 0, disposition: "friendly", metadata: {},
    })),
    assets: [],
    turn: { round: 4, currentTokenId: "t0", nextTokenId: "t1" },
  };
}
function response(): TableDisplayResponse { return { readOnly: true, campaignId, board: board() }; }

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("second-screen camera", () => {
  it("fits without cropping, bounds keyboard/drag aims and allows a minimized window to recover", () => {
    const { scene } = board();
    const view = initialDisplayView();
    expect(displayFrame(scene, size, view)).toMatchObject({ width: 1000, height: 750, left: 0, top: 0, zoom: 1 });
    expect(displayFrame(scene, { width: 2000, height: 750 }, view)).toMatchObject({ width: 1000, height: 750, visibleWidth: 1, visibleHeight: 1 });
    expect(displayFrame(scene, size, { ...view, zoom: 2, x: -0.2, y: 1.2 })).toMatchObject({ width: 2000, height: 1500, left: 0, top: 0.5 });
    expect(displayFrame(scene, { width: 0, height: 0 }, view).zoom).toBe(1);
    expect(zoomDisplay(view, 200).zoom).toBe(maximumZoom);
    const shifted = { ...view, zoom: 2, x: 0.7, y: 0.25, curtain: true };
    expect(zoomDisplay(shifted, 0.5)).toMatchObject({ ...fitDisplay, curtain: true });
    expect(viewForScene(shifted, scene)).toMatchObject({ ...fitDisplay, curtain: true });
  });

  it("maps a calibrated inch to one fractional cell, independent of screen size or scene change", () => {
    const { scene } = board();
    const view = { ...initialDisplayView(), zoom: "inch" as const, x: 0.1, ruler: true, pixelsPerInch: 72.5 };
    for (const gridType of ["square", "hex-flat", "hex-pointy", "isometric", "dimetric"] as const) {
      const target = { ...scene, gridType, gridSize: 47.5 };
      for (const viewport of [size, { width: 3840, height: 2160 }]) {
        const frame = displayFrame(target, viewport, view);
        expect(frame.width / scene.width * target.gridSize).toBeCloseTo(72.5);
        expect(frame.height / scene.height * target.gridSize).toBeCloseTo(72.5);
      }
      expect(viewForScene(view, target)).toMatchObject({ x: 0.5, zoom: "inch", ruler: false, pixelsPerInch: 72.5 });
    }
    const gridless = { ...scene, gridType: "gridless" as const };
    expect(viewForScene(view, gridless)).toMatchObject(fitDisplay);
    expect(displayFrame(gridless, size, view)).toEqual(displayFrame(scene, size, initialDisplayView()));
  });

  it("remembers physical calibration only, tolerating invalid values and blocked storage", () => {
    const getItem = vi.fn().mockReturnValueOnce("67.5").mockReturnValueOnce("600").mockReturnValueOnce("nan")
      .mockImplementation(() => { throw new Error("storage unavailable"); });
    vi.stubGlobal("window", { localStorage: { getItem } });
    expect(initialDisplayView()).toMatchObject({ ...fitDisplay, pixelsPerInch: 67.5 });
    expect(getItem).toHaveBeenCalledWith(calibrationKey);
    expect(initialDisplayView().pixelsPerInch).toBe(96);
    expect(initialDisplayView().pixelsPerInch).toBe(96);
    expect(initialDisplayView().pixelsPerInch).toBe(96);
  });

  it("renders an inert board and optional turn names derived only from visible tokens", () => {
    const data = board();
    const view = initialDisplayView();
    const markup = renderToStaticMarkup(<DisplayMap board={data} size={size} view={view} />);
    expect(markup).toContain('class="table-display-map" inert');
    expect(markup).toContain("The Keep read-only player map");
    expect(markup).toContain('aria-disabled="true"');
    expect(markup).toContain('aria-label="Combat turn"');
    expect(markup).toContain("<strong>Scout</strong>");
    expect(markup).toContain("<strong>Hawk</strong>");
    expect(markup).not.toMatch(/token-resize-corner|token-hp|data-agent-board-root|aria-haspopup="menu"/);
    const plain = renderToStaticMarkup(<DisplayMap board={data} size={size} view={{ ...view, turns: false }} />);
    expect(plain).not.toMatch(/Combat turn|token-turn-ring/);
    data.tokens = [];
    const calibrated = renderToStaticMarkup(<DisplayMap board={data} size={size} view={{ ...view, zoom: "inch", ruler: true }} />);
    expect(calibrated).not.toMatch(/Combat turn|Scout|Hawk/);
    expect(calibrated).toContain('class="table-display-inch" style="width:96px"');
    expect(calibrated).toContain("width:1536px;height:1152px");
  });

  it("can clear space for physical miniatures while preserving scenery and the optional turn strip", () => {
    const data = board();
    data.tokens[1]!.layer = "map";
    const view = { ...initialDisplayView(), hidePieces: true };
    const calibrated = renderToStaticMarkup(<DisplayMap board={data} size={size} view={{ ...view, zoom: "inch" }} />);
    expect(calibrated).toContain('data-token-id="t1"');
    expect(calibrated).not.toContain('data-token-id="t0"');
    expect(calibrated).toContain("<strong>Scout</strong>");
    expect(renderToStaticMarkup(<DisplayMap board={data} size={size} view={view} />)).toContain('data-token-id="t0"');
  });
});

describe("display feed", () => {
  it("rejects a different campaign, prep content, private sight, hidden tokens or a mixed workspace response", () => {
    expect(tableDisplayState(response(), campaignId)).toEqual({ status: "live", board: board() });
    expect(tableDisplayState({ readOnly: true, campaignId }, campaignId)).toEqual({ status: "waiting" });
    expect(tableDisplayState(response(), "other")).toEqual({ status: "offline" });
    const { scene, tokens, vision } = board();
    for (const malformed of [
      { scene: { ...scene, active: false } }, { scene: { ...scene, permissions: {} } }, { scene: { ...scene, height: 0 } },
      { scene: { ...scene, visibilityMode: "dynamic" } }, { vision: undefined }, { vision: { ...vision, sceneId: "other" } },
      { vision: { ...vision, userId: "gm" } }, { vision: { ...vision, polygons: [{ source: "token" }] } },
      ...[{ hidden: true }, { layer: "gm" }, { sceneId: "other" }, { notes: "private" }, { ownerUserIds: ["gm"] }]
        .map((change) => ({ tokens: [{ ...tokens[0], ...change }] })),
      { actors: [{ name: "secret" }] }, { assets: [{ campaignId, storage: { key: "private" } }] },
    ]) {
      const invalid = { ...response(), board: { ...board(), ...malformed } } as TableDisplayResponse;
      expect(tableDisplayState(invalid, campaignId)).toEqual({ status: "offline" });
    }
  });

  it("coalesces updates and clears a disconnected map, then recovers and ignores obsolete requests", async () => {
    vi.useFakeTimers();
    const states: DisplayState[] = [];
    const requests: Array<{ signal: AbortSignal; resolve(data: TableDisplayResponse): void; reject(reason?: unknown): void }> = [];
    const feed = createTableDisplayFeed(campaignId, (signal) => new Promise((resolve, reject) => {
      requests.push({ signal, resolve, reject });
      signal.addEventListener("abort", () => reject(new Error("aborted")));
    }), (state) => states.push(state));
    feed.refresh(); feed.refresh(); feed.refresh();
    expect(requests).toHaveLength(1);
    requests[0]!.resolve(response());
    await vi.advanceTimersByTimeAsync(0);
    expect(states.at(-1)?.status).toBe("live");
    expect(requests).toHaveLength(2);
    requests[1]!.reject(new Error("connection lost"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(states.at(-1)).toEqual({ status: "offline" });
    requests[2]!.resolve(response());
    await vi.advanceTimersByTimeAsync(5000);
    expect(states.at(-1)?.status).toBe("live");
    await vi.advanceTimersByTimeAsync(8000);
    expect(requests[3]!.signal.aborted).toBe(true);
    expect(states.at(-1)).toEqual({ status: "offline" });
    feed.refresh();
    requests[4]!.resolve(response());
    feed.dispose();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(requests[4]!.signal.aborted).toBe(true);
    expect(requests).toHaveLength(5);
    expect(states).toHaveLength(4);
  });
});

describe("one-window pairing", () => {
  function pair(blocked = false) {
    vi.useFakeTimers();
    const origin = "https://table.example.test";
    const popup = { closed: false, close: vi.fn(), focus: vi.fn() };
    const host = Object.assign(new EventTarget(), { open: vi.fn(() => blocked ? null : popup), location: { origin } });
    vi.stubGlobal("window", host);
    const callbacks = { ready: vi.fn(), viewport: vi.fn(), disconnected: vi.fn() };
    const link = openTableDisplay(callbacks);
    const port = { close: vi.fn(), postMessage: vi.fn(), onmessage: undefined as ((event: { data: unknown }) => void) | undefined };
    const connect = (overrides = {}) => host.dispatchEvent(Object.assign(new Event("message"),
      { origin, source: popup, data: displayReady, ports: [port] }, overrides));
    return { host, popup, port, callbacks, link, connect };
  }

  it("pairs once to the exact popup and origin, accepts only screen geometry and closes on identity change", () => {
    const { host, popup, port, callbacks, link, connect } = pair();
    expect(host.open).toHaveBeenCalledWith("?table-display", "_blank", expect.any(String));
    connect({ origin: "https://other.example.test" }); connect({ source: {} }); connect({ data: "unexpected" }); connect({ ports: [] });
    expect(callbacks.ready).not.toHaveBeenCalled();
    connect(); connect();
    expect(callbacks.ready).toHaveBeenCalledTimes(1);
    port.onmessage!({ data: { type: "viewport" } });
    port.onmessage!({ data: { type: "viewport", size: { ...size, width: -1 } } });
    port.onmessage!({ data: { type: "view", view: initialDisplayView() } });
    expect(callbacks.viewport).not.toHaveBeenCalled();
    port.onmessage!({ data: { type: "viewport", size } });
    expect(callbacks.viewport).toHaveBeenCalledWith(size);
    link!.focus();
    expect(popup.focus).toHaveBeenCalledTimes(1);
    host.dispatchEvent(Object.assign(new Event("storage"), { key: calibrationKey }));
    expect(popup.close).not.toHaveBeenCalled();
    host.dispatchEvent(Object.assign(new Event("storage"), { key: "otte:userId" }));
    expect(callbacks.disconnected).toHaveBeenCalledTimes(1);
    link!.send({ type: "state", state: { status: "live", board: board() } });
    link!.close();
    expect(port.postMessage.mock.calls).toEqual([[{ type: "state", state: { status: "closed" } }]]);
    expect(port.close).toHaveBeenCalledTimes(1);
    expect(popup.close).toHaveBeenCalledTimes(1);
  });

  it("recovers from pop-up blocking, connection timeout and manual closure", () => {
    expect(pair(true).link).toBeUndefined();
    const waiting = pair();
    vi.advanceTimersByTime(15_000);
    expect(waiting.callbacks.disconnected).toHaveBeenCalledWith(expect.stringMatching(/did not connect/));
    expect(waiting.popup.close).toHaveBeenCalledTimes(1);
    const opened = pair();
    opened.connect();
    opened.popup.closed = true;
    vi.advanceTimersByTime(1000);
    expect(opened.callbacks.disconnected).toHaveBeenCalledTimes(1);
    expect(opened.port.close).toHaveBeenCalledTimes(1);
  });
});
