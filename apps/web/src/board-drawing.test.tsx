import { seedState } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BoardDraft, annotationToolShowsSettings, strokeAt, type BoardStroke, type KeyboardBoardGesture } from "./board-drawing.js";
import { createPointerFrame } from "./board-pointer-frame.js";
import { examples } from "./templates/aim.js";

const fixture = seedState();
const scene = { ...fixture.scenes[0]!, gridSize: 50 };
const token = { ...fixture.tokens[0]!, x: 300, y: 350, width: 50, height: 50 };
const origin = { x: 325, y: 375 };

describe("drawing on the board", () => {
  it("keeps measurements and pings clear of settings panels", () => {
    const tools = ["ruler", "measure-circle", "measure-cone", "ping", "drawing", "template"] as const;
    expect(tools.filter(annotationToolShowsSettings)).toEqual(["drawing", "template"]);
  });

  it("keeps only the latest measurement endpoint and stops repainting when unchanged", () => {
    const pointer = createPointerFrame<BoardStroke>({ pointerId: 1, kind: "ruler", points: [origin] });
    const paint = vi.fn();
    const stop = pointer.subscribe(paint);
    for (let i = 1; i <= 32; i++) {
      const point = { x: origin.x + i, y: origin.y };
      pointer.update(strokeAt(pointer.snapshot(), point, scene.gridSize));
      pointer.update(strokeAt(pointer.snapshot(), point, scene.gridSize));
    }
    expect(paint).toHaveBeenCalledTimes(32);
    expect(pointer.snapshot().points).toEqual([origin, { x: 357, y: 375 }]);
    stop();
    pointer.update(strokeAt(pointer.snapshot(), { x: 364, y: 400 }, scene.gridSize));
    expect(paint).toHaveBeenCalledTimes(32);
    expect(pointer.snapshot().points[1]).toEqual({ x: 364, y: 400 });
  });

  it("retains curved ink and independently spaces fog samples", () => {
    const initial = { pointerId: 1, points: [origin] };
    const middle = { x: 325, y: 378 }, finish = { x: 350, y: 400 };
    const ink = strokeAt({ ...initial, kind: "drawing" }, middle, scene.gridSize);
    const fog = strokeAt({ ...initial, mode: "hide" }, middle, scene.gridSize);
    expect(strokeAt(ink, finish, scene.gridSize).points).toEqual([origin, middle, finish]);
    expect(strokeAt(fog, finish, scene.gridSize).points).toEqual([origin, finish]);
    expect(strokeAt(fog, undefined, scene.gridSize)).toBe(fog);
  });

  it("uses one target-aware draft for keyboard and pointer but hides counts without a local preview", () => {
    const pointer = createPointerFrame<BoardStroke | null>(null);
    const render = (keyboard: KeyboardBoardGesture | null, local: boolean) => renderToStaticMarkup(
      <BoardDraft pointer={pointer} keyboard={keyboard} scene={scene} annotations={[]} pixel={1}
        templateShape="circle" templateBrush={examples.Burst} preview={local ? [token] : undefined} />
    );
    expect(render(null, true)).toBe("");
    const keyboard = { kind: "template" as const, points: [origin] };
    expect(render(keyboard, true)).toContain("keyboard-preview");
    expect(render(keyboard, true)).toContain("1 in area");
    pointer.update({ ...keyboard, pointerId: 1 });
    expect(render(null, true)).toContain("1 in area");
    expect(render(null, false)).not.toMatch(/in area|data-template-token/);
    pointer.update({ mode: "reveal", pointerId: 2, points: [origin] });
    expect(render(null, false)).toContain('class="reveal"');
    pointer.update(null);
    expect(render({ kind: "fog-hide", points: [origin] }, false)).toContain('class="hide"');
  });
});
