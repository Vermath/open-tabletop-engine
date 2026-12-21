import type { CampaignSearchResultType } from "@open-tabletop/core";
export type { CampaignSearchResult } from "@open-tabletop/core";

export interface CampaignSearchDestination {
  workspace: "live" | "prep";
  tab: "actors" | "compendium" | "worlds" | "handouts" | "journal" | "memory" | "chat" | "combat";
}

const renderedCampaignSearchAnchorTypes = new Set<CampaignSearchResultType>(["journal", "handout", "memory", "chat", "roll"]);

export function campaignSearchAnchorId(type: CampaignSearchResultType, id: string): string {
  return `campaign-search-${type}-${encodeURIComponent(id)}`;
}

export function campaignSearchTypeHasRenderedAnchor(type: CampaignSearchResultType): boolean {
  return renderedCampaignSearchAnchorTypes.has(type);
}

export function campaignSearchDestination(type: CampaignSearchResultType): CampaignSearchDestination {
  if (type === "compendium") return { workspace: "live", tab: "compendium" };
  if (type === "world") return { workspace: "prep", tab: "worlds" };
  if (type === "scene" || type === "actor" || type === "item") return { workspace: "prep", tab: "actors" };
  if (type === "journal") return { workspace: "prep", tab: "journal" };
  if (type === "handout") return { workspace: "live", tab: "handouts" };
  if (type === "memory") return { workspace: "prep", tab: "memory" };
  if (type === "encounter") return { workspace: "live", tab: "combat" };
  return { workspace: "live", tab: "chat" };
}
