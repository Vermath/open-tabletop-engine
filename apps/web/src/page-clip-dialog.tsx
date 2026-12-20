import { pageClipLimits, type PageClipInput, type PageClipResult } from "@open-tabletop/api-contracts/page-clip";
import { createId } from "@open-tabletop/core";
import { ArrowLeft, ArrowRight, BookOpen, Camera, Download, FileUp, LockKeyhole, Map as MapIcon, Scissors, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { apiPost, ApiError } from "./api.js";
import { PageClipCanvas } from "./page-clip-canvas.js";
import { editPage, firstEdits, travel, type PageEdit, type PageHistory } from "./page-clip-geometry.js";
import { openPageSource, type LocalPageSource } from "./page-clip-input.js";
import { clipPayload, previewPage, type PagePreview } from "./page-clip-output.js";
import { firstTool, PageClipTools, PagePicker } from "./page-clip-tools.js";
import { PhotoMapEditor } from "./photo-map/editor.js";
import { fullPhoto, photoLayout, type PhotoGrid } from "./photo-map/projection.js";
import { countPhotoGrid, previewPhoto } from "./photo-map/render.js";
import { errorMessage, formatStorageBytes } from "./sheet-format.js";
import { isStaleWriteError } from "./shared-mutation.js";
import "./page-clip.css";

type Props = {
  campaignId: string;
  campaignUpdatedAt: string;
  access: { scene: boolean; handout: boolean };
  squareMap?: boolean;
  close(): void;
  saved(result: PageClipResult): void;
  refresh(): Promise<void>;
};
type EditingPage = { paper: HTMLCanvasElement; number: number; history: PageHistory; grid?: PhotoGrid };
type Review = PagePreview & { url: string; revision: string };
type Attempt = { payload: PageClipInput; key: string };
type Busy = "Opening file" | "Loading page" | "Counting squares" | "Preparing preview" | "Saving" | "Refreshing";
type Destination = PageClipInput["destination"];

function SourcePicker({ choose, compact }: { choose(file: File): void; compact: boolean }) {
  return <>
    <label className={compact ? "page-clip-file ghost-button" : "page-clip-file page-clip-drop"}>
      <input type="file" aria-label="Open PDF or photo" accept=".pdf,application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => {
        const next = event.target.files?.[0];
        event.target.value = "";
        if (next) choose(next);
      }} />
      <FileUp size={compact ? 15 : 26} aria-hidden="true" />
      {compact ? "Replace file" : <>
        <strong>Choose a PDF or photo</strong>
        <span>Drop a file here or browse this device</span>
        <small>PDF, JPEG, PNG or WebP · Up to 48 MiB</small>
      </>}
    </label>
    {!compact && <label className="page-clip-file ghost-button">
      <input type="file" aria-label="Take a photo" capture="environment" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
        const next = event.target.files?.[0];
        event.target.value = "";
        if (next) choose(next);
      }} />
      <Camera size={17} aria-hidden="true" /> Take a photo
    </label>}
  </>;
}

function ReviewImage({ preview }: { preview: Review }) {
  const [actualSize, setActualSize] = useState(false);
  const [guides, setGuides] = useState(false);
  const { width, height, squareGridSize: cell } = preview;
  const image = <img src={preview.url} alt={cell ? "Straightened map" : "Flattened clipping"} width={width} height={height} />;
  return <section className="page-clip-art" aria-label="Final image">
    <div className="page-clip-stage" data-actual={actualSize}>
      {cell ? <div className="photo-map-result" data-guides={guides} style={{
        "--photo-width": width + "px", "--photo-ratio": width / height,
        "--photo-step": `${100 * cell / width}% ${100 * cell / height}%`
      } as CSSProperties}>{image}</div> : image}
    </div>
    <div className="page-clip-bar photo-map-preview-bar">
      <strong>{width} × {height} px · {formatStorageBytes(preview.png.size)}</strong>
      <div className="page-clip-group">
        {cell && <button type="button" className="ghost-button" aria-pressed={guides} onClick={() => setGuides(!guides)}>Check grid</button>}
        <button type="button" className="ghost-button" aria-pressed={actualSize} onClick={() => setActualSize(!actualSize)}>
          {actualSize ? "Fit preview" : "Actual size"}
        </button>
      </div>
    </div>
    <p>{preview.reduced && "Reduced to fit the upload limit. "}{cell ?
      "Check the edges for private details. The grid guides stay out of the PNG." :
      "This PNG contains only the visible pixels. Check cropped edges, covered details and labels."}</p>
  </section>;
}

export default function PageClipDialog({ campaignId, campaignUpdatedAt, access, close, saved, refresh, squareMap }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const labelRef = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const source = useRef<LocalPageSource | null>(null);
  const otherPages = useRef(new Map<number, { edit: PageEdit; grid?: PhotoGrid }>());
  const [page, setPage] = useState<EditingPage>();
  const [settings, setSettings] = useState(firstTool);
  const [preview, setPreview] = useState<Review>();
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [destination, setDestination] = useState<Destination>(access.handout ? "handout" : "scene");
  const [retry, setRetry] = useState<Attempt>();
  const [busy, setBusy] = useState<Busy>();
  const [error, setError] = useState("");
  const canSave = access.handout || access.scene;
  const stale = Boolean(preview && campaignUpdatedAt !== preview.revision && !retry);
  const name = source.current?.name;
  const pending = Boolean(busy);
  const editing = Boolean(source.current && !preview);
  const heading = squareMap ? "Straighten photo" : "Clip a page";

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => { request.current?.abort(); source.current?.close(); element.close(); };
  }, []);
  useLayoutEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview?.url]);

  async function run(step: Busy, action: (signal: AbortSignal) => Promise<void>) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(step);
    setError("");
    try { await action(controller.signal); }
    catch (cause) { if (!controller.signal.aborted) setError(errorMessage(cause)); }
    finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(undefined);
    }
  }

  function select(number: number, file?: File) {
    if (preview) return;
    void run(file ? "Opening file" : "Loading page", async (signal) => {
      const next = file ? await openPageSource(file, signal) : source.current!;
      let paper: HTMLCanvasElement;
      try {
        paper = await next.render(number, signal);
        signal.throwIfAborted();
      } catch (error) {
        if (file) {
          if (!source.current && next.pages > 1 && !signal.aborted) source.current = next;
          else next.close();
        }
        throw error;
      }
      if (file) {
        source.current?.close();
        source.current = next;
        otherPages.current.clear();
        setTitle("");
        setCaption("");
      } else if (page) {
        otherPages.current.set(page.number, { edit: page.history.now, grid: page.grid });
      }
      const history = firstEdits(paper);
      const prior = otherPages.current.get(number);
      if (prior) history.now = prior.edit;
      if (page) page.paper.width = 0;
      setSettings(firstTool);
      setPage({ paper, number, history, grid: squareMap ? prior?.grid ?? fullPhoto(paper) : undefined });
    });
  }

  function update(history: PageHistory) {
    if (!page || pending || preview) return;
    setPage({ ...page, history });
    setError("");
  }

  function shortcuts(event: KeyboardEvent<HTMLDialogElement>) {
    if (!page || squareMap || !editing || pending || !(event.ctrlKey || event.metaKey) || event.target instanceof HTMLInputElement) return;
    const key = event.key.toLowerCase();
    if (key !== "y" && key !== "z") return;
    event.preventDefault();
    update(travel(page.history, key === "y" || event.shiftKey));
  }

  function review() {
    if (!page) return;
    void run("Preparing preview", async (signal) => {
      const rendered = page.grid ? await previewPhoto(page.paper, page.grid, signal) : await previewPage(page.paper, page.history.now, signal);
      signal.throwIfAborted();
      setPreview({ ...rendered, url: URL.createObjectURL(rendered.png), revision: campaignUpdatedAt });
    });
  }

  function countSquares() {
    const grid = page?.grid;
    if (!page || !grid) return;
    void run("Counting squares", async (signal) => {
      const counted = await countPhotoGrid(page.paper, grid, signal);
      signal.throwIfAborted();
      setPage({ ...page, grid: counted });
    });
  }

  function save() {
    if (!preview || stale || !title.trim() || !access[destination]) return;
    void run("Saving", async (signal) => {
      const attempt = retry ?? {
        payload: await clipPayload(preview, destination, title, caption, preview.revision), key: createId("clip")
      };
      signal.throwIfAborted();
      try {
        const result = await apiPost<PageClipResult>(`/api/v1/campaigns/${encodeURIComponent(campaignId)}/page-clips`, attempt.payload, { idempotencyKey: attempt.key });
        if (!signal.aborted) saved(result);
      } catch (cause) {
        if (signal.aborted) return;
        if (isStaleWriteError(cause)) {
          setRetry(undefined);
          setBusy("Refreshing");
          await refresh();
          setError("The campaign changed. Review this clipping against the latest campaign before saving.");
        } else if (!(cause instanceof ApiError) || cause.status >= 500) {
          setRetry(attempt);
          setError("The save could not be confirmed. Retry this exact clipping to recover the result.");
        } else {
          setRetry(undefined);
          throw cause;
        }
      }
    });
  }

  function cancel() { if (busy !== "Saving") close(); }
  const fileName = title.trim().replace(/[^\p{L}\p{N}._ -]/gu, "").replace(/^[. ]+|[. ]+$/g, "") || "Clipping";
  return <dialog className="page-clip-dialog" data-open={Boolean(source.current)} ref={dialog} aria-label={heading} aria-modal="true"
    onCancel={(event) => { event.preventDefault(); cancel(); }} onKeyDown={shortcuts}
    onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
    onDrop={(event) => {
      event.preventDefault();
      event.stopPropagation();
      const file = event.dataTransfer.files[0];
      if (file && !preview) select(1, file);
    }}>
    <header>
      <div className="page-clip-group"><Scissors size={21} aria-hidden="true" />
        <div><h2>{preview ? (squareMap ? "Map preview" : "Page preview") : heading}</h2>
          {name && <p title={name}>{source.current?.kind} · {name}</p>}
        </div>
      </div>
      <button className="icon-button" aria-label={squareMap ? "Close photo map" : "Close page clipping"} type="button" onClick={cancel} disabled={busy === "Saving"}><X size={17} /></button>
    </header>
    {!source.current ? <div className="page-clip-entry" inert={pending}>
      {squareMap && <p>Turn a tilted photo or scan into a playable square grid. Lay the map flat and include all four corners.</p>}
      <SourcePicker compact={false} choose={(file) => select(1, file)} />
      <p>Use material you own or have permission to share. Your original stays on this device. {squareMap ?
        "Review the corrected image before creating a separate inactive scene." :
        "Crop one page, cover spoilers and preview the image before saving."}</p>
    </div> : preview ? <div className="page-clip-work" inert={pending}>
      <ReviewImage preview={preview} />
      <section className="page-clip-tools" aria-label="Save options">
        <h3>{squareMap ? "Save this map" : canSave ? "Save this clipping" : "Download this clipping"}</h3>
        {preview.squareGridSize && <p>{preview.width / preview.squareGridSize} × {preview.height / preview.squareGridSize} squares · {preview.squareGridSize} px per square</p>}
        {access.scene && access.handout && <div className="page-clip-destination" role="group" aria-label="Destination">
          <button type="button" aria-pressed={destination === "handout"} disabled={Boolean(retry)} onClick={() => setDestination("handout")}><BookOpen size={16} /> Handout</button>
          <button type="button" aria-pressed={destination === "scene"} disabled={Boolean(retry)} onClick={() => setDestination("scene")}><MapIcon size={16} /> Map</button>
        </div>}
        <label className="page-clip-field">{canSave ? "Title" : "Download name"}<input type="text" value={title} maxLength={pageClipLimits.title}
          placeholder={squareMap ? "Name this map" : "Name this clipping"} disabled={Boolean(retry)} onChange={(event) => setTitle(event.target.value)} /></label>
        {access.handout && destination === "handout" && <label className="page-clip-field">Caption (optional)
          <textarea rows={4} value={caption} disabled={Boolean(retry)} maxLength={pageClipLimits.caption} onChange={(event) => setCaption(event.target.value)} />
        </label>}
        <div className="page-clip-note">
          <strong><LockKeyhole size={14} aria-hidden="true" />{!canSave ? "Local only" : destination === "handout" ? "GM only" : "Inactive scene"}</strong>
          <p>{!canSave ? "Save this image to your device." : destination === "handout" ?
            "Show it to selected players from the saved handout. Only the image, title and caption go to the campaign." :
            squareMap ? "Only the corrected map and its settings go to Prep. The active scene stays on the table." :
            "A gridless map will be ready in Prep. The active scene stays on the table."}</p>
        </div>
      </section>
    </div> : <>
      <div className="page-clip-source page-clip-bar" inert={pending}>
        {source.current.pages > 1 ? <PagePicker key={page?.number} pages={source.current.pages} page={page?.number ?? 1} go={select} /> :
          <span>One page · Local editing</span>}
        <SourcePicker compact choose={(file) => select(1, file)} />
      </div>
      {!page && <div className="page-clip-entry"><p>Choose another page above or replace this file.</p></div>}
      {page && <div className="page-clip-work" inert={pending}>
        {page.grid ? <PhotoMapEditor key={page.number} paper={page.paper} grid={page.grid} count={countSquares}
          change={(grid) => { if (!pending) { setPage({ ...page, grid }); setError(""); } }} /> : <>
        <PageClipCanvas paper={page.paper} key={page.number} state={page.history.now} {...settings}
          apply={(next) => update(editPage(page.history, next))} needLabel={() => labelRef.current?.focus()} />
        <PageClipTools paper={page.paper} history={page.history} undo={(redo) => update(travel(page.history, redo))}
          apply={(next) => update(editPage(page.history, next))} settings={settings} setSettings={setSettings} labelRef={labelRef} />
        </>}
      </div>}
    </>}
    {(error || stale) && <div className="page-clip-error" role="alert">
      <p>{error || "The campaign changed while you reviewed this page."}</p>
      {preview && stale && <button className="ghost-button" type="button" disabled={pending} onClick={() => {
        setError(""); setPreview({ ...preview, revision: campaignUpdatedAt });
      }}>Use latest campaign</button>}
    </div>}
    <footer>
      {busy && <span role="status">{busy}…</span>}
      {preview && !retry && <button type="button" className="ghost-button" disabled={pending} onClick={() => {
        setError(""); setPreview(undefined);
      }}><ArrowLeft size={15} /> Edit</button>}
      <div className="page-clip-group">
        {preview && <a className={canSave ? "ghost-button" : "primary-button"} href={preview.url} download={fileName + ".png"}>
          <Download size={15} /> Download PNG
        </a>}
        {preview && canSave && <button type="button" className="primary-button" disabled={pending || !title.trim() || stale || !access[destination]} onClick={save}>
          {retry ? "Retry save" : destination === "handout" ? "Save handout" : "Create map"}
        </button>}
        {!preview && <button type="button" className="ghost-button" disabled={busy === "Saving"} onClick={cancel}>Cancel</button>}
        {editing && <button type="button" disabled={pending || !page || Boolean(page.grid && photoLayout(page.paper, page.grid).error)}
          className="primary-button" onClick={review}>Preview <ArrowRight size={15} /></button>}
      </div>
    </footer>
  </dialog>;
}
