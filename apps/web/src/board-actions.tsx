import { Grid2X2, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import "./board-actions.css";

/** Keep editors and unfinished placements mounted through rotation. Only
 * their launcher buttons fold into the menu on a short phone. */
export function BoardActions({ children, crowded }: { children: ReactNode; crowded: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  function close() {
    setOpen(false);
    toggle.current?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    if (!open) return;
    if (!crowded) { setOpen(false); return; }
    const outside = (event: Event) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (event.target !== document.body && !ref.current?.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open, crowded]);
  const Icon = open ? X : Grid2X2;
  return <div ref={ref} className="scene-canvas-tools" data-board-actions={crowded ? open ? "open" : "closed" : undefined}
    onClickCapture={(event) => {
      if (!open || !(event.target instanceof Element)) return;
      const button = event.target.closest("button");
      if (button?.parentElement === event.currentTarget && button !== toggle.current) close();
    }}>
    {crowded && <button ref={toggle} type="button" aria-label="Board actions" title="Board actions" className="tool board-actions-toggle"
      aria-expanded={open} onClick={() => setOpen(!open)}>
      <Icon size={16} aria-hidden="true" /><span>{open ? "Close" : "Board"}</span>
    </button>}
    {children}
  </div>;
}
