import { browserUuid } from "./browser-uuid.js";
import { measureScenePath, movementOpponents, movementReactions, tokenCenter } from "@open-tabletop/core";
import type { Combat, Scene, ScenePathMeasurement, Token, VisionPoint } from "@open-tabletop/core";
import { useRef, useState, type FormEvent } from "react";
import { boundedTokenCoordinates } from "./board-token-geometry.js";
import { apiDelete, apiGet, apiPatch, apiPost } from "./api.js";
import { isStaleWriteError } from "./shared-mutation.js";
import { CoverRulings, type Ruling } from "./line-of-fire/cover.js";
import type { Reviewer } from "./line-of-fire/control.js";
export { coverLevelLabel, sceneCoverOverrideBetween } from "./line-of-fire/ruling.js";

interface TacticalMapAidsProps {
  reviewer?: Reviewer;
  selected?: string;
  scene: Scene;
  tokens: Token[];
  canManage: boolean;
  canMoveTokens: boolean;
  local?: boolean;
  onPaintTerrain?(): void;
  combat?: Combat;
  onSceneChange(scene: Scene): void;
  onTokenChange(token: Token): void;
  onStatus(message: string): void;
}

interface RetryableSceneOperation {
  label: string;
  run(): Promise<Scene>;
}

export function terrainRectanglePoints(x: number, y: number, width: number, height: number): VisionPoint[] | undefined {
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return undefined;
  return [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
}

/** Saved rulers can come from an older table or an integration. Their
 * artwork need not start at the piece or leave room for it at the edge. */
export function savedRulerReview(scene: Scene, points: VisionPoint[], token?: Token, combatTokens: readonly Token[] = []) {
  const measure = (path: VisionPoint[]) => measureScenePath(path, scene.difficultTerrain ?? [], scene.gridType === "gridless" ? {} : scene);
  const measurement = measure(points);
  const end = points.at(-1);
  if (!token || !end) return { measurement };
  const position = boundedTokenCoordinates(scene, token, end.x - token.width / 2, end.y - token.height / 2);
  const center = tokenCenter({ ...token, ...position });
  const route = [tokenCenter(token), center];
  const cost = measure(route).movementCostDistance;
  return { measurement, move: { position, center, cost, reactions: movementReactions(scene, token, route, combatTokens) } };
}

type SavedReview = ReturnType<typeof savedRulerReview> & { revision: string; approved: boolean };

export function TacticalMapAids({ scene, tokens, reviewer, selected, canManage, canMoveTokens, local, onPaintTerrain, combat, onSceneChange, onTokenChange, onStatus }: TacticalMapAidsProps) {
  const [terrainLabel, setTerrainLabel] = useState("Difficult terrain");
  const [terrainX, setTerrainX] = useState("0");
  const [terrainY, setTerrainY] = useState("0");
  const [terrainWidth, setTerrainWidth] = useState(String(scene.gridSize * 2));
  const [terrainHeight, setTerrainHeight] = useState(String(scene.gridSize * 2));
  const [terrainColor, setTerrainColor] = useState("#d97706");
  const [sourceTokenId, setSourceTokenId] = useState(selected ?? "");
  const [review, setReview] = useState<SavedReview>();
  const [operationStatus, setOperationStatus] = useState<{ kind: "pending" | "success" | "error"; message: string }>();
  const retryRef = useRef<RetryableSceneOperation | undefined>(undefined);
  const sceneTokens = tokens.filter((token) => token.sceneId === scene.id);
  const selectedSourceTokenId = sceneTokens.some((token) => token.id === sourceTokenId) ? sourceTokenId : sceneTokens[0]?.id ?? "";
  const latestRuler = [...(scene.annotations ?? [])].reverse().find((annotation) => annotation.kind === "ruler" && annotation.points.length >= 2);
  const sourceToken = sceneTokens.find((token) => token.id === selectedSourceTokenId);
  const movementLocked = sourceToken?.locked && !canManage;
  const opponents = latestRuler && sourceToken && combat?.active ? movementOpponents(scene, sourceToken, sceneTokens) : [];
  const busy = operationStatus?.kind === "pending";

  const revision = latestRuler && JSON.stringify([scene.id, scene.updatedAt, latestRuler.id, latestRuler.updatedAt,
    sourceToken?.id, sourceToken?.updatedAt, combat?.updatedAt, opponents.map((token) => [token.id, token.updatedAt])]);
  const current = review?.revision === revision ? review : undefined;
  const measurement = current?.measurement, move = current?.move, approved = current?.approved;
  const potentialOpportunityReactors = move?.reactions ?? [];

  async function runSceneOperation(operation: RetryableSceneOperation): Promise<void> {
    retryRef.current = operation;
    setOperationStatus({ kind: "pending", message: `${operation.label}…` });
    try {
      const updated = await operation.run();
      onSceneChange(updated);
      retryRef.current = undefined;
      setOperationStatus({ kind: "success", message: `${operation.label} complete` });
      onStatus(`${operation.label} complete`);
    } catch (error) {
      if (isStaleWriteError(error)) {
        const latestScene = await apiGet<Scene>(`/api/v1/scenes/${encodeURIComponent(scene.id)}`);
        onSceneChange(latestScene);
        retryRef.current = undefined;
        const message = `${operation.label} was not applied because the scene changed. Review the latest scene and submit again.`;
        setOperationStatus({ kind: "error", message });
        onStatus(message);
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      setOperationStatus({ kind: "error", message: `${operation.label} failed: ${message}` });
      onStatus(`${operation.label} failed: ${message}`);
    }
  }

  function createTerrain(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const points = terrainRectanglePoints(Number(terrainX), Number(terrainY), Number(terrainWidth), Number(terrainHeight));
    if (!points) {
      setOperationStatus({ kind: "error", message: "Create difficult terrain failed: width and height must be positive numbers" });
      return;
    }
    const expectedUpdatedAt = scene.updatedAt;
    const idempotencyKey = newIdempotencyKey();
    void runSceneOperation({
      label: `Create ${terrainLabel.trim() || "difficult terrain"}`,
      run: () => apiPost<Scene>(
        `/api/v1/scenes/${encodeURIComponent(scene.id)}/difficult-terrain`,
        { label: terrainLabel.trim() || "Difficult terrain", points, color: terrainColor, expectedUpdatedAt },
        { idempotencyKey }
      )
    });
  }

  function measureLatestRuler(): void {
    if (!latestRuler || !revision) return;
    setReview({ revision, ...savedRulerReview(scene, latestRuler.points, sourceToken, opponents), approved: false });
    setOperationStatus(undefined);
  }

  async function moveTokenAlongLatestRuler(): Promise<void> {
    if (!sourceToken || !move || !measurement || !canMoveTokens || movementLocked) return;
    if (potentialOpportunityReactors.length > 0 && !approved) {
      setOperationStatus({ kind: "error", message: "Review potential opportunity reactions before committing movement." });
      return;
    }
    const idempotencyKey = newIdempotencyKey();
    const expectedUpdatedAt = sourceToken.updatedAt;
    setOperationStatus({ kind: "pending", message: `Moving ${sourceToken.name}...` });
    try {
      const updated = await apiPatch<Token>(`/api/v1/tokens/${encodeURIComponent(sourceToken.id)}`, {
        ...move.position,
        expectedUpdatedAt
      }, { idempotencyKey });
      onTokenChange(updated);
      setReview(undefined);
      setOperationStatus({ kind: "success", message: `${updated.name} moved after terrain and reaction review.` });
      onStatus(`${updated.name} moved for a cost of ${formatDistance(move.cost, measurement.unit)}`);
    } catch (error) {
      const stale = isStaleWriteError(error);
      if (stale) onTokenChange(await apiGet<Token>(`/api/v1/tokens/${encodeURIComponent(sourceToken.id)}`));
      const message = stale ? "Token changed before movement was committed. Latest position loaded; measure and review again." : error instanceof Error ? error.message : String(error);
      setOperationStatus({ kind: "error", message });
      onStatus(message);
    }
  }

  function saveCover(draft: Ruling): void {
    const expectedUpdatedAt = scene.updatedAt;
    const idempotencyKey = newIdempotencyKey();
    void runSceneOperation({
      label: "Save cover ruling",
      run: () => apiPost<Scene>(`/api/v1/scenes/${encodeURIComponent(scene.id)}/cover-overrides`, {
        ...draft,
        expectedUpdatedAt
      }, { idempotencyKey })
    });
  }

  function deleteTerrain(regionId: string, label: string): void {
    const expectedUpdatedAt = scene.updatedAt;
    const idempotencyKey = newIdempotencyKey();
    const query = new URLSearchParams({ expectedUpdatedAt });
    void runSceneOperation({
      label: `Delete ${label}`,
      run: () => apiDelete<Scene>(
        `/api/v1/scenes/${encodeURIComponent(scene.id)}/difficult-terrain/${encodeURIComponent(regionId)}?${query.toString()}`,
        { idempotencyKey }
      )
    });
  }

  function deleteCover(overrideId: string): void {
    const expectedUpdatedAt = scene.updatedAt;
    const idempotencyKey = newIdempotencyKey();
    const query = new URLSearchParams({ expectedUpdatedAt });
    void runSceneOperation({
      label: "Delete cover ruling",
      run: () => apiDelete<Scene>(
        `/api/v1/scenes/${encodeURIComponent(scene.id)}/cover-overrides/${encodeURIComponent(overrideId)}?${query.toString()}`,
        { idempotencyKey }
      )
    });
  }

  return (
    <details className="tactical-map-aids">
      <summary>Terrain &amp; cover</summary>
      <div className="tactical-map-aids-body">
        {canManage && onPaintTerrain && <button className="primary-button small" type="button" disabled={busy} onClick={onPaintTerrain}>Paint terrain</button>}
        {((reviewer && canManage) || (!local && (canManage || !!scene.coverOverrides?.length))) && <CoverRulings
          scene={scene} tokens={sceneTokens} selected={selected} reviewer={canManage ? reviewer : undefined} busy={busy}
          save={canManage && !local ? saveCover : undefined} remove={canManage && !local ? deleteCover : undefined} />}

        <section aria-label="Path measurement assistance">
          <h3>Path assistance</h3>
          <p>Drag the ruler to measure, or tap each turn for a detour. These private measurements never move a token.</p>
          {latestRuler && !local && <>
          <p>This map also has a saved ruler. Review terrain and reactions, then commit the ruler endpoint as an explicit token move. Walls and collisions remain board rulings for ruler moves. Choose <strong>Plan move</strong> for routes around walls.</p>
          <label><span>Moving token</span><select aria-label="Token movement source" value={selectedSourceTokenId} disabled={busy} onChange={(event) => { setSourceTokenId(event.target.value); setReview(undefined); }}>{sceneTokens.map((token) => <option key={token.id} value={token.id}>{token.name}</option>)}</select></label>
          <button className="ghost-button small" type="button" disabled={!latestRuler || busy} onClick={measureLatestRuler}>
            Measure saved ruler
          </button>
          {review && !current && <p role="status">The map or a figure changed. Measure the saved ruler again.</p>}
          {measurement && (
            <dl className="tactical-measurement" aria-label="Terrain path measurement" aria-live="polite">
              <div><dt>Normal</dt><dd>{formatDistance(measurement.normalDistance, measurement.unit)}</dd></div>
              <div><dt>Difficult</dt><dd>{formatDistance(measurement.difficultTerrainDistance, measurement.unit)}</dd></div>
              <div><dt>Movement cost</dt><dd>{formatDistance(measurement.movementCostDistance, measurement.unit)}</dd></div>
            </dl>
          )}
          {current && move && sourceToken && (
            <div className="tactical-movement-review" role="region" aria-label="Reviewed token movement">
              <strong>Review {sourceToken.name}'s move</strong>
              <span>From this figure to {Math.round(move.center.x)}, {Math.round(move.center.y)} · movement cost {formatDistance(move.cost, current.measurement.unit)}</span>
              {potentialOpportunityReactors.length > 0 ? (
                <>
                  <p><strong>Potential opportunity reactions:</strong> {potentialOpportunityReactors.map((token) => token.name).join(", ")}. Resolve or decline these reactions at the table before movement commits.</p>
                  <label className="inline-check"><input type="checkbox" checked={approved} onChange={(event) => setReview({ ...current, approved: event.target.checked })} /><span>Opportunity reactions reviewed</span></label>
                </>
              ) : <p>This move does not leave a visible opponent’s reach at the starting position.</p>}
              {movementLocked && <p>Movement locked by the GM.</p>}
              <button className="primary-button small" type="button" disabled={!canMoveTokens || movementLocked || busy || (potentialOpportunityReactors.length > 0 && !approved)} onClick={() => void moveTokenAlongLatestRuler()}>Commit reviewed move</button>
            </div>
          )}
          </>}
        </section>

        {(!!scene.difficultTerrain?.length || (canManage && !local)) && <section aria-label="Difficult terrain authoring">
          <h3>Difficult terrain</h3>
          {canManage && !local && <details>
          <summary>Enter rectangle coordinates</summary>
          <form className="tactical-grid-form" onSubmit={createTerrain}>
            <label><span>Label</span><input value={terrainLabel} maxLength={80} disabled={!canManage || busy} onChange={(event) => setTerrainLabel(event.target.value)} /></label>
            <label><span>X</span><input type="number" min={0} value={terrainX} disabled={!canManage || busy} onChange={(event) => setTerrainX(event.target.value)} /></label>
            <label><span>Y</span><input type="number" min={0} value={terrainY} disabled={!canManage || busy} onChange={(event) => setTerrainY(event.target.value)} /></label>
            <label><span>Width</span><input type="number" min={1} value={terrainWidth} disabled={!canManage || busy} onChange={(event) => setTerrainWidth(event.target.value)} /></label>
            <label><span>Height</span><input type="number" min={1} value={terrainHeight} disabled={!canManage || busy} onChange={(event) => setTerrainHeight(event.target.value)} /></label>
            <label><span>Color</span><input type="color" value={terrainColor} disabled={!canManage || busy} onChange={(event) => setTerrainColor(event.target.value)} /></label>
            <button className="ghost-button small" type="submit" disabled={!canManage || busy}>Add rectangle</button>
          </form>
          </details>}
          <ul className="tactical-aid-list">
            {(scene.difficultTerrain ?? []).map((region) => (
              <li key={region.id}>
                <span className="tactical-color" style={{ backgroundColor: region.color ?? "#d97706" }} aria-hidden="true" />
                <span>{region.label}</span>
                {canManage && !local && <button className="ghost-button small" type="button" disabled={busy} onClick={() => deleteTerrain(region.id, region.label)}>Delete</button>}
              </li>
            ))}
          </ul>
        </section>}

        {operationStatus && (
          <div className={`tactical-operation ${operationStatus.kind}`} role={operationStatus.kind === "error" ? "alert" : "status"}>
            <span>{operationStatus.message}</span>
            {operationStatus.kind === "error" && retryRef.current && <button className="ghost-button small" type="button" onClick={() => retryRef.current && void runSceneOperation(retryRef.current)}>Retry</button>}
          </div>
        )}
      </div>
    </details>
  );
}

function formatDistance(distance: number, unit: ScenePathMeasurement["unit"]): string {
  return distance + (unit === "feet" ? " ft" : " px");
}

function newIdempotencyKey(): string {
  return browserUuid();
}
