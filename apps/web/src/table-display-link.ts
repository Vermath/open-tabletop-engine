import type { TableDisplayResponse } from "@open-tabletop/api-contracts";
import { createPlayerPreviewRefresh } from "./player-preview.js";
import { tableStorageKey } from "./table-path.js";
import { displayReady, tableDisplayState, type DisplayMessage, type DisplayReport, type DisplayState, type DisplayViewport } from "./table-display.js";

/** Coalesce realtime changes. A scene or session change disposes the old request immediately. */
export function createTableDisplayFeed(
  campaignId: string,
  load: (signal: AbortSignal) => Promise<TableDisplayResponse>,
  publish: (state: DisplayState) => void,
) {
  let current: AbortController | undefined;
  const refresh = createPlayerPreviewRefresh(async () => {
    const controller = new AbortController();
    current = controller;
    const timeout = setTimeout(() => controller.abort(), 8_000);
    try {
      const response = await load(controller.signal);
      if (current === controller) publish(controller.signal.aborted ? { status: "offline" } : tableDisplayState(response, campaignId));
    } catch {
      if (current === controller) publish({ status: "offline" });
    } finally {
      clearTimeout(timeout);
      current = undefined;
    }
  });
  return {
    refresh: refresh.refresh,
    dispose() {
      refresh.dispose();
      current?.abort();
      current = undefined;
    },
  };
}

export interface DisplayLink {
  send(message: DisplayMessage): void;
  focus(): void;
  close(): void;
}

/**
 * Only the window this click created can attach its dedicated port. No
 * campaign identifier, token or reusable grant is placed in a display URL.
 * The only accepted input from that port is screen size and disconnection.
 */
export function openTableDisplay(callbacks: {
  ready(): void;
  viewport(size: DisplayViewport): void;
  disconnected(error?: string): void;
}): DisplayLink | undefined {
  let popup: Window | null;
  try { popup = window.open("?table-display", "_blank", "popup,width=1120,height=720"); }
  catch { return; }
  if (!popup) return;
  let port: MessagePort | undefined;
  let closed = false;
  const stop = () => {
    if (closed) return;
    closed = true;
    clearTimeout(waiting);
    clearInterval(checkClosed);
    window.removeEventListener("message", connect);
    window.removeEventListener("pagehide", disconnect);
    window.removeEventListener("storage", checkIdentity);
    port?.postMessage({ type: "state", state: { status: "closed" } } satisfies DisplayMessage);
    port?.close();
    popup.close();
  };
  const disconnect = () => {
    if (closed) return;
    stop();
    callbacks.disconnected();
  };
  const checkIdentity = (event: StorageEvent) => {
    if (event.key === null || event.key === tableStorageKey("otte:userId") || event.key === tableStorageKey("otte:sessionTransport")) disconnect();
  };
  function connect(event: MessageEvent) {
    if (closed || event.origin !== window.location.origin || event.source !== popup || event.data !== displayReady || !event.ports?.[0]) return;
    window.removeEventListener("message", connect);
    clearTimeout(waiting);
    port = event.ports[0];
    port.onmessage = ({ data }: MessageEvent<DisplayReport>) => {
      if (closed) return;
      if (data?.type === "closed") disconnect();
      if (data?.type === "viewport" && data.size) {
        const { width, height, fullscreen } = data.size;
        if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
          callbacks.viewport({ width, height, fullscreen: Boolean(fullscreen) });
        }
      }
    };
    callbacks.ready();
  }
  const waiting = setTimeout(() => {
    stop();
    callbacks.disconnected("The display window did not connect. Try opening it again.");
  }, 15_000);
  const checkClosed = setInterval(() => { if (popup.closed) disconnect(); }, 1000);
  window.addEventListener("message", connect);
  window.addEventListener("pagehide", disconnect);
  window.addEventListener("storage", checkIdentity);
  return {
    send(message) { if (!closed) port?.postMessage(message); },
    focus() { popup.focus(); },
    close: stop,
  };
}
