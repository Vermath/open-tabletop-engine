import {
  layoutUniversalVtt, parseUniversalVtt, UNIVERSAL_VTT_LIMITS, UniversalVttError,
  type UniversalVttImportOptions, type UniversalVttLayout, type UniversalVttPlan
} from "@open-tabletop/core";
import { applyAuthoritativeScene } from "./active-scene-state.js";
import type { Snapshot, UniversalVttImportResult } from "./api.js";

export interface UniversalVttReview {
  sourceFileName: string;
  document: string;
  plan: UniversalVttPlan;
  previewUrl: string;
}

export interface UniversalVttImageDimensions {
  width: number;
  height: number;
}

type ImageDecoder = (source: string, signal: AbortSignal) => Promise<UniversalVttImageDimensions>;

export function universalVttSceneName(fileName: string): string {
  return fileName.replace(/\.(?:uvtt|dd2vtt|df2vtt)$/i, "").trim().slice(0, 160) || "Imported map";
}

export function previewUniversalVttLayout(plan: UniversalVttPlan, options: UniversalVttImportOptions): { layout: UniversalVttLayout; error?: never } | { layout?: never; error: string } {
  if (options.gridSize !== undefined && (!Number.isInteger(options.gridSize) || options.gridSize < 1 || options.gridSize > UNIVERSAL_VTT_LIMITS.gridSize)) {
    return { error: "Choose a whole number from 1 to 4,096 pixels per cell." };
  }
  try {
    return { layout: layoutUniversalVtt(plan, options) };
  } catch (error) {
    if (!(error instanceof UniversalVttError)) throw error;
    const message = error.message.slice(error.path.length + 2);
    return { error: message.charAt(0).toUpperCase() + message.slice(1) };
  }
}

/** A lost response may arrive after the campaign change event. Only a definitive
 * rejection allows us to edit the request and issue a fresh idempotency key.
 */
export function universalVttRecovery(campaignId: string, status?: number, body?: unknown) {
  if (!status || status < 400 || status >= 500 || [408, 425, 429].includes(status)) return { action: "retry" } as const;
  if (status === 409 && body && typeof body === "object") {
    const problem = body as Record<string, unknown>;
    if (problem.error === "import_already_applied") return { action: "applied" } as const;
    if (problem.code === "stale_write" && problem.resourceType === "campaign" && problem.resourceId === campaignId &&
      typeof problem.currentUpdatedAt === "string" && Number.isFinite(Date.parse(problem.currentUpdatedAt))) {
      const current = problem.current as { name?: unknown } | undefined;
      return { action: "review", updatedAt: problem.currentUpdatedAt, name: typeof current?.name === "string" ? current.name : undefined } as const;
    }
  }
  return { action: "edit" } as const;
}

export function decodeUniversalVttImage(source: string, signal: AbortSignal): Promise<UniversalVttImageDimensions> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const image = new Image();
    const cleanup = () => {
      image.onload = null;
      image.onerror = null;
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      cleanup();
      image.src = "";
      reject(signal.reason ?? new DOMException("Map review cancelled", "AbortError"));
    };
    image.onload = () => {
      cleanup();
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => {
      cleanup();
      reject(new Error("The embedded map image could not be opened. Export the map again with a PNG or WebP image."));
    };
    signal.addEventListener("abort", abort, { once: true });
    image.src = source;
  });
}

export async function reviewUniversalVttFile(
  file: Pick<File, "name" | "size" | "text">,
  signal: AbortSignal,
  decodeImage: ImageDecoder = decodeUniversalVttImage
): Promise<UniversalVttReview> {
  signal.throwIfAborted();
  if (!/\.(?:uvtt|dd2vtt|df2vtt)$/i.test(file.name)) {
    throw new Error("Choose a .uvtt, .dd2vtt, or .df2vtt file exported by your map editor.");
  }
  if (file.name.length > 255 || /[\u0000-\u001f\u007f]/.test(file.name)) throw new Error("Choose a file name with up to 255 printable characters.");
  if (file.size > UNIVERSAL_VTT_LIMITS.documentBytes) throw new Error("Universal VTT files must be 8 MiB or smaller.");
  if (file.size === 0) throw new Error("This file is empty. Choose an exported Universal VTT map.");
  const document = await file.text();
  signal.throwIfAborted();
  if (new TextEncoder().encode(document).byteLength > UNIVERSAL_VTT_LIMITS.documentBytes) {
    throw new Error("Universal VTT files must be 8 MiB or smaller.");
  }
  const plan = parseUniversalVtt(document);
  const previewUrl = `data:${plan.image.contentType};base64,${plan.image.dataBase64}`;
  const decoded = await decodeImage(previewUrl, signal);
  signal.throwIfAborted();
  if (decoded.width !== plan.width || decoded.height !== plan.height) {
    throw new Error("The embedded map image dimensions do not match the map resolution. Export the map again before importing.");
  }
  return { sourceFileName: file.name, document, plan, previewUrl };
}

export type MapImportResult = Pick<UniversalVttImportResult, "scene" | "asset" | "campaignUpdatedAt">
  & Partial<Pick<UniversalVttImportResult, "deduplicated" | "warnings">>;

/**
 * Folds a completed import into the loaded snapshot without overwriting any
 * campaign, scene or asset revision that is already newer than the result.
 */
export function mergeMapImportResult(current: Pick<Snapshot, "campaigns" | "scenes" | "assets">, result: MapImportResult): Pick<Snapshot, "campaigns" | "scenes" | "assets"> {
  return {
    campaigns: current.campaigns.map((campaign) => campaign.id === result.scene.campaignId && campaign.updatedAt < result.campaignUpdatedAt
      ? { ...campaign, updatedAt: result.campaignUpdatedAt } : campaign),
    scenes: current.scenes.some((scene) => scene.id === result.scene.id && scene.updatedAt > result.scene.updatedAt)
      ? current.scenes : applyAuthoritativeScene(current.scenes, result.scene),
    assets: current.assets.some((asset) => asset.id === result.asset.id)
      ? current.assets.map((asset) => asset.id === result.asset.id && asset.updatedAt <= result.asset.updatedAt ? result.asset : asset)
      : [...current.assets, result.asset]
  };
}
