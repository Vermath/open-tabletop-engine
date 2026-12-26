import type { PermissionName, TokenLayer } from "@open-tabletop/core";
import { getSessionTransportEpoch, type Snapshot } from "./api.js";

export type SessionCheckSource = Pick<Snapshot, "actors" | "assets" | "tokens" | "presences" | "members" | "scenes" | "encounters" | "handouts" | "tableTools">;

export type CheckTarget =
  | { kind: "people" }
  | { kind: "actor"; actorId: string }
  | { kind: "assets"; search: string }
  | { kind: "scene"; sceneId: string; tokenId?: string }
  | { kind: "settings"; sceneId: string };

export interface SessionCheckContext {
  source: SessionCheckSource;
  viewerId: string;
  open(target: CheckTarget): boolean;
}

interface Navigation {
  snapshot: Snapshot;
  campaignId: string;
  currentUserId: string;
  blankCanvasDemoOpen: boolean;
  hasPermission(permission: PermissionName): boolean;
  selectWorkspaceMode(mode: "prep" | "manage"): boolean;
  selectManageCategory(category: "people" | "scenes"): boolean;
  selectScene(id: string, worldId: string): boolean;
  selectInspectorTab(tab: "actors" | "content"): void;
  selectActor(actorId: string): void;
  selectTokenLayer(layer: TokenLayer): void;
  selectSingleToken(id: string, actorId?: string): void;
  setAssetSearch(search: string): void;
}

/** Navigation only. Selecting a map opens the GM workspace without activating it. */
export function sessionCheckContext(nav: Navigation): SessionCheckContext | undefined {
  const { snapshot: source, campaignId, currentUserId } = nav;
  const permissions: PermissionName[] = ["scene.update", "scene.activate", "actor.readPrivate", "token.reveal", "campaign.update"];
  const scope = source.membershipScope;
  if (nav.blankCanvasDemoOpen || source.session?.user.id !== currentUserId || !permissions.every(nav.hasPermission)
    || scope?.campaignId !== campaignId || scope.userId !== currentUserId || scope.sessionEpoch !== getSessionTransportEpoch()
    || !source.members.some((member) => member.active && member.campaignId === campaignId
      && member.userId === currentUserId && member.user.id === currentUserId)) return;
  return {
    source,
    viewerId: currentUserId,
    open(target) {
      if (scope.sessionEpoch !== getSessionTransportEpoch()) return false;
      if (target.kind === "people") return nav.selectWorkspaceMode("manage") && nav.selectManageCategory("people");
      if (target.kind === "assets") {
        if (!nav.selectWorkspaceMode("prep")) return false;
        nav.setAssetSearch(target.search);
        nav.selectInspectorTab("content");
        return true;
      }
      if (target.kind === "actor") {
        if (!source.actors.some((item) => item.campaignId === campaignId && item.id === target.actorId) || !nav.selectWorkspaceMode("prep")) return false;
        nav.selectActor(target.actorId);
        return true;
      }
      if (!source.scenes.some((scene) => scene.campaignId === campaignId && scene.id === target.sceneId)
        || !nav.selectScene(target.sceneId, "all")) return false;
      if (target.kind === "settings") return nav.selectWorkspaceMode("manage") && nav.selectManageCategory("scenes");
      if (!nav.selectWorkspaceMode("prep")) return false;
      const piece = source.tokens.find((token) => token.sceneId === target.sceneId && token.id === target.tokenId);
      if (piece) {
        nav.selectTokenLayer(piece.layer ?? "player");
        nav.selectSingleToken(piece.id, piece.actorId);
      }
      nav.selectInspectorTab("actors");
      return true;
    },
  };
}
