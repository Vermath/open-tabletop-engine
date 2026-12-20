import { pageClipLimits } from "@open-tabletop/api-contracts/page-clip";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import PageClipDialog from "../page-clip-dialog.js";
import { PhotoMapEditor } from "./editor.js";
import { fullPhoto, gridLines, moveCorner, photoLayout, project, turnPhoto, type PhotoGrid } from "./projection.js";
import { processPhoto, straighten, suggestSquares, type PhotoPixels } from "./raster.js";

const photo = { width: 192, height: 216 };
const grid: PhotoGrid = {
  columns: 8, rows: 6, corners: [{ x: 32, y: 16 }, { x: 152, y: 16 }, { x: 176, y: 200 }, { x: 16, y: 200 }]
};
function layoutOf(paper = photo, selection = grid) {
  const result = photoLayout(paper, selection);
  if ("error" in result) throw Error(result.error);
  return result;
}

function pixels(width: number, height: number, rgb: (x: number, y: number) => number[]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...rgb(x, y), 255], (y * width + x) * 4);
  return { width, height, data };
}

function at(raster: PhotoPixels, x: number, y: number) {
  const index = (Math.floor(y) * raster.width + Math.floor(x)) * 4;
  return [...raster.data.slice(index, index + 4)];
}

describe("photo to square map", () => {
  it("gives the local camera, PDF and photo inputs the same preview gate with no title or upload yet", () => {
    const html = renderToStaticMarkup(<PageClipDialog squareMap access={{ scene: true, handout: false }}
      campaignId="a" campaignUpdatedAt="now" close={vi.fn()} saved={vi.fn()} refresh={vi.fn()} />);
    expect(html).toContain('aria-label="Straighten photo"');
    expect(html).toContain('capture="environment"');
    expect(html).toContain("Your original stays on this device");
    expect(html).not.toContain("Create map");
    const editing = renderToStaticMarkup(<PhotoMapEditor paper={photo as HTMLCanvasElement} grid={grid} change={vi.fn()} count={vi.fn()} />);
    expect(editing.match(/data-corner="/g)).toHaveLength(4);
    expect(editing).toContain('aria-label="Nudge right"');
    expect(editing).toContain("Shift for ten");
  });

  it("projects a photographed grid with converging edges using a true homography", () => {
    const { matrix } = layoutOf();
    for (const u of [0, .2, .5, .75, 1]) for (const v of [0, .125, .5, .875, 1]) {
      const p = project(matrix, u, v);
      expect(p.x).toBeCloseTo((32 + 120 * u - 20 * v) / (1 - v / 4), 9);
      expect(p.y).toBeCloseTo((16 + 134 * v) / (1 - v / 4), 9);
    }
    expect(project(matrix, .5, .5).y).not.toBeCloseTo(108);
    const { fine, bold } = gridLines(matrix, grid);
    expect(fine.match(/M/g)).toHaveLength(10);
    expect(bold.match(/M/g)).toHaveLength(2);
  });

  it("recovers every tile centre and inset corner without pulling private red margins across slanted edges", () => {
    const color = (i: number, j: number) => [12 + 24 * i, 8 + 35 * j, 241];
    const source = pixels(photo.width, photo.height, (x, y) => {
      const v = (y + .5 - 16) / (134 + (y + .5) / 4);
      const u = ((x + .5) * (1 - v / 4) - 32 + 20 * v) / 120;
      return u >= 0 && u < 1 && v >= 0 && v < 1 ? color(Math.floor(u * 8), Math.floor(v * 6)) : [255, 0, 0];
    });
    const result = straighten({ source, grid });
    const cell = result.squareGridSize;
    expect(result.width).toBe(8 * cell);
    expect(result.height).toBe(6 * cell);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 6; j++) {
      for (const dx of [.2, .5, .8]) for (const dy of [.2, .5, .8]) {
        expect(at(result, (i + dx) * cell, (j + dy) * cell)).toEqual([...color(i, j), 255]);
      }
    }
    expect(result.data.every((byte, i) => i % 4 !== 2 || byte === 241)).toBe(true);
  });

  it("counts printed axes independently of the current settings, even through perspective, noise or a missing line", () => {
    const zoom = 3;
    const corners = grid.corners.map(({ x, y }) => ({ x: zoom * x, y: zoom * y })) as PhotoGrid["corners"];
    const selection = { corners, columns: 1, rows: 90 };
    for (const [columns, rows, light, missing] of [[8, 6, true, 0], [21, 17, false, 7], [12, 26, true, 3]] as const) {
      const source = pixels(photo.width * zoom, photo.height * zoom, (x, y) => {
        const py = (y + .5) / zoom, px = (x + .5) / zoom;
        const v = (py - 16) / (134 + py / 4);
        const u = (px * (1 - v / 4) - 32 + 20 * v) / 120;
        const line = (n: number, span: number) => Math.abs(n - Math.round(n)) * span < 1.15 && Math.round(n) !== missing;
        const gridLine = line(u * columns, 420 / columns) || line(v * rows, 550 / rows);
        const value = (gridLine === light ? 207 : 58) + (x * 33 + y * 13) % 41;
        return [value, value, value];
      });
      expect(suggestSquares({ source, grid: selection })).toEqual({ columns, rows });
      expect(suggestSquares({ source, grid: turnPhoto(selection) })).toEqual({ columns: rows, rows: columns });
    }
  });

  it("refuses counts on blank, striped or partially cropped art", () => {
    for (const value of [
      () => 168,
      (x: number) => x % 32 < 2 ? 65 : 225,
      (x: number, y: number) => (x + 16) % 32 < 2 || y % 20 < 2 ? 65 : 225
    ]) {
      const source = pixels(384, 240, (x, y) => Array(3).fill(value(x, y)));
      expect(() => processPhoto({ source, grid: fullPhoto(source), count: true })).toThrow(/No regular grid/);
    }
  });

  it("uses pixel centres for aligned maps and rotates without interpolation or orientation drift", () => {
    const source = pixels(128, 96, (x, y) => [x, y, (x + y) % 255]);
    const original = { ...fullPhoto(source), columns: 4, rows: 3 };
    const result = straighten({ source, grid: original });
    expect(result.squareGridSize).toBe(32);
    expect(Buffer.from(result.data).equals(Buffer.from(source.data))).toBe(true);
    const right = turnPhoto(original);
    const rotated = straighten({ source, grid: right });
    expect([rotated.width, rotated.height]).toEqual([96, 128]);
    for (const [x, y] of [[0, 0], [95, 127], [67, 48]] as const) {
      expect(at(rotated, x, y)).toEqual(at(source, y, 95 - x));
    }
    expect(turnPhoto(turnPhoto(turnPhoto(right)))).toEqual(original);
  });

  it("rejects crossed, concave, collapsed, out-of-page or nonfinite selections and malformed image buffers", () => {
    for (const [x, y] of [[17, 200], [180, 212], [101, 140], [-1, 4], [Infinity, NaN], [151, 16]] as const) {
      expect(photoLayout(photo, moveCorner(grid, 0, { x, y })).error).toMatch(/clockwise/);
    }
    for (const columns of [0, 2.1, 201, NaN]) expect(photoLayout(photo, { ...grid, columns }).error).toMatch(/squares/);
    expect(() => straighten({ source: { ...photo, data: new Uint8ClampedArray(10) }, grid })).toThrow(/dimensions/);
    expect(grid.corners[0]).toEqual({ x: 32, y: 16 });
  });

  it("sizes huge, panoramic and rotated maps to exact cells inside the upload pixel budget", () => {
    const scan = { width: 4096, height: 2048 };
    for (const [columns, rows] of [[200, 200], [60, 2], [7, 91], [3, 3], [1, 2], [2, 1]] as const) {
      const { width, height, squareGridSize: cell } = layoutOf(scan, { ...fullPhoto(scan), columns, rows });
      expect(Number.isInteger(cell)).toBe(true);
      expect(Math.max(width, height)).toBeLessThanOrEqual(pageClipLimits.side);
      expect(width * height).toBeLessThanOrEqual(pageClipLimits.pixels);
      expect([width / cell, height / cell]).toEqual([columns, rows]);
    }
  });
});
