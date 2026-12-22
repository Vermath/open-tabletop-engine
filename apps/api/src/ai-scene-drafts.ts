import {
  createTimestamped, type EngineState, type Scene, sceneGridOrigin, sceneGridSize, snapTokenCenterToGrid, type Token,
  type VisionPoint,
} from "@open-tabletop/core";

const AGENT_SCENE_SIZE_TARGETS = "Supported scene size targets: standard 24 x 16 cells (1200 x 800 at gridSize 50), large 48 x 32 cells (2400 x 1600), huge 72 x 48 cells (3600 x 2400), and square 60 x 60 cells (3000 x 3000).";

export const AGENT_SCENE_SIZE_GUIDANCE = ["Choose battlemap size intentionally instead of defaulting to one size.", AGENT_SCENE_SIZE_TARGETS, "Use standard for compact rooms and small skirmishes, large for outdoor clearings, multi-zone fights, or around 8-16 creatures, huge for sprawling set pieces or very high token counts, and square for arenas, caves, towers, or symmetric layouts.", "When using draft_scene, provide width, height, and gridSize so the scene matches the chosen cell count; choose generated map art with a matching aspect ratio, usually 3:2 for rectangular presets and square for the 60 x 60 preset."].join(" ");

export const DRAFT_SCENE_WIDTH_DESCRIPTION = `Scene width in tabletop pixels. ${AGENT_SCENE_SIZE_TARGETS} Set width to columns * gridSize.`;

export const DRAFT_SCENE_HEIGHT_DESCRIPTION = `Scene height in tabletop pixels. ${AGENT_SCENE_SIZE_TARGETS} Set height to rows * gridSize.`;

export const DRAFT_SCENE_GRID_SIZE_DESCRIPTION = `Grid size in tabletop pixels. Use 50 unless the user or existing scene context calls for a different scale; combine it with the supported cell targets to compute width and height.`;

export const GENERATED_MAP_SIZE_DESCRIPTION = "Requested output size for generated map art. Match the chosen scene aspect where possible: use 1536x1024 for 24 x 16, 48 x 32, or 72 x 48 scenes, and 1024x1024 or 2048x2048 for 60 x 60 scenes.";

function aiEncounterSceneName(encounterName: string): string {
  const name = encounterName.trim() || "AI Draft Encounter";
  return name.toLowerCase().endsWith("scene") ? name : `${name} Scene`;
}

export function createAiEncounterScene(input: { state: EngineState; campaignId: string; encounterId: string; encounterName: string; summary: string; name?: string; width?: number; height?: number; gridSize?: number }): Scene {
  return createTimestamped("scn", { campaignId: input.campaignId, name: input.name?.trim() || aiEncounterSceneName(input.encounterName), width: input.width ?? 1200, height: input.height ?? 800, gridType: "square" as const, gridSize: input.gridSize ?? 50, folder: "ai/encounters", active: false, sortOrder: input.state.scenes.filter((item) => item.campaignId === input.campaignId).length + 1, fog: [], fogHistory: [], walls: [], lights: [], annotations: [], metadata: { source: "ai_encounter_design", encounterId: input.encounterId, encounterName: input.encounterName, prompt: input.summary.slice(0, 500) } }) satisfies Scene;
}

export const AI_EDIT_SCENE_FOLDER = "ai/edits";

export function findAiEditSceneForTarget(state: EngineState, campaignId: string, targetSceneId: string): Scene | undefined {
  return state.scenes.filter((scene) => scene.campaignId === campaignId && scene.folder === AI_EDIT_SCENE_FOLDER && scene.metadata.targetSceneId === targetSceneId).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.createdAt.localeCompare(left.createdAt))[0];
}

function gridSizeForScene(scene: Pick<Scene, "gridSize">): number {
  return sceneGridSize(scene);
}

export function agentTokenDimensionFromRecord(input: Record<string, unknown>, key: "width" | "height", scene: Pick<Scene, "width" | "height" | "gridSize">): number {
  const gridSize = gridSizeForScene(scene);
  const max = key === "width" ? scene.width : scene.height;
  const value = input[key];
  if (typeof value !== "number" || !Number.isFinite(value)) return Math.min(max, gridSize);
  if (value > 0 && value <= 8) return Math.min(max, Math.max(gridSize, value * gridSize));
  if (value > 0 && value < gridSize / 2) return Math.min(max, gridSize);
  return Math.min(max, Math.max(1, Math.round(value)));
}

export function tokenCoordinatesFromGridCenter(scene: Pick<Scene, "width" | "height" | "gridSize" | "gridType" | "gridOrigin">, width: number, height: number, centerX: number, centerY: number): Pick<Token, "x" | "y"> {
  const center = snapTokenCenterToGrid(scene, { x: centerX, y: centerY }, { width, height });
  return { x: center.x - width / 2, y: center.y - height / 2 };
}

export function rosterFallbackTokenCenter(scene: Pick<Scene, "width" | "height" | "gridSize" | "gridType" | "gridOrigin">, index: number, adversary: boolean): VisionPoint {
  const gridSize = gridSizeForScene(scene);
  const columnCount = Math.max(1, Math.floor(scene.width / gridSize));
  const rowCount = Math.max(1, Math.floor(scene.height / gridSize));
  const column = Math.min(columnCount - 1, Math.max(0, index + 1));
  const row = Math.min(rowCount - 1, adversary ? 3 : 1);
  const origin = sceneGridOrigin(scene);
  return { x: origin.x + column * gridSize + gridSize / 2, y: origin.y + row * gridSize + gridSize / 2 };
}
