import { Check, Link } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { blankCanvasDemoCampaignId } from "./blank-canvas-demo.js";
import { workspaceSharePath } from "./workspace-route.js";
import { recordShareUrl } from "./table-path.js";
import "./workspace-link.css";

interface WorkspaceLinkProps {
  campaignId: string;
  kind: "scene" | "actor" | "journal" | "handout";
  id: string;
  label: string;
  showLabel?: boolean;
}

export function WorkspaceLinkButton({ campaignId, kind, id, label, showLabel }: WorkspaceLinkProps) {
  const [copied, setCopied] = useState(false);
  const [fallback, setFallback] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const path = workspaceSharePath(campaignId, kind, id);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  useEffect(() => {
    if (!fallback || !dialog.current) return;
    dialog.current.showModal();
    dialog.current.querySelector("input")?.select();
  }, [fallback]);
  if (!path || campaignId === blankCanvasDemoCampaignId) return null;

  async function copy() {
    const relay = window.otteDesktop && await window.otteDesktop.getDesktopStatus().then((status) => status.relay).catch(() => undefined);
    const url = recordShareUrl(window.location.origin, path, relay);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Clipboard access may be unavailable on a local network or denied by the browser.
      setFallback(url);
    }
  }

  return <>
    <button type="button" className={showLabel ? "ghost-button" : "icon-button workspace-link"} aria-label={label}
      title={copied ? "Link copied" : label + ". Only people who already have access can open it."}
      onClick={() => void copy()}>
      {copied ? <Check size={15} aria-hidden="true" /> : <Link size={15} aria-hidden="true" />}
      {showLabel && label}
      <span className="sr-only" aria-live="polite">{copied ? "Link copied" : ""}</span>
    </button>
    {fallback && <dialog ref={dialog} className="workspace-link-dialog" aria-label={label} onClose={() => setFallback("")}>
      <form method="dialog">
        <label>{label}<input readOnly value={fallback} onFocus={(event) => event.currentTarget.select()} /></label>
        <p>Copy the selected link. Only people who already have access can open it.</p>
        <button className="ghost-button" type="submit">Close</button>
      </form>
    </dialog>}
  </>;
}
