import type { RulebookCampaignReceipt, RulebookInfo, RulebookList } from "@open-tabletop/api-contracts";
import { useEffect, useId, useRef, useState } from "react";
import type { AiSignIn } from "./ai-sign-in.js";
import { ApiError, apiDelete, apiGet, apiPatch, apiPost } from "./api.js";
import { browserUuid } from "./browser-uuid.js";
import { DndBookReadings } from "./dnd-book-readings.js";
import type { DndCustomContentRecord } from "./dnd-custom-content-panel.js";
import { TextField } from "./dnd-homebrew-controls.js";

type Props = {
  campaignId: string;
  records: DndCustomContentRecord[];
  /** Present when this seat may have the AI read a book. */
  aiSignIn?: Pick<AiSignIn, "open">;
  /** The campaign's entries changed, so load them again. */
  reload(): void;
  onCampaign(updatedAt: string): void;
  onStatus(message: string): void;
};
type Asking = { id: string; what: "off" | "delete" };

const plurals: Record<string, string> = { class: "classes", subclass: "subclasses", species: "species" };
export function countText(counts: RulebookInfo["counts"]): string {
  return Object.entries(counts).filter(([, count]) => count).map(([kind, count]) =>
    count + " " + (count === 1 ? kind : plurals[kind] ?? kind + "s")).join(", ") || "Empty";
}

export function changeText({ added, changed, removed }: Pick<RulebookCampaignReceipt, "added" | "changed" | "removed">): string {
  return [added && added + " added", changed && changed + " updated", removed && removed + " removed"].filter(Boolean).join(", ") || "nothing to change";
}

export function DndRulebooks({ campaignId, records, aiSignIn, reload, onCampaign, onStatus }: Props) {
  const heading = useId();
  const [list, setList] = useState<RulebookList>();
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState("");
  const [asking, setAsking] = useState<Asking>();
  const [naming, setNaming] = useState<{ id?: string; name: string; picked: Set<string> }>();
  const live = useRef(true);
  const base = "/api/v1/campaigns/" + encodeURIComponent(campaignId) + "/dnd/rulebooks";
  const at = (id: string) => base + "/" + encodeURIComponent(id);
  const gone = new Set(list?.books.filter((book) => book.deleted).map((book) => book.id));
  /** Entries that no saved book holds, including ones whose book was deleted. */
  const loose = records.filter((record) => !record.book || gone.has(record.book.id));

  async function load(signal?: AbortSignal) {
    try {
      const next = await apiGet<RulebookList>(base, { signal });
      if (!live.current || signal?.aborted) return;
      setList(next);
      return next.campaignUpdatedAt;
    } catch (error) {
      if (live.current && !signal?.aborted) setMessage(error instanceof Error ? error.message : "Could not load your books.");
    }
  }
  useEffect(() => {
    live.current = true;
    const controller = new AbortController();
    void load(controller.signal);
    return () => { live.current = false; controller.abort(); };
  }, [base]);

  /** Every change is checked against what this list showed, then the list loads again. */
  async function run(name: string, work: (idempotencyKey: string, campaignUpdatedAt: string) => Promise<string>) {
    if (pending || !list) return;
    setPending(name);
    setMessage("");
    setAsking(undefined);
    try {
      const { campaignUpdatedAt } = await apiGet<RulebookList>(base);
      const done = await work("rulebook-" + browserUuid(), campaignUpdatedAt);
      if (!live.current) return;
      setNaming(undefined);
      onStatus(done);
    } catch (error) {
      if (live.current) setMessage(error instanceof ApiError && error.status === 409
        ? error.message + " The list is up to date now. Try again." : error instanceof Error ? error.message : "That didn’t work. Try again.");
    } finally {
      if (live.current) {
        const updatedAt = await load();
        if (updatedAt) onCampaign(updatedAt);
        reload();
        setPending("");
      }
    }
  }
  const use = (book: RulebookInfo) => run(book.id, async (idempotencyKey, expectedUpdatedAt) => {
    const result = await apiPost<RulebookCampaignReceipt>(at(book.id) + "/campaign", { expectedUpdatedAt }, { idempotencyKey });
    return book.name + (book.campaign ? " is up to date: " + changeText(result) : " is on in this campaign") +
      (result.kept ? ". " + result.kept + " you changed here stayed as they are." : ".");
  });
  const stop = (book: RulebookInfo) => run(book.id, async (idempotencyKey, expectedUpdatedAt) => {
    await apiDelete(at(book.id) + "/campaign?expectedUpdatedAt=" + encodeURIComponent(expectedUpdatedAt), { idempotencyKey });
    return book.name + " is off in this campaign.";
  });
  const remove = (book: RulebookInfo) => run(book.id, async (idempotencyKey) => {
    await apiDelete(at(book.id) + "?expectedUpdatedAt=" + encodeURIComponent(book.updatedAt!), { idempotencyKey });
    return book.name + " deleted. Campaigns that use it keep their entries.";
  });
  const saveEdits = (book: RulebookInfo) => run(book.id, async (idempotencyKey) => {
    const itemIds = records.filter((record) => record.book?.id === book.id && record.book.edited).map((record) => record.item.id);
    await apiPatch(at(book.id), { expectedUpdatedAt: book.updatedAt, itemIds }, { idempotencyKey });
    return "Your changes are saved in " + book.name + ".";
  });
  function save() {
    if (!naming) return;
    const name = naming.name.trim(), itemIds = [...naming.picked].filter((id) => loose.some((record) => record.item.id === id));
    if (!name) return setMessage("Name the book.");
    if (!naming.id && !itemIds.length) return setMessage("Choose at least one entry.");
    const book = list?.books.find((row) => row.id === naming.id);
    void run("save", async (idempotencyKey, expectedUpdatedAt) => {
      if (book) await apiPatch(at(book.id), { expectedUpdatedAt: book.updatedAt, name, ...(itemIds.length && { itemIds }) }, { idempotencyKey });
      else await apiPost(base, { name, itemIds, expectedUpdatedAt }, { idempotencyKey });
      return name + " saved. You can turn it on in any campaign you run.";
    });
  }
  const pick = (id: string) => setNaming((now) => {
    if (!now) return now;
    const picked = new Set(now.picked);
    if (!picked.delete(id)) picked.add(id);
    return { ...now, picked };
  });

  const books = list?.books ?? [];
  return <section className="rulebooks" aria-labelledby={heading}>
    <h4 id={heading}>Books</h4>
    <p>A book keeps classes, spells, monsters and rules together on this server. Turn it on in any campaign you run. Only GMs can add or change books.</p>
    {message && <div className="inline-error" role="alert">{message}</div>}
    {!list && !message && <p role="status">Loading your books…</p>}
    {!!books.length && <div className="custom-content-list" role="list" aria-label="Books">
      {books.map((book) => {
        const { campaign } = book;
        const waiting = campaign && (campaign.added || campaign.changed || campaign.removed);
        const busy = pending === book.id;
        const ask = asking?.id === book.id ? asking.what : undefined;
        return <article className="operator-row" role="listitem" key={book.id} aria-label={book.name}>
          <div>
            <strong>{book.name}</strong>
            <p>{countText(book.counts)}</p>
            <p>{campaign ? "On in this campaign" : "Off in this campaign"}
              {!!campaign?.edited && " · " + campaign.edited + " changed here"}
              {!book.owned && (book.deleted ? " · Deleted from the server. Save its entries as a new book to keep them together." : " · Saved by another GM")}</p>
          </div>
          {ask ? <div className="row-actions" role="group" aria-label={"Confirm for " + book.name}>
            <small>{ask === "delete" ? "Delete this book from the server? Campaigns that use it keep their entries, but can’t be updated."
              : "Take these entries out of this campaign? " + (campaign?.edited ? "Your " + campaign.edited + " changes here are lost. " : "") + "Characters keep what they already have."}</small>
            <button type="button" className="danger-button small" onClick={() => void (ask === "delete" ? remove : stop)(book)}>{ask === "delete" ? "Delete book" : "Turn off"}</button>
            <button type="button" className="ghost-button small" onClick={() => setAsking(undefined)}>Keep it</button>
          </div> : <div className="row-actions">
            {!campaign && <button type="button" className="primary-button small" disabled={!!pending} onClick={() => void use(book)}>{busy ? "Turning on…" : "Turn on"}</button>}
            {!!waiting && <button type="button" className="primary-button small" disabled={!!pending} onClick={() => void use(book)}>{busy ? "Updating…" : "Update"}</button>}
            {book.owned && !!campaign?.edited && <button type="button" className="ghost-button small" disabled={!!pending} onClick={() => void saveEdits(book)}>Save changes to book</button>}
            {book.owned && <button type="button" className="ghost-button small" disabled={!!pending} onClick={() => setNaming({ id: book.id, name: book.name, picked: new Set() })}>Rename or add</button>}
            {campaign && <button type="button" className="ghost-button small" disabled={!!pending} onClick={() => setAsking({ id: book.id, what: "off" })}>Turn off</button>}
            {book.owned && <button type="button" className="ghost-button small" disabled={!!pending} onClick={() => setAsking({ id: book.id, what: "delete" })}>Delete</button>}
          </div>}
        </article>;
      })}
    </div>}
    {aiSignIn && <DndBookReadings campaignId={campaignId} aiSignIn={aiSignIn} onStatus={onStatus}
      campaignRevision={async () => (await apiGet<RulebookList>(base)).campaignUpdatedAt}
      onSaved={(receipt) => { onCampaign(receipt.campaignUpdatedAt); void load(); reload(); }} />}
    {list && !naming && !!loose.length && <button type="button" className="ghost-button" disabled={!!pending}
      onClick={() => setNaming({ name: "", picked: new Set(loose.map((record) => record.item.id)) })}>Save entries as a book</button>}
    {list && !books.length && !loose.length && <p className="empty-state compact">Create an entry below, then save it here as a book.</p>}
    {naming && <fieldset disabled={!!pending}>
      <legend>{naming.id ? "Change book" : "New book"}</legend>
      <TextField label="Book name" value={naming.name} onChange={(name) => setNaming({ ...naming, name: name.slice(0, 160) })} required />
      {!!loose.length && <div className="homebrew-options" role="group" aria-label={naming.id ? "Add entries" : "Entries in the book"}>
        {loose.map((record) => <label className="check-row" key={record.item.id}>
          <input type="checkbox" checked={naming.picked.has(record.item.id)} onChange={() => pick(record.item.id)} />
          <span>{record.item.name}<small> · {record.entry.type}</small></span>
        </label>)}
      </div>}
      <div className="row-actions">
        <button type="button" className="primary-button small" onClick={save}>{pending === "save" ? "Saving…" : "Save book"}</button>
        <button type="button" className="ghost-button small" onClick={() => { setNaming(undefined); setMessage(""); }}>Cancel</button>
      </div>
    </fieldset>}
  </section>;
}
