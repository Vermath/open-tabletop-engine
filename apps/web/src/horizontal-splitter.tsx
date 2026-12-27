import { useLayoutEffect, useRef } from "react";

interface SplitterProps {
  className: string;
  panelId: string;
  label: string;
  title: string;
  description: string;
  share: number;
  min: number;
  max: number;
  initial: number;
  resize(percent: number): void;
  /** Allows a large grid to resize without re-rendering the scene on every pointer move. */
  gridVariable?: string;
}

/** Horizontal divider. The lower pane owns the requested percentage of the grid. */
export function HorizontalSplitter({ className, panelId, label, title, description, share, min, max, initial, resize, gridVariable }: SplitterProps) {
  const handle = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const grid = handle.current?.parentElement;
    if (!grid || !gridVariable) return;
    grid.style.setProperty(gridVariable, share + "%");
    return () => { grid.style.removeProperty(gridVariable); };
  }, [gridVariable, share]);

  return <div ref={handle} className={className} role="separator" aria-orientation="horizontal" tabIndex={0}
    aria-controls={panelId} aria-label={label} title={title}
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={share} aria-valuetext={description}
    onKeyDown={(event) => {
      const value = event.key === "ArrowUp" ? share + 4 : event.key === "ArrowDown" ? share - 4 :
        event.key === "Home" ? min : event.key === "End" ? max : event.key === "Enter" ? initial : undefined;
      if (value === undefined) return;
      event.preventDefault();
      resize(value);
    }}
    onDoubleClick={() => resize(initial)}
    onPointerDown={(event) => { if (event.button === 0) event.currentTarget.setPointerCapture(event.pointerId); }}
    onPointerMove={(event) => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      const box = event.currentTarget.parentElement?.getBoundingClientRect();
      if (box?.height) resize(100 * (box.bottom - event.clientY) / box.height);
    }}
  />;
}
