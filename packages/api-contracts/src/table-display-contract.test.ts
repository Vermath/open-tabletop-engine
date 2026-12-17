import { describe, expect, it } from "vitest";
import { openApiSpec, routes } from "./index.js";

describe("table display contract", () => {
  it("exposes one authenticated read, with no scene or user override", () => {
    expect(routes.campaignTableDisplay("a/b")).toBe("/api/v1/campaigns/a%2Fb/table-display");
    const path = openApiSpec.paths["/api/v1/campaigns/{campaignId}/table-display"];
    expect(Object.keys(path ?? {})).toEqual(["get"]);
    expect(path?.get?.parameters?.map((param) => param.name)).toEqual(["campaignId"]);
    expect(path?.get?.description).toContain("scene.update");
    const { TableDisplayResponse, TableDisplayBoard } = openApiSpec.components.schemas;
    expect(TableDisplayResponse.required).toEqual(["readOnly", "campaignId"]);
    expect(TableDisplayResponse.additionalProperties).toBe(false);
    expect(TableDisplayBoard.required).toEqual(["scene", "vision", "tokens", "assets"]);
    expect(TableDisplayBoard.additionalProperties).toBe(false);
    const params = openApiSpec.paths["/api/v1/assets/{assetId}/blob"]?.get?.parameters ?? [];
    expect(params.find((param) => param.name === "tableDisplay")).toMatchObject({ in: "query", required: false, schema: { enum: ["true"] } });
  });
});
