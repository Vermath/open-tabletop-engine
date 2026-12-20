import { expect, it } from "vitest";
import { openApiSpec, routes } from "./index.js";

it("publishes the guard and layout bounds for scene artwork", () => {
  expect(routes.boardArt("scene/one")).toBe("/api/v1/scenes/scene%2Fone/tokens/art");
  const operation = openApiSpec.paths["/api/v1/scenes/{sceneId}/tokens/art"]?.post;
  expect(operation?.parameters).toContainEqual(expect.objectContaining({ name: "Idempotency-Key", required: true }));
  expect(openApiSpec.components.schemas.BoardArtInput).toMatchObject({
    additionalProperties: false, required: expect.arrayContaining(["expectedUpdatedAt", "imageAssetId", "layer", "positions"]),
    properties: { positions: { minItems: 1, maxItems: 6, uniqueItems: true } }
  });
});
