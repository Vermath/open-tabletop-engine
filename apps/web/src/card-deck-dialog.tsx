import type { CardDeck, CardDeckAction } from "@open-tabletop/core";
import { Pencil, Plus, Spade, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { CardDeckMutation } from "./card-deck-actions.js";
import { CardDeckEditor } from "./card-deck-editor.js";
import type { CardDeckPanelProps } from "./card-deck-launcher.js";
import { CardTable } from "./card-deck-table.js";
import { useDevicePreference } from "./device-preference.js";
import { errorMessage } from "./sheet-format.js";
import { choice, matchingChoice, openingDeck, validDeckChoice, type CollectionChoice } from "./table-collection-preferences.js";
import "./card-deck.css";

const messages: Record<CardDeckAction["type"], string> = {
  draw: "Added to your hand", deal: "Cards dealt", shuffle: "Draw pile shuffled", recall: "Recalled and shuffled",
  reveal: "Card revealed", revealAll: "Cards revealed", take: "Returned to your hand", play: "Card played",
  discard: "Card discarded", give: "Card passed privately", edit: "Deck saved",
  "round.start": "Blind round open", "round.choose": "Answer saved", "round.withdraw": "Answer withdrawn",
  "round.reveal": "Answers shuffled and revealed", "round.award": "Point awarded",
  "round.close": "Round closed", "round.resetScores": "Scores cleared",
  "trade.offer": "Trade offered", "trade.counter": "Return card offered", "trade.accept": "Cards exchanged", "trade.cancel": "Trade closed",
};

export default function CardDeckDialog({ decks, members, canManage, canPlay, mutate, close, draftKey, choiceKey }: CardDeckPanelProps & { close(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const [saved, remember, resetVersion] = useDevicePreference<CollectionChoice | null>(choiceKey, null, validDeckChoice);
  const [opening, leaveOpening] = useState(() => openingDeck(decks, saved));
  const [editor, edit] = useState<CardDeck | "create" | undefined>(decks.length ? undefined : "create");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const selected = resetVersion ? saved : opening ?? saved ?? openingDeck(decks, null);
  const deck = matchingChoice(decks, selected);

  function select(value: CollectionChoice | null) {
    leaveOpening(undefined);
    remember(value && choice(value));
  }

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  function reset() {
    edit(undefined);
    setError("");
    setStatus("");
  }

  async function submit(mutation: CardDeckMutation, clearDraft?: () => boolean) {
    if (pending.current) return false;
    let applied = false;
    pending.current = true;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await mutate(mutation, (deckId) => {
        applied = true;
        if (mutation.kind === "delete") select(null);
        else if (mutation.kind === "create") select({ id: deckId, visibility: mutation.input.visibility });
        else if (mutation.action.type === "edit") select({ id: deckId, visibility: mutation.action.input.visibility });
        edit(undefined);
        setStatus(mutation.kind === "create" ? mutation.creation?.replayOnly ? "Deck save confirmed" : "Deck shuffled and ready"
          : mutation.kind === "delete" ? "Deck deleted" : messages[mutation.action.type]);
        if (clearDraft && !clearDraft()) {
          const confirmed = mutation.kind === "delete" ? "Deck deleted"
            : mutation.kind === "action" && mutation.action.type === "round.start" ? "Blind round started" : "Deck saved";
          setError(confirmed + " on the host. Could not clear the local draft. Check Manage → Account → On this device → Unsent drafts.");
        }
      });
    } catch (cause) { setError(errorMessage(cause)); }
    finally { pending.current = false; setBusy(false); }
    return applied;
  }

  return <dialog className="deck-dialog" ref={dialog} aria-label="Card decks" aria-modal="true"
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <header className="deck-header">
      <h2><Spade size={20} fill="currentColor" aria-hidden="true" /> {editor === "create" ? "New deck" : editor ? "Edit deck" : "Card decks"}</h2>
      {!editor && decks.length > 0 && <select aria-label="Campaign deck" value={deck?.id ?? ""} disabled={busy} onChange={(event) => {
        const next = decks.find((row) => row.id === event.target.value);
        if (next) { reset(); select(next); }
      }}>
        {!deck && <option value="" disabled>Choose a deck</option>}
        {decks.map((item) => <option key={item.id} value={item.id}>
          {item.name}{item.round ? " · Blind round" : ""}{item.trades?.length ? " · Trade" : ""}
          {item.hand.length ? " · " + item.hand.length + " in hand" : ""}{item.visibility === "gm_only" ? " · GM" : ""}
        </option>)}
      </select>}
      {!editor && canManage && <div className="deck-line">
        {deck?.contents && !deck.round && <button className="ghost-button" type="button" disabled={busy} onClick={() => { reset(); edit(deck); }}><Pencil size={14} /> Edit deck</button>}
        <button className="ghost-button" type="button" disabled={busy} onClick={() => { reset(); edit("create"); }}><Plus size={15} /> New deck</button>
      </div>}
      <button className="icon-button" type="button" aria-label="Close card decks" onClick={close}><X size={20} /></button>
    </header>
    {error && <p role="alert" className="deck-error">{error}</p>}
    {canManage && editor ? <CardDeckEditor source={editor === "create" ? undefined : editor} draftKey={draftKey} members={members}
      latest={editor === "create" ? undefined : decks.find((item) => item.id === editor.id)}
      cancel={() => decks.length ? reset() : close()} busy={busy} submit={submit} />
      : deck ? <CardTable key={deck.id + ":" + (deck.round?.phase ?? "table")} deck={deck} members={members} canManage={canManage} canPlay={canPlay} busy={busy} status={status}
          draftKey={draftKey}
          act={(action, expectedUpdatedAt = deck.updatedAt, clearDraft) => submit({ kind: "action", action, deckId: deck.id, expectedUpdatedAt }, clearDraft)} />
      : <p className="deck-empty" role="status">{decks.length ? "Choose a deck to continue." : "No decks in this campaign."}</p>}
  </dialog>;
}
