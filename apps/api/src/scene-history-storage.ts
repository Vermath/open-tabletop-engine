import { isDeepStrictEqual } from "node:util";
import type { Scene, SceneEditableState, SceneEditSnapshot } from "@open-tabletop/core";

// Undo records are private, immutable snapshots. Share values between them,
// never with the live scene (which tools may mutate in place).
const largeFields = [
  "walls", "lights", "fog", "annotations", "metadata", "difficultTerrain",
  "coverOverrides", "foregroundTiles", "soundZones", "sceneMix", "scenePhases",
] as const satisfies ReadonlyArray<keyof SceneEditableState>;
type LargeField = typeof largeFields[number];

export function sharedSnapshot(state: SceneEditableState, previous?: SceneEditableState): SceneEditableState {
  if (!previous) return state;
  for (const key of largeFields) {
    const current = state[key];
    const prior = previous[key];
    if (!current || !prior) continue;
    if (Array.isArray(current) && Array.isArray(prior)) {
      let unchanged = current.length === prior.length;
      for (let i = 0; i < current.length; i++) {
        if (isDeepStrictEqual(current[i], prior[i])) current[i] = prior[i]!;
        else unchanged = false;
      }
      if (!unchanged) continue;
    } else if (!isDeepStrictEqual(current, prior)) continue;
    Object.assign(state, { [key]: prior });
  }
  return state;
}

type StoredEdit = Omit<SceneEditSnapshot, "state"> & {
  state: Partial<SceneEditableState>;
  // true copies a field, [start, end] reuses unchanged array edges.
  reuse: Partial<Record<LargeField, true | [number, number]>>;
};
type StoredHead = SceneEditSnapshot & { previousEditsV1?: StoredEdit[] };

/** The latest step is complete. Older steps refer only to the following
 * immutable snapshot, never to the live row. Trimming the oldest needs no
 * rebase. The wire representation, dependency checks and undo see full states. */
export function sceneForStorage(scene: Scene): Scene {
  const history = scene.sceneEditHistory;
  if (!history || history.length < 2) return scene;
  const previousEditsV1: StoredEdit[] = [];
  for (let i = history.length - 2; i >= 0; i--) {
    const edit = history[i]!;
    const next = history[i + 1]!.state;
    const state = { ...edit.state } as Partial<SceneEditableState>;
    const reuse: StoredEdit["reuse"] = {};
    for (const key of largeFields) {
      const value = state[key];
      const base = next[key];
      if (!value) continue;
      if (value === base) {
        delete state[key];
        reuse[key] = true;
      } else if (Array.isArray(value) && Array.isArray(base)) {
        let start = 0, end = 0;
        const common = Math.min(value.length, base.length);
        while (start < common && value[start] === base[start]) start++;
        while (end < common - start && value[value.length - 1 - end] === base[base.length - 1 - end]) end++;
        if (!start && !end) continue;
        Object.assign(state, { [key]: value.slice(start, value.length - end) });
        reuse[key] = [start, end];
      }
    }
    previousEditsV1.push({ ...edit, state, reuse });
  }
  const head: StoredHead = { ...history.at(-1)!, previousEditsV1 };
  return { ...scene, sceneEditHistory: [head] };
}

/** Decode only at the storage boundary. Existing full histories remain readable. */
export function readStoredScene(scene: Scene): Scene {
  const edits = scene.sceneEditHistory as StoredHead[] | undefined;
  if (!edits?.length) return scene;
  const history: SceneEditSnapshot[] = [];
  for (const { previousEditsV1, ...head } of edits) {
    if (!previousEditsV1) {
      history.push({ ...head, state: sharedSnapshot(head.state, history.at(-1)?.state) });
      continue;
    }
    const group: SceneEditSnapshot[] = [head];
    for (const { reuse, state, ...info } of previousEditsV1) {
      const base = group.at(-1)!.state;
      for (const key of largeFields) {
        const rule = reuse[key];
        if (!rule) continue;
        const value = base[key];
        if (rule === true && value) {
          Object.assign(state, { [key]: value });
          continue;
        }
        const middle = state[key];
        if (!Array.isArray(rule) || !Array.isArray(value) || !Array.isArray(middle) ||
          rule.length !== 2 || !rule.every(n => Number.isSafeInteger(n) && n >= 0) || rule[0] + rule[1] > value.length) {
          throw new Error("Invalid stored scene edit reference");
        }
        Object.assign(state, { [key]: [...value.slice(0, rule[0]), ...middle, ...value.slice(value.length - rule[1])] });
      }
      group.push({ ...info, state: state as SceneEditableState });
    }
    history.push(...group.reverse());
  }
  scene.sceneEditHistory = history;
  return scene;
}
