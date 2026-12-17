import { describe, expect, it } from "vitest";
import { openApiSpec, routes } from "./index.js";

describe("level commands and projections", () => {
  it("requires a revision and an idempotent paired command for every passage edit", () => {
    const post = openApiSpec.paths["/api/v1/scenes/{sceneId}/levels"]?.post;
    expect(routes.sceneLevels("floor/one")).toBe("/api/v1/scenes/floor%2Fone/levels");
    expect(post?.parameters).toContainEqual(expect.objectContaining({ in: "header", name: "Idempotency-Key", required: true }));
    expect(post?.requestBody).toMatchObject({ content: { "application/json": { schema: { $ref: "#/components/schemas/SceneLevelCommand" } } } });
    const { SceneLevelCommand } = openApiSpec.components.schemas;
    expect(SceneLevelCommand.oneOf).toHaveLength(4);
    for (const schema of SceneLevelCommand.oneOf) {
      expect(schema.required).toContain("expectedUpdatedAt");
      expect(schema.additionalProperties).toBe(false);
    }
    expect(SceneLevelCommand.oneOf[0]!.required).toEqual(expect.arrayContaining(["entry", "exit", "destinationSceneId", "expectedDestinationUpdatedAt"]));
  });

  it("keeps legacy scenes optional and prevents leaking remote floor identity through choices or acknowledgements", () => {
    const { Scene, ScenePatchRequest, SceneCreateRequest, SceneLevelOffer, SceneLevelResult, VisionSnapshot } = openApiSpec.components.schemas;
    expect(Scene.required).not.toContain("levels");
    expect(Scene.properties).toMatchObject({ levels: { $ref: "#/components/schemas/SceneLevels" }, occupiedLevel: { readOnly: true } });
    for (const request of [ScenePatchRequest, SceneCreateRequest]) {
      expect(request.properties).not.toHaveProperty("levels");
      expect(request.properties).not.toHaveProperty("occupiedLevel");
    }
    expect(VisionSnapshot.properties).toMatchObject({ levelOffers: { type: "array", items: { $ref: "#/components/schemas/SceneLevelOffer" } } });
    expect(Object.keys(SceneLevelOffer.properties).sort()).toEqual(["kind", "label", "linkId", "tokenId"]);
    expect(Object.keys(SceneLevelResult.properties).sort()).toEqual(["action", "movedCount"]);
  });
});
