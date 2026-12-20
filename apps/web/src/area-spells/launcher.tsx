import type { AreaSpell } from "@open-tabletop/api-contracts";
import "./launcher.css";
import { areaSpellProfile, type Item } from "@open-tabletop/core";
import { Crosshair, Shield, WandSparkles } from "lucide-react";
import { createContext, useContext } from "react";
import type { ActorSheetQuickRoll } from "../actor-sheet-data.js";

export interface SpellLaunch {
  itemId: string;
  slot?: number | string;
  quickRoll?: ActorSheetQuickRoll;
}

export const SpellTable = createContext<{
  pending: number;
  replies: number;
  open(spell?: SpellLaunch): void;
} | undefined>(undefined);

/** The normal action still rolls against a single target. Only the dedicated
 * map workflow asks the GM to review a whole cast and spend its resources. */
export function AreaSpellLauncher({ item, slot, quickRoll, onLaunch }: Omit<SpellLaunch, "itemId"> & { item?: Item; onLaunch?(): void }) {
  const table = useContext(SpellTable);
  if (!table || !item || item.data.prepared === false || !areaSpellProfile(item)) return null;
  return <button type="button" className="ghost-button small" onClick={() => { onLaunch?.(); table.open({ itemId: item.id, slot, quickRoll }); }}>
    <Crosshair size={15} aria-hidden="true" /> Cast on map
  </button>;
}

export function pendingReactions(entry: AreaSpell) {
  return entry.offers?.filter(row => row.choice === undefined).length ?? 0;
}

export function PendingAreaSpells() {
  const table = useContext(SpellTable);
  if (!table?.pending) return null;
  const reactions = table.replies > 0;
  const Icon = reactions ? Shield : WandSparkles;
  const label = (reactions ? "React to spell" : "Area spells") + " · " + (table.replies || table.pending);
  return <button type="button" className="primary-button spell-inbox" onClick={() => table.open()}
    aria-live="polite" aria-haspopup="dialog" aria-label={label} title={label}>
    <Icon size={15} aria-hidden="true" />
    <span>{reactions ? "React" : "Spells"}</span>{table.replies || table.pending}
  </button>;
}
