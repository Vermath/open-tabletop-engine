import { sceneActivationHistoryLimit, type Scene, type SceneActivationHistoryEntry } from "@open-tabletop/core";
import type { Snapshot } from "./api.js";
import { activeSceneAnnotations } from "./annotation-expiry.js";
import { sceneGridSummary } from "./scene-grid-fields.js";
import { formatDateTime, formatNumber } from "./sheet-format.js";

interface SceneComparisonProps {
  selectedScene: Scene;
  activeScene?: Scene;
  accessibleScenes: readonly Scene[];
  snapshot: Pick<Snapshot, "tokens" | "assets">;
  annotationExpiryNow: number;
}

function SceneActivationHistory({ selectedScene, accessibleScenes }: Pick<SceneComparisonProps, "selectedScene" | "accessibleScenes">) {
  // The host appends in write order. For equal timestamps the last write wins.
  const history = [...(selectedScene.activationHistory ?? [])].reverse()
    .sort((a, b) => Date.parse(b.activatedAt) - Date.parse(a.activatedAt))
    .slice(0, sceneActivationHistoryLimit);
  const [latest, ...earlier] = history;

  function eventRow({ source, activatedAt, previousActiveSceneId }: SceneActivationHistoryEntry) {
    const previous = previousActiveSceneId && accessibleScenes.find(
      (scene) => scene.id === previousActiveSceneId && scene.campaignId === selectedScene.campaignId
    )?.name.trim();
    return (
      <p>
        <strong>{source === "create" ? "Created and activated" : "Activated"}</strong> · <time dateTime={activatedAt}>{formatDateTime(activatedAt)}</time>
        {previousActiveSceneId && <><br /><span>{previous ? `Previous scene · ${previous}` : "Previous scene unavailable"}</span></>}
      </p>
    );
  }

  return (
    <section className="operator-item" aria-label="Scene activation history">
      <div className="operator-row">
        <span>Activation history</span>
        <strong>{history.length === sceneActivationHistoryLimit && "Latest "}{formatNumber(history.length)} activation{history.length === 1 ? "" : "s"}</strong>
      </div>
      {latest ? eventRow(latest) : <p>No recorded activations yet.</p>}
      {earlier.length > 0 && (
        <details key={selectedScene.id}>
          <summary className="tool-call-row">Earlier activations</summary>
          <ol className="operator-list">
            {earlier.map((entry) => <li key={entry.id}>{eventRow(entry)}</li>)}
          </ol>
        </details>
      )}
    </section>
  );
}

/** Only compare rosters and activation history while the scene manager is open. */
export function SceneComparisonPanel({ selectedScene, activeScene, accessibleScenes, snapshot, annotationExpiryNow }: SceneComparisonProps) {
  const selectedMapAsset = snapshot.assets.find((asset) => asset.id === selectedScene.backgroundAssetId);
  const selectedSceneTokens = snapshot.tokens.filter((token) => token.sceneId === selectedScene.id);
  const selectedCurrentAnnotations = activeSceneAnnotations(selectedScene.annotations, annotationExpiryNow);
  const activeMapAsset = snapshot.assets.find((asset) => asset.id === activeScene?.backgroundAssetId);
  const liveCurrentAnnotations = activeSceneAnnotations(activeScene?.annotations, annotationExpiryNow);
  const activeSceneTokens = activeScene ? snapshot.tokens.filter((token) => token.sceneId === activeScene.id) : [];
  const selectedSceneTokenNames = selectedSceneTokens.map((token) => token.name).sort((left, right) => left.localeCompare(right));
  const activeSceneTokenNames = activeSceneTokens.map((token) => token.name).sort((left, right) => left.localeCompare(right));
  const activeSceneTokenNameSet = new Set(activeSceneTokenNames);
  const selectedSceneTokenNameSet = new Set(selectedSceneTokenNames);
  const selectedOnlyTokenNames = selectedSceneTokenNames.filter((name) => !activeSceneTokenNameSet.has(name)).slice(0, 4);
  const activeOnlyTokenNames = activeSceneTokenNames.filter((name) => !selectedSceneTokenNameSet.has(name)).slice(0, 4);
  const sceneStateComparison =
    activeScene
      ? [
          { label: "Dimensions", selected: sceneGridSummary(selectedScene), active: sceneGridSummary(activeScene) },
          { label: "Tokens", selected: formatNumber(selectedSceneTokens.length), active: formatNumber(activeSceneTokens.length) },
          { label: "Fog", selected: formatNumber(selectedScene.fog.length), active: formatNumber(activeScene.fog.length) },
          { label: "Walls", selected: formatNumber(selectedScene.walls.length), active: formatNumber(activeScene.walls.length) },
          { label: "Lights", selected: formatNumber(selectedScene.lights.length), active: formatNumber(activeScene.lights.length) },
          { label: "Annotations", selected: formatNumber(selectedCurrentAnnotations.length), active: formatNumber(liveCurrentAnnotations.length) },
          { label: "Background", selected: selectedScene.backgroundAssetId ? "set" : "none", active: activeScene.backgroundAssetId ? "set" : "none" }
        ]
      : [];
  const sceneDiffDetails =
    activeScene
      ? [
          {
            label: "Dimensions and grid",
            detail:
              selectedScene.width === activeScene.width && selectedScene.height === activeScene.height && selectedScene.gridType === activeScene.gridType && selectedScene.gridSize === activeScene.gridSize
                ? "Matching dimensions and grid"
                : `${sceneGridSummary(selectedScene)}; active ${sceneGridSummary(activeScene)}`
          },
          {
            label: "Token roster",
            detail:
              selectedOnlyTokenNames.length === 0 && activeOnlyTokenNames.length === 0
                ? "No token roster drift"
                : `Selected-only ${selectedOnlyTokenNames.join(", ") || "none"}; active-only ${activeOnlyTokenNames.join(", ") || "none"}`
          },
          {
            label: "Scene tools",
            detail:
              selectedScene.fog.length === activeScene.fog.length &&
              selectedScene.walls.length === activeScene.walls.length &&
              selectedScene.lights.length === activeScene.lights.length &&
              selectedCurrentAnnotations.length === liveCurrentAnnotations.length
                ? "Fog, walls, lights, and annotations match by count"
                : `Fog ${selectedScene.fog.length}/${activeScene.fog.length}; walls ${selectedScene.walls.length}/${activeScene.walls.length}; lights ${selectedScene.lights.length}/${activeScene.lights.length}; annotations ${selectedCurrentAnnotations.length}/${liveCurrentAnnotations.length}`
          },
          {
            label: "Background asset",
            detail:
              selectedScene.backgroundAssetId === activeScene.backgroundAssetId
                ? `Matching background ${selectedMapAsset?.name ?? "none"}`
                : `${selectedMapAsset?.name ?? "none"}; active ${activeMapAsset?.name ?? "none"}`
          }
        ]
      : [];

  return (
    <>
      <SceneActivationHistory selectedScene={selectedScene} accessibleScenes={accessibleScenes} />
      <section className="asset-pressure-list" aria-label="Scene state comparison">
        <div className="operator-row tool-call-row">
          <span>Selected scene</span>
          <strong>{selectedScene.name}</strong>
        </div>
        <div className="operator-row tool-call-row">
          <span>Active scene</span>
          <strong>{activeScene?.name ?? "None"}</strong>
        </div>
        {sceneStateComparison.map((row) => (
          <div className="operator-row tool-call-row" key={row.label}>
            <span>{row.label}</span>
            <strong>{row.selected} / active {row.active}</strong>
          </div>
        ))}
        <div className="operator-row tool-call-row">
          <span>Scene diff details</span>
          <strong>{selectedScene.id === activeScene?.id ? "Live scene baseline" : "Prep drift review"}</strong>
        </div>
        {sceneDiffDetails.map((row) => (
          <div className="operator-row tool-call-row" key={row.label}>
            <span>{row.label}</span>
            <strong>{row.detail}</strong>
          </div>
        ))}
        {selectedScene.id === activeScene?.id && <p className="account-summary">Selected scene is the active player scene.</p>}
      </section>
    </>
  );
}
