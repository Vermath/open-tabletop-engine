import { useLayoutEffect, useRef, useState } from "react";
import "./scene-curtain.css";

const showMs = 2600;

/** Whether the table just moved from one map to another, rather than opening or changing seats. */
export function sceneChanged(before: { scope: string; sceneId: string } | undefined, now: { scope: string; sceneId: string }) {
  return before !== undefined && before.scope === now.scope && before.sceneId !== now.sceneId;
}

/** Drops over the map when the scene changes, then lifts to show the new one under its name. */
export function SceneCurtain({ scene, folder, scope, quiet = false }: {
  scene?: { id: string; name: string };
  folder?: string;
  /** The campaign and seat. A change of either is not a change of scene. */
  scope: string;
  /** Keeps track without showing anything, for example while preparing. */
  quiet?: boolean;
}) {
  const [shown, setShown] = useState<{ id: string; name: string; folder?: string }>();
  const before = useRef<{ scope: string; sceneId: string }>(undefined);
  const id = scene?.id;
  useLayoutEffect(() => {
    if (!scene) return;
    const now = { scope, sceneId: scene.id };
    const changed = sceneChanged(before.current, now);
    before.current = now;
    setShown(changed && !quiet ? { ...scene, folder } : undefined);
    if (!changed || quiet) return;
    const timer = window.setTimeout(() => setShown(undefined), showMs);
    return () => window.clearTimeout(timer);
    // A rename or a move to another folder is not a new scene.
  }, [id, scope, quiet]);
  return <div className="scene-curtain-place" aria-live="polite">
    {shown && <div className="scene-curtain" key={shown.id}>
      <div className="scene-curtain-title">
        {shown.folder && <small>{shown.folder}</small>}
        <strong>{shown.name}</strong>
      </div>
    </div>}
  </div>;
}
