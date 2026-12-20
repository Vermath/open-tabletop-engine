import type { CardBack, CardDeck, CardDeckInput, CustomCard } from "@open-tabletop/core";
import { Check, LockKeyhole, Plus, Sparkles, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import type { CardDeckMutation } from "./card-deck-actions.js";
import { CardArt, cardSymbols } from "./card-deck-art.js";
import { CardPresetExport, CardPresetImport } from "./card-deck-import.js";
import { maxCards, validCard } from "./card-deck-preset.js";
import { storyCards } from "./card-deck-stories.js";
import { CreateRecovery, useCollectionDraft } from "./collection-create-draft.js";
import { DeviceDraftNotice } from "./use-device-draft.js";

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

function CustomCards({ back, cards, total, update }: {
  back: CardBack;
  cards: CustomCard[];
  total: number;
  update(cards: CustomCard[], presetName?: string): void;
}) {
  const [index, choose] = useState(0);
  const card = cards[index]!;
  const placeholder = cards.length === 1 && !card.name.trim() && !card.text?.trim();
  function change(fields: Partial<CustomCard>) {
    update(cards.map((item, i) => i === index ? { ...item, ...fields } : item));
  }
  function add(items: CustomCard[], replace = false, presetName?: string) {
    const retained = placeholder || replace ? [] : cards;
    choose(retained.length);
    update([...retained, ...items], presetName);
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
      {placeholder ? <>
        <button className="ghost-button" type="button" onClick={() => add(omens)}><Sparkles size={15} /> Use six omens</button>
        <button className="ghost-button" type="button" onClick={() => add(storyCards, true, "Stories by Lanternlight")}>Use story deck · 24</button>
      </>
        : <button className="ghost-button danger" type="button" onClick={remove}><Trash2 size={15} /> Remove card</button>}
      <span>{total} / {maxCards} cards</span>
    </div>
    <CardPresetImport retained={placeholder ? 0 : total} add={add} />
  </div>;
}

function initialDeck(source?: CardDeck): CardDeckInput {
  return {
    name: source?.name ?? "Playing cards", visibility: source?.visibility ?? "public",
    allowPlayerDraw: source?.allowPlayerDraw ?? true, back: source?.back ?? "indigo",
    contents: source?.contents ?? { kind: "standard", jokers: true },
  };
}

/** Only a new design is recoverable. Reject any play state or hidden fields. */
export function validDeckDraft(value: unknown): value is CardDeckInput {
  const deck = value as CardDeckInput;
  if (typeof deck?.name !== "string" || deck.name.length > 80 || Object.keys(deck).length !== 5 ||
    typeof deck.back !== "string" || !Object.hasOwn(backNames, deck.back) || typeof deck.allowPlayerDraw !== "boolean" ||
    (deck.visibility !== "public" && deck.visibility !== "gm_only")) return false;
  const { contents } = deck;
  if (!contents || Object.keys(contents).length !== 2) return false;
  if (contents.kind === "standard") return typeof contents.jokers === "boolean";
  return contents.kind === "custom" && Array.isArray(contents.cards) && contents.cards.length > 0 &&
    contents.cards.length <= maxCards && contents.cards.every((card) =>
      typeof card?.name === "string" && card.name.length <= 80 && cardSymbols.includes(card.symbol) && Number.isFinite(card.copies) &&
      (card.text === undefined || (typeof card.text === "string" && card.text.length <= 240)) &&
      Object.keys(card).every((key) => ["name", "symbol", "copies", "text"].includes(key)));
}

export function CardDeckEditor({ source, latest, draftKey, busy, cancel, submit }: {
  source?: CardDeck;
  latest?: CardDeck;
  draftKey?: string;
  busy: boolean;
  cancel(): void;
  submit(mutation: CardDeckMutation): Promise<boolean>;
}) {
  const device = useCollectionDraft(source ? undefined : draftKey, () => initialDeck(source), validDeckDraft);
  const { draft, pending } = device;
  const { name, visibility, allowPlayerDraw, back, contents } = draft;
  const { kind } = contents;
  const cards = contents.kind === "custom" ? contents.cards : [];
  const jokers = contents.kind === "standard" && contents.jokers;
  const alternate = useRef({ cards: [emptyCard], jokers: true });
  const [deleting, confirmDelete] = useState(false);
  function update(patch: Partial<CardDeckInput>) {
    device.setDraft({ ...draft, ...patch });
  }
  function switchDesign(next: CardDeck["kind"]) {
    if (next === kind) return;
    if (kind === "custom") alternate.current.cards = cards;
    else alternate.current.jokers = jokers;
    update({
      name: !source && name === (kind === "custom" ? "Custom deck" : "Playing cards") ? next === "custom" ? "Custom deck" : "Playing cards" : name,
      contents: next === "custom" ? { kind: next, cards: alternate.current.cards } : { kind: next, jokers: alternate.current.jokers },
    });
  }
  const total = kind === "custom" ? cards.reduce((sum, item) => sum + item.copies, 0) : jokers ? 54 : 52;
  const locked = source && (source.drawCount < source.size || !!source.scores?.length);
  const stale = source && source.updatedAt !== latest?.updatedAt;
  const invalid = !name.trim() || (kind === "custom" && (total > maxCards || !cards.every(validCard))) ||
    (!source && (!draftKey || device.status === "conflict"));
  async function save() {
    if (busy || stale || invalid) return;
    const input = { ...draft, name: name.trim() };
    if (source) return submit({ kind: "action", deckId: source.id, expectedUpdatedAt: source.updatedAt, action: { type: "edit", input } });
    const attempt = device.prepare();
    if (attempt && await submit({ kind: "create", input, creation: attempt.creation })) attempt.confirm();
  }
  return <form className="deck-editor" onSubmit={(event) => { event.preventDefault(); if (!deleting) void save(); }}>
    <div className="deck-editor-fields">
      <fieldset className="deck-flow" disabled={busy || deleting || pending}>
        <label>Deck name<input type="text" value={name} onChange={(event) => update({ name: event.target.value })} maxLength={80} required /></label>
        {device.status !== "idle" && <div className="deck-line">
          <DeviceDraftNotice status={device.status} />
          {!pending && <button className="ghost-button" type="button" onClick={() => { device.discard(); cancel(); }}>Discard draft</button>}
        </div>}
        <div>
          <div className="deck-label">Card back</div>
          <div className="deck-backs" role="group" aria-label="Card back">
            {(Object.keys(backNames) as CardBack[]).map((item) => <button key={item} type="button" aria-pressed={back === item} onClick={() => update({ back: item })}>
              <CardArt back={item} /> {backNames[item]}
            </button>)}
          </div>
        </div>
        <label>Deck visibility
          <select value={visibility} disabled={locked} onChange={(event) => update({ visibility: event.target.value as CardDeck["visibility"] })}>
            <option value="public">Whole table</option>
            <option value="gm_only">GMs only</option>
          </select>
        </label>
        {visibility === "public" && <label className="deck-check"><input type="checkbox" checked={allowPlayerDraw} onChange={(event) => update({ allowPlayerDraw: event.target.checked })} /> Players can draw their own cards</label>}
        <p>{visibility === "public" ? "Plays and reveals appear in campaign chat. Hands are private, even from the GM." : "Only campaign managers can see this deck. Plays stay out of chat."}</p>
        <p>Campaign archives save the deck design. Import starts a freshly shuffled deck with empty hands.</p>
        {kind === "custom" && <CardPresetExport name={name} cards={cards} disabled={invalid} />}
      </fieldset>
      <fieldset className="deck-flow deck-design" disabled={busy || locked || deleting || pending}>
        <div className="deck-options" role="group" aria-label="Deck type">
          <button type="button" aria-pressed={kind === "standard"} onClick={() => switchDesign("standard")}>Playing cards</button>
          <button type="button" aria-pressed={kind === "custom"} onClick={() => switchDesign("custom")}>Custom deck</button>
        </div>
        {kind === "custom" ? <CustomCards back={back} cards={cards} total={total} update={(next, presetName) => {
          update({ name: !source && name === "Custom deck" && presetName ? presetName : name, contents: { kind: "custom", cards: next } });
        }} /> :
          <>
            <div className="deck-fan">
              <CardArt back={back} />
              <CardArt back={back} face={{ suit: "spades", rank: "A", name: "Ace of Spades" }} />
              <CardArt back={back} face={{ suit: "hearts", rank: "K", name: "King of Hearts" }} />
            </div>
            <label className="deck-check"><input type="checkbox" checked={jokers} onChange={(event) => update({ contents: { kind: "standard", jokers: event.target.checked } })} /> Include red and black jokers</label>
            <p>{total} cards · Four suits, ace through king</p>
          </>}
        {locked && <p className="deck-warning"><LockKeyhole size={14} /> Recall all cards{source.scores?.length ? " and clear scores" : ""} to change the faces or visibility.</p>}
      </fieldset>
    </div>
    <footer className="deck-footer">
      {pending && !busy && <CreateRecovery conflict={device.status === "conflict"} editAsNew={device.editAsNew} />}
      {stale && <p role="alert">This deck changed while you were editing. Reopen the editor to review it before saving.</p>}
      {deleting && source ? <>
        <p role="alert">Delete “{source.name}” and every card in play? Past chat messages stay in the campaign.</p>
        <button type="button" className="ghost-button" disabled={busy} onClick={() => confirmDelete(false)}>Keep deck</button>
        <button type="button" className="ghost-button danger" disabled={busy || stale} onClick={() => submit({ kind: "delete", deckId: source.id, expectedUpdatedAt: source.updatedAt })}>Confirm deletion</button>
      </> : <>
        {source && <button type="button" className="ghost-button danger" disabled={busy || stale} onClick={() => confirmDelete(true)}><Trash2 size={15} /> Delete deck</button>}
        <button type="button" className="ghost-button" disabled={busy} onClick={cancel}>Cancel</button>
        <button type="submit" className="primary-button" disabled={busy || stale || invalid}><Check size={16} /> {source ? "Save deck" : pending ? "Retry save" : "Create deck"}</button>
      </>}
    </footer>
  </form>;
}
