import { dndDurationRounds, dnd5eSpellUsesAttack } from "@open-tabletop/api-contracts/dnd-spells";
import type { AreaSpellCover, AreaSpellUnit, CustomSpellArea } from "@open-tabletop/api-contracts";
import { spellZoneRule, stayingSpellProfile, type SpellZoneRule } from "./spell-zones.js";
import type { Item } from "./types.js";

// Which spells the map knows. A character sheet needs only this much, so the
// geometry in area-spell-map.ts can load once somebody aims.

export interface AreaSpellProfile {
  id: string;
  shape: "circle" | "cone" | "line" | "cube" | "targets" | "emanation" | "wall" | "place";
  pointLimit?: number;
  unit?: AreaSpellUnit;
  singleSave?: "touch" | "sight";
  melee?: boolean;
  reminder?: string;
  length: number;
  range: number;
  level: number;
  ability: string;
  half: boolean;
  damageType: string;
  components?: Array<{ damageType: string; dice: number; faces: number; increase: number }>;
  evocation: boolean;
  /** Vertical cylinder from the ground. */
  height?: number;
  /** Set when the casting itself asks nobody for a save. The area does its work later. */
  onCast?: "none";
  /** No damage at all, only a save. */
  harmless?: true;
  condition?: "restrained" | "prone";
  sparesCaster?: true;
  /** What "place" puts down, and how many feet across it is. */
  piece?: "caster" | "summon";
  size?: number;
  /** What stays on the map afterwards. */
  zone?: SpellZoneRule;
  /** Campaign content. Its conditions, bonuses and penalties are read off the item. */
  homebrew?: "spell" | "ability";
  affects?: "allies" | "enemies";
  custom?: CustomSpellArea;
}

export const moonbeamProfile: AreaSpellProfile = {
  id: "moonbeam", shape: "circle", length: 5, height: 40, range: 120, level: 2, half: true,
  ability: "constitution", damageType: "radiant", evocation: true,
};

const supported = ["moonbeam", "acid-splash", "burning-hands", "shatter", "fireball", "lightning-bolt", "cone-of-cold", "circle-of-death", "freezing-sphere"];

const attacks = new Set(["fire-bolt", "chill-touch", "starry-wisp", "eldritch-blast", "poison-spray", "ray-of-sickness",
  "scorching-ray", "guiding-bolt", "ray-of-frost", "shocking-grasp"]);
const saveSpells = {
  "sacred-flame": { level: 0, range: 60, damageType: "radiant", formula: "1d8", ability: "dexterity" },
  "inflict-wounds": { level: 1, range: 5, damageType: "necrotic", formula: "2d10", ability: "constitution" },
  "blight": { level: 4, range: 30, damageType: "necrotic", formula: "8d8", ability: "constitution" },
} as const;
const reminders = new Map([
  ["sacred-flame", "A visible creature makes a Dexterity save without a bonus from half or three-quarters cover."],
  ["blight", "A visible Plant creature automatically fails. Resolve withering nonmagical plants without creature sheets separately."],
  ["thunderwave", "Creatures that fail are pushed 10 ft. Move loose objects yourself. The boom carries 300 ft."],
  ["fire-storm", "Arrange two to ten cubes. Each needs a neighbour along a face. Check unattended flammable objects."],
  ["meteor-swarm", "Choose four distinct points the caster can see. Each creature saves once. Check unattended objects and ignition."],
  ["circle-of-death", "Check for powdered black pearl worth at least 500 GP. The spell requires it without consuming it."],
  ["freezing-sphere", "Immediate burst. Rule on frozen water and trapped swimmers at the table. Use a manual cast to hold the globe."],
  ["sunburst", "Use Scheduled effects for end-of-turn CON saves. Track Blinded outside initiative manually and dispel darkness spells in the area."],
  ["ice-storm", "In initiative the ground stays difficult until the end of the caster’s next turn."],
  ["starry-wisp", "On a hit the target also sheds Dim Light in a 10-foot radius until the end of the caster’s next turn."],
]);

/** Use total character level for cantrips and the slot actually spent for leveled spells. */
export function directedSpellCount(profile: AreaSpellProfile, slotLevel: number, characterLevel: number) {
  switch (profile.unit) {
    case "dart": return slotLevel + 2;
    case "ray": return slotLevel + 1;
    case "beam": return characterLevel >= 17 ? 4 : characterLevel >= 11 ? 3 : characterLevel >= 5 ? 2 : 1;
    default: return 1;
  }
}

const cylinders = {
  "ice-storm": {
    level: 4, length: 20, range: 300, upcast: "1d10", legacy: "1d10 bludgeoning",
    components: [
      { damageType: "bludgeoning", dice: 2, faces: 10, increase: 1 },
      { damageType: "cold", dice: 4, faces: 6, increase: 0 },
    ],
  },
  "flame-strike": {
    level: 5, length: 10, range: 60, upcast: "2d6", legacy: "1d6 fire + 1d6 radiant",
    components: [
      { damageType: "fire", dice: 5, faces: 6, increase: 1 },
      { damageType: "radiant", dice: 5, faces: 6, increase: 1 },
    ],
  },
};

export function areaSpellComponents(profile: AreaSpellProfile, level: number) {
  return profile.components?.map(({ damageType, dice, faces, increase }) => ({
    damageType, formula: (dice + (level - profile.level) * increase) + "d" + faces,
  }));
}

/** A campaign spell or ability with an area. Everything comes from its own validated fields. */
function homebrewProfile(data: Item["data"], id: string): AreaSpellProfile | undefined {
  const area = data.areaEffect as { shape?: unknown; sizeFt?: unknown } | undefined;
  const length = Number(area?.sizeFt);
  if (!Number.isInteger(length) || length < 5 || length > 500 || data.attackType || data.healingFormula || data.temporaryHitPoints ||
      (data.action !== "action" && data.action !== "bonus")) return;
  const self = data.range === "self" || area?.shape === "emanation" || area?.shape === "cone" || area?.shape === "line";
  const range = self ? 0 : data.range === "touch" ? 5 : Number(/^(\d{1,5}) ft$/.exec(String(data.range))?.[1]);
  if (!self && !range) return;
  const round = area?.shape === "sphere" || area?.shape === "cylinder";
  const shape = area?.shape === "emanation" || (round && self) ? "emanation" : round ? "circle"
    : area?.shape === "cone" || area?.shape === "line" || area?.shape === "cube" ? area.shape : undefined;
  if (!shape) return;
  const save = data.save as { ability?: unknown; success?: unknown } | undefined;
  const zone = data.zone as { triggers?: unknown; difficultTerrain?: unknown; followsCaster?: unknown; waits?: unknown } | undefined;
  const rounds = dndDurationRounds(data.duration);
  const affects = data.affects === "allies" || data.affects === "enemies" ? data.affects : undefined;
  const height = area?.shape === "cylinder" && shape === "circle" ? { height: 40 } : {};
  const triggers = (["entry", "start", "end"] as const).filter((moment) => Array.isArray(zone?.triggers) && zone.triggers.includes(moment));
  const rule = zone && rounds && shape !== "cone" && shape !== "line" ? {
    rounds, concentration: data.concentration === true, triggers, ...(zone.difficultTerrain === true && { terrain: true as const }),
    ...(shape === "emanation" && zone.followsCaster === true && { follows: "caster" as const }),
  } : undefined;
  // Concentration without a lasting area belongs to the bonus or condition it leaves.
  const custom: CustomSpellArea | undefined = shape === "cone" || shape === "line" ? undefined : { shape, length, ...height, ...(affects && { affects }), ...(rule && { rule }) };
  const harmless = typeof data.damageFormula !== "string";
  return {
    id, shape, length, range, ...height, level: Number(data.level), half: !harmless && save?.success === "half",
    ability: typeof save?.ability === "string" ? save.ability : "automatic", evocation: !data.homebrewAbility && data.school === "evocation",
    damageType: harmless ? "force" : String(data.damageType), ...(harmless && { harmless: true as const }),
    homebrew: data.homebrewAbility ? "ability" : "spell", ...(affects && { affects }), ...(custom && { custom }),
    ...(rule && custom && { zone: spellZoneRule({ id, custom }) }), ...(rule && zone?.waits === true && { onCast: "none" as const }),
  };
}

/** Use the actual item's action, range, area and save. Other spells retain their usual actions. */
export function areaSpellProfile(item: Pick<Item, "systemId" | "type" | "data">): AreaSpellProfile | undefined {
  const data = item.data;
  const id = data.compendiumId ?? data.compendiumEntryId;
  if (item.systemId !== "dnd-5e-srd" || item.type !== "spell" || typeof id !== "string"
      || data.atWill || data.noSpellSlotRequired
      || typeof data.level !== "number" || !Number.isInteger(data.level) || data.level < 0 || data.level > 9) return;
  if (data.customContentKind === "spell") {
    return homebrewProfile(data, String(data.homebrewAbility ?? id).slice(0, 120));
  }
  const stays = stayingSpellProfile(id, data);
  if (stays) return stays;
  if (data.action !== "action" || typeof data.damageFormula !== "string" || typeof data.range !== "string") return;
  const save = data.save as { ability?: unknown; success?: unknown } | undefined;
  if (id === "ice-storm" || id === "flame-strike") {
    const { range, length, level, upcast, legacy, components } = cylinders[id];
    // Campaign items can predate structured scaling. Match the exact old
    // descriptor or verify the new dice and each typed increment together.
    const increases = components.filter((part) => part.increase);
    const scaling = data.upcastDamageBreakdown as Record<string, unknown> | undefined;
    const supported = data.upcastFormula === legacy && scaling === undefined ||
      data.upcastFormula === upcast && scaling && Object.keys(scaling).length === increases.length &&
      increases.every(c => scaling[c.damageType] === c.increase + "d" + c.faces);
    const breakdown = data.damageBreakdown as Record<string, unknown> | undefined;
    if (data.concentration || save?.ability !== "dexterity" || save.success !== "half" || data.level !== level ||
        data.range !== range + " ft" || data.area !== length + "-foot-radius, 40-foot-high cylinder" ||
        !supported || !breakdown || Object.keys(breakdown).length !== 2 ||
        components.some(c => breakdown[c.damageType] !== c.dice + "d" + c.faces) ||
        data.damageFormula !== components.map(c => c.dice + "d" + c.faces).join("+")) return;
    return {
      id, shape: "circle", range, length, height: 40, level, ability: save.ability, half: true, components,
      damageType: components.map(c => c.damageType).join(" + "), evocation: data.school === "evocation", reminder: reminders.get(id),
      ...(id === "ice-storm" && { zone: spellZoneRule(id) }),
    };
  }
  if (typeof data.damageType !== "string") return;
  if (id === "sacred-flame" || id === "inflict-wounds" || id === "blight") {
    const { level, range, damageType, formula, ability } = saveSpells[id];
    const touch = id === "inflict-wounds";
    if (data.concentration || data.level !== level || data.range !== (touch ? "touch" : range + " ft") ||
        data.damageFormula !== formula || data.damageType !== damageType || save?.ability !== ability ||
        save.success !== (level ? "half" : undefined)) return;
    return {
      id, shape: "targets", singleSave: touch ? "touch" : "sight", length: 0, range, level, ability,
      half: level > 0, damageType, evocation: data.school === "evocation", reminder: reminders.get(id),
    };
  }
  const darts = id === "magic-missile";
  if (darts || attacks.has(id)) {
    const melee = data.range === "touch";
    const range = melee ? 5 : Number(/^(\d{1,3}) ft$/.exec(data.range)?.[1]);
    if (!range || data.concentration || (darts ? data.automaticHit !== true : !dnd5eSpellUsesAttack(data))) return;
    if (darts && (data.level !== 1 || data.dartCount !== 3 || data.damageFormula !== "3d4+3" || data.damageType !== "force")) return;
    if (id === "scorching-ray" && (data.level !== 2 || data.rayCount !== 3 || data.damageFormula !== "2d6")) return;
    if (id === "eldritch-blast" && (data.level !== 0 || data.damageFormula !== "1d10")) return;
    return {
      id, shape: "targets", unit: darts ? "dart" : id === "scorching-ray" ? "ray" : id === "eldritch-blast" ? "beam" : "attack",
      melee, length: 0, range, level: data.level, evocation: data.school === "evocation", half: false,
      damageType: data.damageType, ability: darts ? "automatic" : "attack", reminder: reminders.get(id),
    };
  }
  if (id === "meteor-swarm") {
    const area = data.area as { shape?: unknown; radiusFt?: unknown } | undefined;
    if (data.concentration || data.level !== 9 || data.range !== "1 mile" || data.pointCount !== 4 || !data.affectedOnlyOnce ||
        area?.shape !== "sphere" || area.radiusFt !== 40 || data.damageFormula !== "20d6" || data.secondaryDamageFormula !== "20d6" ||
        data.damageType !== "fire" || data.secondaryDamageType !== "bludgeoning" ||
        save?.ability !== "dexterity" || save.success !== "half") return;
    return {
      id, shape: "circle", pointLimit: 4, range: 5280, length: 40, level: 9, ability: save.ability, half: true,
      components: ["fire", "bludgeoning"].map(damageType => ({ damageType, dice: 20, faces: 6, increase: 0 })),
      damageType: "fire + bludgeoning", evocation: data.school === "evocation", reminder: reminders.get(id),
    };
  }
  if (id === "fire-storm" || id === "thunderwave") {
    const self = id === "thunderwave";
    const ability = self ? "constitution" : "dexterity";
    if (data.concentration || save?.success !== "half" || save.ability !== ability ||
        data.level !== (self ? 1 : 7) || data.range !== (self ? "self" : "150 ft") ||
        data.damageType !== (self ? "thunder" : "fire") || data.damageFormula !== (self ? "2d8" : "7d10") ||
        (self ? data.area !== "15-foot cube" || data.upcastFormula !== "1d8" :
          data.cubeCount !== 10 || data.area !== "up to ten contiguous 10-foot cubes")) return;
    return {
      id, shape: "cube", ...(!self && { pointLimit: 10 }), range: self ? 0 : 150, length: self ? 15 : 10,
      level: data.level, half: true, ability, damageType: data.damageType,
      evocation: data.school === "evocation", reminder: reminders.get(id),
    };
  }
  if (id === "sunburst") {
    const area = data.area as { shape?: unknown; radiusFt?: unknown } | undefined;
    if (data.concentration || data.level !== 8 || data.range !== "150 ft" || data.damageType !== "radiant" ||
        data.damageFormula !== "12d6" || area?.shape !== "sphere" || area.radiusFt !== 60 ||
        save?.ability !== "constitution" || save.success !== "half" || data.condition !== "Blinded" ||
        data.conditionDuration !== "1 minute" || data.repeatSave !== "end of each target turn") return;
    return { id, shape: "circle", length: 60, range: 150, level: 8, ability: "constitution", damageType: "radiant",
      half: true, evocation: data.school === "evocation", reminder: reminders.get(id) };
  }
  if (!supported.includes(id)) return;
  if (save?.ability !== "dexterity" && save?.ability !== "constitution") return;
  if (id === "moonbeam") {
    const area = data.area as { shape?: unknown; radiusFt?: unknown; heightFt?: unknown } | undefined;
    if (area?.shape !== "cylinder" || area.radiusFt !== 5 || area.heightFt !== 40 || save.ability !== "constitution" ||
        data.level !== 2 || data.range !== "120 ft" || data.concentration !== true || data.damageType !== "radiant") return;
    return moonbeamProfile;
  }
  if (data.concentration || typeof data.area !== "string") return;
  const match = /^(\d{1,3})-foot(-radius sphere| cone| line, 5 feet wide)$/.exec(data.area);
  if (!match || !Number(match[1])) return;
  const shape = match[2] === "-radius sphere" ? "circle" : match[2] === " cone" ? "cone" : "line";
  const range = shape === "circle" ? Number(/^(\d{1,3}) ft$/.exec(data.range)?.[1]) : 0;
  if (shape === "circle" ? !range : data.range !== "self") return;
  return {
    id, shape, length: Number(match[1]), range, level: data.level, ability: save.ability,
    half: save.success === "half", damageType: data.damageType, evocation: data.school === "evocation", reminder: reminders.get(id),
  };
}

/** Advisory estimate. A GM can adjudicate barriers, creatures or furnishings
 * that the scene walls and the five sampled rays do not model. */
export function estimateSpellCover(clear: number): AreaSpellCover {
  return clear === 0 ? "total" : clear === 1 ? "three-quarters" : clear <= 3 ? "half" : "none";
}
