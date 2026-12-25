import type { Dnd5eSrdCharacterOriginOptions, DndCampaignOrigins } from "@open-tabletop/system-sdk";
import { dndCampaignOrigins } from "@open-tabletop/system-sdk";
import { dndCustomContentPayload, isDndCustomContentItem } from "./campaign-compendium.js";
import type { StateStore } from "./store.js";

const kinds = new Set(["class", "subclass", "species", "background", "feat", "spell"]);

/** What the GM's own content adds to the guided creator. Players choose from it. Only the GM's content routes change it. */
export function campaignCharacterOptions(store: StateStore, campaignId: string): DndCampaignOrigins | undefined {
  const entries = store.state.items.filter((item) => kinds.has(item.type) && isDndCustomContentItem(item, campaignId)).map((item) => dndCustomContentPayload(item).entry);
  return entries.length ? dndCampaignOrigins(entries) : undefined;
}

/** A campaign can change or drop its own entries later, so a sheet built from them is never held to the bundled rules. */
export function usesCampaignOptions(templateId: string, options: Dnd5eSrdCharacterOriginOptions): boolean {
  return [templateId, ...Object.values(options).flat()].some((value) => typeof value === "string" && value.startsWith("campaign-item:"));
}
