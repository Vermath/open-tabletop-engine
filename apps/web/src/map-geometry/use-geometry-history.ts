import type { Scene } from "@open-tabletop/core";
import { useState } from "react";
import { useDraftDiscard } from "../editor-draft-discard.js";
import { createDeviceDraft, useDraftEditor } from "../use-device-draft.js";
import { geometryDraft, recoverGeometry, validGeometryDraft, type GeometryDraft } from "./draft.js";
import type { Change, Geometry, Selection } from "./edit.js";

interface History {
  base: Scene;
  edits: Change[];
  redo: Change[];
  blocked?: string;
  unsafe?: boolean;
}

function start(base: Scene, selection?: Selection, local?: Geometry): History {
  const edits: Change[] = [{ geometry: { walls: base.walls, lights: base.lights }, selection }];
  if (local) edits.push({ geometry: local, selection });
  return { base, edits, redo: [] };
}

export function openGeometryDraft(key?: string) {
  return createDeviceDraft<GeometryDraft | null>(key, null, validGeometryDraft, (value) => value ?? undefined);
}

export type GeometryEditor = ReturnType<typeof openGeometryDraft>;

/** Bound to a single keyed editor. Recovery itself is read-only. A recovered
 * set of features is one undo step, not a copy of the whole undo stack. */
export function useGeometryHistory(scene: Scene, selection?: Selection, key?: string, incoming?: GeometryEditor) {
  const [editor] = useState(() => incoming && incoming.key === key ? incoming : openGeometryDraft(key));
  const [draft, save, device] = useDraftEditor(editor);
  const removal = useDraftDiscard(device, draft, null);
  const [history, set] = useState<History>(() => {
    const { base, local, blocked } = recoverGeometry(scene, draft);
    return { ...start(base, selection, local), blocked };
  });
  const { base, edits, redo, blocked } = history;
  const current = edits.at(-1)!;

  function record(next: History) {
    const change = next.edits.at(-1)!;
    if (key) {
      const copy = geometryDraft(next.base, change.geometry);
      if (copy && !validGeometryDraft(copy)) next.unsafe = true;
      else save(copy);
    }
    set(next);
    return change.selection;
  }

  return {
    base, blocked, geometry: current.geometry, canUndo: edits.length > 1, canRedo: redo.length > 0,
    status: history.unsafe ? "failed" as const : device.status,
    hasStoredCopy: () => !history.unsafe && device.hasStoredCopy(),
    clear: () => device.reset(null),
    discard: removal.discard, notice: removal.notice,
    commit: (change: Change) => record({ base, edits: [...edits.slice(-47), change], redo: [] }),
    undo: () => record({ base, edits: edits.slice(0, -1), redo: [...redo, current] }),
    restore: () => record({ base, edits: [...edits, redo.at(-1)!], redo: redo.slice(0, -1) }),
    latest(local?: Geometry) {
      if (local) record(start(scene, undefined, local));
      else {
        // Replace the undo stack only after the reviewed draft is gone.
        if (!removal.discard()) return false;
        set(start(scene));
      }
      return true;
    },
  };
}
