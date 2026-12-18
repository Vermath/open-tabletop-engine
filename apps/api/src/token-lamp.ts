import {
  computeLampPolygons, isPointVisibleInSceneVision, isTokenLamp,
  type Scene, type SceneForegroundTile, type Token, type TokenLamp, type TokenLampControl, type VisionPolygon,
} from "@open-tabletop/core";
import { canCampaign } from "./campaign-record-access.js";
import { isRecord } from "./route-input.js";
import { foregroundContains } from "./scene-foreground.js";
import type { StateStore } from "./store.js";

export interface LampPatch {
  lamp?: TokenLamp | null;
  lampControl?: TokenLampControl;
}

type LampCommand = { expectedUpdatedAt?: unknown } & (Required<Pick<LampPatch, "lamp">> | Required<Pick<LampPatch, "lampControl">>);

export function isLampPatch(body: unknown): body is LampCommand {
  return isRecord(body) && (body.lamp !== undefined || body.lampControl !== undefined);
}

export function canEditLamp(store: StateStore, userId: string, campaignId: string) {
  return canCampaign(store, userId, campaignId, "scene.update") && canCampaign(store, userId, campaignId, "token.update");
}

export function canUseLamp(store: StateStore, userId: string, campaignId: string, token: Token, patch: LampPatch, owns: boolean) {
  if (canEditLamp(store, userId, campaignId)) return true;
  return owns && patch.lamp === undefined && patch.lampControl !== undefined && token.lamp?.ownerControl === true &&
    !token.locked && !token.hidden && (token.layer ?? "player") === "player" &&
    canCampaign(store, userId, campaignId, "token.move") && canCampaign(store, userId, campaignId, "token.read");
}

/** An owner never submits a replacement lamp. Apply a small allowlist to
 * the current record, rejecting mixed actions before changing the token. */
export function lampPatch(token: Token, body: LampPatch): { lamp?: TokenLamp } | { error: string } {
  const keys = Object.keys(body).filter((key) => key !== "expectedUpdatedAt");
  if (keys.length !== 1) return { error: "Change the carried light separately from other token edits." };
  if (body.lamp === null) return { lamp: undefined };
  if (body.lamp !== undefined) {
    return isTokenLamp(body.lamp) ? { lamp: { ...body.lamp } } : { error: "Check the light's reach, beam, color and settings." };
  }
  const control = body.lampControl;
  if (!isTokenLamp(token.lamp) || !isRecord(control) || !Object.keys(control).length ||
      Object.keys(control).some((key) => key !== "lit" && key !== "facing") ||
      (control.facing !== undefined && token.lamp.angle === 360)) return { error: "Use the light switch or aim an existing beam." };
  const lamp = { ...token.lamp, ...control };
  return isTokenLamp(lamp) ? { lamp } : { error: "Choose a switch position and valid direction." };
}

/** Compute wall shadows once per light and request, before projection to individual seats. */
export function lampFrames(scene: Scene, tokens: readonly Token[]) {
  const frames: VisionPolygon[][] = [];
  for (const token of tokens) {
    if (token.sceneId !== scene.id || !token.lamp?.lit) continue;
    const frame = computeLampPolygons(scene, token);
    if (frame.length) frames.push(frame);
  }
  return frames;
}

interface Viewer {
  visibilityMode: Scene["visibilityMode"];
  fogActive: boolean;
  polygons: VisionPolygon[];
  covered: readonly SceneForegroundTile[];
}

/** The source itself must be visible by this seat's live rules with the
 * lamp switched on. Do not send geometry, identifiers or even a gap in the
 * numbering for a light carried behind a closed door, roof, or fog curtain. */
export function visibleLamps(frames: readonly VisionPolygon[][], viewer?: Viewer): VisionPolygon[] {
  const result: VisionPolygon[] = [];
  let number = 0;
  for (const frame of frames) {
    const origin = frame[0]?.lamp;
    if (!origin) continue;
    if (viewer && (viewer.covered.some((tile) => foregroundContains(tile, origin)) ||
        !isPointVisibleInSceneVision(origin, {
          visibilityMode: viewer.visibilityMode, fogActive: viewer.fogActive, polygons: [...viewer.polygons, ...frame],
        }))) continue;
    const sourceId = "carried-" + ++number;
    for (const polygon of frame) {
      result.push({ ...polygon, id: sourceId + "-" + polygon.lightLevel, sourceId });
    }
  }
  return result;
}
