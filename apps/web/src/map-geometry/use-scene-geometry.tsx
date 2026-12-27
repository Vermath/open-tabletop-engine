import { PrepLabel } from "../prep-actions.js";
import { t } from "../i18n.js";
import { canonicalSceneLight, type MapAsset, type Scene, type Token } from "@open-tabletop/core";
import { BrickWall } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getSessionTransportEpoch, type CampaignMemberInfo } from "../api.js";
import { TraceMapControl } from "../map-trace/control.js";
import type { TracePatch } from "../map-trace/draft.js";
import { saveMapTrace } from "../map-trace/save.js";
import { privateMapDraftKey } from "../private-map-draft-key.js";
import { devicePreferenceKeyForSeat } from "../table-seat.js";
import type { WorkspaceRequests } from "../use-workspace-requests.js";
import type { Selection } from "./edit.js";
import type { GeometryEditor } from "./use-geometry-history.js";

const Editor = lazy(() => import("./dialog.js"));

interface Options {
  seat?: CampaignMemberInfo;
  scene?: Scene;
  asset?: MapAsset;
  userId: string;
  tokens: Token[];
  canEdit: boolean;
  canManageDoors?: boolean;
  live: boolean;
  disabled: boolean;
  local: boolean;
  selected: Selection | { type: "annotation"; id: string } | null;
  clearSelection(): void;
  applySceneToSnapshot(scene: Scene): void;
  runWorkspaceBoundAction: WorkspaceRequests["runWorkspaceBoundAction"];
  setStatus(message: string): void;
}

type LocalMap = Pick<Scene, "walls" | "lights" | "annotations" | "difficultTerrain">;
export interface LocalGeometry {
  commit(scene: Scene, patch: Partial<LocalMap>): void;
  undo(scene: Scene): void;
}

/** Older imports stored zero or redundant light ranges. Use the same
 * baseline for editing, draft recovery and merge, without changing the live map. */
export function geometryScene(scene: Scene): Scene {
  const lights = scene.lights.map(canonicalSceneLight);
  return lights.some((light, i) => light !== scene.lights[i]) ? { ...scene, lights } : scene;
}

/** The trace and the manual editor both save only the reviewed wall
 * and light collections. The live board remains unchanged during edits. */
export function useSceneGeometry(options: Options) {
  const { asset, userId, tokens, canEdit, local, disabled, selected, clearSelection, setStatus, applySceneToSnapshot } = options;
  const scene = useMemo(() => canEdit && options.scene ? geometryScene(options.scene) : options.scene, [canEdit, options.scene]);
  const seat = !local && canEdit && options.seat?.userId === userId && options.seat.campaignId === scene?.campaignId ? options.seat : undefined;
  const preferenceKey = devicePreferenceKeyForSeat("geometry-tools", seat);
  const draftKey = scene && options.canManageDoors ? privateMapDraftKey("map-geometry", scene, seat) : undefined;
  const scope = JSON.stringify([userId, scene?.campaignId, scene?.id, getSessionTransportEpoch(), preferenceKey, draftKey, options.canManageDoors]);
  const [session, setSession] = useState<{ scope: string; launcher?: HTMLElement; selection?: Selection; incoming?: GeometryEditor }>();
  useEffect(() => {
    if (session && (!canEdit || session.scope !== scope)) setSession(undefined);
  }, [canEdit, scope, session]);
  const view = scope + (options.live ? ":live" : ":prep");
  const [preference, setPreference] = useState<{ view: string; shown: boolean }>();
  const previous = useRef<{ scope: string; before: LocalMap; after: LocalMap } | undefined>(undefined);
  const selection = selected && selected.type !== "annotation" ? selected : undefined;
  const shown = canEdit && preference?.view === view ? preference.shown
    : options.live && scene?.backgroundAssetId ? false : undefined;

  function toggle(next: boolean) {
    setPreference({ view, shown: next });
    if (!next && selection) clearSelection();
  }

  const localGeometry: LocalGeometry | undefined = local ? {
    commit(base, patch) {
      if (!canEdit || scene?.id !== base.id || scene.updatedAt !== base.updatedAt) throw new Error("The scene changed. Review the latest map.");
      const before = { walls: scene.walls, lights: scene.lights, annotations: scene.annotations, difficultTerrain: scene.difficultTerrain };
      const after = { ...before, ...patch };
      previous.current = { scope, before, after };
      applySceneToSnapshot({ ...scene, ...after, updatedAt: new Date().toISOString() });
    },
    undo(current) {
      const last = previous.current;
      if (!canEdit || last?.scope !== scope || last.after.walls !== current.walls || last.after.lights !== current.lights ||
          last.after.annotations !== current.annotations || last.after.difficultTerrain !== current.difficultTerrain) {
        setStatus("No local map edit to undo.");
        return;
      }
      previous.current = undefined;
      applySceneToSnapshot({ ...current, ...last.before, updatedAt: new Date().toISOString() });
      clearSelection();
      setStatus("Map edit undone");
    },
  } : undefined;

  async function save(base: Scene, patch: TracePatch, operation: "trace" | "geometry") {
    if (!canEdit || disabled || scene?.id !== base.id || scene.updatedAt !== base.updatedAt || patch.expectedUpdatedAt !== base.updatedAt) {
      throw new Error("Review the latest scene before saving map edits.");
    }
    const message = operation === "trace" ? "Map trace added to " : "Walls and lights saved to ";
    if (localGeometry) {
      localGeometry.commit(scene, patch);
      setStatus(message + scene.name);
    } else {
      let applied = false;
      await options.runWorkspaceBoundAction(
        (request) => saveMapTrace(base, patch, false, request.controller.signal, operation),
        (updated) => { applySceneToSnapshot(updated); setStatus(message + updated.name); applied = true; },
      );
      if (!applied) throw new Error("The active workspace changed. Check the latest map before saving again.");
    }
    if (selection) clearSelection();
  }

  const open = canEdit && scene ? () => {
    if (disabled) { setStatus("Save or discard scene settings before editing walls and lights."); return; }
    const launcher = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    setSession({ scope, launcher, selection });
  } : undefined;

  return {
    localGeometry,
    shown,
    open,
    toggle: canEdit ? toggle : undefined,
    controls: open && scene && <>
      <button type="button" className="ghost-button" aria-haspopup="dialog" title={t("Walls & lights")} disabled={disabled} onClick={open}>
        <BrickWall size={16} aria-hidden="true" /> <PrepLabel short="Walls">Walls &amp; lights</PrepLabel>
      </button>
      <TraceMapControl key={scope + ":" + asset?.id} scene={scene} asset={asset} disabled={disabled} draftKey={draftKey}
        onRefine={(ready, launcher) => setSession({ scope, launcher, ...ready })}
        onSave={(base, patch) => save(base, patch, "trace")} />
    </>,
    dialog: open && session?.scope === scope && scene && createPortal(<Suspense fallback={<span role="status">Opening walls and lights…</span>}>
      <Editor key={scope} scene={scene} asset={asset} tokens={tokens} selection={session.selection} launcher={session.launcher}
        canManageDoors={options.canManageDoors} preferenceKey={preferenceKey} draftKey={draftKey} incoming={session.incoming}
        onSave={(base, patch) => save(base, patch, "geometry")} onClose={() => setSession((current) => current === session ? undefined : current)} />
    </Suspense>, document.body),
  };
}
