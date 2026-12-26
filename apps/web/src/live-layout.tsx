import { useMedia } from "./use-media.js";
import { BookOpen, Maximize2, MessageSquare, Minimize2 } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import type { InspectorTab } from "./workspace-navigation.js";
import { t } from "./i18n.js";

const minShare = 28;
const maxShare = 65;
const initialShare = 43;

function savedPreference(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function remember(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* Still usable without persistent storage. */ }
}

export function chatShare(value: number) {
  return Number.isFinite(value) ? Math.max(minShare, Math.min(maxShare, Math.round(value))) : initialShare;
}

/** The split is local to a browser. Never write a window size to the campaign. */
export function useLiveLayout(live: boolean, tab: InspectorTab) {
  const wide = useMedia("(min-width: 901px) and (min-height: 620px)");
  const phone = useMedia("(max-width: 640px)");
  const [pinned, setPinned] = useState(() => savedPreference("otte:chatPin") === "yes");
  const [share, setShare] = useState(() => chatShare(Number(savedPreference("otte:chatShare") ?? initialShare)));
  const [fullPanel, setFullPanel] = useState(false);
  const canPin = live && wide;
  const docked = canPin && pinned && tab !== "chat";
  const panelOnly = live && phone && fullPanel;
  useEffect(() => { if (!live || !phone) setFullPanel(false); }, [live, phone]);
  return {
    canPin, docked, phone, panelOnly, setFullPanel, share,
    togglePin() {
      remember("otte:chatPin", docked ? "no" : "yes");
      setPinned(!docked);
    },
    resize(value: number) {
      const next = chatShare(value);
      setShare(next);
      remember("otte:chatShare", String(next));
    },
    inspectorProps: {
      "data-chat-docked": docked || undefined,
      style: docked ? { "--chat-share": share + "%" } as CSSProperties : undefined,
    },
  };
}

export function ChatSplitter({ share, resize }: { share: number; resize: (percent: number) => void }) {
  return <div className="chat-splitter" role="separator" aria-orientation="horizontal" tabIndex={0}
    aria-controls="table-chat-dock" aria-label="Resize pinned chat" title="Drag or use arrow keys to resize chat. Double-click to reset."
    aria-valuemin={minShare} aria-valuemax={maxShare} aria-valuenow={share} aria-valuetext={share + "% of inspector"}
    onKeyDown={(event) => {
      const value = event.key === "ArrowUp" ? share + 4 : event.key === "ArrowDown" ? share - 4 :
        event.key === "Home" ? minShare : event.key === "End" ? maxShare : event.key === "Enter" ? initialShare : undefined;
      if (value === undefined) return;
      event.preventDefault();
      resize(value);
    }}
    onDoubleClick={() => resize(initialShare)}
    onPointerDown={(event) => { if (event.button === 0) event.currentTarget.setPointerCapture(event.pointerId); }}
    onPointerMove={(event) => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      const box = event.currentTarget.parentElement?.getBoundingClientRect();
      if (box?.height) resize(100 * (box.bottom - event.clientY) / box.height);
    }}
  />;
}

/** Put the size control beside the active panel. Keep the other destination
 * one tap away, even when the map occupies the entire screen. */
export function PhonePanelSize({ tab, full, toggle }: { tab: InspectorTab; full: boolean; toggle(): void }) {
  const name = tab === "actors" ? t("Sheet") : tab === "chat" ? t("Chat") : t("Inspector");
  const label = full ? t("Split view with {0}", name) : t("{0} · full screen", name);
  const Icon = full ? Minimize2 : Maximize2;
  return <button type="button" className="ghost-button phone-panel-size" aria-controls="workspace-inspector"
    aria-label={label} aria-expanded={full} title={label} onClick={toggle}>
    <Icon size={17} aria-hidden="true" />
  </button>;
}

export function PhonePanels({ current, choose, short }: {
  current?: InspectorTab; choose(tab: "actors" | "chat"): void; short: boolean;
}) {
  return <>{(["actors", "chat"] as const).map((destination) => {
    if (!short && current === destination) return null;
    const name = destination === "actors" ? t("Sheet") : t("Chat");
    const label = t("{0} · full screen", name);
    const Icon = short ? (destination === "actors" ? BookOpen : MessageSquare) : Maximize2;
    return <button type="button" key={destination} className="ghost-button phone-panel-link" aria-controls="workspace-inspector"
      aria-label={label} title={label} aria-pressed={short ? current === destination : undefined} onClick={() => {
        choose(destination);
        if (!short) requestAnimationFrame(() => document.getElementById("inspector-tab-" + destination)?.focus({ preventScroll: true }));
      }}>
      <Icon size={15} aria-hidden="true" />{name}
    </button>;
  })}</>;
}
