import type { CardDeck, CardDeckActionRequest, CardDeckInput } from "@open-tabletop/core";
import { apiDelete, apiGet, apiPost, type Snapshot } from "./api.js";
import { removeRealtimeRecord, upsertNewestRealtimeRecord } from "./realtime-snapshot-delta.js";
import { activeTableSeat } from "./table-seat.js";
import type { WorkspaceBoundRequest } from "./workspace-bound-action.js";
import type { WorkspaceRequests } from "./use-workspace-requests.js";

export type CardDeckMutation =
  | { kind: "create"; input: CardDeckInput }
  | ({ kind: "action"; deckId: string } & CardDeckActionRequest)
  | { kind: "delete"; deckId: string; expectedUpdatedAt: string };

export type MutateCardDeck = (mutation: CardDeckMutation, onApplied?: (deckId: string) => void) => Promise<void>;
type Update = (current: Snapshot) => Snapshot;
type DeckEvent = { type?: string; campaignId?: string; targetId?: string; payload?: Record<string, unknown> };

function changeDeck(campaignId: string, userId: string, deckId: string, deck?: CardDeck, expectedUpdatedAt?: string, privateChoice = false): Update {
  return (current) => {
    const member = activeTableSeat(current, campaignId, userId);
    if (!member) return current;
    if (deck && (deck.campaignId !== campaignId || deck.viewerUserId !== userId || deck.id !== deckId)) return current;
    if (deck && (deck.hand.length || deck.trades?.length || deck.round?.phase === "choosing" && deck.round.choiceUpdatedAt)
      && (!member.permissions.includes("dice.roll") || !member.permissions.includes("chat.write"))) return current;
    if (deck && (deck.contents || deck.visibility === "gm_only") && !member.permissions.includes("campaign.update")) return current;
    const decks = current.cardDecks ?? [];
    if (!deck && !decks.some((item) => item.id === deckId)) return current;
    // The socket can deliver a later play or removal before the HTTP response.
    if (expectedUpdatedAt) {
      const live = decks.find((item) => item.id === deckId);
      const choiceRevision = privateChoice && live?.round?.phase === "choosing" ? live.round.choiceUpdatedAt : undefined;
      if (live?.updatedAt !== expectedUpdatedAt && choiceRevision !== expectedUpdatedAt) return current;
    }
    const cardDecks = deck ? upsertNewestRealtimeRecord(decks, deck) : removeRealtimeRecord(decks, deckId);
    return cardDecks === decks ? current : { ...current, cardDecks };
  };
}

export function cardDeckEventUpdate({ type, payload, campaignId, targetId }: DeckEvent, userId: string): Update | undefined {
  if (!campaignId || !payload || payload.viewerUserId !== userId || payload.campaignId !== campaignId ||
      typeof payload.id !== "string" || payload.id !== targetId) return;
  if (type === "cardDeck.deleted") return changeDeck(campaignId, userId, payload.id);
  if (type !== "cardDeck.updated" || typeof payload.updatedAt !== "string" || !Array.isArray(payload.hand)
    || !Array.isArray(payload.handCounts) || !Array.isArray(payload.table) || !Array.isArray(payload.discard)) return;
  return changeDeck(campaignId, userId, payload.id, payload as unknown as CardDeck);
}

export async function submitCardDeckMutation(
  request: WorkspaceBoundRequest, mutation: CardDeckMutation,
  begin: WorkspaceRequests["beginAppendMutation"], complete: WorkspaceRequests["completeAppendMutation"],
): Promise<{ deckId: string; update: Update }> {
  const { campaignId, userId, controller } = request;
  const collection = `/api/v1/campaigns/${encodeURIComponent(campaignId)}/card-decks`;
  const path = mutation.kind === "create" ? collection : collection + "/" + encodeURIComponent(mutation.deckId);
  const scope = "cards:" + mutation.kind;
  const attempt = begin(scope, { campaignId, userId, mutation });
  let replay = false;
  const options = { signal: controller.signal, idempotencyKey: attempt.idempotencyKey, onReplay: () => { replay = true; } };
  if (mutation.kind === "delete") {
    const { deckId, expectedUpdatedAt } = mutation;
    await apiDelete(path + "?" + new URLSearchParams({ expectedUpdatedAt }), options);
    complete(scope, attempt);
    return { deckId, update: changeDeck(campaignId, userId, deckId, undefined, expectedUpdatedAt) };
  }
  const result = mutation.kind === "create" ? await apiPost<CardDeck>(path, mutation.input, options)
    : await apiPost<CardDeck>(path + "/actions", { action: mutation.action, expectedUpdatedAt: mutation.expectedUpdatedAt }, options);
  const deckId = mutation.kind === "create" ? result.id : mutation.deckId;
  // A recovered creation may already have been hidden or deleted in another tab.
  const deck = replay ? (await apiGet<CardDeck[]>(collection, { signal: controller.signal })).find((item) => item.id === deckId) : result;
  complete(scope, attempt);
  const privateChoice = mutation.kind === "action" && (mutation.action.type === "round.choose" || mutation.action.type === "round.withdraw");
  return { deckId, update: changeDeck(campaignId, userId, deckId, deck, mutation.kind === "action" ? mutation.expectedUpdatedAt : undefined, privateChoice) };
}
