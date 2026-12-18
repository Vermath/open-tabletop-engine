import { useEffect, useState } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { allowOfflineNotebook, forgetOfflineNotebook, notebookKey, readOfflineNotebook } from "./offline-notebook.js";
import { useOfflineShell } from "./use-offline-shell.js";

export function OfflineNotebookSetting({ seat, disabled }: { seat: CampaignMemberInfo; disabled: boolean }) {
  const ready = useOfflineShell();
  const [key, setKey] = useState(readOfflineNotebook);
  const [failure, setFailure] = useState(false);
  useEffect(() => {
    const refresh = () => setKey(readOfflineNotebook());
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);
  if (!ready) return null;
  const enabled = key === notebookKey(seat);
  return <section>
    <h3>Offline access</h3>
    <p>Keep writing in this notebook if you lose connection. Anyone using this browser can open it until you sign out or turn this off.</p>
    {key && !enabled && <p>Turning this on replaces the shortcut to your other notebook. Its notes stay on this device.</p>}
    <label><input type="checkbox" checked={enabled} disabled={disabled} onChange={() => {
      const ok = enabled ? forgetOfflineNotebook(key) : allowOfflineNotebook(seat);
      setFailure(!ok);
      setKey(readOfflineNotebook());
    }} /> Open My notes offline</label>
    {failure && <p role="alert">Couldn’t update offline access. Check the browser’s storage and your session.</p>}
  </section>;
}
