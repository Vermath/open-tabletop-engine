import { pairedLink, type Scene, type SceneForegroundTile, type SceneLevelArea, type SceneLevelLink } from "@open-tabletop/core";
import type { ForegroundFrame } from "./scene-foreground-geometry.js";

const coordinates = ["x", "y", "width", "height"] as const;
type StoredFrame = Record<keyof ForegroundFrame, number | null>;
type Stored<T> = Omit<T, keyof ForegroundFrame> & StoredFrame;

/** A blank numeric input uses NaN in the editor. JSON turns that into null.
 * Return it to NaN on recovery so a blank coordinate never becomes zero. */
export function storedArea<T extends SceneLevelArea>(area: T): Stored<T> {
  const input = (number: number) => Number.isFinite(number) ? number : null;
  return { ...area, x: input(area.x), y: input(area.y), width: input(area.width), height: input(area.height) };
}

export function editableArea<T extends StoredFrame>(area: T): T & ForegroundFrame {
  return { ...area, x: area.x ?? NaN, y: area.y ?? NaN, width: area.width ?? NaN, height: area.height ?? NaN };
}

interface AreaEdit {
  revision: string;
  existing: boolean;
}

export interface ForegroundDraft extends AreaEdit {
  tile: Stored<SceneForegroundTile>;
  placed: boolean;
}

export interface PassageDraft extends AreaEdit {
  id: string;
  destinationId: string;
  destinationCreatedAt: string;
  destinationRevision: string;
  kind: SceneLevelLink["kind"];
  publicLink: boolean;
  entry: Stored<SceneLevelArea>;
  exit: Stored<SceneLevelArea>;
}

function fields(value: unknown, names: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).every((key) => names.includes(key));
}

const identifier = (value: unknown) => typeof value === "string" && /^[\w.:-]{1,200}$/.test(value);
const revision = (value: unknown) => typeof value === "string" && value.length > 0 && value.length <= 80;

function area(value: unknown, extra: string[] = []): value is Record<string, unknown> {
  return fields(value, [...coordinates, "label", ...extra]) && typeof value.label === "string" && value.label.length <= 60 &&
    coordinates.every((key) => value[key] === null || Number.isFinite(value[key]));
}

export function isForegroundDraft(value: unknown): value is ForegroundDraft {
  if (!fields(value, ["revision", "existing", "tile", "placed"]) || !revision(value.revision) ||
      typeof value.existing !== "boolean" || typeof value.placed !== "boolean") return false;
  const tile = value.tile;
  if (!area(tile, ["id", "kind", "audience", "shape", "tint", "imageAssetId", "lifted", "showLabel", "entryText"]) ||
      !identifier(tile.id) || (tile.audience !== "players" && tile.audience !== "gm") ||
      (tile.shape !== undefined && tile.shape !== "rectangle" && tile.shape !== "ellipse") ||
      (tile.entryText !== undefined && (typeof tile.entryText !== "string" || tile.entryText.length > 600)) ||
      (tile.lifted !== undefined && typeof tile.lifted !== "boolean") ||
      (tile.showLabel !== undefined && typeof tile.showLabel !== "boolean")) return false;
  if (tile.kind === "image") return tile.tint === undefined && (tile.imageAssetId === undefined || identifier(tile.imageAssetId));
  if (tile.imageAssetId !== undefined) return false;
  if (tile.kind === "cue") return tile.tint === undefined && !tile.lifted && !tile.showLabel;
  return (tile.kind === "roof" || tile.kind === "canopy") &&
    (tile.tint === undefined || (typeof tile.tint === "string" && /^#[a-f0-9]{6}$/i.test(tile.tint)));
}

export function isPassageDraft(value: unknown): value is PassageDraft {
  return fields(value, ["revision", "existing", "id", "destinationId", "destinationCreatedAt", "destinationRevision",
    "kind", "publicLink", "entry", "exit"]) && revision(value.revision) && typeof value.existing === "boolean" &&
    identifier(value.id) && identifier(value.destinationId) && revision(value.destinationRevision) &&
    revision(value.destinationCreatedAt) && (value.kind === "stairs" || value.kind === "portal") &&
    typeof value.publicLink === "boolean" && area(value.entry) && area(value.exit);
}

export function canResumeForeground(scene: Scene, draft: ForegroundDraft): boolean {
  return scene.updatedAt === draft.revision &&
    draft.existing === Boolean(scene.foregroundTiles?.some((item) => item.id === draft.tile.id));
}

export function canResumePassage(scene: Scene, destinations: Scene[], draft: PassageDraft): boolean {
  const other = destinations.find((floor) => floor.id === draft.destinationId);
  if (!other || other.id === scene.id || other.campaignId !== scene.campaignId || scene.updatedAt !== draft.revision ||
      other.createdAt !== draft.destinationCreatedAt || other.updatedAt !== draft.destinationRevision) return false;
  const link = scene.levels?.links.find((item) => item.id === draft.id);
  return draft.existing ? !!link && !!pairedLink(scene, link, other)
    : !link && !other.levels?.links.some((item) => item.id === draft.id);
}

export function AreaRecovery({ kind, resume, discard }: {
  kind: "area" | "passage"; resume?: () => void; discard(): void;
}) {
  return <>
    {resume ? <p>You have an unfinished {kind} on this device.</p> :
      <p role="alert">{kind === "area" ? "The map changed." : "A floor changed or is unavailable."} This draft can no longer be applied.</p>}
    <div className={kind === "area" ? "foreground-actions" : "level-actions"}>
      <button type="button" className="ghost-button" onClick={discard}>Discard draft</button>
      {resume && <button type="button" className="primary-button" onClick={resume}>Resume {kind}</button>}
    </div>
  </>;
}
