import type { MapAsset, Scene, Token, TokenLayer } from "@open-tabletop/core";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { clampBattleMapZoom, tokenLayer, type TokenSelectionOptions } from "./scene-canvas.js";

export interface BoardSelection {
  selectedTokenId: string;
  selectedTokenIds: string[];
  selectedActorId: string;
  selectedBoardAssetId: string;
}

type TokenIdentity = Pick<Token, "id" | "actorId">;
type SelectionMode = "replace" | "toggle" | "extend";
const seededTokenId = "tok_valen";

function withSelection(current: BoardSelection, ids: string[], primary: string, actorId: string, assetId = ""): BoardSelection {
  const sameIds = ids.length === current.selectedTokenIds.length && ids.every((id, index) => id === current.selectedTokenIds[index]);
  if (sameIds && current.selectedTokenId === primary && current.selectedActorId === actorId && current.selectedBoardAssetId === assetId) return current;
  return {
    selectedTokenId: primary, selectedTokenIds: sameIds ? current.selectedTokenIds : ids,
    selectedActorId: actorId, selectedBoardAssetId: assetId
  };
}

/** A shift-click may remove the primary token. A marquee always adds its members. */
export function canvasSelection(
  current: BoardSelection, tokens: readonly TokenIdentity[], requested: string[], mode: SelectionMode, actorId?: string
): BoardSelection {
  let ids = [...new Set(requested.filter(Boolean))];
  let primary = ids.at(-1) ?? "";
  if (mode === "toggle" && current.selectedTokenIds.includes(primary)) {
    ids = current.selectedTokenIds.filter((id) => id !== primary);
    primary = ids.at(-1) ?? "";
  } else if (mode !== "replace") {
    if (!primary) return withSelection(current, current.selectedTokenIds, current.selectedTokenId, current.selectedActorId);
    ids = [...new Set([...current.selectedTokenIds, ...ids])];
  }
  const actor = actorId ?? tokens.find((token) => token.id === primary)?.actorId ?? "";
  return withSelection(current, ids, primary, actor);
}

/** Keep a manually selected sheet open after its token leaves the current layer. */
export function visibleSelection(
  current: BoardSelection, available: ReadonlySet<string>, owned?: TokenIdentity, initial?: TokenIdentity
): BoardSelection {
  if (owned) return withSelection(current, [owned.id], owned.id, owned.actorId ?? "", current.selectedBoardAssetId);
  const valid = current.selectedTokenIds.filter((id) => available.has(id));
  const primary = available.has(current.selectedTokenId) ? current.selectedTokenId : initial?.id ?? "";
  return withSelection(current, valid.length === 0 && initial ? [initial.id] : valid, primary, current.selectedActorId, current.selectedBoardAssetId);
}

interface BoardSelectionOptions {
  campaignId: string;
  selectedScene?: Scene;
  tokens: Token[];
  assets: MapAsset[];
  /** Leave the map in view when a token is picked. */
  keepMap: boolean;
  setInspectorOpen(open: boolean): void;
  selectInspectorTab(tab: "actors"): void;
  setCanvasAssetId(id: string): void;
  setQuietStatus(message: string): void;
}

export function useBoardSelection(options: BoardSelectionOptions) {
  const { campaignId, selectedScene, tokens, assets, keepMap, setInspectorOpen, selectInspectorTab, setCanvasAssetId, setQuietStatus } = options;
  const [selection, setSelection] = useState<BoardSelection>({
    selectedTokenId: seededTokenId, selectedTokenIds: [seededTokenId], selectedActorId: "", selectedBoardAssetId: ""
  });
  const [selectedOverlay, setSelectedOverlay] = useState<{ type: "annotation" | "wall" | "light"; id: string } | null>(null);
  const [activeTokenLayer, setActiveTokenLayer] = useState<TokenLayer>("player");
  const [battleMapZoom, setBattleMapZoom] = useState(1);
  const { selectedTokenId, selectedTokenIds, selectedBoardAssetId } = selection;
  const sceneId = selectedScene?.id;
  const selectedSceneTokens = useMemo(() => sceneId ? tokens.filter((token) => token.sceneId === sceneId) : [], [tokens, sceneId]);
  const candidates = sceneId ? selectedSceneTokens : tokens;
  const selectedToken = candidates.find((token) => token.id === selectedTokenId);
  const selectedTokens = useMemo(() => {
    const ids = new Set(selectedTokenIds);
    return candidates.filter((token) => ids.has(token.id));
  }, [candidates, selectedTokenIds]);
  const selectedBoardAsset = assets.find((asset) => asset.id === selectedBoardAssetId && asset.campaignId === campaignId);

  // Reconcile only when layer membership changes. A coordinate update must not reset selection.
  const layerTokenKey = useMemo(() => selectedSceneTokens
    .filter((token) => tokenLayer(token) === activeTokenLayer)
    .map((token) => token.id).join("|"), [selectedSceneTokens, activeTokenLayer]);
  // Run before the launch transition selects a token on the incoming board.
  // A deferred cleanup from the previous scene would clear that new selection.
  useLayoutEffect(() => {
    const ids = new Set(layerTokenKey ? layerTokenKey.split("|") : []);
    setSelection((current) => visibleSelection(current, ids));
  }, [activeTokenLayer, sceneId, layerTokenKey]);

  useEffect(() => {
    if (!selectedBoardAssetId) return;
    const exists = selectedBoardAsset && selectedBoardAsset.lifecycle?.status !== "deleted";
    const isBackground = selectedScene?.backgroundAssetId === selectedBoardAssetId;
    if (exists && (!isBackground || activeTokenLayer === "map")) return;
    setSelection((current) => current.selectedBoardAssetId === selectedBoardAssetId ? { ...current, selectedBoardAssetId: "" } : current);
  }, [activeTokenLayer, selectedBoardAsset, selectedBoardAssetId, selectedScene?.backgroundAssetId]);

  function reconcileBoardSelection(next: Token[], owned?: Token, initial?: Token) {
    const ids = new Set(next.map((token) => token.id));
    setSelection((current) => visibleSelection(current, ids, owned, initial));
  }

  function restoreSeededSelection() {
    setSelection((current) => withSelection(current, [seededTokenId], seededTokenId, current.selectedActorId, current.selectedBoardAssetId));
  }

  // Starting a fight selects whoever is up, from a function made before there was a fight.
  const mapStays = useRef(keepMap);
  useLayoutEffect(() => { mapStays.current = keepMap; });

  function selectTokens(ids: string[], mode: SelectionMode, actorId?: string) {
    if (!mapStays.current && ids.some(Boolean)) setInspectorOpen(true);
    setSelection((current) => canvasSelection(current, tokens, ids, mode, actorId));
  }

  function selectSingleToken(tokenId: string, actorId?: string) {
    selectTokens([tokenId], "replace", actorId);
  }

  function selectActor(actorId: string) {
    const token = selectedSceneTokens.find((item) => item.actorId === actorId);
    selectSingleToken(token?.id ?? "", actorId);
    selectInspectorTab("actors");
  }

  function selectCanvasToken(tokenId: string, options: TokenSelectionOptions = {}) {
    selectTokens([tokenId], options.additive ? "toggle" : options.preserveExisting ? "extend" : "replace");
  }

  function selectCanvasTokens(tokenIds: string[], options: TokenSelectionOptions = {}) {
    selectTokens(tokenIds, options.additive ? "extend" : "replace");
  }

  function clearTokenSelection() {
    setSelection((current) => withSelection(current, [], "", current.selectedActorId));
    setSelectedOverlay(null);
  }

  function selectBoardBackgroundAsset(assetId: string) {
    setSelection((current) => withSelection(current, [], "", current.selectedActorId, assetId));
    setCanvasAssetId(assetId);
    const asset = assets.find((item) => item.id === assetId);
    setQuietStatus(`${asset?.name ?? "Map"} selected`);
  }

  function zoomBattleMap(delta: number) {
    setBattleMapZoom((current) => clampBattleMapZoom(current + delta));
  }

  function resetBattleMapZoom() {
    setBattleMapZoom(1);
  }

  return {
    ...selection, selectedToken, selectedTokens, selectedSceneTokens, selectedBoardAsset,
    selectedOverlay, setSelectedOverlay, activeTokenLayer, setActiveTokenLayer, battleMapZoom, zoomBattleMap, resetBattleMapZoom,
    selectSingleToken, selectActor, selectCanvasToken, selectCanvasTokens, clearTokenSelection, selectBoardBackgroundAsset,
    reconcileBoardSelection, restoreSeededSelection
  };
}
