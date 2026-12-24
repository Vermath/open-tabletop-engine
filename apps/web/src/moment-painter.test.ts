import { momentKinds, momentLooks, type MapMoment, type MomentMark } from "@open-tabletop/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { momentWords } from "./hit-numbers.js";
import { momentColors, momentDurationMs, paintMoment } from "./moment-painter.js";
import { momentSound } from "./moment-sounds.js";
import type { Brush } from "./spell-painter.js";

const mark = (result: MomentMark["result"], down?: true): MomentMark => ({ at: { x: 100, y: 60 }, size: 50, result, ...(down && { down }) });
const moment = (patch: Partial<MapMoment> = {}): MapMoment => ({ kind: "bolt", look: "fire", sceneId: "s", from: { x: 10, y: 10 }, marks: [mark("hit")], ...patch });

/** Counts strokes and fills, and refuses a coordinate that isn't a number. */
function brush() {
  let marks = 0, depth = 0;
  const ctx = new Proxy({}, {
    get: (_, name) => (...args: unknown[]) => {
      if (args.some((value) => typeof value === "number" && !Number.isFinite(value))) throw new Error(String(name) + " got " + args.join());
      if (name === "stroke" || name === "fill" || name === "fillRect") marks++;
      if (name === "save") depth++;
      if (name === "restore") depth--;
      return name === "createRadialGradient" ? { addColorStop() {} } : undefined;
    },
    set: () => true,
  }) as unknown as Brush;
  return { ctx, painted: () => marks, depth: () => depth };
}

describe("map moment painting", () => {
  beforeAll(() => vi.stubGlobal("Path2D", class { moveTo() {} lineTo() {} closePath() {} arc() {} }));
  afterAll(() => vi.unstubAllGlobals());

  it("paints every kind and look, then ends", () => {
    for (const kind of momentKinds) for (const look of momentLooks) {
      const piece = moment({ kind, look, marks: ["hit", "critical", "miss", "heal", "touch"].map((result) => mark(result as MomentMark["result"], result === "hit" || undefined)) });
      const during = brush(), after = brush();
      for (let ms = 0; ms < momentDurationMs(piece); ms += 90) paintMoment(during.ctx, piece, 7, ms, 50);
      paintMoment(after.ctx, piece, 7, momentDurationMs(piece) + 400, 50);
      expect(during.painted(), kind + " " + look).toBeGreaterThan(0);
      expect(during.depth()).toBe(0);
      expect(after.painted(), kind + " " + look).toBe(0);
    }
    expect(Object.keys(momentColors).sort()).toEqual([...momentLooks].sort());
  });

  it("stays longer for several rays and for a creature that drops", () => {
    expect(momentDurationMs(moment({ marks: [mark("hit"), mark("hit"), mark("miss")] }))).toBeGreaterThan(momentDurationMs(moment()));
    expect(momentDurationMs(moment({ marks: [mark("hit", true)] }))).toBeGreaterThan(momentDurationMs(moment()));
  });

  it("names a miss and a critical when the blow lands", () => {
    const words = momentWords(moment({ marks: [mark("miss"), mark("hit"), mark("critical")] }), "id");
    expect(words.map(({ word }) => word)).toEqual(["miss", "critical"]);
    expect(words[1]!.delay).toBeGreaterThan(words[0]!.delay);
    expect(momentWords(moment({ kind: "burst" }), "id")).toEqual([]);
  });

  it("gives each moment a short, bounded sound", () => {
    for (const kind of momentKinds) for (const look of momentLooks) {
      const layers = momentSound(moment({ kind, look, marks: Array.from({ length: 48 }, () => mark("critical", true)) }));
      expect(layers.length).toBeLessThan(32);
      expect(layers.length).toBeGreaterThan(0);
      expect(Math.max(...layers.map(({ at, lasts }) => at + lasts))).toBeLessThan(3);
    }
    expect(momentSound(moment({ marks: [mark("miss")] })).length).toBeLessThan(momentSound(moment()).length);
  });
});
