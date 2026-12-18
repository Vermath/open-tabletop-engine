import {
  createId, createTimestamped, layoutUniversalVtt, parseUniversalVtt,
  type JournalEntry, type Scene, type SceneMapPin, type UniversalVttImportInput, type UniversalVttImportResult,
} from "@open-tabletop/core";
import { blankCanvasDemoCampaignId, blankCanvasDemoUserId, createBlankCanvasDemoAsset } from "../blank-canvas-demo.js";

export function localDungeon(input: UniversalVttImportInput, blob: Blob): { result: UniversalVttImportResult; journal?: JournalEntry } {
  const plan = parseUniversalVtt(input.document);
  const layout = layoutUniversalVtt(plan, input.options);
  const { width, height, settings } = layout;
  const campaignId = blankCanvasDemoCampaignId;
  const key = input.gmRoomKey;
  const journal: JournalEntry | undefined = key && createTimestamped("jnl_demo", {
    campaignId, title: input.name + " · Room key", visibility: "gm_only" as const,
    body: [key.introduction, ...key.rooms.map(({ label, note }) => label + "\n" + note)].join("\n\n"),
    visibleToUserIds: [], visibleToActorIds: [], tags: ["room-key"], kind: "entry" as const, revision: 1,
    createdBy: blankCanvasDemoUserId, updatedBy: blankCanvasDemoUserId,
  });
  const mapPins: SceneMapPin[] | undefined = journal && key?.rooms.map(({ x, y, label }) => ({
    id: createId("pin_demo"), x, y, label, audience: "gm", targetType: "journal", targetId: journal.id,
  }));
  const scene: Scene = createTimestamped("scn_demo", {
    campaignId, name: input.name, active: false, sortOrder: 1, width, height,
    backgroundAssetId: createId("asset_demo"), gridSize: settings.gridSize, gridType: settings.gridType,
    visibilityMode: settings.visibilityMode, mapPins, fog: [], annotations: [],
    walls: layout.walls.map((wall) => ({ ...wall, id: createId("wall_demo") })),
    lights: layout.lights.map((light) => ({ ...light, id: createId("light_demo") })),
    metadata: { gridOverlayVisible: settings.showGrid, mapCalibrationComplete: true, universalVtt: { ...plan.provenance, settings } },
  });
  const asset = createBlankCanvasDemoAsset({
    id: scene.backgroundAssetId!, name: input.name + (blob.type === "image/webp" ? ".webp" : ".png"),
    url: URL.createObjectURL(blob), mimeType: blob.type, sizeBytes: blob.size,
  });
  asset.image = { width, height, animated: false };
  return { result: { scene, asset, campaignUpdatedAt: scene.updatedAt, warnings: [], deduplicated: false }, journal };
}
