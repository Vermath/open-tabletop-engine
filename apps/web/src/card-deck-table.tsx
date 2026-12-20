import type { CardDeck, CardFace } from "@open-tabletop/core";
import { ArrowDownUp, ArrowLeftRight, Check, Eye, Feather, Layers, LockKeyhole, Spade } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { CardControls, CountPicker, DealerControls, DeckTools, playingSeats, type CardAction, type CardSelection, type DeckTool } from "./card-deck-controls.js";
import type { CardDeckPanelProps } from "./card-deck-launcher.js";
import { CardArt } from "./card-deck-art.js";
import { BlindRound, RoundScores, RoundSetup, roundPromptKey } from "./card-deck-round.js";
import { TradeReview } from "./card-deck-trade.js";

type TableProps = Pick<CardDeckPanelProps, "members" | "canManage" | "canPlay" | "draftKey"> & {
  deck: CardDeck;
  busy: boolean;
  status: string;
  act: CardAction;
};

function sortKey(face: CardFace) {
  if ("symbol" in face) return face.name;
  const rank = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "Red", "Black"].indexOf(face.rank);
  return (face.suit === "joker" ? "z" : face.suit) + String(rank).padStart(2, "0");
}

export function CardTable({ deck, members, canManage, canPlay, busy, act, status, draftKey }: TableProps) {
  const [count, setCount] = useState(1);
  const [sorted, sort] = useState(false);
  const [discard, showDiscard] = useState(false);
  const [tray, open] = useState<CardSelection | DeckTool | "round" | "trades">();
  const [dragged, drag] = useState<string>();
  const area = useRef<HTMLDivElement>(null);
  const selection = typeof tray === "object" ? tray : undefined;
  useLayoutEffect(() => {
    if (selection) area.current?.querySelector(".deck-card[aria-pressed=true]")?.scrollIntoView({ block: "nearest" });
  }, [selection]);
  const tool = typeof tray === "string" && tray !== "round" && tray !== "trades" ? tray : undefined;
  const seats = playingSeats(deck, members);
  const hand = sorted ? [...deck.hand].sort((a, b) => sortKey(a.face).localeCompare(sortKey(b.face))) : deck.hand;
  const canDraw = canPlay && (canManage || deck.allowPlayerDraw);
  const place = discard && deck.discard.length ? "discard" : "table";
  const cards = place === "discard" ? [...deck.discard].reverse() : deck.table;
  const names = new Map(members.filter((member) => member.campaignId === deck.campaignId).map(({ user }) => [user.id, user.displayName]));
  for (const seat of seats) names.set(seat.id, seat.name);
  const name = (id: string) => id === deck.viewerUserId ? "You" : names.get(id) ?? "Former player";
  const close = () => open(undefined);
  const controls = { deck, seats, act, busy, close };
  function cardButton(zone: CardSelection["place"], card: { id: string; face?: CardFace; userId?: string }) {
    const { id, face, userId } = card;
    const selected = selection?.place === zone && selection.id === id;
    const title = face?.name ?? "Face-down card";
    return <button key={id} className="deck-card" type="button" aria-label={title} title={title} aria-pressed={selected} disabled={busy}
      onClick={() => open(selected ? undefined : { place: zone, id })}
      draggable={zone === "hand" && !busy} onDragEnd={() => drag(undefined)}
      onDragStart={(event) => {
        if (zone !== "hand") return;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("application/x-otte-card", "hand");
        drag(id);
      }}>
      <CardArt back={deck.back} face={face} />
      {userId && <span>{name(userId)}</span>}
    </button>;
  }

  const rounds = { deck, name, busy, act, canManage };
  if (deck.round) return <BlindRound {...rounds} round={deck.round} canPlay={canPlay} />;
  const promptKey = tray === "round" && canManage ? roundPromptKey(deck, members, draftKey) : undefined;
  return <div className="deck-table">
    <div className="deck-play-area" ref={area}>
      <div className="deck-toolbar">
        {canManage && <div className="deck-line">
          <DeckTools deck={deck} busy={busy} selected={tool} choose={(next) => open(tool === next ? undefined : next)} />
          <button type="button" className="ghost-button" disabled={busy} aria-expanded={tray === "round"}
            onClick={() => open(tray === "round" ? undefined : "round")}><Feather size={15} aria-hidden="true" /> Blind round</button>
        </div>}
        {canPlay && Boolean(deck.trades?.length) && <button type="button" className="ghost-button" disabled={busy}
          aria-expanded={tray === "trades"} onClick={() => open(tray === "trades" ? undefined : "trades")}>
          <ArrowLeftRight size={15} aria-hidden="true" /> Private trades · {deck.trades?.length}
        </button>}
        <span role="status">{busy ? "Saving…" : status ? <><Check size={14} /> {status}</> :
          deck.visibility === "public" ? "Plays and reveals go to chat" : "GM only · No chat messages"}</span>
      </div>
      <div className="deck-felt">
        <div className="deck-pile">
          <div className={deck.drawCount ? "deck-stack" : "deck-stack deck-stack-empty"}>
            {deck.drawCount ? <CardArt back={deck.back} /> : <Spade size={24} />}
          </div>
          <strong>{deck.drawCount} / {deck.size} left</strong>
          {canDraw ? <div className="deck-draw">
            <CountPicker label="Cards to draw" count={count} setCount={setCount} />
            <button type="button" className="primary-button" disabled={busy || deck.drawCount < count} onClick={async () => {
              if (await act({ type: "draw", count })) close();
            }}>Draw</button>
          </div> : <small>{canPlay ? "GM deals" : "Watching"}</small>}
        </div>
        <div className="deck-mat">
          <div className="deck-line">
            <h3>{place === "discard" ? "Discard pile" : "On the table"} <span>{cards.length}</span></h3>
            {place === "discard" && <button className="ghost-button" type="button" onClick={() => { showDiscard(false); close(); }}>Back to table</button>}
          </div>
          {dragged && hand.some((card) => card.id === dragged) ? <div className="deck-drop">
            {[false, true].map((faceDown) => <div key={String(faceDown)}
              onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }}
              onDrop={async (event) => {
                event.preventDefault();
                drag(undefined);
                if (await act({ type: "play", cardId: dragged, faceDown })) { showDiscard(false); close(); }
              }}>
              {faceDown ? <Layers size={22} /> : <Eye size={22} />} Play face {faceDown ? "down" : "up"}
            </div>)}
          </div> : cards.length ? <div className="deck-rack" role="group" aria-label={place === "table" ? "Played cards" : "Discarded cards"}>
            {cards.map((card) => cardButton(place, card))}
          </div> : <div className="deck-vacant">
            <Spade size={36} strokeWidth={1} />
            <p>{canPlay && hand.length ? "Choose a card in your hand to play." : "Played cards appear here."}</p>
          </div>}
        </div>
        <button type="button" className="deck-pile deck-waste" disabled={!deck.discard.length || busy}
          aria-label="Show discard pile" aria-pressed={place === "discard"}
          onClick={() => { showDiscard(place !== "discard"); close(); }}>
          {deck.discard.length ? <CardArt back={deck.back} face={deck.discard.at(-1)?.face} /> :
            <div className="deck-stack deck-stack-empty"><Layers size={24} /></div>}
          <strong>Discard · {deck.discard.length}</strong>
        </button>
      </div>
      {!!deck.handCounts.length && <div className="deck-seats" role="group" aria-label="Cards held by each seat">
        {deck.handCounts.map(({ userId, count }) => <span key={userId}>{name(userId)} <strong>{count}</strong></span>)}
      </div>}
      <RoundScores {...rounds} />
      {canPlay && <section className="deck-hand" aria-label="Your hand">
        <div className="deck-line">
          <h3>Your hand <span aria-live="polite">{hand.length}</span></h3>
          <span><LockKeyhole size={13} /> {deck.trades?.some((trade) => trade.yourCardId) ? "Offers shared privately" : "Only you"}</span>
          {hand.length > 1 && <button type="button" className="ghost-button" aria-pressed={sorted} onClick={() => sort(!sorted)}>
            <ArrowDownUp size={14} /> {sorted ? "Draw order" : deck.kind === "custom" ? "Sort by name" : "Sort by suit"}
          </button>}
        </div>
        {hand.length ? <div className="deck-rack" role="group" aria-label="Hand cards">
          {hand.map((card) => cardButton("hand", card))}
        </div> : <p>{!deck.drawCount ? "No cards left to draw." : canDraw ? "Draw a card to start your hand." : "Your cards will appear when the GM deals."}</p>}
      </section>}
    </div>
    {tool && canManage && <DealerControls key={tool} {...controls} tool={tool} />}
    {tray === "round" && canManage && <RoundSetup key={promptKey} {...controls} promptKey={promptKey} />}
    {tray === "trades" && canPlay && <TradeReview {...controls} name={name} />}
    {selection && <CardControls key={selection.id} {...controls} selection={selection} canManage={canManage} canPlay={canPlay} />}
  </div>;
}
