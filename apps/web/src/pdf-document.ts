/** Opens a PDF in this browser. Nothing is uploaded, and the worker comes from this web bundle.
 * Loading from bytes avoids URLs, and no viewer, links, forms, attachments or scripting layer are created. */
export async function openPdfDocument(file: File, signal: AbortSignal) {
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
    return { pdf, document, close };
  } catch (error) {
    close();
    signal.throwIfAborted();
    if (error instanceof pdf.PasswordException) throw new Error("Choose a PDF you can export without password protection.");
    throw new Error("Cannot read this PDF. Choose a different file or a photo of the page.");
  } finally { signal.removeEventListener("abort", close); }
}
