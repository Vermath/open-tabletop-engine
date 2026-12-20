import { describe, expect, it } from "vitest";
import { runSaveBenchmark } from "./save-benchmark.js";

describe("durable mutation benchmark", () => {
  it.each(["sqlite", "file"] as const)("measures committed changes with a fresh %s reader", async (kind) => {
    const result = await runSaveBenchmark(kind, { warmups: 1, tokenMoves: 2, actorHpChanges: 2 });
    expect(result.movement).toMatchObject({ count: 2, route: "PATCH /api/v1/tokens/tok_valen" });
    expect(result.hp).toMatchObject({ count: 2, route: expect.stringMatching(/^POST .*\/combat-vitals$/) });
    for (const route of [result.movement, result.hp]) {
      expect(route.flush.max).toBeGreaterThan(0);
      expect(route.total.max).toBeGreaterThanOrEqual(route.flush.max);
    }
  });
});
