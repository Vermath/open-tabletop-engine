import { gridPathLength, seedState, templateTargets, type Scene, type SceneAnnotation } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { aimArea, blankTemplate, brushFromArea, examples, hasUnmodeledMixedDamageType, templateFields } from "./aim.js";
import { TemplateArtwork } from "./art.js";
import { currentTargets, TemplateReview } from "./review.js";

const fixture = seedState();
const scene: Scene = { ...fixture.scenes[0]!, gridOrigin: { x: -3.5, y: 11.25 }, gridSize: 50 };
const token = fixture.tokens[0]!;
const origin = { x: 325, y: 375 };
const area = { id: "area", kind: "template", ...templateFields(examples.Burst), ...aimArea(scene, examples.Burst, [origin]),
  affectedTokenIds: [token.id] } as SceneAnnotation;

describe("template controls", () => {
  it("snaps both points before measuring a free drag", () => {
    const aimed = aimArea(scene, blankTemplate, [{ x: 90, y: 110 }, { x: 198, y: 133 }]);
    expect(aimed).toEqual({ points: [{ x: 96.5, y: 111.25 }, { x: 196.5, y: 111.25 }], radius: 100, snapToGrid: true });
  });

  it("snaps the origin of fixed ranges and preserves their diagonal length", () => {
    for (const brush of [examples.Frost, examples.Bolt]) {
      const aimed = aimArea(scene, brush, [origin, { x: 326, y: 376 }]);
      const [start, end] = aimed.points;
      expect(start).toEqual({ x: 346.5, y: 361.25 });
      expect(aimed.snapToGrid).toBe(false);
      expect(Math.hypot(end!.x - start!.x, end!.y - start!.y)).toBeCloseTo(Number(brush.distance) * 10);
    }
  });

  it("clips a line to the map edge without changing the aim", () => {
    const start = { x: 1150, y: 50 };
    expect(aimArea(scene, { ...examples.Bolt, snap: false }, [start, { x: 1155, y: 52 }]))
      .toMatchObject({ radius: 54, points: [start, { x: 1200, y: 70 }] });
    expect(aimArea(scene, examples.Bolt, [start]).radius).toBe(0);
  });

  it("allows a tap for a fixed burst, reusing a stored area without losing settings", () => {
    expect(area.radius).toBe(150);
    expect(brushFromArea(scene, area)).toEqual({ ...examples.Burst, snap: false });
    expect(templateTargets(scene, area, [token])).toEqual([token]);
  });

  it.each(["square", "hex-flat", "hex-pointy", "isometric", "dimetric"] as const)("puts a fixed circle handle on its %s rim", (gridType) => {
    const projected = { ...scene, gridType };
    for (const raw of [[origin], [origin, { x: 424, y: 410 }]]) {
      const { points, radius } = aimArea(projected, examples.Burst, raw);
      expect(gridPathLength(projected, points[0]!, points[1]!)).toBeCloseTo(radius);
      expect(radius).toBe(150);
    }
  });

  it("keeps a rim handle separate from the centre even when dragging out of the map", () => {
    const corner = { x: scene.width, y: 0 };
    const { points, radius } = aimArea(scene, { ...examples.Burst, snap: false }, [corner, { x: corner.x + 1, y: -1 }]);
    expect(points[0]).toEqual(corner);
    expect(gridPathLength(scene, points[0]!, points[1]!)).toBe(radius);
  });

  it("uses raw pixels without snapping on a gridless scene", () => {
    const gridless = { ...scene, gridType: "gridless" as const };
    expect(aimArea(gridless, examples.Burst, [origin])).toMatchObject({ snapToGrid: false, radius: 15 });
    expect(brushFromArea(gridless, area).distance).toBe("150");
  });

  it.each(["fire/cold", "Fire + ice", "lightning, cold", "acid and radiant"])("leaves %s to manual adjudication", (types) => {
    expect(hasUnmodeledMixedDamageType(types)).toBe(true);
    expect(hasUnmodeledMixedDamageType("cold")).toBe(false);
  });

  it("compares current and saved sets regardless of order and detects movement or lost visibility", () => {
    const b = { ...token, id: "b" };
    const both = { ...area, affectedTokenIds: [token.id, b.id] };
    expect(currentTargets(scene, both, [b, token]).stale).toBe(false);
    expect(currentTargets(scene, both, [token]).stale).toBe(true);
    expect(currentTargets(scene, both, [token, { ...b, x: 800 }]).stale).toBe(true);
    expect(currentTargets(scene, area, [token, b]).stale).toBe(true);
  });

  it("offers target review only for visible tokens and no network damage controls on Blank Canvas", () => {
    const html = renderToStaticMarkup(<TemplateReview scene={scene} area={area} tokens={[token]} local canRoll canApply
      report={() => {}} refresh={async () => {}} actions={{ setTokenTargets() {}, async resolveTemplateSaves() {},
        async rollTemplateDamage() {}, async applyTemplateDamage() {} }} />);
    expect(html).toContain(token.name);
    expect(html).toContain("Target affected");
    expect(html).not.toMatch(/Resolve saves|Apply damage|Roll damage|Check cover/);
  });

  it("only enables the GM geometry preview for a current, nonempty area", () => {
    const render = (saved: string[]) => renderToStaticMarkup(<TemplateReview scene={scene}
      area={{ ...area, affectedTokenIds: saved }} reviewer={{ sceneId: scene.id, userId: "gm", map: undefined }}
      tokens={[token]} local canRoll canApply report={() => {}} refresh={async () => {}}
      actions={{ setTokenTargets() {}, async resolveTemplateSaves() {}, async rollTemplateDamage() {}, async applyTemplateDamage() {} }} />);
    expect(render([token.id])).toContain("Check cover");
    const stale = render([]);
    expect(stale).toContain("Refresh targets");
    expect(stale).not.toContain("Check cover");
  });

  it.each(Object.values(examples))("highlights the actual $shape footprint only while aiming", (brush) => {
    const mark = { ...area, ...templateFields(brush), ...aimArea(scene, brush, [origin, { x: 500, y: origin.y }]) };
    const draw = (preview?: typeof token[]) => renderToStaticMarkup(<svg><TemplateArtwork scene={scene} annotation={mark}
      label="Example" pixel={2} preview={preview} /></svg>);
    const preview = draw([{ ...token, x: 400 }, { ...token, id: "outside", x: 1000 }]);
    expect(preview).toContain('data-in-area="1"');
    expect(preview).toContain('data-template-token="' + token.id + '"');
    expect(preview).not.toContain("outside");
    if (brush.shape === "line") expect(preview).toContain("stroke-width:50;vector-effect:none");
    expect(draw()).not.toContain("data-template-token");
  });
});
