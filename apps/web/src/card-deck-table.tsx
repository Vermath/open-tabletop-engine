import type { CardDeck, CardDeckAction } from "@open-tabletop/core";
import type { CardDeckPanelProps } from "./card-deck-launcher.js";
import { CardArt } from "./card-deck-art.js";

type TableProps = Pick<CardDeckPanelProps, "members" | "canManage" | "canPlay"> & {
  deck: CardDeck;
  busy: boolean;
  status: string;
  act(action: CardDeckAction, expectedUpdatedAt?: string): Promise<void>;
};

export function CardTable({ deck, canManage, canPlay, busy, act, status }: TableProps) {
  return <>
    <span role="status">{status}</span>
    {canPlay && (canManage || deck.allowPlayerDraw) && <button className="primary-button" type="button" disabled={busy || !deck.drawCount} onClick={() => act({ type: "draw", count: 1 })}>Draw</button>}
    <div className="deck-line">{deck.hand.map((card) => <CardArt key={card.id} back={deck.back} face={card.face} />)}</div>
  </>;
}
