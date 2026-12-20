import { seedState, setDoorConcealed, type Scene, type Wall } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BoardStructureHandles, BoardWallLayer } from "../board-layers.js";
import { previewDoorWalls } from "../door-preview.js";
import { TokenSightPreview } from "../token-sight-preview.js";
import { Drawing } from "./drawing.js";
import { fitPortal, problem, setBarrierKind, update } from "./edit.js";
import { GeometryInspector } from "./inspector.js";
import { reviewGeometry } from "./review.js";

const line: Wall = { id: "retaining", kind: "wall", x1: 400, x2: 400, y1: 100, y2: 500, blocksVision: true, blocksMovement: true };
const scene: Scene = { ...seedState().scenes[0]!, gridSize: 50, width: 800, height: 600, walls: [line], lights: [] };
const visible = fitPortal(scene, line, { x: 400, y: 240 }, "door", 70).geometry;
const secret = setDoorConcealed({ ...visible.walls[1]!, locked: true, playerAccess: "ask" }, true);
const draft = update(visible, secret, false).geometry;
const noop = () => {};
const inspect = (geometry: typeof draft, manager = true) => renderToStaticMarkup(
  <GeometryInspector geometry={geometry} scene={scene} join feature={geometry.walls[1]} canManageDoors={manager} width={70}
    onProbe={noop} onChange={noop} onSelect={noop} />,
);

describe("secret door authoring", () => {
  it("only shows concealment to managers and keeps access and lock editable while concealed", () => {
    expect(inspect(visible, false)).not.toContain("Secret door");
    expect(inspect(visible)).toContain("Secret door");
    const html = inspect(draft);
    for (const detail of ["Players see a solid wall", "Secret door 2", "Lock door", "Once revealed", "Ask GM", "closed and locked"]) {
      expect(html).toContain(detail);
    }
    for (const contradictory of ["Open door", "Blocks movement", "Sight direction"]) expect(html).not.toContain(contradictory);
    expect(setBarrierKind(secret, "window")).not.toHaveProperty("concealed");
    expect(problem(scene, { ...draft, walls: [{ ...secret, open: true }] })).toContain("secret doors");
    expect(reviewGeometry(scene, scene, draft, []).patch).toMatchObject({ expectedUpdatedAt: scene.updatedAt, walls: draft.walls });
  });

  it("shows the GM a distinct symbol with a separate reveal action on a compact board", () => {
    const controls = renderToStaticMarkup(<BoardStructureHandles compact walls={draft.walls} lights={[]} width={800} height={600}
      selectedWallId={secret.id} selectedLightId={undefined}
      handlers={{ selectWall: noop, selectLight: noop, setLightAnimation: noop, togglePortal: noop }} />);
    expect(controls).toContain('aria-label="Select secret door"');
    expect(controls).toContain(">Reveal door<");
    expect(controls).not.toContain("double-click");
    expect(controls).not.toContain("Unlock door");
    expect(renderToStaticMarkup(<Drawing geometry={draft} unit={1} />)).toContain("door-glyph secret");
    expect(renderToStaticMarkup(<BoardWallLayer width={800} height={600} walls={draft.walls} />)).toContain("door-glyph secret");
  });

  it("previews a continuous span without a door glyph, end grips or metadata in Sight and sentry previews", () => {
    const preview = previewDoorWalls(draft);
    expect(preview.walls).toEqual([{ ...line, id: secret.id }]);
    expect(previewDoorWalls(preview)).toBe(preview);
    const token = seedState().tokens[0]!;
    const rehearsal = renderToStaticMarkup(<TokenSightPreview scene={{ ...scene, ...draft }} token={token} tokens={[token]} />);
    expect(rehearsal).toContain('data-kind="wall"');
    for (const html of [rehearsal,
      renderToStaticMarkup(<Drawing geometry={preview} unit={1} />),
      renderToStaticMarkup(<BoardWallLayer width={800} height={600} walls={preview.walls} />)]) {
      for (const clue of ["door-glyph", 'data-kind="door"', "secret", "geometry-latch"]) expect(html).not.toContain(clue);
    }
    expect(draft.walls[1]).toEqual(secret);
  });
});
