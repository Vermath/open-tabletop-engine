import { Ellipsis } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { t } from "./i18n.js";

/** Keep launchers mounted when the menu closes or a tablet rotates. They own
 * their panels, active calls and external display connections. */
export function RailTools({ quickActions, children }: { quickActions: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const items = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: Event) => {
      const node = event.target;
      if (node instanceof Node && !trigger.current?.contains(node) && !items.current?.contains(node)) setOpen(false);
    };
    const resize = () => { if (!trigger.current?.getClientRects().length) setOpen(false); };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      window.removeEventListener("resize", resize);
    };
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return <div className="rail-tools" onKeyDown={event => {
    if (open && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  }}>
    <button ref={trigger} className="ghost-button rail-tools-toggle" type="button"
      aria-label={t("Tools")} aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>
      <Ellipsis size={17} aria-hidden="true" /> <span>{t("Tools")}</span>
    </button>
    <div id={id} className="rail-tool-items" data-open={open} ref={items} onClickCapture={event => {
      // Clicks from a panel portaled to the document also bubble through React.
      if (!open || !(event.target instanceof Element) || !items.current?.contains(event.target)) return;
      // Inline controls such as Share → Copy stay available for the next action.
      if (event.target.closest("button") && !event.target.closest("[data-keep-tools-open]")) close();
    }}>
      {quickActions}
      {children}
    </div>
  </div>;
}
