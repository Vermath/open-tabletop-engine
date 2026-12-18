import type { Actor } from "@open-tabletop/core";
import type { CampaignMemberInfo } from "./api.js";
import { useDevicePreference } from "./device-preference.js";
import { devicePreferenceKeyForSeat } from "./table-seat.js";

export const sheetViews = ["stats", "loadout", "actions", "compendium"] as const;
export const loadoutFilters = {
  all: "All loadout",
  equipped: "Equipped gear",
  consumable: "Consumables",
  magic: "Spells and talents",
};
type SheetView = (typeof sheetViews)[number];
export type ActorLoadoutFilter = keyof typeof loadoutFilters;

/** Only remember the visible tab and filter. Search text, target selection,
 * pending actions, roll options and purchases belong to the current editor. */
export function useActorSheetPreferences(seat: CampaignMemberInfo | undefined, actor: Actor | undefined) {
  function key(kind: string) {
    if (!actor?.id || !actor.createdAt || actor.campaignId !== seat?.campaignId || !seat.permissions.includes("actor.read")) return;
    return devicePreferenceKeyForSeat(kind, seat, actor.id, actor.createdAt, actor.systemId);
  }
  const [sheetView, setSheetView] = useDevicePreference<SheetView>(key("sheet-tab"), "stats",
    (value): value is SheetView => sheetViews.some((view) => view === value));
  const [loadoutFilter, setLoadoutFilter] = useDevicePreference<ActorLoadoutFilter>(key("sheet-filter"), "all",
    (value): value is ActorLoadoutFilter => typeof value === "string" && Object.hasOwn(loadoutFilters, value));
  return { sheetView, setSheetView, loadoutFilter, setLoadoutFilter };
}
