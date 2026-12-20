import { describe, expect, it } from "vitest";
import { libraryCopyLimits, openApiSpec, routes } from "./index.js";

describe("selected campaign library copy", () => {
  it("distinguishes browsing, private preview and an idempotent approval", () => {
    const path = "/api/v1/campaigns/{campaignId}/library-copy";
    expect(routes.libraryCopy("south/bay")).toBe("/api/v1/campaigns/south%2Fbay/library-copy");
    expect(routes.libraryCopyPreview("south/bay")).toBe(routes.libraryCopy("south/bay") + "/preview");
    const catalog = openApiSpec.paths[path]?.get;
    const preview = openApiSpec.paths[path + "/preview"]?.post;
    const copy = openApiSpec.paths[path]?.post;
    expect(catalog?.parameters).toContainEqual(expect.objectContaining({ name: "sourceCampaignId", required: false, in: "query" }));
    expect(preview?.requestBody).toMatchObject({ content: { "application/json": { schema: { $ref: "#/components/schemas/LibraryCopyDraft" } } } });
    expect(copy?.parameters).toContainEqual(expect.objectContaining({ name: "Idempotency-Key", required: true, in: "header" }));
    expect(copy?.responses["201"]).toMatchObject({ content: { "application/json": { schema: { $ref: "#/components/schemas/LibraryCopyReceipt" } } } });
  });

  it("requires two campaign revisions, per-item revisions, attribution and explicit permission", () => {
    const { LibraryCopyDraft, LibraryCopyRequest } = openApiSpec.components.schemas;
    expect(LibraryCopyDraft.required).toEqual(["sourceCampaignId", "expectedSourceUpdatedAt", "expectedUpdatedAt", "selection", "credit"]);
    expect(LibraryCopyRequest.required).toEqual([...LibraryCopyDraft.required, "fingerprint", "confirmRights"]);
    expect(LibraryCopyRequest.additionalProperties).toBe(false);
    expect(LibraryCopyRequest.properties).toMatchObject({
      confirmRights: { enum: [true] }, selection: {
        minItems: 1, maxItems: libraryCopyLimits.records,
        items: { additionalProperties: false, required: ["id", "kind", "expectedUpdatedAt"] },
      },
    });
  });
});
