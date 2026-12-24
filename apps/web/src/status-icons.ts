import {
  Ban, Bed, CircleDot, Crosshair, Droplet, EarOff, EyeOff, Flag, Footprints, Ghost, HeartOff, Link, LockKeyhole,
  Moon, Shield, Skull, Snowflake, Sparkles, Star, Unlink, Zap, ZapOff,
} from "lucide-react";

export const quickMapMarkers = [
  { id: "marked", name: "Marked" },
  { id: "guarding", name: "Guarding" },
  { id: "focus", name: "Focus" },
  { id: "leader", name: "Leader" },
  { id: "objective", name: "Objective" },
];

/** A colour per condition, so a glance across the map is enough. Map markers keep the accent. */
const conditionTones = new Map(Object.entries({
  poisoned: "limegreen", exhaustion: "lightslategray", blinded: "lightslategray", deafened: "lightslategray", petrified: "lightslategray",
  charmed: "hotpink", frightened: "mediumorchid", invisible: "lightskyblue",
  prone: "orange", grappled: "orange", restrained: "orange", incapacitated: "gold", stunned: "gold", paralyzed: "gold",
  unconscious: "tomato", dying: "tomato", dead: "tomato",
}));
/** The one that matters most decides how the piece looks. */
const severity = ["dead", "dying", "unconscious", "petrified", "paralyzed", "stunned", "incapacitated", "restrained", "grappled",
  "poisoned", "frightened", "charmed", "blinded", "prone", "invisible", "deafened", "exhaustion"];

export function conditionTone(condition: string): string | undefined {
  return conditionTones.get(condition.toLowerCase());
}
/** Exhaustion and others can carry a level, so only the exact name counts. */
export function worstCondition(conditions: readonly string[]): string | undefined {
  const present = new Set(conditions.map((condition) => condition.toLowerCase()));
  return severity.find((id) => present.has(id));
}

export const conditionIcons = new Map(Object.entries({
  blinded: EyeOff, charmed: Sparkles, deafened: EarOff, exhaustion: Moon, frightened: Ghost,
  grappled: Link, incapacitated: Ban, invisible: Unlink, paralyzed: ZapOff, petrified: Snowflake,
  poisoned: Droplet, prone: Footprints, restrained: LockKeyhole, stunned: Zap, unconscious: Bed, dead: Skull, dying: HeartOff,
  marked: Crosshair, guarding: Shield, focus: CircleDot, leader: Star, objective: Flag,
}));
