import type { BoardArtInput, BoardArtResult } from "@open-tabletop/api-contracts";
import { expect, expectTypeOf, it } from "vitest";
import { OpenTabletopClient } from "./index.js";

it("sends one retryable board art command to the encoded scene route", async () => {
  const input: BoardArtInput = {
    expectedUpdatedAt: "2026-09-02T00:00:00Z", imageAssetId: "asset_coin",
    layer: "map", width: 50, height: 50, positions: [{ x: 20, y: 30 }, { x: 70, y: 30 }]
  };
  const client = new OpenTabletopClient("https://api.test", {
    fetch: async (url, init) => {
      expect(String(url)).toBe("https://api.test/api/v1/scenes/scene%2Fone/tokens/art");
      expect(init?.method).toBe("POST");
      expect(new Headers(init?.headers).get("Idempotency-Key")).toBe("coins-in-vault");
      expect(init?.body).toBe(JSON.stringify(input));
      return Response.json({ tokens: [{ id: "coin_a" }, { id: "coin_b" }], sceneUpdatedAt: "2026-09-02T00:00:01Z" });
    }
  });
  const placed = await client.placeBoardArt("scene/one", input, "coins-in-vault");
  expectTypeOf(placed).toEqualTypeOf<BoardArtResult>();
  expect(placed.tokens.map(({ id }) => id)).toEqual(["coin_a", "coin_b"]);
});
