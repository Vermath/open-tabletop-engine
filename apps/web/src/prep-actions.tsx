import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { t } from "./i18n.js";

/** Keep actions within reach as the inspector moves, including on a mouse-only desktop. */
export function PrepActions({ children, inert }: { children: ReactNode; inert: boolean }) {
  const row = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [atStart, setStart] = useState(true);
  const [atEnd, setEnd] = useState(true);

  function measure() {
    const track = row.current;
    if (!track || !content.current) return;
    const fullWidth = track.parentElement?.clientWidth ?? track.clientWidth;
    setOverflow(content.current.offsetWidth > fullWidth + 1);
    setStart(track.scrollLeft < 1);
    setEnd(track.scrollLeft + track.clientWidth >= track.scrollWidth - 1);
  }
  useLayoutEffect(() => {
    measure();
    if (!row.current || !content.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(row.current);
    observer.observe(content.current);
    return () => observer.disconnect();
  }, []);

  function move(direction: number) {
    const track = row.current;
    if (track) track.scrollBy({ left: direction * Math.max(80, track.clientWidth * 0.75) });
  }
  return <div className="prep-action-strip">
    {overflow && <button type="button" className="icon-button" aria-label={t("Previous preparation actions")} disabled={atStart}
      onClick={() => move(-1)}><ChevronLeft size={16} aria-hidden="true" /></button>}
    <div className="button-row prep-primary-actions" role="group" aria-label={t("Primary preparation actions")}
      inert={inert} ref={row} onScroll={measure}>
      <div ref={content} className="prep-action-track">{children}</div>
    </div>
    {overflow && <button type="button" className="icon-button" aria-label={t("Next preparation actions")} disabled={atEnd}
      onClick={() => move(1)}><ChevronRight size={16} aria-hidden="true" /></button>}
  </div>;
}

/** Use a shorter visible caption in the compact dock while keeping the full action name. */
export function PrepLabel({ children, short }: { children: string; short: string }) {
  return <>
    <span className="prep-label-full">{t(children)}</span>
    <span className="prep-label-short" aria-hidden="true">{t(short)}</span>
  </>;
}
