import type { CardDeck, CardDeckTradeAction, CardFace } from "@open-tabletop/core";
import { ArrowLeftRight, LockKeyhole, X } from "lucide-react";
import { useState } from "react";
import { CardArt } from "./card-deck-art.js";
import type { CardAction } from "./card-deck-controls.js";
import { tradeNeedsAnswer } from "./table-collection-preferences.js";

type Props = { deck: CardDeck; busy: boolean; act: CardAction; close(): void };

export function OfferTrade({ deck, busy, act, back, close, partner, cardId, revision }: Props & {
  partner?: { id: string; name: string }; cardId: string; revision: string; back(): void;
}) {
  const face = deck.hand.find((row) => row.id === cardId)?.face;
  if (!partner || !face || deck.updatedAt !== revision) return <section className="deck-tray">
    <p role="alert">The deck or player changed. Choose the card and recipient again.</p>
    <button type="button" className="ghost-button" onClick={close}>Close trade</button>
  </section>;
  return <section className="deck-tray deck-inspector" aria-label="Offer a trade">
    <CardArt back={deck.back} face={face} />
    <div className="deck-flow">
      <div className="deck-line"><h3>Offer {face.name} to {partner.name}?</h3></div>
      <p className="deck-description">They’ll see this face privately and can offer one card in return. You decide whether to swap.</p>
      <div className="deck-line">
        <button type="button" disabled={busy} className="ghost-button" onClick={back}>Back</button>
        <button type="button" disabled={busy} className="primary-button" onClick={async () => {
          if (await act({ type: "trade.offer", cardId, userId: partner.id }, revision)) close();
        }}>Send offer</button>
      </div>
    </div>
  </section>;
}

function TradeCard({ deck, title, face }: { deck: CardDeck; title: string; face?: CardFace }) {
  return <div className="deck-trade-card">
    <CardArt back={deck.back} face={face} />
    <div>
      <span className="deck-label">{title}</span>
      <strong>{face?.name ?? "No card yet"}</strong>
      {face && "text" in face && face.text && <p>{face.text}</p>}
    </div>
  </div>;
}

export function TradeReview({ deck, busy, act, close, name }: Props & { name(userId: string): string }) {
  const trades = deck.trades ?? [];
  const [selected, select] = useState(() => ({
    id: (trades.find(tradeNeedsAnswer) ?? trades[0])?.id, revision: deck.updatedAt,
  }));
  const [cardId, choose] = useState("");
  const trade = trades.find((row) => row.id === selected.id);
  const stale = selected.revision !== deck.updatedAt;
  const available = deck.hand.filter((card) => !trades.some((row) => row.yourCardId === card.id));
  const yours = trade?.yourCardId ? deck.hand.find((card) => card.id === trade.yourCardId)
    : available.find((card) => card.id === cardId);
  const responding = trade?.role === "recipient" && !trade.yourCardId;
  const accepting = trade?.role === "sender" && Boolean(trade.theirFace);
  function review(id: string) {
    choose("");
    select({ id, revision: deck.updatedAt });
  }
  async function submit(action: CardDeckTradeAction) {
    if (!stale && !busy && await act(action, selected.revision)) close();
  }
  return <section className="deck-tray deck-trades" aria-label="Private trades">
    <div className="deck-line">
      <h3><LockKeyhole size={15} aria-hidden="true" /> Private trade</h3>
      {trade && <strong>With {name(trade.partnerUserId)}</strong>}
      <button type="button" className="icon-button" aria-label="Close trades" disabled={busy} onClick={close}><X size={17} /></button>
    </div>
    {(trades.length > 1 || !trade && trades.length > 0) && <select aria-label="Trade with" value={trade?.id ?? ""} disabled={busy}
      onChange={(event) => review(event.target.value)}>
      {!trade && <option value="" disabled>Choose another offer</option>}
      {trades.map((row) => <option key={row.id} value={row.id}>{name(row.partnerUserId)} · {tradeNeedsAnswer(row) ? "Your choice" : "Waiting"}</option>)}
    </select>}
    {!trade ? <p role="status">This trade closed. Check your hand.</p> : stale ? <div className="deck-line">
      <p role="alert">The deck changed. Check the latest offer before deciding.</p>
      <button type="button" className="ghost-button" onClick={() => review(trade.id)}>Review current trade</button>
    </div> : <>
      <div className="deck-trade-pair">
        <TradeCard deck={deck} title="You give" face={yours?.face} />
        <ArrowLeftRight size={16} aria-hidden="true" />
        <TradeCard deck={deck} title="You get" face={trade.theirFace} />
      </div>
      {responding ? <>
        <label>Return card<select value={yours?.id ?? ""} disabled={busy} onChange={(event) => choose(event.target.value)}>
          <option value="">{available.length ? "Choose one card" : "All your cards are already offered"}</option>
          {available.map((card) => <option key={card.id} value={card.id}>{card.face.name}</option>)}
        </select></label>
        <p>Only {name(trade.partnerUserId)} sees the face you offer. If they accept, both cards swap immediately.</p>
      </> : <p>{accepting ? "Accept to exchange these two cards now." : "Waiting for " + name(trade.partnerUserId) + ". You can cancel until the swap."}</p>}
      <div className="deck-line">
        <button type="button" className="ghost-button" disabled={busy} onClick={() => void submit({ type: "trade.cancel", tradeId: trade.id })}>
          {responding ? "Decline trade" : "Cancel trade"}
        </button>
        {responding && <button type="button" className="primary-button" disabled={busy || !yours}
          onClick={() => yours && void submit({ type: "trade.counter", tradeId: trade.id, cardId: yours.id })}>Offer return card</button>}
        {accepting && <button type="button" className="primary-button" disabled={busy}
          onClick={() => void submit({ type: "trade.accept", tradeId: trade.id })}>Accept trade</button>}
      </div>
    </>}
  </section>;
}
