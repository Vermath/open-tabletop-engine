import {
  createId, type EngineState, type Scene, type SceneLevelCommand, type SceneLevelLink, type SceneLevelOffer,
  type SceneLevelResult, type SceneLevelTransfer, type Token,
} from "@open-tabletop/core";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { annotationWithTargets } from "./scene-annotations.js";
import { planLanding } from "./scene-level-landing.js";
import { activeLocation, levelParty, maxLevelLinks, pairedLink, validLevelLink } from "./scene-levels.js";
import { exceedsSceneVisionBudget } from "./scene-vision-budget.js";

interface LevelContext {
  state: EngineState;
  scene: Scene;
  manager: boolean;
  offers: SceneLevelOffer[];
  activate(scene: Scene, at: string): void;
  remember?(scene: Scene, travellers: Token[]): void;
}

type Failure = { status: 400 | 403 | 409; message: string };
type Change = Failure | { result: SceneLevelResult; before: Record<string, unknown>; after: Record<string, unknown> };
const conflict = (message: string): Failure => ({ status: 409, message });
const invalid = (message: string): Failure => ({ status: 400, message });
const unavailable: Failure = { status: 403, message: "This passage is unavailable to that token." };
const changed = "The other floor changed. Refresh the table before editing both floors.";
const expired = "A floor or traveller changed after the crossing. Undo is no longer available.";

function otherFloor({ state, scene }: LevelContext, id: string) {
  return state.scenes.find((floor) => floor.campaignId === scene.campaignId && floor.id !== scene.id && floor.id === id);
}

function replaceEndpoint(scene: Scene, id: string, next?: SceneLevelLink): Scene {
  const links = scene.levels?.links.filter((link) => link.id !== id) ?? [];
  if (next) links.push(next);
  return { ...scene, levels: links.length ? { links, arrivals: scene.levels?.arrivals } : undefined };
}

/** Cover and template targets belong to a particular map. Keep a reversible
 * copy of just the affected lists, never stale references on the source. */
export function detachMapReferences(scene: Scene, ids: Set<string>, at: string, inverse?: SceneLevelTransfer) {
  const covers = scene.coverOverrides?.filter((cover) => !ids.has(cover.sourceTokenId) && !ids.has(cover.targetTokenId));
  const removedCovers = (scene.coverOverrides?.length ?? 0) - (covers?.length ?? 0);
  if (covers && covers.length !== scene.coverOverrides?.length) {
    if (inverse) inverse.priorCoverOverrides = scene.coverOverrides;
    scene.coverOverrides = covers;
  }
  let removedTargets = 0;
  scene.annotations = scene.annotations.map((annotation) => {
    if (!annotation.affectedTokenIds?.some((id) => ids.has(id))) return annotation;
    if (inverse) (inverse.priorTemplateTargets ??= []).push({ annotationId: annotation.id, tokenIds: annotation.affectedTokenIds });
    const kept = annotation.affectedTokenIds.filter((id) => !ids.has(id));
    removedTargets += annotation.affectedTokenIds.length - kept.length;
    return annotationWithTargets({ ...annotation, updatedAt: at }, kept);
  });
  if (removedCovers || removedTargets) scene.updatedAt = at;
  return { removedCovers, removedTargets };
}

function restoreMapReferences(scene: Scene, tokens: Token[], at: string, inverse: SceneLevelTransfer): void {
  if (!inverse.priorCoverOverrides && !inverse.priorTemplateTargets) return;
  const present = new Set(tokens.filter((token) => token.sceneId === scene.id).map((token) => token.id));
  if (inverse.priorCoverOverrides) scene.coverOverrides = inverse.priorCoverOverrides.filter((cover) =>
    present.has(cover.sourceTokenId) && present.has(cover.targetTokenId));
  const prior = new Map(inverse.priorTemplateTargets?.map(({ annotationId, tokenIds }) => [annotationId, tokenIds]));
  scene.annotations = scene.annotations.map((mark) => {
    const ids = prior.get(mark.id);
    return ids ? annotationWithTargets({ ...mark, updatedAt: at }, ids.filter((id) => present.has(id))) : mark;
  });
}

function editPassage(context: LevelContext, command: Extract<SceneLevelCommand, { action: "connect" | "remove" }>): Change {
  const { scene, state } = context;
  const { linkId } = command;
  const previous = scene.levels?.links.find((link) => link.id === linkId);
  const destinationId = command.action === "connect" ? command.destinationSceneId : previous?.destinationSceneId;
  const destination = destinationId && otherFloor(context, destinationId);
  if (!destination) return invalid("Choose a different scene in this campaign.");
  if (command.expectedDestinationUpdatedAt !== destination.updatedAt) return conflict(changed);
  if (previous && !pairedLink(scene, previous, destination)) return conflict("Remove the old link before choosing a new floor.");
  if (!previous && destination.levels?.links.some((link) => link.id === linkId)) return conflict("That passage ID is already used on the other floor.");
  let entry: SceneLevelLink | undefined;
  let exit: SceneLevelLink | undefined;
  if (command.action === "connect") {
    if (!previous && [scene, destination].some((floor) => (floor.levels?.links.length ?? 0) >= maxLevelLinks)) return invalid("Each floor can have up to 32 passages.");
    const common = { id: linkId, kind: command.kind, audience: command.audience };
    entry = { ...command.entry, ...common, destinationSceneId: destination.id };
    exit = { ...command.exit, ...common, destinationSceneId: scene.id };
    if (!validLevelLink(entry, scene.width, scene.height) || !validLevelLink(exit, destination.width, destination.height)) {
      return invalid("Give both ends a label and place each landing inside its map.");
    }
  }
  const from = replaceEndpoint(scene, linkId, entry);
  const to = replaceEndpoint(destination, linkId, exit);
  if (command.action === "remove") {
    const before = activeLocation(state, scene.campaignId);
    const after = activeLocation({
      ...state, scenes: state.scenes.map((item) => item === scene ? from : item === destination ? to : item),
    }, scene.campaignId);
    const player = levelParty(state, scene.campaignId);
    if (state.tokens.some((token) => !after.has(token.sceneId) && !before.get(token.sceneId)?.active &&
      before.get(token.sceneId)?.levels?.arrivals?.includes(token.id) && player(token))) {
      return conflict("Bring the travellers back or connect another route before removing their last passage.");
    }
  }
  const at = nextRevisionTimestamp(scene.updatedAt, destination.updatedAt);
  const before = { linkId, destinationSceneId: destination.id, present: Boolean(previous), audience: previous?.audience };
  scene.levels = from.levels;
  destination.levels = to.levels;
  scene.updatedAt = destination.updatedAt = at;
  return { result: { action: command.action, movedCount: 0 }, before,
    after: { linkId, destinationSceneId: destination.id, present: Boolean(entry), audience: entry?.audience, kind: entry?.kind, at } };
}

/** All conflicts are checked against committed records before changing either
 * map. Both scene revisions and all moved token revisions advance together. */
function transfer(context: LevelContext, command: Extract<SceneLevelCommand, { action: "travel" | "undo" }>): Change {
  const { state, scene, manager, offers } = context;
  const undo = command.action === "undo" ? scene.levels?.undo : undefined;
  if (command.action === "undo" && (!undo || command.transferId !== undo.id)) return conflict(expired);
  const link = command.action === "travel" ? scene.levels?.links.find((candidate) => candidate.id === command.linkId) : undefined;
  if (command.action === "travel" && !link) return unavailable;
  const from = undo ? (undo.toSceneId === scene.id ? scene : otherFloor(context, undo.toSceneId)) : scene;
  const to = undo ? (undo.fromSceneId === scene.id ? scene : otherFloor(context, undo.fromSceneId))
    : link && otherFloor(context, link.destinationSceneId);
  if (!from?.levels || !to?.levels || from === to) return manager ? conflict(expired) : unavailable;
  const landing = link && pairedLink(from, link, to);
  if (!undo && !landing) return unavailable;
  const activate = undo ? undo.activated : command.action === "travel" && command.activate === true;
  if (!manager && (activate || !link || link.audience !== "players" || command.action !== "travel" || command.tokens.length !== 1)) return unavailable;
  if (command.action === "travel" && manager && to.updatedAt !== command.expectedDestinationUpdatedAt) return conflict(changed);
  if (undo && [from, to].some((floor) => floor.updatedAt !== undo.at || floor.levels?.undo?.id !== undo.id)) return conflict(expired);
  if (!activeLocation(state, scene.campaignId).has(from.id)) return manager ? conflict("Activate a floor at this location before travelling.") : unavailable;
  const requested = command.action === "travel" ? command.tokens : undo!.tokens.map(({ id }) => ({ id, expectedUpdatedAt: undo!.at }));
  const ids = new Set(requested.map((item) => item.id));
  if (requested.length < 1 || requested.length > 32 || ids.size !== requested.length) return invalid("Choose between 1 and 32 different travellers.");
  const isPlayer = levelParty(state, scene.campaignId);
  const travellers: Token[] = [];
  for (const item of requested) {
    if (!manager && !offers.some((offer) => offer.linkId === link!.id && offer.tokenId === item.id)) return unavailable;
    const token = state.tokens.find((candidate) => candidate.id === item.id && candidate.sceneId === from.id);
    if (!token || !isPlayer(token) || token.locked) return manager ? conflict("Choose unlocked, visible player characters on this floor.") : unavailable;
    if (token.updatedAt !== item.expectedUpdatedAt) return conflict(undo ? expired : "A traveller moved. Check the party and try again.");
    travellers.push(token);
  }
  if (activate && !from.active) return conflict("Move the table from the active floor.");
  if (activate && !undo && state.tokens.some((token) => token.sceneId === from.id && isPlayer(token) && !ids.has(token.id))) {
    return conflict("Choose the whole party to switch the table, or leave the current floor active.");
  }
  if (activate && state.campaignSessions.some((session) => session.campaignId === scene.campaignId &&
    session.status === "live" && session.sceneIds.includes(from.id) && !session.sceneIds.includes(to.id))) {
    return conflict("Link this floor to the live session before switching the table, or leave the current floor active.");
  }
  const actors = new Set(travellers.flatMap((token) => token.actorId ? [token.actorId] : []));
  if (state.combats.some((combat) => combat.campaignId === scene.campaignId && combat.active && combat.combatants.some(
    (combatant) => ids.has(combatant.tokenId) || (combatant.actorId && actors.has(combatant.actorId)) ||
      (activate && state.tokens.some((token) => token.id === combatant.tokenId && token.sceneId === from.id)),
  ))) return conflict("Finish the current combat before moving its participants or switching their floor.");
  const blocked = "The landing is unavailable. Ask the GM to check the passage.";
  if (actors.size !== travellers.filter((token) => token.actorId).length ||
      state.tokens.some((token) => token.sceneId === to.id && token.actorId && actors.has(token.actorId))) {
    return conflict(manager ? "A character would appear twice. Resolve its duplicate token before travelling." : blocked);
  }
  const restore = undo && new Map(undo.tokens.map((token) => [token.id, token]));
  const moves = planLanding(to, landing, travellers, state.tokens, restore);
  if (!moves || exceedsSceneVisionBudget(to.walls, to.lights, state.tokens, to.id, moves)) {
    return conflict(manager ? "The landing is blocked or too small. Check token sizes, walls and vision limits." : blocked);
  }
  const at = nextRevisionTimestamp(from.updatedAt, to.updatedAt, ...travellers.map((token) => token.updatedAt));
  const previous = travellers.map(({ id, x, y }) => ({ id, x, y, admitted: Boolean(from.levels?.arrivals?.includes(id)) }));
  const record: SceneLevelTransfer | undefined = undo ? undefined : {
    id: createId("crossing"), fromSceneId: from.id, toSceneId: to.id, activated: activate, at, tokens: previous,
  };
  const admitted = new Set(to.levels.arrivals);
  for (const token of moves) {
    if (!undo || undo.tokens.some((item) => item.id === token.id && item.admitted)) admitted.add(token.id);
    else admitted.delete(token.id);
  }
  context.remember?.(from, travellers);
  from.levels = { links: from.levels.links, arrivals: from.levels.arrivals?.filter((id) => !ids.has(id)), undo: record };
  to.levels = { links: to.levels.links, arrivals: [...admitted], undo: record };
  from.updatedAt = to.updatedAt = at;
  const byId = new Map(moves.map((token) => [token.id, { ...token, updatedAt: at }]));
  state.tokens = state.tokens.map((token) => byId.get(token.id) ?? token);
  detachMapReferences(from, ids, at, record);
  if (undo) restoreMapReferences(to, state.tokens, at, undo);
  if (activate) context.activate(to, at);
  context.remember?.(to, moves);
  return {
    result: { action: command.action, movedCount: moves.length },
    before: { sceneId: from.id, tokens: previous },
    after: { sceneId: to.id, transferId: (undo ?? record)!.id, linkId: link?.id, at, activated: activate,
      tokens: moves.map(({ id, x, y }) => ({ id, x, y })) },
  };
}

export function applyLevelCommand(context: LevelContext, command: SceneLevelCommand): Change {
  if (!context.manager && command.action !== "travel") return unavailable;
  if (command.action === "connect" || command.action === "remove") return editPassage(context, command);
  return transfer(context, command);
}
