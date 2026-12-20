import {
  isTokenLamp,
  type Token, type TokenLamp, type TokenLampControl,
} from "@open-tabletop/core";
import { canCampaign } from "./campaign-record-access.js";
import { isRecord } from "./route-input.js";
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

export { lampFrames, visibleLamps } from "@open-tabletop/core";
