import { Download, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Snapshot } from "./api.js";
import { downloadBlob, errorMessage, formatStorageBytes } from "./sheet-format.js";

export function DemoCopyCard({ snapshotRef, snapshot, blobs, dirty }: {
  snapshot: Pick<Snapshot, "scenes" | "actors" | "assets">;
  snapshotRef: RefObject<Snapshot>; blobs: ReadonlySet<string>; dirty: boolean;
}) {
  const coverId = (snapshot.scenes.find(scene => scene.active) ?? snapshot.scenes[0])?.backgroundAssetId;
  const cover = snapshot.assets.find(asset => asset.id === coverId && asset.mimeType.startsWith("image/"));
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
    const saved = snapshotRef.current;
    try {
      const { demoArchiveFile } = await import("./demo-archive.js");
      task.signal.throwIfAborted();
      const { file, name } = await demoArchiveFile(saved, blobs, task.signal);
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
    <header>
      {cover && <img src={cover.url} alt="" loading="lazy" width={88} height={80} />}
      <div>
        <h2>Take your table with you</h2>
        <span>{snapshot.scenes.length} {snapshot.scenes.length === 1 ? "scene" : "scenes"} · {snapshot.actors.length} {snapshot.actors.length === 1 ? "actor" : "actors"} · {snapshot.assets.length} {snapshot.assets.length === 1 ? "asset" : "assets"}</span>
      </div>
    </header>
    <p>Keep your map, tokens, characters and artwork in a private campaign file. The guide, chat, dice history and profile stay in this tab.</p>
    <p>After signing in, import the file under <strong>Manage → Archives</strong> or when you set up your first campaign.</p>
    <button type="button" className="primary-button wide" disabled={busy || dirty} onClick={() => void save()}>
      {busy ? <RefreshCw size={16} className="spin"/> : <Download size={16}/>}
      {busy ? "Packing artwork…" : "Download campaign"}</button>
    {dirty && <small>Save your changes before downloading.</small>}
    {message && !dirty && <p role="status">{message}</p>}
    {failure && <p className="creator-error" role="alert">{failure}</p>}
  </section>;
}
