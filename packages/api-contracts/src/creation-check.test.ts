import { describe, expect, it } from "vitest";
import { openApiSpec } from "./index.js";

describe("unconfirmed creations", () => {
  it.each(["card-decks", "rollable-tables", "systems/{systemId}/characters"])("publishes check-only semantics for %s", (suffix) => {
    const op = openApiSpec.paths["/api/v1/campaigns/{campaignId}/" + suffix]?.post;
    expect(op?.parameters).toEqual(expect.arrayContaining([
      expect.objectContaining({ in: "header", name: "Idempotency-Key", required: true }),
      expect.objectContaining({ in: "header", name: "X-OTTE-Replay-Only", required: false, schema: { type: "string", enum: ["1"] } }),
    ]));
    expect(op?.responses["409"]).toBeDefined();
  });
});
