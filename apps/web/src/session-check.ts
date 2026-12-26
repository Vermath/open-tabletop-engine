import { isPointVisibleInSceneVision, type Actor, type MapAsset, type Scene, type Token } from "@open-tabletop/core";
import type { CampaignMemberInfo, CampaignSessionInfo } from "./api.js";
import { t } from "./i18n.js";
import { isMapBackground } from "./map-media.js";
import type { PlayerPreviewSnapshot } from "./player-preview.js";
import type { CheckTarget, SessionCheckSource } from "./session-check-navigation.js";

export interface CheckFinding {
  title: string;
  detail: string;
  action: string;
  target?: CheckTarget;
}

export interface CheckSeat {
  member: CampaignMemberInfo;
  online: boolean;
  atScene: boolean;
  sheets: Actor[];
  owned: Token[];
  expectPiece: boolean;
}

export interface SeatResult {
  visible: number;
  owned: number;
  movable: number;
  sight: number;
  findings: CheckFinding[];
}

export interface SceneMedia {
  assetId: string;
  asset?: MapAsset;
  label: string;
  background: boolean;
  target: CheckTarget;
}

/** Check private targets alongside saved links without changing the session's recap scope. */
export function planLinks(session: CampaignSessionInfo) {
  const links = { scene: new Set(session.sceneIds), encounter: new Set(session.encounterIds), handout: new Set<string>() };
  const incomplete: number[] = [];
  session.runSteps?.forEach((step, index) => {
    if (step.kind !== "scene" && step.kind !== "encounter" && step.kind !== "handout") return;
    if (step.targetId) links[step.kind].add(step.targetId);
    else incomplete.push(index + 1);
  });
  return { ...links, incomplete };
}

export function checkScenes(source: SessionCheckSource, campaignId: string, preferred?: string, session?: CampaignSessionInfo): Scene[] {
  const scenes = source.scenes.filter((scene) => scene.campaignId === campaignId);
  const linked = session?.campaignId === campaignId ? planLinks(session).scene : undefined;
  const rank = (scene: Scene) => scene.id === preferred ? 0 : linked?.has(scene.id) ? 1 : scene.active ? 2 : 3;
  return scenes.sort((a, b) => rank(a) - rank(b) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

export function checkSessionLinks(source: SessionCheckSource, campaignId: string, session?: CampaignSessionInfo): CheckFinding[] {
  if (!session || session.campaignId !== campaignId) return [];
  const findings: CheckFinding[] = [];
  const links = planLinks(session);
  const action = t("Review plan");
  const scenes = source.scenes.filter((scene) => scene.campaignId === campaignId);
  const sceneIds = new Set(scenes.map((item) => item.id));
  if ([...links.scene].some((id) => !sceneIds.has(id))) findings.push({
    title: t("Linked scene unavailable"), action,
    detail: session.runSteps?.length ? t("Check the maps in the plan and its session steps.") : "Review linked scenes in the plan and replace any missing maps.",
  });
  const tokens = new Set(source.tokens.filter((item) => sceneIds.has(item.sceneId)).map((item) => item.id));
  const encounters = source.encounters.filter((item) => item.campaignId === campaignId);
  for (const id of links.encounter) {
    const encounter = encounters.find((item) => item.id === id);
    if (!encounter) {
      findings.push({
        title: t("Linked encounter unavailable"), action,
        detail: session.runSteps?.length ? t("Check the encounters in the plan and its session steps.") : "Check the encounter links in the session plan.",
      });
      continue;
    }
    const missing = encounter.tokenIds.filter((id) => !tokens.has(id)).length;
    if (missing) findings.push({
      title: encounter.name, detail: "Missing " + missing + (missing === 1 ? " token" : " tokens") + " from this encounter. Review its roster.", action,
    });
  }
  if ([...links.handout].some((id) => !source.handouts?.some((item) => item.campaignId === campaignId && item.id === id))) {
    findings.push({ title: t("Linked handout unavailable"), detail: t("Check the handouts in your session steps."), action });
  }
  for (const number of links.incomplete) findings.push({
    title: t("Step {0} needs a link", number), detail: t("Choose a record for this step in the session plan."), action,
  });
  return findings;
}

function owns(token: Token, owner: string, actors: Map<string, Actor>) {
  return !!token.ownerUserIds?.includes(owner) || (!!token.actorId && actors.get(token.actorId)?.ownerUserId === owner);
}

export function checkSeats(source: SessionCheckSource, scene: Scene): CheckSeat[] {
  const members = source.members.filter((row) => row.campaignId === scene.campaignId && row.active && row.user.id === row.userId
    && (row.role === "player" || row.role === "observer"));
  const pieces = source.tokens.filter((item) => item.sceneId === scene.id && item.layer !== "map");
  const actors = new Map(source.actors.filter((item) => item.campaignId === scene.campaignId).map((item) => [item.id, item]));
  const partyPlaced = pieces.some((token) => !token.hidden && token.layer !== "gm" && members.some((row) =>
    row.role === "player" && owns(token, row.userId, actors)));
  return members.map((member) => {
    const presence = source.presences.find((row) => row.campaignId === scene.campaignId && row.userId === member.userId && row.connectionCount > 0);
    return {
      member,
      online: !!presence,
      atScene: !!presence?.activeSceneIds.includes(scene.id),
      sheets: [...actors.values()].filter((actor) => actor.ownerUserId === member.userId),
      owned: pieces.filter((token) => owns(token, member.userId, actors)),
      expectPiece: member.role === "player" && partyPlaced,
    };
  });
}

/** Membership and the GM's board explain placement. Only the server's filtered response
 * supplies visibility, sight and the map rendered in the seat preview. */
export function checkSeat(seat: CheckSeat, scene: Scene, board: PlayerPreviewSnapshot): SeatResult {
  const { member, sheets, owned } = seat;
  const findings: CheckFinding[] = [];
  const visible = board.tokens.filter((token) => token.sceneId === scene.id && token.layer !== "map");
  const ids = new Set(owned.map((row) => row.id));
  const controlled = visible.filter((item) => ids.has(item.id));
  const movable = member.permissions.includes("token.move") ? controlled.filter((token) => !token.locked) : [];
  const sight = new Set(board.vision?.polygons.filter((polygon) => polygon.source === "token" && polygon.points.length >= 3)
    .map((polygon) => polygon.sourceId));
  const result = { visible: visible.length, owned: controlled.length, movable: movable.length, sight: sight.size, findings };
  if (member.role !== "player") return result;
  const sheet = sheets[0];
  const piece = controlled[0] ?? owned[0];
  const target: CheckTarget = { kind: "scene", sceneId: scene.id, tokenId: piece?.id };
  if (!piece) {
    if (seat.expectPiece) findings.push(sheet ? {
      title: "No piece on this map", detail: "Place " + sheet.name + " on the player layer if this person is joining the party.",
      action: "Open map", target,
    } : {
      title: "No assigned character", detail: "Choose a character owner or assign this player a token if they need control.",
      action: "Review characters", target,
    });
    return result;
  }
  if (!controlled.length) {
    findings.push({
      title: "No visible piece", detail: "Check the visibility and layer of " + piece.name + " before play.",
      action: "Inspect map", target,
    });
    return result;
  }
  if (!movable.length) {
    const permission = member.permissions.includes("token.move");
    findings.push(permission ? {
      title: "Movement locked", detail: "All controlled pieces are locked. Unlock " + piece.name + " if movement is needed.",
      action: "Inspect map", target,
    } : {
      title: "Movement unavailable", detail: "This role cannot move tokens. Check membership permissions.",
      action: "Review people", target: { kind: "people" },
    });
  }

  const vision = board.vision;
  const dynamic = scene.visibilityMode === "dynamic";
  if (dynamic && !sight.size) {
    findings.push({
      title: "No sight source", detail: "Dynamic lighting needs an owned token with vision enabled and a positive range.",
      action: "Inspect map", target,
    });
  } else if (vision && (dynamic || vision.fogActive) && !controlled.some((token) =>
    isPointVisibleInSceneVision({ x: token.x + token.width / 2, y: token.y + token.height / 2 }, {
      visibilityMode: scene.visibilityMode, fogActive: vision.fogActive, polygons: vision.polygons,
    }))) {
    findings.push({
      title: "Starting positions obscured",
      detail: dynamic ? "Check lighting, senses and fog around " + piece.name + "." : "Check the fog around " + piece.name + ".",
      action: "Inspect map", target,
    });
  }
  return result;
}

function mediaIssue(item: SceneMedia, now: number): string | undefined {
  const asset = item.asset;
  if (!asset || asset.lifecycle?.status === "deleted" || asset.lifecycle?.storageDeletedAt) return "The referenced file is missing.";
  const expires = asset.lifecycle?.expiresAt;
  if (expires && !(Date.parse(expires) > now)) return "This file has expired.";
  if (!asset.url.trim()) return "The file has no delivery URL.";
  if (item.background ? !isMapBackground(asset) : !asset.mimeType.startsWith("image/")) return "The file type does not work here.";
  if (managedSceneMedia(asset) && !asset.storage) return "Managed file storage is unavailable.";
}

export function managedSceneMedia(asset: MapAsset): boolean {
  return asset.url === "/api/v1/assets/" + asset.id + "/blob";
}

export function checkResources(source: SessionCheckSource, scene: Scene, now: number) {
  const assets = new Map(source.assets.filter((item) => item.campaignId === scene.campaignId).map((asset) => [asset.id, asset]));
  const actors = new Map(source.actors.filter((item) => item.campaignId === scene.campaignId).map((actor) => [actor.id, actor]));
  const tokens = source.tokens.filter((token) => token.sceneId === scene.id);
  const findings: CheckFinding[] = [];
  const media: SceneMedia[] = [];
  const include = (label: string, assetId: string | undefined, target: CheckTarget, background = false) => {
    if (assetId) media.push({ assetId, asset: assets.get(assetId), label, target, background });
  };
  include("Map background", scene.backgroundAssetId, { kind: "settings", sceneId: scene.id }, true);
  for (const tile of scene.foregroundTiles ?? []) {
    include(tile.label || "Foreground art", tile.imageAssetId, { kind: "scene", sceneId: scene.id });
  }
  const inspected = new Set<string>();
  for (const token of tokens) {
    const target: CheckTarget = { kind: "scene", sceneId: scene.id, tokenId: token.id };
    include(token.name, token.imageAssetId, target);
    if (token.actorId) {
      const actor = actors.get(token.actorId);
      if (!actor) {
        findings.push({ title: token.name, detail: "This token’s sheet is unavailable. Check its character link.", action: "Inspect map", target });
      } else if (!inspected.has(actor.id)) {
        inspected.add(actor.id);
        include(actor.name + " portrait", actor.imageAssetId, { kind: "actor", actorId: actor.id });
      }
    }
    if (token.hidden || token.layer === "map" || token.layer === "gm") continue;
    const x = token.x + token.width / 2;
    const y = token.y + token.height / 2;
    if (x < 0 || y < 0 || x > scene.width || y > scene.height) {
      findings.push({ title: token.name, detail: "This token’s center is outside the map.", action: "Inspect map", target });
    }
  }
  const managed = new Map<string, MapAsset>();
  for (const item of media) {
    const detail = mediaIssue(item, now);
    const { asset, target } = item;
    if (detail) {
      findings.push({
        title: item.label, detail,
        action: asset ? "Find file" : target.kind === "settings" ? "Edit scene" : target.kind === "actor" ? "Open sheet" : "Inspect map",
        target: asset ? { kind: "assets", search: asset.name } : target,
      });
    } else if (asset && managedSceneMedia(asset)) managed.set(asset.id, asset);
  }
  return { findings, managed: [...managed.values()], references: media.length };
}
