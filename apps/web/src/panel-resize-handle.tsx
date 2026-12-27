import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

const keyboardStep = 16;

interface PanelResizeHandleProps {
  panelId: string;
  /** The side of the layout the panel is on. */
  side: "left" | "right";
  className: string;
  min: number;
  /** Optional fully folded position, with no intermediate widths. */
  collapsedWidth?: number;
  max: number;
  label: string;
  title: string;
  /** Gets the width asked for, before any limit. */
  resize(width: number, layoutWidth: number): void;
  reset(): void;
}

/** Sits on a side panel's inner edge. Drag it, use the arrow keys, or double-click for the built-in width. */
export function PanelResizeHandle({ panelId, side, className, min, collapsedWidth, max, label, title, resize, reset }: PanelResizeHandleProps) {
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<number | undefined>(undefined);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const panel = document.getElementById(panelId);
    if (!panel) return;
    const measure = () => setWidth(panel.offsetWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [panelId]);

  const layout = () => handle.current?.parentElement?.getBoundingClientRect();

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    drag.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const box = layout();
    if (drag.current !== event.pointerId || !box) return;
    resize(side === "right" ? box.right - event.clientX : event.clientX - box.left, box.width);
  }

  function end(event: PointerEvent<HTMLDivElement>) {
    if (drag.current === event.pointerId) drag.current = undefined;
  }

  function key(event: KeyboardEvent<HTMLDivElement>) {
    const [grow, shrink] = side === "right" ? ["ArrowLeft", "ArrowRight"] : ["ArrowRight", "ArrowLeft"];
    const wider = Math.max(min, width + keyboardStep);
    const narrower = width <= min && collapsedWidth !== undefined ? collapsedWidth : Math.max(min, width - keyboardStep);
    const next = event.key === grow ? wider : event.key === shrink ? narrower
      : event.key === "Home" ? max : event.key === "End" ? collapsedWidth ?? min : undefined;
    if (next === undefined && event.key !== "Enter") return;
    event.preventDefault();
    const box = layout();
    if (next === undefined) reset();
    else if (box) resize(next, box.width);
  }

  const edge = Math.max(0, width - 4);
  return <div ref={handle} className={className} role="separator" aria-orientation="vertical" aria-label={label} title={title} aria-controls={panelId}
    aria-valuemin={collapsedWidth ?? min} aria-valuemax={max} aria-valuenow={width || undefined} tabIndex={0} style={side === "right" ? { right: edge } : { left: edge }}
    onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onDoubleClick={reset} onKeyDown={key} />;
}
