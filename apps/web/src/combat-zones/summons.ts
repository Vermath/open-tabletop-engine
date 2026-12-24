import { spellZoneRule, type CombatZone } from "@open-tabletop/core";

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
