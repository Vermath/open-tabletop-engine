import { pageClipLimits, type PageClipInput } from "@open-tabletop/api-contracts/page-clip";
import { cover, fullPage, highlighter, inkColors, pageSize, type Mark, type PageEdit, type Size } from "./page-clip-geometry.js";

export type PagePreview = Size & { png: Blob; reduced: boolean; squareGridSize?: number };

export function canvasFor({ width, height }: Size) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function opaqueCanvas(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("This device cannot prepare a page image.");
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return context;
}

function paintMark(ctx: CanvasRenderingContext2D, mark: Mark) {
  ctx.save();
  if (mark.tool === "ink") {
    const start = mark.points[0]!;
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    for (const { x, y } of mark.points) ctx.lineTo(x, y);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = mark.color;
    ctx.lineWidth = mark.width;
    ctx.stroke();
  } else if (mark.tool === "label") {
    ctx.translate(mark.point.x, mark.point.y);
    ctx.rotate(mark.turns * Math.PI / 2);
    ctx.font = `700 ${mark.height}px system-ui, sans-serif`;
    ctx.textBaseline = "top";
    ctx.fillStyle = mark.color;
    ctx.lineWidth = Math.max(2, mark.height / 7);
    ctx.lineJoin = "round";
    ctx.strokeStyle = mark.color === inkColors.Ivory ? cover : "white";
    ctx.strokeText(mark.text, 0, 0);
    ctx.fillText(mark.text, 0, 0);
  } else {
    if (mark.tool === "highlight") {
      ctx.globalAlpha = .5;
      ctx.globalCompositeOperation = "multiply";
      ctx.fillStyle = highlighter;
    } else {
      ctx.globalAlpha = 1;
      ctx.fillStyle = cover;
    }
    const { x, y, width, height } = mark.box;
    ctx.fillRect(x, y, width, height);
  }
  ctx.restore();
}

/** Edit and review use one drawing path. Clip bounds and mask edges are integer
 * pixels. No vector layers, metadata or pixels beyond those bounds are exported. */
export function paintPage(canvas: HTMLCanvasElement, paper: HTMLCanvasElement, state: PageEdit, crop: boolean) {
  const bounds = crop ? state.crop : fullPage(pageSize(paper, state.turns));
  canvas.width = bounds.width;
  canvas.height = bounds.height;
  const ctx = opaqueCanvas(canvas);
  ctx.translate(-bounds.x, -bounds.y);
  ctx.save();
  if (state.turns === 1) ctx.translate(paper.height, 0);
  if (state.turns === 2) ctx.translate(paper.width, paper.height);
  if (state.turns === 3) ctx.translate(0, paper.width);
  ctx.rotate(state.turns * Math.PI / 2);
  ctx.drawImage(paper, 0, 0);
  ctx.restore();
  for (const mark of state.marks) paintMark(ctx, mark);
}

function asPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((blob) =>
    blob ? resolve(blob) : reject(new Error("This page could not be encoded. Try a smaller crop.")), "image/png"));
}

/** Keep only the raster chunks of the PNG produced by our opaque canvas. */
export async function rasterChunks(encoded: Blob): Promise<Blob> {
  const bytes = await encoded.arrayBuffer();
  const view = new DataView(bytes);
  const parts: BlobPart[] = [bytes.slice(0, 8)];
  for (let offset = 8; offset + 12 <= bytes.byteLength;) {
    const end = offset + view.getUint32(offset) + 12;
    if (end > bytes.byteLength) break;
    const kind = String.fromCharCode(...new Uint8Array(bytes, offset + 4, 4));
    if (kind === "IHDR" || kind === "IDAT" || kind === "IEND") parts.push(bytes.slice(offset, end));
    if (kind === "IEND") return new Blob(parts, { type: "image/png" });
    offset = end;
  }
  throw new Error("The image encoder did not finish this page. Try a smaller crop.");
}

export async function previewPage(paper: HTMLCanvasElement, state: PageEdit, signal: AbortSignal): Promise<PagePreview> {
  const rendered = canvasFor(state.crop);
  paintPage(rendered, paper, state, true);
  return encodePreview(rendered, signal);
}

/** Accept only a disposable, flattened canvas. A reduced photo still needs
 * whole pixels per square, even if its original cell size was odd. */
export async function encodePreview(rendered: HTMLCanvasElement, signal: AbortSignal, squareGridSize?: number): Promise<PagePreview> {
  let output = rendered;
  try {
    signal.throwIfAborted();
    let png = await asPng(output);
    if (png.size > pageClipLimits.bytes) {
      signal.throwIfAborted();
      // Only resample the flattened image, so hidden pixels cannot bleed into
      // the export around a redaction when a large photograph is reduced.
      const step = squareGridSize ?? 2;
      const half = Math.max(1, Math.floor(step / 2));
      output = canvasFor({ width: Math.max(1, Math.floor(rendered.width / step) * half), height: Math.max(1, Math.floor(rendered.height / step) * half) });
      if (squareGridSize) squareGridSize = half;
      opaqueCanvas(output).drawImage(rendered, 0, 0, output.width, output.height);
      png = await asPng(output);
    }
    signal.throwIfAborted();
    if (png.size > pageClipLimits.bytes) throw new Error("The clipping is larger than 8 MiB. Select a smaller area.");
    return { width: output.width, height: output.height, png: await rasterChunks(png), reduced: output !== rendered, squareGridSize };
  } finally {
    output.width = 0;
    rendered.width = 0;
  }
}

export async function clipPayload(preview: PagePreview, destination: "scene" | "handout", title: string, caption: string, expectedCampaignUpdatedAt: string): Promise<PageClipInput> {
  const pngBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]!);
    reader.onerror = () => reject(new Error("The clipping could not be read. Prepare a fresh preview."));
    reader.readAsDataURL(preview.png);
  });
  const shared = { title: title.trim(), width: preview.width, height: preview.height, pngBase64, expectedCampaignUpdatedAt };
  return destination === "handout" ? { ...shared, destination, caption: caption.trim() }
    : { ...shared, destination, squareGridSize: preview.squareGridSize };
}
