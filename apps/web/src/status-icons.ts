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

export const conditionIcons = new Map(Object.entries({
  blinded: EyeOff, charmed: Sparkles, deafened: EarOff, exhaustion: Moon, frightened: Ghost,
  grappled: Link, incapacitated: Ban, invisible: Unlink, paralyzed: ZapOff, petrified: Snowflake,
  poisoned: Droplet, prone: Footprints, restrained: LockKeyhole, stunned: Zap, unconscious: Bed, dead: Skull, dying: HeartOff,
  marked: Crosshair, guarding: Shield, focus: CircleDot, leader: Star, objective: Flag,
}));
