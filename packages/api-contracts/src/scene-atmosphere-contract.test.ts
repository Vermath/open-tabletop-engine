import { describe, expect, it } from "vitest";
import { openApiSpec } from "./index.js";

describe("scene weather and video maps", () => {
  it("describes structured creation, updates and clearing without a migration", () => {
    const { Scene, SceneCreateRequest, ScenePatchRequest, SceneWeather } = openApiSpec.components.schemas;
    expect(SceneWeather).toMatchObject({
      type: "object", required: ["kind", "intensity"], additionalProperties: false,
      properties: {
        kind: { enum: ["rain", "snow", "mist", "embers", "storm"] },
        intensity: { type: "integer", minimum: 1, maximum: 100 },
      },
    });
    const weather = { $ref: "#/components/schemas/SceneWeather" };
    expect(Scene.required).not.toContain("weather");
    for (const schema of [Scene, SceneCreateRequest]) expect(schema.properties).toMatchObject({ weather });
    expect(ScenePatchRequest.properties).toMatchObject({ weather: { anyOf: [weather, { type: "null" }] } });
    const daylight = { $ref: "#/components/schemas/SceneDaylight" };
    expect(openApiSpec.components.schemas.SceneDaylight).toMatchObject({ type: "string", enum: ["day", "dusk", "night"] });
    expect(Scene.required).not.toContain("daylight");
    for (const schema of [Scene, SceneCreateRequest]) expect(schema.properties).toMatchObject({ daylight });
    expect(ScenePatchRequest.properties).toMatchObject({ daylight: { anyOf: [daylight, { type: "null" }] } });
  });

  it("documents both raw upload types and inspected video dimensions", () => {
    const { MapAsset, AssetVideoMetadata } = openApiSpec.components.schemas;
    expect(MapAsset.properties).toMatchObject({ video: { $ref: "#/components/schemas/AssetVideoMetadata" } });
    expect(AssetVideoMetadata).toMatchObject({
      required: ["width", "height", "durationMs"], additionalProperties: false,
      properties: {
        width: { type: "integer", minimum: 1, maximum: 4096 },
        height: { type: "integer", minimum: 1, maximum: 4096 },
        durationMs: { type: "integer", minimum: 1, maximum: 300_000 },
      },
    });
    const upload = openApiSpec.paths["/api/v1/campaigns/{campaignId}/assets/upload"]?.post;
    const binary = { schema: { type: "string", format: "binary" } };
    expect(upload?.requestBody).toMatchObject({ content: { "video/webm": binary, "video/mp4": binary } });
  });
});
