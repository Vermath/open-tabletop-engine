import { Download, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Snapshot } from "./api.js";
import { downloadBlob, errorMessage, formatStorageBytes } from "./sheet-format.js";

export function DemoCopyCard({ snapshotRef, blobs, dirty }: {
  snapshotRef: RefObject<Snapshot>; blobs: ReadonlySet<string>; dirty: boolean;
}) {
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => active.current?.abort(), []);
  async function save() {
    if (active.current || dirty) return;
    const task = new AbortController();
    active.current = task;
    setBusy(true);
    setFailure("");
    setMessage("");
    const snapshot = snapshotRef.current;
    try {
      const { demoArchiveFile } = await import("./demo-archive.js");
      task.signal.throwIfAborted();
      const { file, name } = await demoArchiveFile(snapshot, blobs, task.signal);
      if (task.signal.aborted) return;
      downloadBlob(name, file);
      setMessage("Download started for " + name + " (" + formatStorageBytes(file.size) + ").");
    } catch (error) {
      if (!task.signal.aborted) setFailure(errorMessage(error));
    } finally {
      active.current = undefined;
      if (!task.signal.aborted) setBusy(false);
    }
  }

  return <section className="account-box demo-copy" aria-label="Take your table with you">
    <div className="section-title">Keep this table</div>
    <h2>Take your table with you</h2>
    <p className="account-summary">Download a private campaign with your maps, artwork, tokens and characters.
      Chat, dice history and your demo profile stay in this tab.</p>
    <p className="account-summary">After you sign in, open Manage → Archives and import this file as a new campaign.
      The guided adventure only runs in the demo.</p>
    <button type="button" className="primary-button wide" disabled={busy || dirty} onClick={() => void save()}>
      {busy ? <RefreshCw size={16} className="spin"/> : <Download size={16}/>}
      {busy ? "Packing artwork…" : "Download campaign"}</button>
    {dirty && <small>Save your changes before downloading.</small>}
    {message && !dirty && <p role="status">{message}</p>}
    {failure && <p className="creator-error" role="alert">{failure}</p>}
  </section>;
}
