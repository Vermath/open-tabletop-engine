import { useEffect, useRef, useState } from "react";
import { CloudDownload } from "lucide-react";
import { useFocusAfterRender } from "./use-focus-after-render.js";
import { useOfflineShell } from "./use-offline-shell.js";
import { outboxSeatKey } from "./table-outbox-store.js";
import { clearOfflineSheet, personalSheet, readOfflineSheet, saveOfflineSheet, type SheetSource } from "./offline-sheet.js";

export function OfflineSheetControl(source: SheetSource) {
  const ready = useOfflineShell();
  const seatKey = outboxSeatKey(source.seat);
  const [stored, setStored] = useState(readOfflineSheet);
  const saved = stored?.userId === source.userId ? stored : undefined;
  const sameCharacter = saved?.actorId === source.actor.id && saved.campaignId === source.actor.campaignId;
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const saveButton = useRef<HTMLButtonElement>(null);
  const feedback = useRef<HTMLSpanElement>(null);
  const focusNext = useFocusAfterRender();
  useEffect(() => {
    if (!ready) return;
    const refresh = () => { setStored(readOfflineSheet()); setNotice(undefined); };
    // Reconciliation in this tab doesn't produce a storage event.
    refresh();
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [ready, seatKey]);
  if (!ready || source.actor.ownerUserId !== source.userId || source.actor.type !== "character") return null;
  function failed(action: string) {
    setStored(readOfflineSheet());
    setNotice({ error: true, text: "Couldn’t " + action + " the sheet. The copy changed or this browser blocked storage. Review the current copy before trying again." });
    focusNext(() => feedback.current);
  }
  function save() {
    const card = personalSheet(source);
    if (!card || !saveOfflineSheet(card, saved)) return failed("save");
    setStored(card);
    setNotice({ text: "Saved. Open this site on this device if you lose your connection." });
  }
  function remove() {
    if (!saved || !clearOfflineSheet(saved)) return failed("remove");
    setStored(undefined);
    setNotice({ text: "Removed the copy from this device." });
    focusNext(() => saveButton.current);
  }
  return (
    <details className="actor-offline-sheet">
      <summary><CloudDownload size={15} aria-hidden="true" /> Offline sheet</summary>
      <p>Keep one sheet on this device. Saving remembers your campaign seat for queued actions. Anyone using this browser profile can read your stats and dice formulas until you remove the sheet or sign out. Save again after changes.</p>
      {saved && <p>Saved {saved.name} · {new Date(saved.savedAt).toLocaleString()}</p>}
      {saved?.outboxPaused && <p role="status">Your seat changed. Save again to queue new actions. Earlier actions stay in their original tab and seat.</p>}
      <div>
        <button className="ghost-button small" type="button" ref={saveButton} onClick={save}>
          {saved ? sameCharacter ? "Update offline sheet" : "Replace offline sheet" : "Save sheet offline"}
        </button>
        {saved && <button className="ghost-button small" type="button" onClick={remove}>Remove copy</button>}
      </div>
      <span ref={feedback} tabIndex={-1} role={notice?.error ? "alert" : "status"}>{notice?.text}</span>
    </details>
  );
}
