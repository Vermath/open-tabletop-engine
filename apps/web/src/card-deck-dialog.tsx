import type { CardDeck, CardDeckAction } from "@open-tabletop/core";
import { Pencil, Plus, Spade, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { CardDeckMutation } from "./card-deck-actions.js";
import { CardDeckEditor } from "./card-deck-editor.js";
import type { CardDeckPanelProps } from "./card-deck-launcher.js";
import { CardTable } from "./card-deck-table.js";
import { errorMessage } from "./sheet-format.js";
import "./card-deck.css";

const messages: Record<CardDeckAction["type"], string> = {
  draw: "Added to your hand", deal: "Cards dealt", shuffle: "Draw pile shuffled", recall: "Recalled and shuffled",
  reveal: "Card revealed", revealAll: "Cards revealed", take: "Returned to your hand", play: "Card played",
  discard: "Card discarded", give: "Card passed privately", edit: "Deck saved",
  "round.start": "Blind round open", "round.choose": "Answer saved", "round.withdraw": "Answer withdrawn",
  "round.reveal": "Answers shuffled and revealed", "round.award": "Point awarded",
  "round.close": "Round closed", "round.resetScores": "Scores cleared",
};

export default function CardDeckDialog({ decks, members, canManage, canPlay, mutate, close, draftKey }: CardDeckPanelProps & { close(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const [selected, select] = useState(decks.find((deck) => deck.round)?.id ?? decks.find((deck) => deck.hand.length)?.id);
  const [editor, edit] = useState<CardDeck | "create" | undefined>(decks.length ? undefined : "create");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const deck = decks.find((item) => item.id === selected) ?? decks[0];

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

  async function submit(mutation: CardDeckMutation) {
    if (pending.current) return false;
    let applied = false;
    pending.current = true;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await mutate(mutation, (deckId) => {
        applied = true;
        select(mutation.kind === "delete" ? undefined : deckId);
        edit(undefined);
        setStatus(mutation.kind === "create" ? "Deck shuffled and ready" : mutation.kind === "delete" ? "Deck deleted" : messages[mutation.action.type]);
      });
    } catch (cause) { setError(errorMessage(cause)); }
    finally { pending.current = false; setBusy(false); }
    return applied;
  }

  return <dialog className="deck-dialog" ref={dialog} aria-label="Card decks" aria-modal="true"
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <header className="deck-header">
      <h2><Spade size={20} fill="currentColor" aria-hidden="true" /> {editor === "create" ? "New deck" : editor ? "Edit deck" : "Card decks"}</h2>
      {!editor && deck && <select aria-label="Campaign deck" value={deck.id} disabled={busy} onChange={(event) => { reset(); select(event.target.value); }}>
        {decks.map((item) => <option key={item.id} value={item.id}>{item.name}{item.round ? " · Blind round" : ""}{item.hand.length ? " · " + item.hand.length + " in hand" : ""}{item.visibility === "gm_only" ? " · GM" : ""}</option>)}
      </select>}
      {!editor && canManage && <div className="deck-line">
        {deck?.contents && !deck.round && <button className="ghost-button" type="button" disabled={busy} onClick={() => { reset(); edit(deck); }}><Pencil size={14} /> Edit deck</button>}
        <button className="ghost-button" type="button" disabled={busy} onClick={() => { reset(); edit("create"); }}><Plus size={15} /> New deck</button>
      </div>}
      <button className="icon-button" type="button" aria-label="Close card decks" onClick={close}><X size={20} /></button>
    </header>
    {error && <p role="alert" className="deck-error">{error}</p>}
    {canManage && editor ? <CardDeckEditor source={editor === "create" ? undefined : editor} draftKey={draftKey}
      latest={editor === "create" ? undefined : decks.find((item) => item.id === editor.id)}
      cancel={() => decks.length ? reset() : close()} busy={busy} submit={submit} />
      : deck ? <CardTable key={deck.id + ":" + (deck.round?.phase ?? "table")} deck={deck} members={members} canManage={canManage} canPlay={canPlay} busy={busy} status={status}
          act={(action, expectedUpdatedAt = deck.updatedAt) => submit({ kind: "action", action, deckId: deck.id, expectedUpdatedAt })} />
      : <p className="deck-empty" role="status">No decks in this campaign.</p>}
  </dialog>;
}
