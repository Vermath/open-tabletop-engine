import { isProjectedGrid, moonbeamArea, spellZoneRule, type CombatZone, type Scene, type Token, type VisionPoint } from "@open-tabletop/core";
import { previewFrame, useTokenMotion, type TokenMotion } from "../board-token-motion.js";
import { ProjectedArea } from "../projected-grid.js";
import { ZoneArt } from "./zone-art.js";

export function BeamMark({ scene, point, shared }: { scene: Scene; point: VisionPoint; shared: boolean }) {
  const { radius } = moonbeamArea(scene, point);
  return <g fill="var(--turn-next)" stroke="var(--turn-next)" fillOpacity=".22" strokeWidth={2}
    strokeDasharray={shared ? undefined : "7 4"}>
    {isProjectedGrid(scene.gridType)
      ? <ProjectedArea scene={scene} start={point} radius={radius} />
      : <circle cx={point.x} cy={point.y} r={radius} />}
    <circle cx={point.x} cy={point.y} r={Math.max(2, radius * .1)} fillOpacity=".8" stroke="var(--color-black)" />
  </g>;
}

/** Any lingering spell, wherever its caster or summoned piece is right now. */
export function ZoneMark({ scene, zone, tokens, frame }: {
  scene: Scene; zone: CombatZone; tokens: readonly Token[]; frame?(token: Token): Pick<Token, "x" | "y" | "width" | "height">;
}) {
  const { spell, point, review } = zone;
  if (!point) return null;
  const shared = !review || (review.source.kind !== "hazard" && review.source.shared);
  if (!spell) return <BeamMark scene={scene} point={point} shared={shared} />;
  const piece = spell.anchorTokenId ? tokens.find(token => token.id === spell.anchorTokenId) : undefined;
  if (spell.anchorTokenId && !piece) return null;
  return <ZoneArt scene={scene} spell={spell} point={point} shared={shared} damageType={review?.damageType}
    anchor={piece && { ...piece, ...frame?.(piece) }} />;
}

interface Marks {
  scene: Scene;
  zones?: CombatZone[];
  tokens?: readonly Token[];
  /** Where a piece is drawn, including a move that is still being saved. */
  frame?(token: Token): Pick<Token, "x" | "y" | "width" | "height">;
  motion?: TokenMotion;
  still?: boolean;
}

/** Public positions come from this seat's snapshot only. Private reviews
 * never cross into a player preview, a paired display or the vision mask. */
export function ZoneMarks({ scene, zones, tokens = [], frame, motion, still }: Marks) {
  const marks = zones?.filter(zone => zone.sceneId === scene.id && zone.point);
  const following = marks?.some(({ spell }) => spell?.anchorTokenId && motion?.includes(spell.anchorTokenId));
  const draft = useTokenMotion(following ? motion : undefined);
  if (!marks?.length) return null;
  return <svg aria-hidden="true" className="beam-marks" data-still={still || undefined} preserveAspectRatio="none" viewBox={"0 0 " + scene.width + " " + scene.height}>
    {marks.map(zone => <g data-beam={zone.id} key={zone.id}>
      <ZoneMark scene={scene} zone={zone} tokens={tokens} frame={token => previewFrame(draft, token.id) ?? frame?.(token) ?? token} />
    </g>)}
  </svg>;
}

/** Pieces a spell put on the map have no portrait, so they get a sign of their own. */
export function summonGlyphs(zones: readonly CombatZone[] | undefined): Map<string, "sword" | "paw"> {
  const glyphs = new Map<string, "sword" | "paw">();
  for (const { spell } of zones ?? []) {
    if (spell?.anchorTokenId && spellZoneRule(spell.id)?.follows === "summon") {
      glyphs.set(spell.anchorTokenId, spell.id === "spiritual-weapon" ? "sword" : "paw");
    }
  }
  return glyphs;
}
