import { useCallback, useState, type CSSProperties } from "react";
import { t } from "./i18n.js";
import { PanelResizeHandle } from "./panel-resize-handle.js";
import "./inspector-resize.css";

export const inspectorWidthStorageKey = "otte:inspectorWidth";
export const inspectorMinWidth = 320;
export const inspectorMaxWidth = 720;

/** Keeps a requested inspector width within its limits and never wider than 55% of the layout. */
export function clampInspectorWidth(width: number, layoutWidth: number): number {
  const ceiling = Math.max(inspectorMinWidth, Math.min(inspectorMaxWidth, Math.floor(layoutWidth * 0.55)));
  return Math.round(Math.max(inspectorMinWidth, Math.min(ceiling, width)));
}

export function parseStoredInspectorWidth(value: string | null): number | undefined {
  if (!value) return undefined;
  const width = Number(value);
  return Number.isFinite(width) && width >= inspectorMinWidth && width <= inspectorMaxWidth ? Math.round(width) : undefined;
}

/** The user's chosen inspector width, remembered per browser. Undefined means the built-in responsive width. */
export function useInspectorWidth() {
  const [width, setWidthState] = useState<number | undefined>(() => {
    try {
      return parseStoredInspectorWidth(window.localStorage.getItem(inspectorWidthStorageKey));
    } catch {
      return undefined;
    }
  });

  const setWidth = useCallback((next: number | undefined) => {
    setWidthState(next);
    try {
      if (next === undefined) window.localStorage.removeItem(inspectorWidthStorageKey);
      else window.localStorage.setItem(inspectorWidthStorageKey, String(next));
    } catch {
      /* storage unavailable */
    }
  }, []);

  const layoutProps = {
    "data-inspector-resized": width === undefined ? undefined : "true",
    style: width === undefined ? undefined : ({ "--inspector-width": `${width}px` } as CSSProperties)
  };
  return { width, setWidth, layoutProps };
}

/**
 * Drag handle on the inspector's inner edge. It lives in the layout grid rather
 * than in the inspector, so it does not scroll with the inspector's content.
 */
export function InspectorResizeHandle(props: { inspectorId: string; onResize(width: number | undefined): void }) {
  return <PanelResizeHandle panelId={props.inspectorId} side="right" className="inspector-resize-handle" min={inspectorMinWidth} max={inspectorMaxWidth}
    label={t("Resize inspector")} title={t("Drag to resize the inspector. Double-click to reset.")}
    resize={(width, layoutWidth) => props.onResize(clampInspectorWidth(width, layoutWidth))} reset={() => props.onResize(undefined)} />;
}
