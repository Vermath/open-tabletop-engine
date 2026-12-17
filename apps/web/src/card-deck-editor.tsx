import type { CardBack, CardDeck, CardDeckInput, CustomCard } from "@open-tabletop/core";
import { Check, LockKeyhole, Plus, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import type { CardDeckMutation } from "./card-deck-actions.js";
import { CardArt, cardSymbols } from "./card-deck-art.js";

const backNames: Record<CardBack, string> = { indigo: "Indigo", crimson: "Crimson", jade: "Jade", slate: "Slate" };
const emptyCard: CustomCard = { name: "", symbol: "star", copies: 1 };
const omens: CustomCard[] = [
  { symbol: "key", name: "The Key", text: "A door opens. Who has waited on the other side?", copies: 1 },
  { symbol: "moon", name: "Moonless", text: "Hide a sign of your passing. What do you leave behind instead?", copies: 1 },
  { symbol: "leaf", name: "New Growth", text: "Restore one thing the party thought lost.", copies: 1 },
  { symbol: "eye", name: "The Witness", text: "Someone saw everything. Who earns their trust?", copies: 1 },
  { symbol: "flame", name: "Last Ember", text: "Trade a possession for one more chance.", copies: 1 },
  { symbol: "crown", name: "The Crown", text: "An old promise comes due. Who made it?", copies: 1 },
];
const maxCards = 200;

function validCard(card: CustomCard) {
  return Boolean(card.name.trim()) && card.name.length <= 80 && (card.text?.length ?? 0) <= 240 &&
    Number.isInteger(card.copies) && card.copies > 0 && card.copies <= maxCards;
}

export function parseCardList(text: string): CustomCard[] {
  return text.split(/\r?\n/).filter((line) => line.trim()).map((line, index) => {
    const [name, ...detail] = line.split("|");
    return { name: name!.trim(), text: detail.join("|").trim(), symbol: cardSymbols[index % cardSymbols.length]!, copies: 1 };
  });
}

function CustomCards({ back, cards, total, update }: {
  back: CardBack;
  cards: CustomCard[];
  total: number;
  update(cards: CustomCard[]): void;
}) {
  const [index, choose] = useState(0);
  const [paste, setPaste] = useState("");
  const card = cards[index]!;
  const pending = parseCardList(paste);
  const placeholder = cards.length === 1 && !card.name.trim() && !card.text?.trim();
  const invalid = pending.some((item) => !validCard(item)) || pending.length + (placeholder ? 0 : total) > maxCards;
  function change(fields: Partial<CustomCard>) {
    update(cards.map((item, i) => i === index ? { ...item, ...fields } : item));
  }
  function add(items: CustomCard[]) {
    const retained = placeholder ? [] : cards;
    choose(retained.length);
    update([...retained, ...items]);
    setPaste("");
  }
  function remove() {
    choose(Math.max(0, index - 1));
    update(cards.length === 1 ? [emptyCard] : cards.filter((_, i) => i !== index));
  }
  return <div className="deck-flow">
    <div className="deck-line">
      <select aria-label="Edit card" value={index} onChange={(event) => choose(Number(event.target.value))}>
        {cards.map((item, i) => <option key={i} value={i}>{i + 1}. {item.name || "Untitled"} × {item.copies}{validCard(item) ? "" : " · incomplete"}</option>)}
      </select>
      <button className="ghost-button" type="button" disabled={!validCard(card) || total >= maxCards} onClick={() => add([emptyCard])}><Plus size={15} /> Add card</button>
    </div>
    <div className="deck-face-editor">
      <CardArt back={back} face={{ ...card, name: card.name || "Your card" }} />
      <label>Card name<input value={card.name} maxLength={80} onChange={(event) => change({ name: event.target.value })} placeholder="The Key" /></label>
      <div className="deck-line">
        <label>Symbol<select value={card.symbol} onChange={(event) => change({ symbol: event.target.value as CustomCard["symbol"] })}>
          {cardSymbols.map((symbol) => <option key={symbol} value={symbol}>{symbol[0]!.toUpperCase() + symbol.slice(1)}</option>)}
        </select></label>
        <label>Copies<input type="number" min="1" step="1" max={maxCards} value={card.copies || ""} onChange={(event) => change({ copies: Number(event.target.value) })} /></label>
      </div>
    </div>
    <label>Card text<textarea rows={2} maxLength={240} value={card.text ?? ""} onChange={(event) => change({ text: event.target.value })} placeholder="Effect or prompt (optional)" /></label>
    <div className="deck-line">
      {placeholder ? <button className="ghost-button" type="button" onClick={() => add(omens)}><Sparkles size={15} /> Use six omens</button>
        : <button className="ghost-button danger" type="button" onClick={remove}><Trash2 size={15} /> Remove card</button>}
      <span>{total} / {maxCards} cards</span>
    </div>
    <details className="deck-paste">
      <summary>Paste a list of cards</summary>
      <label>One name per line. Add a vertical bar before optional card text.
        <textarea rows={3} maxLength={65_000} value={paste} onChange={(event) => setPaste(event.target.value)} placeholder={"Dawn | Recover a memory.\nDusk | Lose your way."} />
      </label>
      {invalid && <p role="alert">Use names up to 80 characters and text up to 240. Keep the deck within {maxCards} cards.</p>}
      <button className="ghost-button" type="button" disabled={!pending.length || invalid} onClick={() => add(pending)}>Add {pending.length} from list</button>
    </details>
  </div>;
}

export function CardDeckEditor({ source, latest, busy, cancel, submit }: {
  source?: CardDeck;
  latest?: CardDeck;
  busy: boolean;
  cancel(): void;
  submit(mutation: CardDeckMutation): void;
}) {
  const [name, setName] = useState(source?.name ?? "Playing cards");
  const [visibility, setVisibility] = useState(source?.visibility ?? "public");
  const [allowPlayerDraw, allowDraw] = useState(source?.allowPlayerDraw ?? true);
  const [back, chooseBack] = useState<CardBack>(source?.back ?? "indigo");
  const [deleting, confirmDelete] = useState(false);
  const [kind, setKind] = useState(source?.kind ?? "standard");
  const [jokers, setJokers] = useState(source?.contents?.kind === "standard" ? source.contents.jokers : true);
  const [cards, update] = useState(source?.contents?.kind === "custom" ? source.contents.cards : [emptyCard]);
  const total = kind === "custom" ? cards.reduce((sum, item) => sum + item.copies, 0) : jokers ? 54 : 52;
  const locked = source && source.drawCount < source.size;
  const stale = source && source.updatedAt !== latest?.updatedAt;
  const invalid = !name.trim() || (kind === "custom" && (total > maxCards || !cards.every(validCard)));
  function save() {
    if (busy || stale || invalid) return;
    const contents = kind === "custom" ? { kind, cards } : { kind, jokers };
    const input: CardDeckInput = { name: name.trim(), visibility, allowPlayerDraw, back, contents };
    submit(source ? { kind: "action", deckId: source.id, expectedUpdatedAt: source.updatedAt, action: { type: "edit", input } } : { kind: "create", input });
  }
  return <form className="deck-editor" onSubmit={(event) => { event.preventDefault(); if (!deleting) save(); }}>
    <div className="deck-editor-fields">
      <fieldset className="deck-flow" disabled={busy || deleting}>
        <label>Deck name<input type="text" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required /></label>
        <div>
          <div className="deck-label">Card back</div>
          <div className="deck-backs" role="group" aria-label="Card back">
            {(Object.keys(backNames) as CardBack[]).map((item) => <button key={item} type="button" aria-pressed={back === item} onClick={() => chooseBack(item)}>
              <CardArt back={item} /> {backNames[item]}
            </button>)}
          </div>
        </div>
        <label>Deck visibility
          <select value={visibility} disabled={locked} onChange={(event) => setVisibility(event.target.value as CardDeck["visibility"])}>
            <option value="public">Whole table</option>
            <option value="gm_only">GMs only</option>
          </select>
        </label>
        {visibility === "public" && <label className="deck-check"><input type="checkbox" checked={allowPlayerDraw} onChange={(event) => allowDraw(event.target.checked)} /> Players can draw their own cards</label>}
        <p>{visibility === "public" ? "Plays and reveals appear in campaign chat. Hands are private, even from the GM." : "Only campaign managers can see this deck. Plays stay out of chat."}</p>
        <p>Campaign archives save the deck design. Import starts a freshly shuffled deck with empty hands.</p>
      </fieldset>
      <fieldset className="deck-flow deck-design" disabled={busy || locked || deleting}>
        <div className="deck-options" role="group" aria-label="Deck type">
          <button type="button" aria-pressed={kind === "standard"} onClick={() => setKind("standard")}>Playing cards</button>
          <button type="button" aria-pressed={kind === "custom"} onClick={() => {
            setKind("custom");
            if (!source && name === "Playing cards") setName("Custom deck");
          }}>Custom deck</button>
        </div>
        {kind === "custom" ? <CustomCards back={back} cards={cards} total={total} update={update} /> :
          <>
            <div className="deck-fan">
              <CardArt back={back} />
              <CardArt back={back} face={{ suit: "spades", rank: "A", name: "Ace of Spades" }} />
              <CardArt back={back} face={{ suit: "hearts", rank: "K", name: "King of Hearts" }} />
            </div>
            <label className="deck-check"><input type="checkbox" checked={jokers} onChange={(event) => setJokers(event.target.checked)} /> Include red and black jokers</label>
            <p>{total} cards · Four suits, ace through king</p>
          </>}
        {locked && <p className="deck-warning"><LockKeyhole size={14} /> Recall all cards to change the faces or visibility.</p>}
      </fieldset>
    </div>
    <footer className="deck-footer">
      {stale && <p role="alert">This deck changed while you were editing. Reopen the editor to review it before saving.</p>}
      {deleting && source ? <>
        <p role="alert">Delete “{source.name}” and every card in play? Past chat messages stay in the campaign.</p>
        <button type="button" className="ghost-button" disabled={busy} onClick={() => confirmDelete(false)}>Keep deck</button>
        <button type="button" className="ghost-button danger" disabled={busy || stale} onClick={() => submit({ kind: "delete", deckId: source.id, expectedUpdatedAt: source.updatedAt })}>Confirm deletion</button>
      </> : <>
        {source && <button type="button" className="ghost-button danger" disabled={busy || stale} onClick={() => confirmDelete(true)}><Trash2 size={15} /> Delete deck</button>}
        <button type="button" className="ghost-button" disabled={busy} onClick={cancel}>Cancel</button>
        <button type="submit" className="primary-button" disabled={busy || stale || invalid}><Check size={16} /> {source ? "Save deck" : "Create deck"}</button>
      </>}
    </footer>
  </form>;
}
