import { randomInt } from "node:crypto";
import {
  createTimestamped, isTokenFaceAsset, isTokenFaceList, type CampaignArchive, type EngineState, type Token,
  type TokenFace, type TokenFaceCommand,
} from "@open-tabletop/core";
import { canCampaign } from "./campaign-record-access.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { isRecord } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";

export function canManageTokenFaces(store: StateStore, userId: string, campaignId: string) {
  const seat = store.state.members.find((row) => row.campaignId === campaignId && row.userId === userId);
  return Boolean(seat && ["owner", "gm", "assistant_gm"].includes(seat.role) &&
    (["scene.read", "scene.update", "token.read", "token.update", "token.reveal"] as const)
      .every((permission) => canCampaign(store, userId, campaignId, permission)));
}

export function canRestoreTokenFaces(store: StateStore, userId: string, archive: CampaignArchive): boolean {
  const campaigns = new Set(archive.data.tokenFaceSets.map((set) => set.campaignId));
  return !campaigns.size || store.state.campaigns.every((campaign) =>
    !campaigns.has(campaign.id) || canManageTokenFaces(store, userId, campaign.id));
}

// Keep the private list detached. Owner moves, targeting, board displays and
// realtime token events should have only the art currently on the board.
export function tokenFaceSetsForUser(store: StateStore, userId: string, campaignId: string, tokens: Token[]) {
  if (!canManageTokenFaces(store, userId, campaignId)) return undefined;
  const visible = new Set(tokens.map((token) => token.id));
  return store.state.tokenFaceSets.filter((set) => set.campaignId === campaignId && visible.has(set.tokenId));
}

function hasImage(state: EngineState, campaignId: string, imageAssetId: string) {
  return state.assets.some((asset) => asset.id === imageAssetId && isTokenFaceAsset(asset, campaignId));
}

export function validTokenFaces(state: EngineState, campaignId: string, faces: unknown): faces is TokenFace[] {
  return isTokenFaceList(faces) && faces.every(({ imageAssetId }) => hasImage(state, campaignId, imageAssetId));
}

export function storeTokenFaces(state: EngineState, campaignId: string, token: Token, faces: TokenFace[] | null) {
  const index = state.tokenFaceSets.findIndex((set) => set.tokenId === token.id);
  if (!faces) {
    if (index !== -1) state.tokenFaceSets.splice(index, 1);
    return;
  }
  const current = state.tokenFaceSets[index];
  if (current) {
    current.faces = faces;
    current.updatedAt = token.updatedAt;
  } else {
    state.tokenFaceSets.push(createTimestamped("tface", { campaignId, tokenId: token.id, faces }));
  }
}

export function applyTokenFaceChange(
  store: StateStore, userId: string, campaignId: string, token: Token, command: TokenFaceCommand,
): string | undefined {
  const { state } = store;
  if (!isRecord(command)) return "Choose a token face action.";
  const keys = Object.keys(command);
  let imageAssetId: string | null | undefined;
  if (command.action === "set") {
    if (keys.some((key) => !["action", "faces", "imageAssetId"].includes(key)) ||
        (command.faces !== null && !validTokenFaces(state, campaignId, command.faces))) {
      return "Choose 2–12 different active campaign images with short labels.";
    }
    imageAssetId = command.imageAssetId;
    if (imageAssetId != null && !hasImage(state, campaignId, imageAssetId)) return "Choose an active campaign image.";
  } else {
    const faces = state.tokenFaceSets.find((set) => set.campaignId === campaignId && set.tokenId === token.id)?.faces;
    if (!validTokenFaces(state, campaignId, faces)) return "Set up this token’s faces before choosing one.";
    if (command.action === "show" && keys.length === 2) {
      imageAssetId = faces.find((face) => face.imageAssetId === command.imageAssetId)?.imageAssetId;
    } else if (command.action === "next" && keys.length === 1) {
      const current = faces.findIndex((face) => face.imageAssetId === token.imageAssetId);
      imageAssetId = faces[(current + 1) % faces.length]!.imageAssetId;
    } else if (command.action === "roll" && keys.length === 1) {
      imageAssetId = faces[randomInt(faces.length)]!.imageAssetId;
    }
    if (!imageAssetId) return "Choose a face on this token.";
  }
  const before = token.updatedAt;
  token.updatedAt = nextRevisionTimestamp(before);
  if (imageAssetId === null) delete token.imageAssetId;
  else if (imageAssetId !== undefined) token.imageAssetId = imageAssetId;
  if (command.action === "set") storeTokenFaces(state, campaignId, token, command.faces);
  appendServerAuditLog(store, userId, { campaignId, action: `token.faces.${command.action}`, targetType: "token", targetId: token.id,
    before: { updatedAt: before }, after: { updatedAt: token.updatedAt } });
}
