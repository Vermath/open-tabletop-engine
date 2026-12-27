import { Grid2X2, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { t } from "./i18n.js";
import "./board-actions.css";

/** Board menus and the campaign switcher share pointer, focus and Escape dismissal. */
export function useBoardDisclosure<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [open, setOpen] = useState(false);
  function close(restoreFocus = false) {
    const menu = ref.current;
    if (!menu) return false;
    // A summary changes .open immediately, but its toggle event is queued.
    // Keep native disclosures browser-owned, even for a same-turn dismissal.
    if (menu instanceof HTMLDetailsElement) {
      if (!menu.open) return false;
      menu.open = false;
    } else {
      if (!open) return false;
      setOpen(false);
    }
    if (restoreFocus) menu.querySelector<HTMLElement>(":scope > :is(summary, .board-actions-toggle)")?.focus({ preventScroll: true });
    return true;
  }
  useLayoutEffect(() => {
    const outside = (event: Event) => {
      if (!ref.current?.contains(event.target as Node)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      // A menu within Manage must handle Escape before workspace shortcuts.
      // A touch opening can leave focus on the page itself.
      if (event.target !== document.body && !ref.current?.contains(event.target as Node)) return;
      if (close(true)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape, true);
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
  return <div ref={ref} className="scene-canvas-tools board-actions" data-board-actions={crowded ? open ? "open" : "closed" : undefined}
    onClickCapture={(event) => {
      if (!open || !(event.target instanceof Element)) return;
      const button = event.target.closest("button");
      if (button?.parentElement === event.currentTarget && !button.classList.contains("board-actions-toggle")) close(true);
    }}>
    {crowded && <button type="button" aria-label={t("Board actions")} title={t("Board actions")} className="tool board-actions-toggle"
      aria-expanded={open} onClick={() => setOpen(!open)}>
      <Icon size={16} aria-hidden="true" /><span>{open ? t("Close") : t("Board##map")}</span>
    </button>}
    {children}
  </div>;
}
