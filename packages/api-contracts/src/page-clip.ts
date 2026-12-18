import type { Handout, MapAsset, Scene } from "./domain-types.js";

export const pageClipLimits = {
  side: 4096,
  cellsPerSide: 200,
  pixels: 8 * 1024 * 1024,
  bytes: 8 * 1024 * 1024,
  title: 160,
  caption: 4000,
} as const;

/** Only a flattened PNG and user-entered copy leave the local editor. */
export type PageClipInput = {
  width: number;
  height: number;
  pngBase64: string;
  title: string;
  expectedCampaignUpdatedAt: string;
} & ({ destination: "scene"; squareGridSize?: number } | { destination: "handout"; caption?: string });

export type PageClipResult = {
  campaignUpdatedAt: string;
  asset: MapAsset;
} & (
  | { destination: "scene"; scene: Scene }
  | { destination: "handout"; handout: Handout & Required<Pick<Handout, "visibleToUserIds" | "visibleToActorIds" | "tags" | "readByUserIds">> }
);

const size = { type: "integer", minimum: 1, maximum: pageClipLimits.side };
const revision = { type: "string", format: "date-time" };
const input = {
  width: size,
  height: size,
  pngBase64: { type: "string", minLength: 1, maxLength: Math.ceil(pageClipLimits.bytes / 3) * 4, description: "Flattened, opaque PNG as base64 without a data URL prefix." },
  title: { type: "string", minLength: 1, maxLength: pageClipLimits.title, pattern: "\\S" },
  expectedCampaignUpdatedAt: revision,
};
const result = { campaignUpdatedAt: revision, asset: { $ref: "#/components/schemas/MapAsset" } };

export const pageClipSchemas = {
  PageClipInput: {
    oneOf: [
      { type: "object", additionalProperties: false, required: [...Object.keys(input), "destination"],
        properties: { ...input, destination: { type: "string", enum: ["scene"] },
          squareGridSize: { ...size, description: "Pixels per square. Both dimensions must be whole multiples, up to 200 squares per side. Omit for a gridless map." } } },
      { type: "object", additionalProperties: false, required: [...Object.keys(input), "destination"],
        properties: { ...input, destination: { type: "string", enum: ["handout"] }, caption: { type: "string", maxLength: pageClipLimits.caption } } },
    ]
  },
  PageClipResult: {
    oneOf: [
      { type: "object", additionalProperties: false, required: [...Object.keys(result), "destination", "scene"],
        properties: { ...result, destination: { type: "string", enum: ["scene"] }, scene: { $ref: "#/components/schemas/Scene" } } },
      { type: "object", additionalProperties: false, required: [...Object.keys(result), "destination", "handout"],
        properties: { ...result, destination: { type: "string", enum: ["handout"] }, handout: { $ref: "#/components/schemas/Handout" } } },
    ]
  },
};
