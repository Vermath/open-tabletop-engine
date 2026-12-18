import { pageClipLimits } from "@open-tabletop/api-contracts/page-clip";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import PageClipDialog from "./page-clip-dialog.js";
import {
  completeStroke, cover, cropField, editPage, firstEdits, fullPage, inkColors, maxMarks, onPaper,
  pageSize, rasterSize, rectangle, rotatePage, travel, type ClipTool, type PageEdit,
} from "./page-clip-geometry.js";
import { openPageSource } from "./page-clip-input.js";
import { paintPage, rasterChunks } from "./page-clip-output.js";

const paper = { width: 1500, height: 900 };
const path = [{ x: 640, y: 350 }, { x: 715, y: 390 }];
const stroke = (state: PageEdit, tool: ClipTool, text = "  South Quay  ") =>
  completeStroke(state, paper, tool, path, inkColors.Ruby, text, 4);
const tinyPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQCKj4DwADhAHwaWoWWwAAAABJRU5ErkJggg==", "base64");

describe("one-page clipping", () => {
  it("prepares a single local PDF, photo or camera input even for download-only readers", () => {
    const markup = renderToStaticMarkup(<PageClipDialog campaignId="camp" campaignUpdatedAt="2026-01-01T00:00:00Z"
      access={{ handout: false, scene: false }} saved={vi.fn()} refresh={vi.fn()} close={vi.fn()} />);
    expect(markup).toContain('aria-label="Clip a page"');
    expect(markup).toContain('capture="environment"');
    expect(markup).toContain("application/pdf,image/jpeg,image/png,image/webp");
    expect(markup).toContain("Your original stays on this device");
    expect(markup).not.toContain("Save handout");
  });

  it("sniffs local files, rejects disguised unsupported formats and respects cancellation", async () => {
    const { signal } = new AbortController();
    await expect(openPageSource(new File([], "empty.pdf"), signal)).rejects.toThrow(/48 MiB/);
    await expect(openPageSource(new File(["<svg />"], "fake.png", { type: "image/png" }), signal)).rejects.toThrow(/JPEG/);
    const source = await openPageSource(new File([tinyPng], "sample"), signal);
    expect(source).toMatchObject({ kind: "Photo", pages: 1 });
    await expect(source.render(1, AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    await expect(openPageSource(new File(["%PDF-"], "cancelled.pdf"), AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    source.close();
  });

  it("keeps local sources within the pixel and side limits before drawing", () => {
    expect(rasterSize({ width: 576, height: 360 }, 2.5)).toEqual({ width: 1440, height: 900 });
    expect(rasterSize({ width: 1, height: 8192 })).toEqual({ width: 1, height: pageClipLimits.side });
    const square = rasterSize({ width: 15_000, height: 15_000 });
    expect(square.width).toBe(square.height);
    expect(square.width * square.height).toBeLessThanOrEqual(pageClipLimits.pixels);
    for (const width of [0, -5, Infinity, NaN]) expect(() => rasterSize({ width, height: 2 })).toThrow(/dimensions/);
  });

  it("bounds reversed pointer rectangles and numeric crop fields to whole pixels", () => {
    const box = fullPage(paper);
    expect(rectangle(onPaper({ x: 8000, y: 729.7 }, paper), onPaper({ x: -3, y: 20.3 }, paper)))
      .toEqual({ x: 0, y: 20, width: 1500, height: 710 });
    expect(cropField(box, "height", NaN, paper)).toBe(box);
    expect(cropField(box, "width", -1, paper).width).toBe(1);
    const left = cropField(box, "x", 300.3, paper);
    expect(left).toEqual({ x: 300, width: 1200, y: 0, height: 900 });
    expect(cropField(left, "y", 999, paper)).toEqual({ ...left, y: 899, height: 1 });
    expect(cropField(left, "width", 1600, paper)).toBe(left);
  });

  it("rotates the crop, covers, ink, highlighting and labels together without drift", () => {
    const tools: ClipTool[] = ["crop", "mask", "ink", "highlight", "label"];
    const state = tools.reduce((next, tool) => stroke(next, tool), firstEdits(paper).now);
    const right = rotatePage(paper, state, true);
    expect(pageSize(paper, right.turns)).toEqual({ width: 900, height: 1500 });
    expect(right.crop).toEqual({ x: 510, y: 640, width: 40, height: 75 });
    expect(right.marks[0]).toEqual({ tool: "mask", box: right.crop });
    expect(right.marks[1]).toMatchObject({ tool: "ink", points: [{ x: 550, y: 640 }, { x: 510, y: 715 }] });
    expect(right.marks[2]).toEqual({ tool: "highlight", box: right.crop });
    expect(right.marks[3]).toMatchObject({ tool: "label", point: { x: 510, y: 715 }, turns: 1, text: "South Quay" });
    expect(rotatePage(paper, right, false)).toEqual(state);
    expect([1, 2, 3].reduce((next) => rotatePage(paper, next, true), right)).toEqual(state);
  });

  it("limits history and marks, skips empty text, and clears redo history after a new change", () => {
    let history = firstEdits(paper);
    expect(stroke(history.now, "label", "  ")).toBe(history.now);
    expect(travel(history, false)).toBe(history);
    for (let i = 0; i < maxMarks; i++) history = editPage(history, stroke(history.now, "mask"));
    expect(history.prior).toHaveLength(80);
    expect(stroke(history.now, "ink")).toBe(history.now);
    expect(stroke(history.now, "crop").crop).toEqual(rectangle(path[0]!, path[1]!));
    const undone = travel(history, false);
    expect(undone.now.marks).toHaveLength(maxMarks - 1);
    expect(travel(undone, true)).toEqual(history);
    expect(editPage(undone, stroke(undone.now, "label")).later).toEqual([]);
  });

  it("paints an opaque cover after cropping and drawing the source on an opaque canvas", () => {
    const calls: unknown[] = [];
    const ctx = {
      save() {}, restore() {}, rotate() {}, translate: vi.fn(), fillStyle: "", globalAlpha: 0,
      drawImage() { calls.push("page"); },
      fillRect(...box: number[]) { calls.push([this.fillStyle, this.globalAlpha, ...box]); },
    };
    const canvas = { width: 0, height: 0, getContext: vi.fn(() => ctx) };
    const state = stroke(stroke(firstEdits(paper).now, "crop"), "mask");
    paintPage(canvas as unknown as HTMLCanvasElement, paper as HTMLCanvasElement, state, true);
    expect(canvas).toMatchObject({ width: 75, height: 40 });
    expect(canvas.getContext).toHaveBeenCalledWith("2d", { alpha: false });
    expect(ctx.translate).toHaveBeenCalledWith(-640, -350);
    expect(calls).toEqual([["white", 0, 0, 0, 75, 40], "page", [cover, 1, 640, 350, 75, 40]]);
  });

  it("strips ancillary metadata and trailing bytes and refuses a truncated PNG", async () => {
    const text = Buffer.from("Author\0private filename");
    const chunk = Buffer.alloc(12 + text.length);
    chunk.writeUInt32BE(text.length, 0);
    chunk.write("tEXt", 4);
    text.copy(chunk, 8);
    const encoded = new Blob([tinyPng.subarray(0, 33), chunk, tinyPng.subarray(33), "extra bytes"]);
    const result = await rasterChunks(encoded);
    expect(result.type).toBe("image/png");
    expect(Buffer.from(await result.arrayBuffer())).toEqual(tinyPng);
    await expect(rasterChunks(new Blob([tinyPng.subarray(0, -1)]))).rejects.toThrow(/encoder/);
  });
});
