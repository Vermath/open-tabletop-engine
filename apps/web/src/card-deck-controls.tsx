import type { CardDeck, CardDeckAction } from "@open-tabletop/core";
import { ArrowDownToLine, ArrowLeftRight, Eye, Layers, RotateCcw, Send, Shuffle, X } from "lucide-react";
import { useState } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { CardArt } from "./card-deck-art.js";
import { OfferTrade } from "./card-deck-trade.js";

export type CardSelection = {
  place: "hand" | "table" | "discard";
  id: string;
};
export type DeckTool = "deal" | "recall" | "shuffle" | "revealAll";
export type CardAction = (action: CardDeckAction, expectedUpdatedAt?: string, clearDraft?: () => boolean) => Promise<boolean>;
type Seat = { id: string; name: string; player: boolean };
type Controls = { deck: CardDeck; seats: Seat[]; act: CardAction; busy: boolean; close(): void };

export function playingSeats(deck: CardDeck, members: CampaignMemberInfo[]): Seat[] {
  const seats = members.filter(({ active, campaignId, permissions }) =>
    active && campaignId === deck.campaignId && permissions.includes("campaign.read") &&
    permissions.includes("dice.roll") && permissions.includes("chat.write") &&
    (permissions.includes("campaign.update") || (deck.visibility === "public" && permissions.includes("chat.read")))
  ).map(({ user, role }) => ({ id: user.id, name: user.displayName, player: role === "player" }));
  const names = new Map<string, number>();
  for (const { name } of seats) names.set(name, (names.get(name) ?? 0) + 1);
  for (const seat of seats) if (names.get(seat.name)! > 1) seat.name += " (" + seat.id + ")";
  return seats;
}

export function CountPicker({ label, count, setCount }: { label: string; count: number; setCount(value: number): void }) {
  return <select aria-label={label} value={count} onChange={(event) => setCount(Number(event.target.value))}>
    {Array.from({ length: 20 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
  </select>;
}

type Recall = Extract<CardDeckAction, { type: "recall" }>["from"];
const titles: Record<DeckTool, string> = { deal: "Deal cards", recall: "Recall cards", shuffle: "Shuffle draw pile", revealAll: "Reveal all cards" };

export function DealerControls({ deck, tool, seats, busy, act, close }: Controls & { tool: DeckTool }) {
  const [reviewed, review] = useState(deck.updatedAt);
  const [count, setCount] = useState(1);
  const [from, recall] = useState<Recall>("all");
  const players = seats.filter((seat) => seat.player).map((seat) => seat.id);
  const [chosen, choose] = useState(players);
  const userIds = seats.filter((seat) => chosen.includes(seat.id)).map((seat) => seat.id);
  const needed = count * userIds.length;
  const handTotal = deck.handCounts.reduce((sum, item) => sum + item.count, 0);
  const piles: Array<[Recall, string, number]> = [
    ["all", "All cards in play", deck.size - deck.drawCount], ["table", "On the table", deck.table.length],
    ["hands", "In hands", handTotal], ["discard", "Discard pile", deck.discard.length],
  ];
  const hidden = deck.table.filter((card) => !card.face).length;
  const canSubmit = { deal: needed > 0 && needed <= deck.drawCount, recall: piles.some(([key, , n]) => key === from && n > 0), shuffle: deck.drawCount >= 2, revealAll: hidden > 0 };
  const action: CardDeckAction = tool === "deal" ? { type: tool, count, userIds } : tool === "recall" ? { type: tool, from } : { type: tool };
  const stale = deck.updatedAt !== reviewed;

  return <section className="deck-tray deck-dealer" aria-label={titles[tool]}>
    <div className="deck-line">
      <h3>{titles[tool]}</h3>
      <button type="button" className="icon-button" aria-label="Cancel deck action" onClick={close} disabled={busy}><X size={18} /></button>
    </div>
    {tool === "deal" && <>
      <div className="deck-recipients" role="group" aria-label="Recipients">
        {seats.map(({ id, name }) => <label key={id} className="deck-check">
          <input type="checkbox" checked={chosen.includes(id)} disabled={busy} onChange={(event) => choose(event.target.checked ? [...chosen, id] : chosen.filter((userId) => userId !== id))} />
          {name}{id === deck.viewerUserId ? " (you)" : ""}
        </label>)}
        {seats.length > 1 && <button className="ghost-button" type="button" onClick={() => choose(players)} disabled={busy || !players.length}>Players only</button>}
      </div>
      <div className="deck-line">
        <label className="deck-check">Cards per seat <CountPicker label="Cards per seat" count={count} setCount={setCount} /></label>
        <span className={needed > deck.drawCount ? "deck-warning" : ""}>{needed} needed · {deck.drawCount} available</span>
      </div>
    </>}
    {tool === "recall" && <label>Return to the draw pile and shuffle
      <select aria-label="Recall from" value={from} onChange={(event) => recall(event.target.value as Recall)}>
        {piles.map(([key, label, n]) => <option key={key} value={key} disabled={!n}>{label} · {n}</option>)}
      </select>
    </label>}
    {tool === "shuffle" && <p>Shuffle the {deck.drawCount} remaining cards. Hands, played cards and discards stay in place.</p>}
    {tool === "revealAll" && <p>Turn over all {hidden} face-down cards at once.{deck.visibility === "public" ? " The reveal goes to chat." : ""}</p>}
    <div className="deck-line">
      {stale && <span className="deck-warning" role="alert">The deck changed.</span>}
      {stale && <button type="button" className="ghost-button" disabled={busy} onClick={() => review(deck.updatedAt)}>Review latest counts</button>}
      <button type="button" className="primary-button" disabled={busy || stale || !canSubmit[tool]} onClick={async () => {
        if (await act(action, reviewed)) close();
      }}>{tool === "recall" ? "Recall and shuffle" : tool === "deal" ? "Deal now" : tool === "shuffle" ? "Shuffle now" : "Reveal now"}</button>
    </div>
  </section>;
}

export function CardControls({ deck, seats, selection, busy, act, close, canManage, canPlay }: Controls & {
  selection: CardSelection;
  canManage: boolean;
  canPlay: boolean;
}) {
  const [recipient, select] = useState("");
  const [offering, offer] = useState<string>();
  const { place, id: cardId } = selection;
  const card = deck[place].find((item) => item.id === cardId);
  if (!card || (place === "hand" && !canPlay)) return null;
  const own = "userId" in card && card.userId === deck.viewerUserId;
  const options = seats.filter((seat) => seat.id !== deck.viewerUserId);
  const partner = options.find((seat) => seat.id === recipient);
  const chosen = partner?.id ?? "";
  const committed = deck.trades?.some((trade) => trade.yourCardId === cardId);
  const tradeable = !committed && !deck.trades?.some((trade) => trade.role === "sender" || trade.partnerUserId === chosen)
    && deck.handCounts.some((row) => row.userId === chosen && row.count > 0);
  if (offering) return <OfferTrade deck={deck} act={act} busy={busy} cardId={cardId} partner={partner}
    revision={offering} close={close} back={() => offer(undefined)} />;
  const face = card.face;
  const label = place === "hand" ? "Your hand" : place === "table" ? "On the table" : "Discard pile";
  async function play(action: CardDeckAction) {
    if (await act(action)) close();
  }

  return <section className="deck-tray deck-inspector" aria-label="Selected card">
    <CardArt back={deck.back} face={face} />
    <div className="deck-flow">
      <div className="deck-line">
        <div><div className="deck-label">{label}</div><h3>{face?.name ?? "Face-down card"}</h3></div>
        <button className="icon-button" type="button" aria-label="Close selected card" disabled={busy} onClick={close}><X size={18} /></button>
      </div>
      {face && "text" in face && face.text && <p className="deck-description">{face.text}</p>}
      {place === "hand" && <>
        {committed && <p className="deck-description">Playing, passing or discarding this card closes its trade.</p>}
        <div className="deck-line">
          <button type="button" className="primary-button" disabled={busy} onClick={() => play({ type: "play", cardId, faceDown: false })}><Eye size={15} /> Play face up</button>
          <button type="button" className="ghost-button" disabled={busy} onClick={() => play({ type: "play", cardId, faceDown: true })}><Layers size={15} /> Play face down</button>
          <button type="button" className="ghost-button" disabled={busy} onClick={() => play({ type: "discard", cardId, from: "hand" })}>Discard privately</button>
        </div>
        {!!options.length && <div className="deck-line deck-give">
          <select aria-label="Give to" value={chosen} disabled={busy} onChange={(event) => select(event.target.value)}>
            <option value="">Give to…</option>
            {options.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
          <button type="button" className="ghost-button" disabled={busy || !chosen} onClick={() => play({ type: "give", cardId, userId: chosen })}><Send size={14} /> Pass privately</button>
          {tradeable && <button type="button" className="ghost-button" disabled={busy}
            onClick={() => offer(deck.updatedAt)}><ArrowLeftRight size={14} aria-hidden="true" /> Offer trade</button>}
        </div>}
      </>}
      {place === "table" && canPlay && (own || canManage) && <div className="deck-line">
        {!face && <button type="button" className="primary-button" disabled={busy} onClick={() => play({ type: "reveal", cardId })}><Eye size={15} /> Reveal</button>}
        {own && <button type="button" className="ghost-button" disabled={busy} onClick={() => play({ type: "take", cardId })}><ArrowDownToLine size={15} /> Take back</button>}
        <button type="button" className="ghost-button" disabled={busy} onClick={() => play({ type: "discard", cardId, from: "table" })}>Discard</button>
      </div>}
    </div>
  </section>;
}

export function DeckTools({ deck, busy, selected, choose }: { deck: CardDeck; busy: boolean; selected?: DeckTool; choose(tool: DeckTool): void }) {
  return <div className="deck-line deck-tools">
    <button className="ghost-button" type="button" onClick={() => choose("deal")} aria-expanded={selected === "deal"} disabled={busy || !deck.drawCount}><Layers size={15} /> Deal</button>
    <button className="ghost-button" type="button" onClick={() => choose("shuffle")} aria-expanded={selected === "shuffle"} disabled={busy || deck.drawCount < 2}><Shuffle size={15} /> Shuffle</button>
    <button className="ghost-button" type="button" onClick={() => choose("recall")} aria-expanded={selected === "recall"} disabled={busy || deck.drawCount === deck.size}><RotateCcw size={15} /> Recall</button>
    {deck.table.some((card) => !card.face) && <button className="ghost-button" type="button" onClick={() => choose("revealAll")} aria-expanded={selected === "revealAll"} disabled={busy}><Eye size={15} /> Reveal all</button>}
  </div>;
}
