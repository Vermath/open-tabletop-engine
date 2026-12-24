import type { AreaSpellAim } from "@open-tabletop/api-contracts";
import { spellPlacement, tokenCenter, type AreaSpellProfile, type Scene, type Token } from "@open-tabletop/core";
import { ZoneArt } from "../combat-zones/zone-art.js";

/** Shows a spell that stays the way it will look on the map, and the square a piece will land on. */
export function SpellPreview({ scene, caster, profile, tokens, aim, damageType = profile.damageType }: {
  scene: Scene; caster: Token; profile: AreaSpellProfile; tokens: readonly Token[]; damageType?: string;
  aim: Pick<AreaSpellAim, "point" | "morePoints" | "ring" | "flip">;
}) {
  const { point, morePoints, ring, flip } = aim;
  const landing = profile.shape === "place" ? spellPlacement(scene, caster, profile, point, tokens) : undefined;
  const anchor = landing ? { ...caster, id: "landing", x: landing.x, y: landing.y, width: landing.width, height: landing.height }
    : profile.shape === "emanation" ? caster : undefined;
  const from = tokenCenter(caster);
  return <>
    {profile.zone && <ZoneArt scene={scene} point={point} damageType={damageType} anchor={anchor}
      spell={{ id: profile.id, ...(ring ? { ring } : { end: morePoints?.[0] }), ...(flip && { flip }) }} />}
    {landing && <g data-spell-landing={landing.problem ? "blocked" : "clear"} fill="none" strokeWidth={3} stroke={landing.problem ? "var(--red)" : "var(--brass)"}>
      <line x1={from.x} y1={from.y} x2={landing.center.x} y2={landing.center.y} strokeDasharray="6 5" strokeWidth={2} />
      <rect x={landing.x} y={landing.y} width={landing.width} height={landing.height} rx={landing.width * .12}
        fill="currentColor" fillOpacity={.18} color={landing.problem ? "var(--red)" : "var(--brass)"} />
    </g>}
  </>;
}
