import { Grid2X2, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import "./board-actions.css";

/** Both board menus use the same pointer, focus and Escape dismissal. */
export function useBoardDisclosure<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [open, setOpen] = useState(false);
  function close(restoreFocus = false) {
    setOpen(false);
    if (restoreFocus) ref.current?.querySelector<HTMLElement>(":scope > :is(summary, .board-actions-toggle)")?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!ref.current?.contains(event.target as Node)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(true);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return { ref, open, setOpen, close };
}

/** Keep the actual tools mounted through rotation. Some own an editor or an
 * unfinished placement. Only their launcher buttons fold into the menu. */
export function BoardActions({ children, crowded }: { children: ReactNode; crowded: boolean }) {
  const { ref, open, setOpen, close } = useBoardDisclosure<HTMLDivElement>();
  useEffect(() => {
    if (!crowded) setOpen(false);
  }, [crowded]);
  const Icon = open ? X : Grid2X2;
  return <div ref={ref} className="scene-canvas-tools" data-board-actions={crowded ? open ? "open" : "closed" : undefined}
    onClickCapture={(event) => {
      if (!open || !(event.target instanceof Element)) return;
      const button = event.target.closest("button");
      if (button?.parentElement === event.currentTarget && !button.classList.contains("board-actions-toggle")) close(true);
    }}>
    {crowded && <button type="button" aria-label="Board actions" title="Board actions" className="tool board-actions-toggle"
      aria-expanded={open} onClick={() => setOpen(!open)}>
      <Icon size={16} aria-hidden="true" /><span>{open ? "Close" : "Board"}</span>
    </button>}
    {children}
  </div>;
}
