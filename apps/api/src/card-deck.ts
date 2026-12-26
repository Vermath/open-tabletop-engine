import { randomInt, randomUUID } from "node:crypto";
import { apiContractPolicy } from "@open-tabletop/api-contracts";
import { hasPermission, type CardDeck, type CardDeckAction, type CardDeckContents, type CardFace, type EngineState, type PermissionName, type StoredCardDeck, type StoredCardGame } from "@open-tabletop/core";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { readCardDeckInput } from "./card-deck-validation.js";
import { applyCardRound, cardRoundView, isCardRoundAction, privateCardChoice } from "./card-deck-round.js";
import { applyCardTrade, cardTradeView, isCardTradeAction, pruneCardTrades } from "./card-deck-trade.js";
import { activeCampaignSeat } from "./campaign-seat.js";

const suits = ["clubs", "diamonds", "hearts", "spades"] as const;
const ranks = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;
const rankLabels: Record<string, string> = { A: "Ace", J: "Jack", Q: "Queen", K: "King" };
const standard: CardFace[] = suits.flatMap((suit) => ranks.map((rank) => ({
  suit, rank, name: `${rankLabels[rank] ?? rank} of ${suit[0]!.toUpperCase() + suit.slice(1)}`,
})));
const withJokers: CardFace[] = [...standard, { name: "Red Joker", suit: "joker", rank: "Red" }, { name: "Black Joker", suit: "joker", rank: "Black" }];

export function cardFaces(contents: CardDeckContents): CardFace[] {
  if (contents.kind === "standard") return contents.jokers ? withJokers : standard;
  return contents.cards.flatMap(({ copies, ...face }) => Array.from({ length: copies }, () => face));
}

export function cardDeckSize(contents: CardDeckContents): number {
  return contents.kind === "standard" ? cardFaces(contents).length : contents.cards.reduce((sum, card) => sum + card.copies, 0);
}

/** Fisher–Yates. Each suffix is fixed once, using a uniform integer from the remaining prefix. */
export function shuffleCards<T>(pile: T[], randomBelow: (max: number) => number = randomInt): void {
  for (let end = pile.length - 1; end > 0; end--) {
    const pick = randomBelow(end + 1);
    [pile[pick], pile[end]] = [pile[end]!, pile[pick]!];
  }
}

export function freshCardGame(contents: CardDeckContents): StoredCardGame {
  const drawPile = Array.from({ length: cardDeckSize(contents) }, (_, index) => index);
  shuffleCards(drawPile);
  return { drawPile, hands: [], table: [], discard: [] };
}

/** Existing campaigns and duplicates always get fresh server-side order and a new exact revision. */
export function restoreCardDeck(record: StoredCardDeck, previous?: StoredCardDeck): StoredCardDeck {
  const input = readCardDeckInput(record.input);
  if (!input) throw new Error("Invalid card deck definition");
  return {
    id: record.id, campaignId: record.campaignId, createdAt: record.createdAt,
    updatedAt: previous ? nextRevisionTimestamp(previous.updatedAt) : new Date().toISOString(),
    input, game: freshCardGame(input.contents),
  };
}

type Seat = { userId: string; canRead: boolean; canManage: boolean; canPlay: boolean; membership?: string };

export function cardDeckSeat(state: EngineState, campaignId: string, userId: string): Seat {
  const permitted = (permission: PermissionName) => hasPermission({ campaignId, userId, permission, members: state.members, grants: state.permissionGrants });
  const member = activeCampaignSeat(state, campaignId, userId)?.member;
  const active = Boolean(member) && permitted("campaign.read");
  const canManage = active && permitted("campaign.update");
  const canRead = active && (canManage || permitted("chat.read"));
  const membership = member && JSON.stringify([member.id, member.role, member.createdAt, member.updatedAt]);
  return { userId, canRead, canManage, canPlay: canRead && permitted("dice.roll") && permitted("chat.write"), membership };
}

function visible(deck: StoredCardDeck, seat: Seat): boolean {
  return seat.canRead && (seat.canManage || deck.input.visibility === "public");
}

function playingSeat(state: EngineState, deck: StoredCardDeck, userId: string) {
  const seat = cardDeckSeat(state, deck.campaignId, userId);
  return seat.canPlay && visible(deck, seat) ? seat.membership : undefined;
}

/** One broadcast only. Cache the shared definition, never the seat's view. */
export type DeckFaceCache = Map<CardDeckContents, readonly CardFace[]>;

export function cardDeckForSeat(state: EngineState, deck: StoredCardDeck, seat: Seat, cache?: DeckFaceCache): CardDeck | undefined {
  if (!visible(deck, seat)) return;
  const { id, campaignId, createdAt, updatedAt, game, input } = deck;
  const { name, visibility, allowPlayerDraw, back, contents } = input;
  let faces = cache?.get(contents);
  if (!faces) {
    faces = cardFaces(contents);
    cache?.set(contents, faces);
  }
  const cards = seat.canPlay ? game?.hands.find((hand) => hand.userId === seat.userId)?.cards : undefined;
  const trades = cards?.length && game?.trades?.length
    ? cardTradeView(game, seat.userId, faces, (partner) => playingSeat(state, deck, partner)) : [];
  const exposed = (card: StoredCardGame["discard"][number]) => card.faceDown ? { id: card.id } : { id: card.id, face: faces[card.position]! };
  return {
    id, campaignId, viewerUserId: seat.userId, createdAt, updatedAt, name, visibility, allowPlayerDraw, back,
    kind: contents.kind, ...(seat.canManage ? { contents } : {}),
    size: faces.length, drawCount: game?.drawPile.length ?? faces.length,
    handCounts: (game?.hands ?? []).map((hand) => ({ userId: hand.userId, count: hand.cards.length })),
    hand: (cards ?? []).map((card) => ({ id: card.id, face: faces[card.position]! })),
    table: (game?.table ?? []).map((card) => ({ ...exposed(card), userId: card.userId })),
    discard: (game?.discard ?? []).map(exposed),
    ...(trades.length && { trades }),
    ...(game?.round && { round: cardRoundView(game.round, faces, cards?.length ? seat.userId : undefined) }),
    ...(game?.scores?.length && { scores: game.scores }),
  };
}

export function visibleCardDecks(state: EngineState, campaignId: string, userId: string): CardDeck[] {
  const seat = cardDeckSeat(state, campaignId, userId);
  return state.cardDecks.filter((deck) => deck.campaignId === campaignId).flatMap((deck) => cardDeckForSeat(state, deck, seat) ?? []);
}

function putInHand(game: StoredCardGame, userId: string, position: number) {
  let hand = game.hands.find((candidate) => candidate.userId === userId);
  if (!hand) {
    hand = { userId, cards: [] };
    game.hands.push(hand);
  }
  // A transfer, new draw or pickup cannot be correlated by an old public card ID.
  hand.cards.push({ id: randomUUID(), position });
}

function recall(game: StoredCardGame, from: Extract<CardDeckAction, { type: "recall" }>["from"]) {
  if (from === "all" || from === "hands") {
    for (const hand of game.hands) game.drawPile.push(...hand.cards.map((card) => card.position));
    game.hands = [];
  }
  if (from === "all" || from === "table") {
    game.drawPile.push(...game.table.map((card) => card.position));
    game.table = [];
  }
  if (from === "all" || from === "discard") {
    game.drawPile.push(...game.discard.map((card) => card.position));
    game.discard = [];
  }
}

export function cardDeckSummary({ game, input, updatedAt }: StoredCardDeck) {
  return {
    updatedAt, size: cardDeckSize(input.contents), visibility: input.visibility,
    draw: game?.drawPile.length, hands: game?.hands.reduce((sum, hand) => sum + hand.cards.length, 0),
    table: game?.table.length, discard: game?.discard.length,
  };
}

type Transition =
  | { ok: false; status: 400 | 403 | 404 | 409; message: string }
  | { ok: true; deck: StoredCardDeck; shuffled: boolean; message?: string };

const invalid = (message: string): Transition => ({ ok: false, status: 400, message });
const denied = (message: string): Transition => ({ ok: false, status: 403, message });
const conflict = (message: string): Transition => ({ ok: false, status: 409, message });
const missing = (): Transition => ({ ok: false, status: 404, message: "Card unavailable" });

/** Prepare the entire move off to the side. No failed deal or permission check can consume a card. */
export function applyCardDeckAction(state: EngineState, current: StoredCardDeck, seat: Seat, action: CardDeckAction): Transition {
  if (!visible(current, seat)) return denied("Cannot access this deck");
  const managerAction = isCardRoundAction(action) ? !privateCardChoice(action) : ["edit", "deal", "shuffle", "recall", "revealAll"].includes(action.type);
  if (managerAction && !seat.canManage) return denied("Only campaign managers can do that");
  if (!managerAction && !seat.canPlay) return denied("Playing cards requires dice and chat permissions");
  const membership = (userId: string) => playingSeat(state, current, userId);
  const eligible = (userId: string) => Boolean(membership(userId));

  const game = current.game ? structuredClone(current.game) : freshCardGame(current.input.contents);
  const deck = { ...current, game, updatedAt: nextRevisionTimestamp(current.updatedAt) };
  const { userId } = seat;
  const faces = cardFaces(deck.input.contents);
  if (isCardRoundAction(action)) {
    const result = applyCardRound(game, action, { userId, updatedAt: deck.updatedAt, eligible, faces, shuffle: shuffleCards });
    if (!result.ok) return result;
    if (action.type === "round.start") delete game.trades;
    return { ok: true, deck, shuffled: action.type === "round.reveal",
      message: result.message ? deck.input.name + " · " + result.message : undefined };
  }
  if (game.round) return conflict("Finish the blind round to play or edit this deck.");
  if (isCardTradeAction(action)) {
    const result = applyCardTrade(game, action, userId, membership);
    return result.ok ? { ok: true, deck, shuffled: false } : result;
  }
  let shuffled = false;
  let message: string | undefined;
  switch (action.type) {
    case "edit": {
      const input = readCardDeckInput(action.input);
      if (!input) return invalid("Use a name and up to 200 cards including copies.");
      const changed = JSON.stringify(deck.input.contents) !== JSON.stringify(input.contents);
      if ((changed || deck.input.visibility !== input.visibility) && game.scores?.length) {
        return conflict("Clear scores before changing faces or who can see this deck.");
      }
      if ((changed || deck.input.visibility !== input.visibility) && game.drawPile.length !== faces.length) {
        return conflict("Recall all cards before changing the faces or who can see this deck.");
      }
      deck.input = input;
      if (changed) {
        deck.game = freshCardGame(input.contents);
        shuffled = true;
      }
      break;
    }
    case "shuffle":
    case "recall": {
      if (action.type === "recall") {
        const before = game.drawPile.length;
        recall(game, action.from);
        if (game.drawPile.length === before) return conflict("No cards to recall from that pile.");
      } else if (game.drawPile.length < 2) return conflict("At least two cards must remain to shuffle.");
      shuffleCards(game.drawPile);
      shuffled = true;
      break;
    }
    case "draw":
    case "deal": {
      if (action.type === "draw" && !seat.canManage && !deck.input.allowPlayerDraw) return denied("Only the GM can draw from this deck.");
      const recipients = action.type === "draw" ? [userId] : action.userIds;
      if (recipients.some((id) => !eligible(id))) return invalid("Choose active campaign members who can play this deck.");
      if (recipients.length * action.count > game.drawPile.length) return conflict("Not enough cards left. Deal fewer or recall cards.");
      for (let round = 0; round < action.count; round++) {
        for (const id of recipients) putInHand(game, id, game.drawPile.pop()!);
      }
      break;
    }
    case "revealAll": {
      const hidden = game.table.filter((card) => card.faceDown);
      if (!hidden.length) return conflict("There are no face-down cards.");
      for (const card of hidden) card.faceDown = false;
      const names = hidden.map((card) => faces[card.position]!.name).join(", ");
      const summary = `${deck.input.name} · Revealed ${names}`;
      message = summary.length <= apiContractPolicy.chat.messageBodyMaxLength ? summary : `${deck.input.name} · Revealed ${hidden.length} cards`;
      break;
    }
    case "reveal":
    case "take":
    case "discard":
    case "give":
    case "play": {
      if (action.type === "reveal" || action.type === "take" || (action.type === "discard" && action.from === "table")) {
        const card = game.table.find((item) => item.id === action.cardId);
        if (!card) return missing();
        if (card.userId !== userId && (!seat.canManage || action.type === "take")) return denied("Only the player who played this card can do that.");
        if (action.type === "reveal") {
          if (!card.faceDown) return conflict("This card is already face up.");
          card.faceDown = false;
          message = `${deck.input.name} · Revealed ${faces[card.position]!.name}`;
        } else {
          game.table = game.table.filter((item) => item.id !== card.id);
          if (action.type === "take") putInHand(game, userId, card.position);
          else game.discard.push({ id: card.id, position: card.position, faceDown: card.faceDown });
        }
        break;
      }
      const hand = game.hands.find((candidate) => candidate.userId === userId);
      const card = hand?.cards.find((item) => item.id === action.cardId);
      if (!hand || !card) return missing();
      hand.cards = hand.cards.filter((item) => item.id !== card.id);
      if (!hand.cards.length) game.hands = game.hands.filter((candidate) => candidate !== hand);
      if (action.type === "give") {
        if (action.userId === userId || !eligible(action.userId)) return invalid("Choose another active player who can use this deck.");
        putInHand(game, action.userId, card.position);
      } else if (action.type === "play") {
        game.table.push({ id: randomUUID(), userId, position: card.position, faceDown: action.faceDown });
        message = `${deck.input.name} · Played ${action.faceDown ? "a face-down card" : faces[card.position]!.name}`;
      } else {
        game.discard.push({ id: randomUUID(), position: card.position, faceDown: true });
      }
      break;
    }
  }
  pruneCardTrades(game, membership);
  return { ok: true, deck, shuffled, message };
}
