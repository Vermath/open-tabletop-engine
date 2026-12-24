import {
  computeTokenVisionPolygons, foregroundContains, isPointInsideVisionPolygon, isPointVisibleInSceneVision, tokenCenter,
  type Actor, type Scene, type SceneForegroundTile, type Token, type VisionPoint, type VisionPolygon,
} from "@open-tabletop/core";
import { dnd5eBlocks, dnd5eSrdActorConditions } from "@open-tabletop/system-sdk";
import type { StateStore } from "./store.js";

interface Frame {
  map: Scene;
  covered: SceneForegroundTile[];
  fogActive: boolean;
  polygons: VisionPolygon[];
}

export type CreatureSight = (scene: Scene, observer: Token, subject: Token | VisionPoint) =>
  { visible: boolean; senses: string[] };

function condition(actor: Actor | undefined, id: string) {
  return !!actor && actor.systemId === "dnd-5e-srd" && dnd5eSrdActorConditions(actor).some(row => row.id === id);
}

/** One synchronous command. Only this observer supplies the eyes, even if a
 * player controls a whole group. The caller also checks line of fire, owner
 * access and token disclosure separately. This is never a disclosure grant. */
export function creatureSight(store: StateStore, frameFor: (scene: Scene, owner?: string) => Frame | undefined): CreatureSight {
  const actors = new Map(store.state.actors.map(actor => [actor.id, actor]));
  const eyes = new WeakMap<Token, VisionPolygon[]>();
  return (scene, observer, subject) => {
    const unseen = { visible: false, senses: [] };
    if (observer.sceneId !== scene.id || ("sceneId" in subject && subject.sceneId !== scene.id)) return unseen;
    const who = observer.actorId ? actors.get(observer.actorId) : undefined;
    const frame = frameFor(scene, who?.ownerUserId ?? observer.ownerUserIds?.[0]);
    if (!frame) return unseen;
    const point = "sceneId" in subject ? tokenCenter(subject) : subject;
    if (frame.covered.some(tile => foregroundContains(tile, point))) return unseen;
    let sight = eyes.get(observer);
    if (!sight) {
      sight = computeTokenVisionPolygons(frame.map, observer);
      eyes.set(observer, sight);
    }
    const blind = condition(who, "blinded");
    const invisible = "actorId" in subject && subject.actorId && condition(actors.get(subject.actorId), "invisible") &&
      !dnd5eBlocks(actors.get(subject.actorId)!, "noInvisibility");
    const background = frame.polygons.filter(polygon => isPointInsideVisionPolygon(point, polygon));
    const canSee = (eye?: VisionPolygon) => isPointVisibleInSceneVision(point, {
      visibilityMode: scene.visibilityMode, fogActive: frame.fogActive, polygons: eye ? [...background, eye] : background,
    });
    const senses = new Set<string>();
    for (const eye of sight) {
      const sense = eye.senseType ?? "normal";
      if (sense === "tremorsense" || (blind && sense !== "blindsight") ||
          (invisible && sense !== "blindsight" && sense !== "truesight")) continue;
      if (isPointInsideVisionPolygon(point, eye) && canSee(eye)) senses.add(sense);
    }
    // Open maps may have no authored token vision at all.
    return { visible: senses.size > 0 || (!blind && !invisible && canSee()), senses: [...senses] };
  };
}
