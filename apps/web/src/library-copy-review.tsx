import type { LibraryCopyPreview, LibraryCopyReceipt, LibraryItem } from "@open-tabletop/api-contracts";
import { Check, LockKeyhole } from "lucide-react";
import { useEffect, useState } from "react";
import { apiMapImageBlob } from "./api.js";
import { ItemIcon } from "./library-copy-picker.js";
import { itemKey, kindNames, type Choice } from "./library-copy-selection.js";
import { formatStorageBytes } from "./sheet-format.js";

function PreviewImage({ item }: { item: LibraryItem }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    if (!open || !item.image) return;
    const controller = new AbortController();
    let src = "";
    setUnavailable(false);
    setUrl("");
    void apiMapImageBlob({ id: item.id, mimeType: item.image.mimeType }, controller.signal).then((blob) => {
      if (controller.signal.aborted) return;
      src = URL.createObjectURL(blob);
      setUrl(src);
    }).catch(() => { if (!controller.signal.aborted) setUnavailable(true); });
    return () => { controller.abort(); if (src) URL.revokeObjectURL(src); };
  }, [open, item]);
  return <>
    <button type="button" className="ghost-button" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? "Hide image" : "Preview image"}
    </button>
    {open && (unavailable ? <p role="alert">This image could not be opened. Check the source file.</p> :
      url ? <img src={url} alt={item.name} onError={() => setUnavailable(true)} /> : <p role="status">Loading image…</p>)}
  </>;
}

type Props = {
  preview: LibraryCopyPreview;
  choices: Choice[];
  destination: string;
  confirmed: boolean;
  confirm(value: boolean): void;
  locked: boolean;
};

export function LibraryReview({ preview, choices, destination, confirm, confirmed, locked }: Props) {
  const items = new Map(choices.map(({ item }) => [itemKey(item), item]));
  const choiceNames = new Map(preview.items.map((item) => [itemKey(item), item.name]));
  return <div className="library-columns library-review">
    <section className="library-scroll" aria-label="Copy preview">
      <h3>Review {preview.items.length} {preview.items.length === 1 ? "copy" : "copies"}</h3>
      <p>Names are adjusted to avoid duplicates. Existing records stay unchanged.</p>
      {preview.items.map((entry) => {
        const item = items.get(itemKey(entry))!;
        return <article key={itemKey(entry)}>
          <div className="library-heading">
            <ItemIcon kind={item.kind} />
            <div><strong>{entry.name}</strong><small>{kindNames[item.kind]} · {item.summary}</small></div>
          </div>
          {entry.name !== item.name && <p>Renamed from “{item.name}”</p>}
          {entry.encounter ? <div className="library-roster">
            <strong>{entry.encounter.difficulty
              ? entry.encounter.difficulty + " · " + entry.encounter.partySize + (entry.encounter.partySize === 1 ? " local character" : " local characters")
              : "Choose a party in Encounter Builder"}</strong>
            <div>{entry.encounter.roster.map(({ count, name }, index) => <span key={index}>{count} × {name}</span>)}</div>
            <details><summary>Saved summary</summary><p className="library-verbatim">{entry.details}</p></details>
          </div> : entry.details && <p className="library-verbatim">{entry.details}</p>}
          {item.image && <PreviewImage item={item} />}
          {entry.linked > 0 && <p>{entry.encounter ? "Separate map copies · " : "Keeping "}{item.dependencies.flatMap((link) => choiceNames.get(itemKey(link)) ?? []).join(", ")}</p>}
          {entry.omitted > 0 && <p className="library-warning">{entry.omitted} unchecked {entry.omitted === 1 ? "link" : "links"} omitted</p>}
          {item.omissions.map((warning) => <p className="library-warning" key={warning}>{warning}</p>)}
        </article>;
      })}
    </section>
    <section className="library-scroll library-publish" aria-label="Confirm copying">
      <h3><LockKeyhole size={16} aria-hidden="true" /> Private copies</h3>
      <p>Maps start inactive and fully covered by fog. Pins, notes, handouts, tables and freshly shuffled decks start GM only.</p>
      <p>Actors, tokens, conversations, permissions, invitations, private hands and histories stay behind.</p>
      {preview.items.some(({ encounter }) => encounter) && <p>Encounter plans bring only their names and threat rosters. Difficulty uses this table’s characters. Pick a party and place monsters separately after copying.</p>}
      {preview.imageBytes > 0 && <p>Images enter the Prep library for map editors. {formatStorageBytes(preview.imageBytes)} of original images will be re-encoded with new previews.</p>}
      <div className="library-notices">
        <small>One additional GM-only journal</small>
        <strong>{preview.credits.title}</strong>
        <p className="library-verbatim">{preview.credits.body}</p>
      </div>
      <label className="library-confirm">
        <input type="checkbox" checked={confirmed} disabled={locked} onChange={(event) => confirm(event.target.checked)} />
        <span>I reviewed the copies and credits and have permission to bring them into <strong>{destination}</strong>.</span>
      </label>
    </section>
  </div>;
}

export function LibraryReceipt({ receipt, destination, openEncounter }: { receipt: LibraryCopyReceipt; destination: string; openEncounter?(id: string): void }) {
  return <div className="library-scroll library-receipt">
    <h3><Check size={19} aria-hidden="true" /> Copied to {destination}</h3>
    <p>Private copies are ready. Find the credits in Journal. The active table is unchanged.</p>
    {receipt.created.some((entry) => entry.kind === "encounter") && <p>Reopen plans from Combat → Plan encounter. Select a map before placing monsters.</p>}
    {receipt.storedBytes > 0 && <p>New images and previews use {formatStorageBytes(receipt.storedBytes)}.</p>}
    {receipt.created.map((entry) => <div className="library-heading" key={itemKey(entry)}>
      <ItemIcon kind={entry.kind} /><div><strong>{entry.name}</strong><small>{kindNames[entry.kind]}</small></div>
      {entry.kind === "encounter" && openEncounter && <button type="button" className="ghost-button"
        aria-label={"Open encounter · " + entry.name} onClick={() => openEncounter(entry.id)}>Open encounter</button>}
    </div>)}
  </div>;
}
