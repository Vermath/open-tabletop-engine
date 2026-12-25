import type { BookEntryState, BookReadingDetails, BookReadingEntry, BookReadingInfo, RulebookCampaignReceipt, RulebookDraft } from "@open-tabletop/api-contracts";
import { useEffect, useId, useRef, useState } from "react";
import type { CodexAuthStart } from "./ai-agent-event-utils.js";
import type { AiSignIn } from "./ai-sign-in.js";
import { ApiError, apiDelete, apiGet, apiPost } from "./api.js";
import { readBookText } from "./book-text.js";
import { DndBeyondCopy } from "./dnd-beyond-copy.js";
import { browserUuid } from "./browser-uuid.js";
import { SelectField, TextField, object, text, title } from "./dnd-homebrew-controls.js";
import { diceText, featureLines, mechanicLines, poolLines } from "./dnd-mechanics-text.js";

type Props = {
  campaignId: string;
  aiSignIn?: Pick<AiSignIn, "open">;
  /** The campaign's revision right now, for saving into it. */
  campaignRevision(): Promise<string>;
  onSaved(receipt: RulebookCampaignReceipt): void;
  onStatus(message: string): void;
};
type Filter = "" | "out" | BookEntryState;

const pollMs = 3_000;
const pageSize = 20;
const noneLeft: ReadonlySet<string> = new Set();
export const entryStates: Record<BookEntryState, string> = {
  ready: "Works by itself", by_hand: "Partly by hand", look: "Needs a look", failed: "Didn’t work", waiting: "Not built yet",
};
const plural = (count: number, one: string, many = one + "s") => count + " " + (count === 1 ? one : many);
const pagesText = (pages: number[]) => pages.length > 1 ? "PDF pages " + pages[0] + "–" + pages.at(-1) : "PDF page " + pages[0];

/** Where a book stands, in one line. */
export function readingText({ status, phase, sections, counts, problem, skipped }: BookReadingInfo): string {
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0), done = total - counts.waiting;
  const soFar = phase === "finding" ? "Looked through " + sections.done + " of " + plural(sections.total, "part") : "Built " + done + " of " + plural(total, "entry", "entries");
  if (status === "paused") return "Paused. " + (problem ? problem + " " : "") + soFar + ".";
  if (status === "reading") return phase === "finding" ? "Finding what’s in the book. " + soFar + "." : soFar + ".";
  if (!total) return skipped.length ? "The AI couldn’t look through this book. Try again." : "The AI found no rules in this book.";
  return [counts.ready && plural(counts.ready, "entry works by itself", "entries work by themselves"), counts.by_hand && counts.by_hand + " partly by hand",
    counts.look && counts.look + " to look at", counts.failed && counts.failed + " didn’t work", counts.waiting && counts.waiting + " not built yet"].filter(Boolean).join(", ") + ".";
}

/** What an entry holds, the way it will work at the table. */
export function draftLines({ kind, data }: RulebookDraft): string[] {
  const shown = (label: string, value: unknown) => {
    const words = Array.isArray(value) ? value.filter((row) => typeof row === "string").join(", ") : typeof value === "string" || typeof value === "number" ? String(value) : "";
    return words && label + words;
  };
  const facts = {
    spell: [(data.level ? "Level " + data.level + " " + text(data.school) : title(text(data.school)) + " cantrip"), shown("", data.castingTime), shown("Range ", data.range), shown("", data.duration), data.concentration && "Concentration", shown("For ", data.classes)],
    monster: [shown("", data.size) + " " + text(data.creatureType), shown("AC ", data.armorClass), shown("HP ", data.hitPoints), shown("CR ", data.challengeRating)],
    class: ["Hit die " + text(data.hitDie), shown("Saves ", data.savingThrows), shown("Skills ", data.skillProficiencies), ({ full: "Full caster", half: "Half caster", third: "Third caster", pact: "Pact magic" } as Record<string, string>)[text(data.spellcastingProgression)], shown("Equipment ", data.startingEquipment)],
    subclass: [shown("For the class ", data.parentClass), shown("From level ", data.selectionLevel)],
    species: [shown("Speed ", object(data.speed).walk), shown("Languages ", data.languages)],
    background: [shown("Abilities ", data.abilityScoreOptions), shown("Skills ", data.skillProficiencies), shown("Feat ", data.originFeat), shown("Equipment ", data.startingEquipment)],
    feat: [shown("", data.category), shown("Needs ", data.prerequisites)],
    item: [shown("", data.category), shown("", data.damageFormula) && data.damageFormula + " " + text(data.damageType), shown("Cost in gp ", data.costGp)],
    condition: [shown("Lasts ", data.defaultDuration)], rule: [shown("", data.topic)],
  }[kind];
  const roll = [data.attackType && title(text(data.attackType)) + " attack", data.saveAbility && title(text(data.saveAbility)) + " save" + (data.saveSuccess === "half" ? " for half" : ""),
    kind === "spell" && data.damageFormula && diceText(data.damageFormula) + " " + text(data.damageType), data.healingFormula && diceText(data.healingFormula) + " healing"].filter(Boolean).join(" · ");
  return [facts.filter(Boolean).join(" · "), roll, ...(kind === "spell" ? mechanicLines(data) : []), ...poolLines(data.resources)].map((line) => line.trim()).filter(Boolean);
}
function draftRows({ data }: RulebookDraft) {
  return ["features", "traits", "benefits", "actions", "reactions", "effects"].flatMap((key) => Array.isArray(data[key]) ? data[key].map(object) : []);
}

function EntryRules({ draft }: { draft: RulebookDraft }) {
  return <>
    {!!draftLines(draft).length && <ul>{draftLines(draft).map((line, index) => <li key={index}>{line}</li>)}</ul>}
    {text(draft.data.description) && <p>{text(draft.data.description)}</p>}
    {draftRows(draft).map((row, index) => <div className="book-entry-row" key={index}>
      <strong>{text(row.name)}{typeof row.level === "number" && <small> · level {row.level}</small>}</strong>
      <p>{text(row.description)}</p>
      {!!featureLines(row).length && <ul>{featureLines(row).map((line) => <li key={line}>{line}</li>)}</ul>}
    </div>)}
  </>;
}

export function matchingEntries(entries: BookReadingEntry[], { state, kind, search, left }: { state: Filter; kind: string; search: string; left: ReadonlySet<string> }): BookReadingEntry[] {
  const wanted = search.trim().toLowerCase();
  return entries.filter((entry) => (!kind || entry.kind === kind) && (!wanted || entry.name.toLowerCase().includes(wanted)) &&
    (!state || (state === "out" ? left.has(entry.id) : entry.state === state)));
}

/** Every entry of one book, with what the engine will do and what it won't, before any of it reaches the campaign. */
export function BookReview({ book, busy, left, onLeft, onSave, onRetry }: {
  book: BookReadingDetails; busy: boolean;
  /** Entries the GM leaves out. Kept outside, so building one again doesn't forget the choices. */
  left: ReadonlySet<string>; onLeft(left: ReadonlySet<string>): void;
  onSave(name: string, leaveOut: string[]): void; onRetry(entryIds?: string[]): void;
}) {
  const [name, setName] = useState(book.name);
  const [state, setState] = useState<Filter>(book.counts.look ? "look" : "");
  const [kind, setKind] = useState("");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const built = book.entries.filter((entry) => entry.draft);
  const keeping = built.filter((entry) => !left.has(entry.id)).length;
  const matches = matchingEntries(book.entries, { state, kind, search, left });
  const states = (Object.keys(entryStates) as BookEntryState[]).filter((key) => book.counts[key]);
  const toggle = (id: string) => {
    const next = new Set(left);
    if (!next.delete(id)) next.add(id);
    onLeft(next);
  };
  const show = <T,>(set: (value: T) => void) => (value: T) => { set(value); setLimit(pageSize); };
  return <div className="book-review">
    {book.skipped.map(({ first, last }) => <div className="inline-error" key={first}>The AI couldn’t look through PDF pages {first} to {last}. Try again, or add what’s on them yourself.</div>)}
    <div className="form-grid two-column">
      <SelectField label="Show" value={state} onChange={(value) => show(setState)(value as Filter)}
        options={[{ value: "", label: "Everything (" + book.entries.length + ")" }, ...states.map((key) => ({ value: key, label: entryStates[key] + " (" + book.counts[key] + ")" })),
          ...(left.size ? [{ value: "out", label: "Left out (" + left.size + ")" }] : [])]} />
      <SelectField label="Kind" value={kind} onChange={show(setKind)}
        options={[{ value: "", label: "All kinds" }, ...Object.entries(book.kinds).map(([key, count]) => ({ value: key, label: title(key) + " (" + count + ")" }))]} />
    </div>
    {book.entries.length > pageSize && <label className="compact-field"><span>Find an entry</span>
      <input type="search" value={search} onChange={({ target }) => show(setSearch)(target.value)} /></label>}
    <div className="custom-content-list" role="list" aria-label={"Entries in " + book.name}>
      {matches.slice(0, limit).map((entry) => <article className="operator-row book-entry" role="listitem" key={entry.id} data-state={entry.state}>
        <div>
          {entry.draft ? <label className="check-row"><input type="checkbox" checked={!left.has(entry.id)} onChange={() => toggle(entry.id)} />
            <strong>{entry.draft.name}</strong></label> : <strong>{entry.name}</strong>}
          <p>{title(entry.kind)}{entry.parent && " of " + entry.parent}{!book.listed && " · " + pagesText(entry.pages)} · {entryStates[entry.state]}</p>
          {entry.notes.map((note) => <p className="book-entry-note" key={note}>{note}</p>)}
          {!!entry.byHand.length && <><small>You run this part:</small><ul>{entry.byHand.map((line) => <li key={line}>{line}</li>)}</ul></>}
          {entry.draft && <details className="homebrew-part"><summary>{entry.draft.summary || "Rules"}</summary><div className="homebrew-part-body"><EntryRules draft={entry.draft} /></div></details>}
        </div>
        {(entry.state === "failed" || entry.state === "look") && <div className="row-actions">
          <button type="button" className="ghost-button small" disabled={busy} onClick={() => onRetry([entry.id])}>Build again</button>
        </div>}
      </article>)}
      {!matches.length && <small role="status">Nothing to show here.</small>}
    </div>
    {matches.length > limit && <button type="button" className="ghost-button small" onClick={() => setLimit(limit + pageSize * 2)}>Show more ({matches.length - limit})</button>}
    {(book.counts.failed > 0 || book.skipped.length > 0) && <button type="button" className="ghost-button small" disabled={busy} onClick={() => onRetry()}>Try everything that didn’t work again</button>}
    <fieldset disabled={busy}>
      <legend>Save the book</legend>
      <TextField label="Book name" value={name} onChange={(value) => setName(value.slice(0, 160))} required />
      <p>It stays on this server and turns on in this campaign. You can use it in any campaign you run, and change any entry later.{!!book.counts.waiting && " " + plural(book.counts.waiting, "entry isn’t", "entries aren’t") + " built yet and won’t be saved."}</p>
      <button type="button" className="primary-button" disabled={!keeping || !name.trim()} onClick={() => onSave(name.trim(), [...left])}>Save {plural(keeping, "entry", "entries")}</button>
    </fieldset>
  </div>;
}

export function DndBookReadings({ campaignId, aiSignIn, campaignRevision, onSaved, onStatus }: Props) {
  const heading = useId();
  const base = "/api/v1/campaigns/" + encodeURIComponent(campaignId) + "/dnd/book-readings";
  const at = (id: string) => base + "/" + encodeURIComponent(id);
  const [books, setBooks] = useState<BookReadingInfo[]>();
  const [open, setOpen] = useState<BookReadingDetails>();
  const [leftOut, setLeftOut] = useState<Record<string, ReadonlySet<string>>>({});
  const [taking, setTaking] = useState<{ name: string; page: number; pages: number }>();
  const [busy, setBusy] = useState("");
  const [removing, setRemoving] = useState("");
  const [message, setMessage] = useState("");
  const live = useRef(true);
  const extraction = useRef<AbortController>(undefined);
  /** Books somebody just started or continued here. Only those may bring up the sign-in screen by themselves. */
  const asked = useRef(new Set<string>());
  const key = () => "book-reading-" + browserUuid();
  const failed = (error: unknown, fallback: string) => { if (live.current) setMessage(error instanceof Error ? error.message : fallback); };

  async function load(signal?: AbortSignal) {
    try {
      const { readings } = await apiGet<{ readings: BookReadingInfo[] }>(base, { signal });
      if (!live.current || signal?.aborted) return;
      setBooks(readings);
      for (const row of readings) {
        if (row.status === "reading" || !asked.current.delete(row.id)) continue;
        if (row.needsSignIn) void signIn(row.id);
        else if (row.status === "ready") onStatus(row.name + " is ready to review.");
      }
    } catch (error) { if (!signal?.aborted) failed(error, "Could not load the books in progress."); }
  }
  useEffect(() => {
    live.current = true;
    const controller = new AbortController();
    void load(controller.signal);
    return () => { live.current = false; controller.abort(); extraction.current?.abort(); };
  }, [base]);
  const reading = books?.some((row) => row.status === "reading") ?? false;
  useEffect(() => {
    if (!reading) return;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, pollMs);
    return () => window.clearInterval(timer);
  }, [reading, base]);

  async function run(name: string, work: () => Promise<void>) {
    if (busy) return;
    setBusy(name);
    setMessage("");
    setRemoving("");
    try { await work(); }
    catch (error) { failed(error, "That didn’t work. Try again."); }
    finally {
      if (live.current) {
        await load();
        setBusy("");
      }
    }
  }
  const control = (id: string, body: object) => run(id, async () => {
    asked.current.add(id);
    await apiPost(at(id), body, { idempotencyKey: key() });
    if (live.current) setOpen(undefined);
  });
  /** The server has one AI account, so only someone who runs the server can sign it in. */
  async function signIn(id: string) {
    try {
      const { codexAuth } = await apiPost<{ signedIn: boolean; codexAuth?: CodexAuthStart }>("/api/v1/admin/ai/sign-in", {});
      if (!live.current) return;
      if (codexAuth && aiSignIn) aiSignIn.open(codexAuth, () => void control(id, { action: "resume" }));
      else void control(id, { action: "resume" });
    } catch (error) {
      failed(error instanceof ApiError && error.status === 403 ? new Error("Ask whoever runs this server to sign its AI account in, then continue.") : error, "Could not start the sign-in.");
    }
  }
  async function add(file: File) {
    const controller = new AbortController();
    extraction.current = controller;
    const name = file.name.replace(/\.pdf$/i, "").replace(/[_\s]+/g, " ").trim().slice(0, 160) || "My book";
    await run("add", async () => {
      try {
        setTaking({ name, page: 0, pages: 0 });
        const { pages, empty } = await readBookText(file, controller.signal, (page, total) => { if (live.current && (page % 5 === 0 || page === total)) setTaking({ name, page, pages: total }); });
        const { id } = await apiPost<BookReadingInfo>(base, { name, pages }, { idempotencyKey: key(), signal: controller.signal });
        asked.current.add(id);
        onStatus("The AI is reading " + name + ". You can keep playing." + (empty ? " " + plural(empty, "page has", "pages have") + " no text." : ""));
      } catch (error) { if (!controller.signal.aborted) throw error; }
      finally { if (live.current) setTaking(undefined); }
    });
  }
  const review = (id: string) => run(id, async () => {
    const details = await apiGet<BookReadingDetails>(at(id));
    if (live.current) setOpen(details);
  });
  const remove = (row: BookReadingInfo) => run(row.id, async () => {
    await apiDelete(at(row.id), { idempotencyKey: key() });
    if (!live.current) return;
    if (open?.id === row.id) setOpen(undefined);
    onStatus(row.name + " removed. Nothing from it was added.");
  });
  const save = (book: BookReadingDetails, name: string, leaveOut: string[]) => run(book.id, async () => {
    const receipt = await apiPost<RulebookCampaignReceipt>(at(book.id) + "/book", { name, leaveOut, expectedUpdatedAt: await campaignRevision() }, { idempotencyKey: key() });
    if (!live.current) return;
    setOpen(undefined);
    onStatus(name + " saved with " + plural(receipt.added, "entry", "entries") + ". It is on in this campaign.");
    onSaved(receipt);
  });

  return <><div className="book-readings" role="group" aria-labelledby={heading}>
    <strong id={heading}>Add a book from a PDF</strong>
    <p>The AI reads the whole book and builds its classes, spells, monsters, items and rules. You check them before anything is added. The PDF stays on this device. Its text goes to this server and its AI account.</p>
    {message && <div className="inline-error" role="alert">{message}</div>}
    {taking ? <div className="row-actions"><small role="status">Taking the text out of {taking.name}{taking.pages ? ", page " + taking.page + " of " + taking.pages : ""}…</small>
      <button type="button" className="ghost-button small" onClick={() => extraction.current?.abort()}>Cancel</button></div>
      : <label className="ghost-button book-file"><input type="file" accept="application/pdf,.pdf" disabled={!!busy || !books}
        onChange={({ target }) => { const file = target.files?.[0]; target.value = ""; if (file) void add(file); }} />Choose a PDF</label>}
    {books?.map((row) => {
      const total = Object.values(row.counts).reduce((sum, count) => sum + count, 0);
      const [done, all] = row.phase === "finding" ? [row.sections.done, row.sections.total] : [total - row.counts.waiting, total];
      const canReview = row.status !== "reading" && total > row.counts.waiting + row.counts.failed;
      return <article className="operator-row" key={row.id} aria-label={row.name}>
        <div>
          <strong>{row.name}</strong>
          <p role={row.status === "reading" ? undefined : "status"}>{readingText(row)}</p>
          {row.status === "reading" && <progress value={done} max={all || 1} aria-label={"Progress of " + row.name} />}
        </div>
        {removing === row.id ? <div className="row-actions" role="group" aria-label={"Confirm for " + row.name}>
          <small>Remove this book and everything the AI built from it?</small>
          <button type="button" className="danger-button small" onClick={() => void remove(row)}>Remove</button>
          <button type="button" className="ghost-button small" onClick={() => setRemoving("")}>Keep it</button>
        </div> : <div className="row-actions">
          {canReview && open?.id !== row.id && <button type="button" className="primary-button small" disabled={!!busy} onClick={() => void review(row.id)}>{row.status === "ready" ? "Review" : "Review what’s done"}</button>}
          {open?.id === row.id && <button type="button" className="ghost-button small" onClick={() => setOpen(undefined)}>Close review</button>}
          {row.status === "ready" && !canReview && (total > 0 || row.skipped.length > 0) && <button type="button" className="ghost-button small" disabled={!!busy} onClick={() => void control(row.id, { action: "retry" })}>Try again</button>}
          {row.status === "reading" && <button type="button" className="ghost-button small" disabled={!!busy} onClick={() => void control(row.id, { action: "pause" })}>Pause</button>}
          {row.status === "paused" && (row.needsSignIn
            ? <button type="button" className="primary-button small" disabled={!!busy} onClick={() => void signIn(row.id)}>Sign in and continue</button>
            : <button type="button" className={(canReview ? "ghost" : "primary") + "-button small"} disabled={!!busy} onClick={() => void control(row.id, { action: "resume" })}>Continue</button>)}
          <button type="button" className="ghost-button small" disabled={!!busy} onClick={() => setRemoving(row.id)}>Remove</button>
        </div>}
        {open?.id === row.id && <BookReview key={open.updatedAt} book={open} busy={!!busy} left={leftOut[row.id] ?? noneLeft} onLeft={(left) => setLeftOut((now) => ({ ...now, [row.id]: left }))} onSave={(name, leaveOut) => void save(open, name, leaveOut)}
          onRetry={(entryIds) => void control(row.id, { action: "retry", ...(entryIds && { entryIds }) })} />}
      </article>;
    })}
  </div>
  <DndBeyondCopy campaignId={campaignId} onStatus={onStatus} onStarted={({ id }) => { asked.current.add(id); void load(); }} /></>;
}
