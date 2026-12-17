import { useEffect, useState } from "react";
import { CloudDownload } from "lucide-react";
import { tableMount } from "./table-path.js";
import { clearOfflineSheet, personalSheet, readOfflineSheet, saveOfflineSheet, type SheetSource } from "./offline-sheet.js";

export function OfflineSheetControl(source: SheetSource) {
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState(readOfflineSheet);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!import.meta.env.PROD || window.otteDesktop || tableMount || !navigator.serviceWorker) return;
    let current = true;
    void navigator.serviceWorker.ready.then(registration => {
      if (current && registration.active?.scriptURL === new URL("/table-worker.js", location.href).href) setReady(true);
    });
    const refresh = () => { setSaved(readOfflineSheet()); setNotice(""); };
    window.addEventListener("storage", refresh);
    return () => {
      current = false;
      window.removeEventListener("storage", refresh);
    };
  }, []);
  if (!ready || source.actor.ownerUserId !== source.userId || source.actor.type !== "character") return null;
  function save() {
    const card = personalSheet(source);
    if (!card || !saveOfflineSheet(card)) return setNotice("Couldn’t save the sheet. Check this browser’s storage and your session.");
    setSaved(card);
    setNotice("Saved. Open this site on this device if you lose your connection.");
  }
  function remove() {
    if (!clearOfflineSheet()) return setNotice("Couldn’t remove this copy. Clear site data in your browser.");
    setSaved(undefined);
    setNotice("Removed the copy from this device.");
  }
  return (
    <details className="actor-offline-sheet">
      <summary><CloudDownload size={15} aria-hidden="true" /> Offline sheet</summary>
      <p>Save your stats and dice formulas on this device. Anyone using this browser can read them until you remove the sheet or sign out. Save again after changes.</p>
      {saved && <p>Saved {saved.name} · {new Date(saved.savedAt).toLocaleString()}</p>}
      <div>
        <button className="ghost-button small" type="button" onClick={save}>
          {saved ? saved.actorId === source.actor.id ? "Update offline sheet" : "Replace offline sheet" : "Save sheet offline"}
        </button>
        {saved && <button className="ghost-button small" type="button" onClick={remove}>Remove copy</button>}
      </div>
      <span role="status">{notice}</span>
    </details>
  );
}
