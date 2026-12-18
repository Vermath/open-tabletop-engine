import { rasterSize } from "./page-clip-geometry.js";
import { canvasFor, opaqueCanvas } from "./page-clip-output.js";

export type LocalPageSource = {
  name: string;
  kind: "PDF" | "Photo";
  pages: number;
  render(page: number, signal: AbortSignal): Promise<HTMLCanvasElement>;
  close(): void;
};

const fileLimit = 48 * 1024 * 1024;

export async function openPageSource(file: File, signal: AbortSignal): Promise<LocalPageSource> {
  signal.throwIfAborted();
  if (!file.size || file.size > fileLimit) throw new Error("Choose a non-empty PDF or photo up to 48 MiB.");
  const header = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  signal.throwIfAborted();
  const tag = String.fromCharCode(...header);
  if (tag.startsWith("%PDF-")) return openPdf(file, signal);
  const image = tag.startsWith("\x89PNG\r\n\x1a\n") || tag.startsWith("\xff\xd8\xff") ||
    (tag.startsWith("RIFF") && tag.slice(8, 12) === "WEBP");
  if (!image) throw new Error("Choose a PDF, JPEG, PNG or WebP file.");
  return {
    kind: "Photo", name: file.name, pages: 1, close() {},
    async render(_, renderSignal) {
      renderSignal.throwIfAborted();
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
        throw new Error("The photo could not be decoded. Export it as PNG or JPEG and try again.");
      });
      try {
        renderSignal.throwIfAborted();
        const canvas = canvasFor(rasterSize(bitmap));
        const context = opaqueCanvas(canvas);
        context.imageSmoothingQuality = "high";
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        return canvas;
      } finally { bitmap.close(); }
    }
  };
}

/** The worker comes from this web bundle. Loading from bytes avoids URLs,
 * and no viewer, links, forms, attachments or scripting layer are created. */
async function openPdf(file: File, signal: AbortSignal): Promise<LocalPageSource> {
  const [pdf, worker, bytes] = await Promise.all([
    import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url"), file.arrayBuffer()
  ]);
  signal.throwIfAborted();
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdf.getDocument({
    data: new Uint8Array(bytes), disableRange: true, disableStream: true, disableAutoFetch: true,
    enableXfa: false, useWorkerFetch: false, useWasm: false, stopAtErrors: true,
    maxImageSize: 40_000_000, canvasMaxAreaInBytes: 64 * 1024 * 1024,
  });
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    void task.destroy().catch(() => undefined);
  }
  signal.addEventListener("abort", close, { once: true });
  try {
    const document = await task.promise;
    signal.throwIfAborted();
    if (!document.numPages) throw new Error("No pages");
    return {
      name: file.name, kind: "PDF", pages: document.numPages, close,
      async render(number, renderSignal) {
        renderSignal.throwIfAborted();
        const page = await document.getPage(number);
        try {
          renderSignal.throwIfAborted();
          const base = page.getViewport({ scale: 1 });
          const size = rasterSize(base, 2.5);
          const viewport = page.getViewport({ scale: Math.min(size.width / base.width, size.height / base.height) });
          const canvas = canvasFor(size);
          opaqueCanvas(canvas);
          const render = page.render({ canvas, viewport, annotationMode: pdf.AnnotationMode.DISABLE, background: "white" });
          const cancel = () => render.cancel();
          renderSignal.addEventListener("abort", cancel, { once: true });
          try {
            await render.promise;
            renderSignal.throwIfAborted();
            return canvas;
          } finally { renderSignal.removeEventListener("abort", cancel); }
        } catch {
          renderSignal.throwIfAborted();
          throw new Error("This page could not be rendered. Choose another page or a photo of the section.");
        } finally { page.cleanup(); }
      }
    };
  } catch (error) {
    close();
    signal.throwIfAborted();
    if (error instanceof pdf.PasswordException) throw new Error("Choose a PDF you can export without password protection.");
    throw new Error("Cannot read this PDF. Choose a different file or a photo of the page.");
  } finally { signal.removeEventListener("abort", close); }
}
