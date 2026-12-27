import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { t } from "./i18n.js";
import { PanelResizeHandle } from "./panel-resize-handle.js";
import { initialStoredId, initialStoredPanelFlag, persistStoredId, persistStoredPanelFlag } from "./startup-state.js";
import "./rail-layout.css";

const slimKey = "otte:sidebarSlim";
const widthKey = "sidebarWidth";
export const railMinWidth = 180;
export const railMaxWidth = 380;

/** Dragging well past the narrowest useful width means "out of my way", so the sidebar becomes a strip of icons. */
export function railSize(width: number): { slim: true } | { slim: false; width: number } {
  if (width < railMinWidth * 0.7) return { slim: true };
  return { slim: false, width: Math.round(Math.max(railMinWidth, Math.min(railMaxWidth, width))) };
}

/** Desktop only: the stylesheet ignores all of this where the sidebar is a bottom bar. Remembered on this device. */
export function useRailLayout() {
  const [slim, setSlimState] = useState(() => initialStoredPanelFlag(slimKey, true));
  const [width, setWidth] = useState<number | undefined>(() => {
    const size = railSize(Number(initialStoredId(widthKey, "")));
    return size.slim ? undefined : size.width;
  });
  const setSlim = (next: boolean) => {
    persistStoredPanelFlag(slimKey, next);
    setSlimState(next);
  };
  const saveWidth = (next: number | undefined) => {
    persistStoredId(widthKey, next === undefined ? "" : String(next));
    setWidth(next);
  };
  return {
    slim, toggle: () => setSlim(!slim),
    resize(next: number) {
      const size = railSize(next);
      if (size.slim !== slim) setSlim(size.slim);
      if (!size.slim) saveWidth(size.width);
    },
    reset() { setSlim(false); saveWidth(undefined); },
    shellProps: {
      "data-rail-slim": slim ? "true" : undefined,
      style: width === undefined ? undefined : { "--sidebar-width": `${width}px` } as CSSProperties,
    },
  };
}

export type RailLayout = ReturnType<typeof useRailLayout>;

export function RailToggle({ layout }: { layout: RailLayout }) {
  const label = layout.slim ? t("Expand sidebar") : t("Collapse sidebar");
  return <button className="icon-button rail-toggle" type="button" aria-label={label} title={`${label} ([)`} aria-keyshortcuts="[" aria-controls="workspace-sidebar" aria-expanded={!layout.slim} onClick={layout.toggle}>
    {layout.slim ? <PanelLeftOpen size={16} aria-hidden="true" /> : <PanelLeftClose size={16} aria-hidden="true" />}
  </button>;
}

export function RailResizeHandle({ layout }: { layout: RailLayout }) {
  return <PanelResizeHandle panelId="workspace-sidebar" side="left" className="rail-resize-handle" min={railMinWidth} collapsedWidth={64} max={railMaxWidth}
    label={t("Resize sidebar")} title={t("Drag to resize the sidebar. Double-click to reset.")} resize={layout.resize} reset={layout.reset} />;
}
