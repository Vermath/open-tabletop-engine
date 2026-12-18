import type { CampaignMemberInfo } from "./api.js";
import { plainBuilderText } from "./builder-device-draft.js";
import { localDraftKeyForSeat } from "./table-seat.js";

export const monsterSizes = ["tiny", "small", "medium", "large", "huge", "gargantuan"];

export function only(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).every((key) => keys.includes(key));
}

export function builderText(value: unknown): value is string {
  return typeof value === "string" && plainBuilderText(value, 32_768);
}

export function builderDraftKey(kind: string, campaignId: string, seat?: CampaignMemberInfo) {
  if (!seat?.updatedAt || seat.campaignId !== campaignId ||
      !seat.permissions.includes("campaign.read") || !seat.permissions.includes("campaign.update")) return;
  return localDraftKeyForSeat(kind, seat, seat.updatedAt);
}

// Let partially written rows and separators survive typing and draft recovery.
// Only convert them to the structured API fields during an explicit review.
export function parseList(value: string): string[] {
  return [...new Set(value.split(/,|\r?\n/).map((part) => part.trim()).filter(Boolean))];
}

export function formatList(value: unknown): string {
  if (typeof value === "string") return value;
  return Array.isArray(value) ? value.filter((item) => typeof item === "string").join(", ") : "";
}

export function parseNamedFeatures(value: string) {
  return value.split(/\r?\n/).flatMap((line) => {
    const separator = line.indexOf(":");
    if (separator < 1) return [];
    const name = line.slice(0, separator).trim();
    const description = line.slice(separator + 1).trim();
    return name && description ? [{ name, description }] : [];
  });
}

export function formatNamed(value: unknown): string {
  if (typeof value === "string") return value;
  return Array.isArray(value) ? value.flatMap((item) =>
    typeof item?.name === "string" && typeof item?.description === "string" ? [`${item.name}: ${item.description}`] : []
  ).join("\n") : "";
}

export function unparsedLines(text: string, parse: (value: string) => unknown[]): number[] {
  return text.split(/\r?\n/).flatMap((line, index) => line.trim() && !parse(line).length ? [index + 1] : []);
}
