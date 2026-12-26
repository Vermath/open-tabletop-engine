import { randomUUID } from "node:crypto";
import type { CardDeckAction, CardDeckTrade, CardDeckTradeAction, CardFace, StoredCardGame } from "@open-tabletop/core";

type Offer = NonNullable<StoredCardGame["trades"]>[number];
type SeatKey = (userId: string) => string | undefined;
type TradeResult = { ok: true } | { ok: false; status: 400 | 404 | 409; message: string };
const unavailable = (): TradeResult => ({ ok: false, status: 404, message: "Trade or card unavailable." });
const conflict = (message: string): TradeResult => ({ ok: false, status: 409, message });

export function isCardTradeAction(action: CardDeckAction): action is CardDeckTradeAction {
  return action.type.startsWith("trade.");
}

function hand(game: StoredCardGame, userId: string) {
  return game.hands.find((row) => row.userId === userId)?.cards;
}

/** Offers refer to live cards. Nobody loses a card by declining or going offline. */
function pair(game: StoredCardGame, { sender, recipient }: Offer, seat: SeatKey) {
  if (game.round || !sender.seat || !recipient.seat ||
    seat(sender.userId) !== sender.seat || seat(recipient.userId) !== recipient.seat) return;
  const first = hand(game, sender.userId)?.find((item) => item.id === sender.cardId);
  const other = hand(game, recipient.userId);
  if (!first || !other?.length) return;
  const second = recipient.cardId ? other.find((item) => item.id === recipient.cardId) : undefined;
  if (recipient.cardId && !second) return;
  return { first, second };
}

export function pruneCardTrades(game: StoredCardGame, seat: SeatKey) {
  if (!game.trades) return;
  const current = game.trades.filter((offer) => pair(game, offer, seat));
  if (current.length) game.trades = current;
  else delete game.trades;
}

export function cardTradeView(game: StoredCardGame, userId: string, faces: readonly CardFace[], seat: SeatKey): CardDeckTrade[] {
  const visible: CardDeckTrade[] = [];
  for (const trade of game.trades ?? []) {
    const { id, sender, recipient } = trade;
    if (sender.userId !== userId && recipient.userId !== userId) continue;
    const cards = pair(game, trade, seat);
    if (!cards) continue;
    if (sender.userId === userId) {
      visible.push({ id, role: "sender", partnerUserId: recipient.userId, yourCardId: sender.cardId,
        ...(cards.second && { theirFace: faces[cards.second.position]! }) });
    } else {
      visible.push({ id, role: "recipient", partnerUserId: sender.userId, theirFace: faces[cards.first.position]!,
        ...(recipient.cardId && { yourCardId: recipient.cardId }) });
    }
  }
  return visible;
}

/** One outgoing offer per person. An accepted pair is immutable after the
 * recipient chooses their card. Switching either card needs a new offer. */
export function applyCardTrade(game: StoredCardGame, action: CardDeckTradeAction, userId: string, seat: SeatKey): TradeResult {
  pruneCardTrades(game, seat);
  const trades = game.trades ?? [];
  const ownSeat = seat(userId);
  if (!ownSeat) return unavailable();
  if (action.type === "trade.offer" || action.type === "trade.counter") {
    if (!hand(game, userId)?.some((card) => card.id === action.cardId)) return unavailable();
    if (trades.some(({ sender, recipient }) => sender.cardId === action.cardId || recipient.cardId === action.cardId)) {
      return conflict("That card is already offered. Cancel the other trade first.");
    }
  }
  if (action.type === "trade.offer") {
    const partner = seat(action.userId);
    if (!partner || userId === action.userId || !hand(game, action.userId)?.length) {
      return { ok: false, status: 400, message: "Choose another active player with a card in this deck." };
    }
    if (trades.some(({ sender }) => sender.userId === userId)) return conflict("Finish your previous offer first.");
    if (trades.some(({ sender, recipient }) => sender.userId === action.userId && recipient.userId === userId)) {
      return conflict("This player has already offered you a trade.");
    }
    game.trades = [...trades, {
      id: randomUUID(),
      sender: { userId, seat: ownSeat, cardId: action.cardId },
      recipient: { userId: action.userId, seat: partner },
    }];
    return { ok: true };
  }

  const trade = trades.find((row) => row.id === action.tradeId);
  if (!trade || (trade.sender.userId !== userId && trade.recipient.userId !== userId)) return unavailable();
  if (action.type === "trade.counter") {
    if (trade.recipient.userId !== userId) return unavailable();
    if (trade.recipient.cardId) return conflict("The return card is fixed. Cancel and start another trade to change it.");
    trade.recipient.cardId = action.cardId;
    return { ok: true };
  }
  if (action.type === "trade.accept") {
    if (trade.sender.userId !== userId) return unavailable();
    const cards = pair(game, trade, seat);
    if (!cards?.second) return conflict("Wait for the other player to offer a card.");
    const { first, second } = cards;
    [first.position, second.position] = [second.position, first.position];
    first.id = randomUUID();
    second.id = randomUUID();
  }
  game.trades = trades.filter((row) => row !== trade);
  if (!game.trades.length) delete game.trades;
  return { ok: true };
}
