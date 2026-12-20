import { Radar } from "lucide-react";
import { createContext, useContext } from "react";
import type { SceneAnnotation } from "@open-tabletop/core";

export const CombatZoneTable = createContext<{
  live: boolean; open(annotationId?: string): void; count: number; triggers: number;
} | undefined>(undefined);

export function WatchTemplate({ area }: { area: SceneAnnotation }) {
  const table = useContext(CombatZoneTable);
  if (!table?.live || !area.templateDamageFormula || !area.templateDamageType || !area.templateSaveAbility || !area.templateSaveDc) return null;
  return <button type="button" className="ghost-button" onClick={() => table.open(area.id)}>Watch area</button>;
}

export function WatchedAreas() {
  const table = useContext(CombatZoneTable);
  if (!table?.live || !table.count) return null;
  const title = (table.triggers ? "Area saves" : "Watched areas") + " · " + (table.triggers || table.count);
  return <button className={(table.triggers ? "primary-button" : "ghost-button") + " spell-inbox"} type="button"
    onClick={() => table.open()} aria-live="polite" aria-label={title} title={title} aria-haspopup="dialog">
    <Radar size={15} aria-hidden="true" /><span>{table.triggers ? "Area saves" : "Areas"}</span>{table.triggers || table.count}
  </button>;
}
