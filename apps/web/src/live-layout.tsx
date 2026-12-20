import { BookOpen, MessageSquare } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import type { InspectorTab } from "./workspace-navigation.js";

const minShare = 28;
const maxShare = 65;
const initialShare = 43;

function useMedia(query: string) {
  const [matches, setMatches] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    media.addEventListener("change", update);
    update();
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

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
    canPin, docked, panelOnly, setFullPanel, share,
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

export function PhonePanels({ focused, choose, short }: {
  focused?: InspectorTab; choose(tab: "actors" | "chat", full: boolean): void; short: boolean;
}) {
  return <>{(["actors", "chat"] as const).map((destination) => {
    const selected = focused === destination;
    const name = destination === "actors" ? "Sheet" : "Chat";
    return <button type="button" key={destination} className="ghost-button phone-panel-link"
      aria-label={selected && !short ? "Split view with " + name : name + " · full screen"}
      aria-pressed={selected} onClick={() => choose(destination, short || !selected)}>
      {destination === "actors" ? <BookOpen size={15} /> : <MessageSquare size={15} />}
      {selected && !short ? "Split" : name}
    </button>;
  })}</>;
}
