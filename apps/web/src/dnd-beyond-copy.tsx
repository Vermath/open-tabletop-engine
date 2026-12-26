import type { BeyondBookInfo, BeyondCopyFile, BeyondCopyInfo, BookReadingInfo, DndCustomContentKind } from "@open-tabletop/api-contracts";
import { useEffect, useId, useRef, useState } from "react";
import { apiDelete, apiGet, apiPost } from "./api.js";
import { downloadBlob, formatDateTime } from "./browser-output.js";
import { browserUuid } from "./browser-uuid.js";
import { countText } from "./dnd-mechanics-text.js";

type Props = {
  campaignId: string;
  /** The AI started on one of the copied books. */
  onStarted(book: BookReadingInfo): void;
  onStatus(message: string): void;
};

const pollMs = 2_000;
const listLimit = 8;
/** Keeps each uploaded part well below what a server in front of the API usually lets through. */
const partCharacters = 12 * 1024 * 1024;
const kindsOf = (book: BeyondBookInfo) => Object.keys(book.counts) as DndCustomContentKind[];
export const leftToBuild = (book: BeyondBookInfo, kinds: readonly DndCustomContentKind[], withIncluded: boolean) =>
  kinds.reduce((sum, kind) => sum + (book.counts[kind] ?? 0) - (withIncluded ? 0 : book.included[kind] ?? 0), 0);

/** A big file goes to the server in several requests. */
export function fileParts(file: BeyondCopyFile, limit = partCharacters): BeyondCopyFile[] {
  const parts: BeyondCopyFile[] = [];
  let size = Infinity;
  for (const book of file.books) {
    if (size + book.data.length > limit) { parts.push({ ...file, books: [] }); size = 0; }
    parts.at(-1)!.books.push(book);
    size += book.data.length;
  }
  return parts;
}

export function BeyondBook({ book, busy, onBuild }: { book: BeyondBookInfo; busy: boolean; onBuild(kinds: DndCustomContentKind[], withIncluded: boolean): void }) {
  const [off, setOff] = useState<ReadonlySet<DndCustomContentKind>>(new Set());
  const [withIncluded, setWithIncluded] = useState(false);
  const all = kindsOf(book), kinds = all.filter((kind) => !off.has(kind));
  const known = leftToBuild(book, all, true) - leftToBuild(book, all, false), left = leftToBuild(book, kinds, withIncluded);
  const toggle = (kind: DndCustomContentKind) => {
    const next = new Set(off);
    if (!next.delete(kind)) next.add(kind);
    setOff(next);
  };
  return <details className="homebrew-part"><summary>{book.name}<small>{countText(book.counts)}</small></summary>
    <fieldset className="homebrew-part-body" disabled={busy}>
      <legend className="sr-only">What to build from {book.name}</legend>
      {all.map((kind) => <label className="check-row" key={kind}><input type="checkbox" checked={!off.has(kind)} onChange={() => toggle(kind)} />{countText({ [kind]: book.counts[kind] })}</label>)}
      {known > 0 && <label className="check-row"><input type="checkbox" checked={withIncluded} onChange={() => setWithIncluded(!withIncluded)} />Also build the {known} the app already has</label>}
      <button type="button" className="primary-button small" disabled={!left} onClick={() => onBuild(kinds, withIncluded)}>{left ? "Build " + left + " with the AI" : "Nothing left to build"}</button>
    </fieldset>
  </details>;
}

export function DndBeyondCopy({ campaignId, onStarted, onStatus }: Props) {
  const heading = useId();
  const base = "/api/v1/campaigns/" + encodeURIComponent(campaignId) + "/dnd/beyond-copy";
  const [copy, setCopy] = useState<BeyondCopyInfo>();
  const [connecting, setConnecting] = useState(false);
  const [cookie, setCookie] = useState("");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(listLimit);
  const [busy, setBusy] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState("");
  const live = useRef(true);
  /** When the saved copy was made as a running one began, to tell a finished copy from one that a restart ended. */
  const before = useRef<{ copiedAt?: string }>(undefined);
  const key = () => "beyond-copy-" + browserUuid();
  const failed = (error: unknown) => { if (live.current) setMessage(error instanceof Error ? error.message : "That didn’t work. Try again."); };

  function show(next: BeyondCopyInfo) {
    if (!live.current) return;
    setCopy(next);
    if (next.copying) before.current ??= { copiedAt: next.copiedAt };
    else if (before.current) {
      if (next.copiedAt !== before.current.copiedAt) onStatus("Your D&D Beyond copy is saved on this server.");
      else if (!next.problem) setMessage("The copy ended before it was done. Start it again.");
      before.current = undefined;
    }
  }
  async function load(signal?: AbortSignal) {
    try { show(await apiGet<BeyondCopyInfo>(base, { signal })); }
    catch (error) { if (!signal?.aborted) failed(error); }
  }
  useEffect(() => {
    live.current = true;
    const controller = new AbortController();
    void load(controller.signal);
    return () => { live.current = false; controller.abort(); };
  }, [base]);
  const copying = Boolean(copy?.copying);
  useEffect(() => {
    if (!copying) return;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, pollMs);
    return () => window.clearInterval(timer);
  }, [copying, base]);

  async function run(name: string, work: () => Promise<void>) {
    if (busy) return;
    setBusy(name);
    setMessage("");
    setDeleting(false);
    try { await work(); }
    catch (error) { failed(error); }
    finally { if (live.current) setBusy(""); }
  }
  async function begin(signIn: string) {
    show(await apiPost<BeyondCopyInfo>(base, { cookie: signIn }, { idempotencyKey: key() }));
    if (live.current) setConnecting(false);
  }
  const start = () => run("start", () => {
    setCookie("");
    return begin(cookie);
  });
  const desktop = window.otteDesktop;
  const signIn = () => run("sign-in", async () => {
    const answer = await desktop?.signInToBeyond?.();
    if (answer?.problem) throw new Error(answer.problem);
    if (answer?.cookie) await begin(answer.cookie);
  });
  const stop = () => run("stop", async () => {
    before.current = undefined;
    show(await apiDelete<BeyondCopyInfo>(base + "/run", { idempotencyKey: key() }));
  });
  const remove = () => run("delete", async () => {
    show(await apiDelete<BeyondCopyInfo>(base, { idempotencyKey: key() }));
  });
  const download = () => run("download", async () => {
    const file = await apiGet<BeyondCopyFile>(base + "/file");
    downloadBlob("dndbeyond-copy-" + file.copiedAt.slice(0, 10) + ".json", new Blob([JSON.stringify(file)], { type: "application/json" }));
  });
  const upload = (chosen: File) => run("upload", async () => {
    let file: BeyondCopyFile | undefined;
    try { file = JSON.parse(await chosen.text()) as BeyondCopyFile; } catch { /* Said below. */ }
    if (file?.format !== "open-tabletop-dndbeyond-copy" || !Array.isArray(file.books) || !file.books.every((book) => typeof book?.data === "string")) throw new Error("This file isn’t a D&D Beyond copy.");
    const parts = fileParts(file);
    if (!parts.length) throw new Error("There are no books in this file.");
    for (const part of parts) show(await apiPost<BeyondCopyInfo>(base + "/file", part, { idempotencyKey: key() }));
    onStatus(file.books.length + (file.books.length === 1 ? " book" : " books") + " added to your D&D Beyond copy.");
  });
  const build = (book: BeyondBookInfo, kinds: DndCustomContentKind[], withIncluded: boolean) => run("build", async () => {
    const reading = await apiPost<BookReadingInfo>(base + "/readings", { sourceId: book.sourceId, kinds, ...(withIncluded && { withIncluded }) }, { idempotencyKey: key() });
    if (!live.current) return;
    onStatus("The AI is building " + book.name + ". You can keep playing.");
    onStarted(reading);
  });

  const books = copy?.books.filter((book) => book.name.toLowerCase().includes(search.trim().toLowerCase())) ?? [];
  const saved = Boolean(copy?.copiedAt);
  const cancel = <button type="button" className="ghost-button small" disabled={!!busy} onClick={() => { setConnecting(false); setCookie(""); }}>Cancel</button>;
  const trust = "is used for this copy only and is never saved. D&D Beyond doesn’t offer this officially, so it can stop working at any time.";
  const paste = (standalone: boolean) => <form onSubmit={(event) => { event.preventDefault(); void start(); }}>
    {standalone && <p>The desktop app (0.4 or later) does this with a normal sign-in. Make the copy there, choose <strong>Download copy</strong>, and load the file here.</p>}
    <p>Your sign-in is a cookie called CobaltSession. On a computer:</p>
    <ol>
      <li>Sign in on dndbeyond.com.</li>
      <li>Open the browser’s developer tools (F12, or Option+Command+I on a Mac).</li>
      <li>Open <strong>Application</strong> (<strong>Storage</strong> in Firefox), then <strong>Cookies</strong>, then dndbeyond.com.</li>
      <li>Copy the value of <strong>CobaltSession</strong> and paste it here.</li>
    </ol>
    <label className="compact-field"><span>CobaltSession cookie</span>
      <input type="password" autoComplete="off" spellCheck={false} value={cookie} required onChange={({ target }) => setCookie(target.value)} /></label>
    <p>It works like your password, so only paste it on a server you trust. It {trust}</p>
    <div className="row-actions">
      <button type="submit" className="primary-button small" disabled={!!busy || !cookie.trim()}>{busy === "start" ? "Starting…" : "Start copying"}</button>
      {standalone && cancel}
    </div>
  </form>;
  return <div className="book-readings" role="group" aria-labelledby={heading}>
    <strong id={heading}>Copy your D&amp;D Beyond books</strong>
    <p>Copies everything your own D&amp;D Beyond account can use, once, and keeps it on this server. After that the AI can build any of it whenever you like.</p>
    {message && <div className="inline-error" role="alert">{message}</div>}
    {copy?.problem && <div className="inline-error" role="alert">{copy.problem}</div>}
    {copy?.copying ? <>
      <small role="status">{copy.copying.step}… You can close this page.</small>
      <progress value={copy.copying.done} max={copy.copying.total || 1} aria-label="Progress of the D&D Beyond copy" />
      <div className="row-actions"><button type="button" className="ghost-button small" disabled={!!busy} onClick={() => void stop()}>Stop</button></div>
    </> : copy && <>
      {saved && <p>Copied {formatDateTime(copy.copiedAt)}.{!!copy.missing.length && " Some of these couldn’t be copied: " + copy.missing.map((kind) => countText({ [kind]: 2 }).replace(/^2 /, "")).join(", ") + ". Copy again to fill the gaps."}</p>}
      {copy.books.length > listLimit && <label className="compact-field"><span>Find a book</span>
        <input type="search" value={search} onChange={({ target }) => { setSearch(target.value); setLimit(listLimit); }} /></label>}
      {books.slice(0, limit).map((book) => <BeyondBook key={book.sourceId} book={book} busy={!!busy} onBuild={(kinds, withIncluded) => void build(book, kinds, withIncluded)} />)}
      {books.length > limit && <button type="button" className="ghost-button small" onClick={() => setLimit(limit + listLimit * 4)}>Show more ({books.length - limit})</button>}
      {saved && !books.length && <small role="status">Nothing matches that search.</small>}
      {connecting ? desktop?.signInToBeyond ? <>
        <p>Sign in on D&amp;D Beyond’s own page and the copy starts by itself. Your sign-in {trust}</p>
        <div className="row-actions">
          <button type="button" className="primary-button small" disabled={!!busy} onClick={() => void signIn()}>{busy === "sign-in" ? "Waiting for you to sign in…" : "Sign in to D&D Beyond"}</button>
          {cancel}
        </div>
        <details className="homebrew-part"><summary>Sign-in window not working?</summary>
          <div className="homebrew-part-body"><p>Google often refuses to sign people in inside other apps. You can use your normal browser instead.</p>{paste(false)}</div>
        </details>
      </> : paste(true) : deleting ? <div className="row-actions" role="group" aria-label="Confirm deleting the copy">
        <small>Delete the copy from this server? Books you already built stay.</small>
        <button type="button" className="danger-button small" onClick={() => void remove()}>Delete copy</button>
        <button type="button" className="ghost-button small" onClick={() => setDeleting(false)}>Keep it</button>
      </div> : <div className="row-actions">
        <button type="button" className={(saved ? "ghost" : "primary") + "-button small"} disabled={!!busy} onClick={() => { setMessage(""); setConnecting(true); }}>{saved ? "Copy again" : "Copy from D&D Beyond"}</button>
        {saved && <button type="button" className="ghost-button small" disabled={!!busy} onClick={() => void download()}>{busy === "download" ? "Downloading…" : "Download copy"}</button>}
        <label className="ghost-button small book-file"><input type="file" accept="application/json,.json" disabled={!!busy}
          onChange={({ target }) => { const file = target.files?.[0]; target.value = ""; if (file) void upload(file); }} />{busy === "upload" ? "Loading…" : "Load a copy"}</label>
        {saved && <button type="button" className="ghost-button small" disabled={!!busy} onClick={() => setDeleting(true)}>Delete copy</button>}
      </div>}
    </>}
  </div>;
}
