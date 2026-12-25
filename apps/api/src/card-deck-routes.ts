import { createHash } from "node:crypto";
import { createEvent, createTimestamped, type CardDeck, type CardDeckActionRequest, type ChatMessage, type EngineEvent, type StoredCardDeck } from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { applyCardDeckAction, cardDeckForSeat, cardDeckSeat, cardDeckSummary, freshCardGame, visibleCardDecks, type DeckFaceCache } from "./card-deck.js";
import { readCardDeckInput } from "./card-deck-validation.js";
import { privateCardChoice } from "./card-deck-round.js";
import { isCardTradeAction } from "./card-deck-trade.js";
import type { StateStore } from "./store.js";

type Headers = FastifyRequest["headers"];
type DeckParams = { campaignId: string; deckId: string };

interface Dependencies {
  store: StateStore;
  authorize(reply: FastifyReply, headers: Headers, campaignId: string): true | FastifyReply;
  currentUserId(headers: Headers): string;
  requireExpectedRevision(reply: FastifyReply, input: {
    resourceType: "card_deck"; resourceId: string; currentUpdatedAt: string;
    expectedUpdatedAt: unknown; current: CardDeck; label: string;
  }): true | FastifyReply;
  appendAudit(userId: string, input: {
    campaignId: string; action: string; targetType: "card_deck"; targetId: string; before?: unknown; after: unknown;
  }): void;
  broadcast(event: EngineEvent): void;
}

function error(reply: FastifyReply, status: 400 | 403 | 404 | 409, message: string) {
  const codes = { 400: "bad_request", 403: "forbidden", 404: "not_found", 409: "conflict" };
  return reply.code(status).send({ error: codes[status], message });
}

function hash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/** Never replay a withdrawn offer or reveal a newer one in an old receipt. */
export function cardDeckReplayBody(store: StateStore, request: FastifyRequest, userId: string, body: string) {
  const route = request.routeOptions.url;
  if (route !== "/api/v1/campaigns/:campaignId/card-decks/:deckId/actions" &&
    !(route === "/api/v1/campaigns/:campaignId/card-decks" && body.includes('"trades":'))) return body;
  const { campaignId, deckId } = request.params as DeckParams;
  const receipt = body.includes('"trades":') ? JSON.parse(body) as CardDeck : undefined;
  const deck = store.state.cardDecks.find((item) => item.campaignId === campaignId && item.id === (deckId ?? receipt?.id));
  const seat = cardDeckSeat(store.state, campaignId, userId);
  if (!deck || !seat.canRead || (!seat.canManage && deck.input.visibility !== "public")) return false;
  if (!receipt?.trades?.length) return body;
  const live = cardDeckForSeat(store.state, deck, seat)?.trades;
  const retained = receipt.trades.filter((trade) => live?.some((current) => current.id === trade.id));
  if (retained.length === receipt.trades.length) return body;
  receipt.trades = retained.length ? retained : undefined;
  return JSON.stringify(receipt);
}

function changed(before: StoredCardDeck | undefined, after: StoredCardDeck | undefined, actorUserId?: string) {
  const { id: targetId, campaignId } = (after ?? before)!;
  return createEvent({
    campaignId, actorUserId, targetId, type: after ? "cardDeck.updated" : "cardDeck.deleted",
    payload: { wasPublic: before?.input.visibility === "public" },
  });
}

/** Archive imports and rollbacks may replace an entire live deck in one commit. */
export function broadcastCardDeckChanges(before: StoredCardDeck[], after: StoredCardDeck[], actor: string, broadcast: Dependencies["broadcast"]) {
  if (before === after) return;
  const previous = new Map(before.map((deck) => [deck.id, deck]));
  for (const deck of after) {
    const prior = previous.get(deck.id);
    previous.delete(deck.id);
    if (prior?.updatedAt !== deck.updatedAt) broadcast(changed(prior, deck, actor));
  }
  for (const deck of previous.values()) broadcast(changed(deck, undefined, actor));
}

/** The shared event contains no cards. Each authenticated socket gets a projection after durable commit. */
export function cardDeckEventForUser(store: StateStore, event: EngineEvent, userId: string, faces?: DeckFaceCache): EngineEvent | undefined {
  const seat = cardDeckSeat(store.state, event.campaignId, userId);
  if (!seat.canRead) return;
  const deck = store.state.cardDecks.find((item) => item.id === event.targetId && item.campaignId === event.campaignId);
  const view = deck && cardDeckForSeat(store.state, deck, seat, faces);
  if (view) return { ...event, type: "cardDeck.updated", payload: view };
  // Hiding a previously public deck must remove it from every player's local state.
  if (seat.canManage || (event.payload as { wasPublic?: boolean }).wasPublic) {
    return { ...event, type: "cardDeck.deleted", payload: { id: event.targetId, campaignId: event.campaignId, viewerUserId: userId } };
  }
}

export function registerCardDeckRoutes(app: FastifyInstance, dependencies: Dependencies) {
  const { store, authorize, currentUserId, broadcast, appendAudit, requireExpectedRevision } = dependencies;
  const deckFor = ({ campaignId, deckId }: DeckParams) => store.state.cardDecks.find((deck) => deck.id === deckId && deck.campaignId === campaignId);
  const checkRevision = (reply: FastifyReply, current: CardDeck, expectedUpdatedAt: unknown, currentUpdatedAt = current.updatedAt) => requireExpectedRevision(reply, {
    resourceType: "card_deck", resourceId: current.id, currentUpdatedAt, expectedUpdatedAt, current, label: "Card deck",
  });

  function commit(userId: string, action: string, before: StoredCardDeck | undefined, after: StoredCardDeck | undefined, shuffled = false, body?: string) {
    const { id, campaignId } = (after ?? before)!;
    if (before && after) store.state.cardDecks[store.state.cardDecks.indexOf(before)] = after;
    else if (after) store.state.cardDecks.push(after);
    else store.state.cardDecks = store.state.cardDecks.filter((deck) => deck !== before);
    appendAudit(userId, {
      campaignId, action: "cardDeck." + action, targetType: "card_deck", targetId: id,
      before: before && cardDeckSummary(before),
      after: after ? { ...cardDeckSummary(after), ...(shuffled ? { shuffle: "fisher-yates-crypto-random-int-v1" } : {}) } : { deleted: true },
    });
    broadcast(changed(before, after, action === "round.response" || action === "trade" ? undefined : userId));
    if (body && after?.input.visibility === "public") {
      const message = createTimestamped("msg", {
        campaignId, userId, body, type: "system" as const, visibility: "public" as const, recipientUserIds: [], cardDeckId: id,
      }) satisfies ChatMessage;
      store.state.chat.push(message);
      broadcast(createEvent({ campaignId, type: "chat.message.created", actorUserId: userId, targetId: message.id, payload: message }));
    }
    store.save();
  }

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/card-decks", async (request, reply) => {
    const { campaignId } = request.params;
    const allowed = authorize(reply, request.headers, campaignId);
    if (allowed !== true) return allowed;
    reply.header("cache-control", "private, no-store");
    return visibleCardDecks(store.state, campaignId, currentUserId(request.headers));
  });

  app.post<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/card-decks", async (request, reply) => {
    const { campaignId } = request.params;
    const allowed = authorize(reply, request.headers, campaignId);
    if (allowed !== true) return allowed;
    const userId = currentUserId(request.headers);
    const seat = cardDeckSeat(store.state, campaignId, userId);
    if (!seat.canManage) return error(reply, 403, "Only campaign managers can create decks.");
    const key = request.headers["idempotency-key"];
    if (typeof key !== "string" || !key.trim()) return error(reply, 400, "Creating a deck requires an Idempotency-Key header.");
    const input = readCardDeckInput(request.body);
    if (!input) return error(reply, 400, "Choose a name, back, visibility and draw rule. Use a standard deck or 1–200 custom cards.");
    // Retain the creation identity beyond the bounded HTTP replay ledger. Subsequent moves
    // also carry exact revisions, so an expired response can never consume a second card.
    const creation = { keyHash: hash([campaignId, userId, key.trim()]), inputHash: hash(input) };
    const prior = store.state.cardDecks.find((deck) => deck.campaignId === campaignId && deck.creation?.keyHash === creation.keyHash);
    if (prior) {
      if (prior.creation?.inputHash !== creation.inputHash) return error(reply, 409, "Idempotency-Key was already used for a different deck.");
      return reply.header("Idempotency-Replayed", "true").send(cardDeckForSeat(store.state, prior, seat));
    }
    if (request.headers["x-otte-replay-only"] === "1") {
      return error(reply, 409, "No matching deck is available. Check your decks before starting a new save.");
    }
    const deck = createTimestamped("deck", { campaignId, input, creation, game: freshCardGame(input.contents) });
    commit(userId, "create", undefined, deck, true);
    return cardDeckForSeat(store.state, deck, seat);
  });

  app.post<{ Params: DeckParams; Body: CardDeckActionRequest }>("/api/v1/campaigns/:campaignId/card-decks/:deckId/actions", async (request, reply) => {
    const { campaignId } = request.params;
    const allowed = authorize(reply, request.headers, campaignId);
    if (allowed !== true) return allowed;
    const userId = currentUserId(request.headers);
    const seat = cardDeckSeat(store.state, campaignId, userId);
    const current = deckFor(request.params);
    const view = current && cardDeckForSeat(store.state, current, seat);
    if (!current || !view) return error(reply, 404, "Deck unavailable.");
    const key = request.headers["idempotency-key"];
    if (typeof key !== "string" || !key.trim()) return error(reply, 400, "A card action requires an Idempotency-Key header.");
    // Choices are independent for each player. A concurrent answer must not
    // invalidate this player's revision. Reveal and close use the full deck.
    const { action, expectedUpdatedAt } = request.body;
    const privateMove = privateCardChoice(action);
    const choiceTime = privateMove && view.round?.phase === "choosing" && expectedUpdatedAt !== view.updatedAt
      ? view.round.choiceUpdatedAt : undefined;
    const revision = checkRevision(reply, view, expectedUpdatedAt, choiceTime);
    if (revision !== true) return revision;
    // The executable OpenAPI union validates types, counts and distinct recipients before this handler.
    const move = applyCardDeckAction(store.state, current, seat, action);
    if (!move.ok) return error(reply, move.status, move.message);
    const auditAction = privateMove ? "round.response" : isCardTradeAction(action) ? "trade" : action.type;
    commit(userId, auditAction, current, move.deck, move.shuffled, move.message);
    return cardDeckForSeat(store.state, move.deck, seat);
  });

  app.delete<{ Params: DeckParams; Querystring: { expectedUpdatedAt?: unknown } }>("/api/v1/campaigns/:campaignId/card-decks/:deckId", async (request, reply) => {
    const { campaignId } = request.params;
    const allowed = authorize(reply, request.headers, campaignId);
    if (allowed !== true) return allowed;
    const userId = currentUserId(request.headers);
    const seat = cardDeckSeat(store.state, campaignId, userId);
    if (!seat.canManage) return error(reply, 403, "Only campaign managers can delete decks.");
    const deck = deckFor(request.params);
    if (!deck) return error(reply, 404, "Deck unavailable.");
    const key = request.headers["idempotency-key"];
    if (typeof key !== "string" || !key.trim()) return error(reply, 400, "Deleting a deck requires an Idempotency-Key header.");
    const revision = checkRevision(reply, cardDeckForSeat(store.state, deck, seat)!, request.query.expectedUpdatedAt);
    if (revision !== true) return revision;
    if (deck.game?.round) return error(reply, 409, "Finish the blind round before deleting the deck.");
    commit(userId, "delete", deck, undefined);
    return { id: deck.id };
  });
}
