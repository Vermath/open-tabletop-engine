import { browserUuid } from "./browser-uuid.js";
import type { LibraryCatalog, LibraryCopyDraft, LibraryCopyPreview, LibraryCopyReceipt, LibraryCopyRequest } from "@open-tabletop/api-contracts";
import { ArrowLeft, ArrowRight, BookCopy, LibraryBig, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { ApiError, apiGet, apiPost } from "./api.js";
import { LibraryPicker } from "./library-copy-picker.js";
import { LibraryReceipt, LibraryReview } from "./library-copy-review.js";
import { byteLimit, copyDraft, reloadChoices, selectionInfo, type Choice } from "./library-copy-selection.js";
import { errorMessage } from "./sheet-format.js";
import "./library-copy.css";

type Props = { campaignId: string; campaignName: string; close(): void; refresh(): Promise<void>; openEncounter?(id: string): void };
type Review = { draft: LibraryCopyDraft; preview: LibraryCopyPreview };
type Attempt = { payload: LibraryCopyRequest; idempotencyKey: string };
type Step = "Loading campaigns" | "Loading library" | "Checking selection" | "Copying" | "Refreshing";

export default function LibraryCopyDialog({ campaignId, campaignName, close, refresh, openEncounter }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const [catalog, setCatalog] = useState<LibraryCatalog>();
  const [sourceId, setSourceId] = useState("");
  const [choices, choose] = useState<Choice[]>([]);
  const [credit, setCredit] = useState("");
  const [selectedOnly, showSelected] = useState(false);
  const [review, setReview] = useState<Review>();
  const [confirmed, confirm] = useState(false);
  const [attempt, setAttempt] = useState<Attempt>();
  const [receipt, setReceipt] = useState<LibraryCopyReceipt>();
  const [busy, setBusy] = useState<Step>();
  const [error, setError] = useState("");
  const [reload, setReload] = useState(false);
  const path = `/api/v1/campaigns/${encodeURIComponent(campaignId)}/library-copy`;
  const source = catalog?.sources.find((entry) => entry.id === sourceId);
  const destination = catalog?.destination.name ?? campaignName;
  const info = selectionInfo(catalog?.items ?? [], choices);
  const pending = Boolean(busy);
  const stage = receipt ? "done" : review ? "review" : source ? "select" : "start";

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    load("");
    return () => { request.current?.abort(); request.current = null; node.close(); };
  }, []);
  useLayoutEffect(() => { dialog.current?.querySelector("h2")?.focus(); }, [stage]);

  async function run(step: Step, action: (signal: AbortSignal) => Promise<void>) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(step);
    setError("");
    setReload(false);
    try { await action(controller.signal); }
    catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof ApiError && (cause.status === 403 || cause.status === 401)) {
        setCatalog(undefined);
        setSourceId("");
        choose([]);
        setCredit("");
        setReview(undefined);
        setAttempt(undefined);
        confirm(false);
      }
      setError(errorMessage(cause));
      setReload(step.startsWith("Loading") || (cause instanceof ApiError && [401, 403, 409].includes(cause.status)));
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(undefined);
      }
    }
  }

  function load(id: string) {
    void run(id ? "Loading library" : "Loading campaigns", async (signal) => {
      const next = await apiGet<LibraryCatalog>(path + (id ? "?sourceCampaignId=" + encodeURIComponent(id) : ""), { signal });
      if (signal.aborted) return;
      const preserve = sourceId === id && id !== "";
      const remaining = preserve ? reloadChoices(next.items, choices) : [];
      setCatalog(next);
      setSourceId(id);
      setReview(undefined);
      setAttempt(undefined);
      confirm(false);
      choose(remaining);
      showSelected(preserve && remaining.length > 0);
      if (!preserve) setCredit("");
      if (preserve) setError(remaining.length < choices.length
        ? "Some items are no longer available. Review the remaining selection."
        : "Library refreshed. Check the latest content before copying.");
    });
  }

  const ready = choices.length > 0 && info.bytes <= byteLimit && Boolean(credit.trim());
  function preview() {
    if (!source || !catalog || !ready || reload) return;
    const draft = copyDraft(catalog, source, choices, credit);
    void run("Checking selection", async (signal) => {
      const result = await apiPost<LibraryCopyPreview>(path + "/preview", draft, { signal });
      if (signal.aborted) return;
      setReview({ draft, preview: result });
      confirm(false);
    });
  }

  function copy() {
    if (!review || !confirmed || reload) return;
    const next = attempt ?? {
      payload: { ...review.draft, fingerprint: review.preview.fingerprint, confirmRights: true as const },
      idempotencyKey: "library-copy-" + browserUuid(),
    };
    void run("Copying", async (signal) => {
      let result: LibraryCopyReceipt;
      try {
        result = await apiPost<LibraryCopyReceipt>(path, next.payload, { idempotencyKey: next.idempotencyKey, signal });
      } catch (cause) {
        if (signal.aborted) return;
        if (!(cause instanceof ApiError) || cause.status >= 500) {
          setAttempt(next);
          setError("Copying could not be confirmed. Retry this same selection to recover the result.");
          return;
        }
        setAttempt(undefined);
        confirm(false);
        throw cause;
      }
      if (signal.aborted) return;
      setReceipt(result);
      setReview(undefined);
      setAttempt(undefined);
      choose([]);
      setCredit("");
      setBusy("Refreshing");
      try { await refresh(); }
      catch { if (!signal.aborted) setError("The copies were saved. Refresh the campaign to see them."); }
    });
  }

  const cancel = () => { if (busy !== "Copying") close(); };
  return <dialog ref={dialog} className="library-dialog" data-stage={stage} aria-label="Copy from another campaign" aria-modal="true"
    onKeyDown={(event) => event.stopPropagation()} onCancel={(event) => { event.preventDefault(); cancel(); }}>
    <header>
      <div className="library-heading">
        <LibraryBig size={23} aria-hidden="true" />
        <h2 tabIndex={-1}>{receipt ? "Copies saved" : review ? "Review copies" : "Copy from another campaign"}</h2>
      </div>
      <button type="button" className="icon-button" aria-label="Close library copy" disabled={busy === "Copying"} onClick={cancel}><X size={17} /></button>
    </header>
    {!receipt && source && <div className="library-way">
      <div><small>From</small>{review ? <strong>{source.name}</strong> : <select aria-label="Source campaign" value={sourceId} disabled={pending}
        onChange={(event) => load(event.target.value)}>
        {catalog!.sources.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </select>}</div>
      <ArrowRight size={18} aria-hidden="true" />
      <div><small>Into</small><strong>{destination}</strong></div>
    </div>}
    <div className="library-content" inert={pending}>
      {receipt ? <LibraryReceipt receipt={receipt} destination={destination}
        openEncounter={openEncounter && !error ? (id) => { close(); openEncounter(id); } : undefined} /> :
        review ? <LibraryReview preview={review.preview} choices={choices} destination={destination} confirmed={confirmed} confirm={confirm} locked={Boolean(attempt)} /> :
        catalog && source ? <LibraryPicker key={source.id} catalog={catalog} choices={choices} choose={choose} info={info}
          credit={credit} setCredit={setCredit} selectedOnly={selectedOnly} showSelected={showSelected} /> :
        <section className="library-scroll library-start">
          <h3>Bring selected items into {destination}</h3>
          <p>Choose another campaign you manage as owner or GM. Pick maps, encounter plans, handouts, journal entries, images, decks and tables. Review every copy before saving.</p>
          {catalog && !catalog.sources.length && <p>No other eligible campaigns in this workspace. Both campaigns must be active.</p>}
          {catalog?.sources.map((entry) => <button type="button" className="library-heading" key={entry.id}
            aria-label={"Open library " + entry.name} onClick={() => load(entry.id)}>
            <BookCopy size={17} aria-hidden="true" /><strong>{entry.name}</strong><ArrowRight size={16} aria-hidden="true" />
          </button>)}
        </section>}
    </div>
    {error && <div role="alert" className="library-error">
      <p>{error}</p>
      {reload && <button type="button" className="ghost-button" onClick={() => load(sourceId)}>Reload library</button>}
      {receipt && <button type="button" className="ghost-button" onClick={() => void run("Refreshing", refresh)}>Refresh campaign</button>}
    </div>}
    <footer>
      {busy ? <span role="status">{busy}…</span> : <>{
        !review && !receipt && source && choices.length > 0 && <small>{info.bytes > byteLimit ? "Reduce images to 48 MiB." :
          !credit.trim() ? "Add a source credit to review." : info.omitted ? `${info.omitted} unchecked ${info.omitted === 1 ? "link" : "links"} will be omitted.` :
            "Only selected records will be copied."}</small>
      }</>}
      <div className="library-actions">
        {!receipt && !review && <button type="button" className="ghost-button" onClick={cancel}>Cancel</button>}
        {review && !attempt && <button type="button" className="ghost-button" disabled={pending} onClick={() => {
          setReview(undefined); confirm(false); showSelected(true); if (!reload) setError("");
        }}><ArrowLeft size={15} /> Edit selection</button>}
        {receipt ? <button type="button" className="primary-button" onClick={close}>Done</button> :
          review ? <button type="button" className="primary-button" onClick={copy} disabled={pending || !confirmed || reload}>
            {attempt ? "Retry copy" : "Copy selected items"}
          </button> : source && <>
            {!selectedOnly && <button type="button" className="primary-button library-next" disabled={pending || !choices.length} onClick={() => showSelected(true)}>
              Selection ({choices.length}) <ArrowRight size={15} />
            </button>}
            <button type="button" className="primary-button library-preview" data-show={selectedOnly} disabled={pending || !ready || reload} onClick={preview}>
              Review copies <ArrowRight size={15} />
            </button>
          </>}
      </div>
    </footer>
  </dialog>;
}
