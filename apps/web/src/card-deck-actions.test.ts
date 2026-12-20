import type { CardDeck, CardDeckInput } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import type { Snapshot } from "./api.js";
import { cardDeckEventUpdate, submitCardDeckMutation, type CardDeckMutation } from "./card-deck-actions.js";
import { newCreationKey } from "./creation-receipt.js";

const api = vi.hoisted(() => ({ apiPost: vi.fn(), apiDelete: vi.fn(), apiGet: vi.fn() }));
vi.mock("./api.js", () => api);
const campaignId = "one / two";
const userId = "player";
const input: CardDeckInput = { name: "Cards", visibility: "public", allowPlayerDraw: true, back: "indigo", contents: { kind: "standard", jokers: false } };
function deck(revision: number): CardDeck {
  const { contents, ...settings } = input;
  return {
    ...settings, id: "deck/a", campaignId, viewerUserId: userId, kind: contents.kind, size: 52, drawCount: 52,
    hand: [], handCounts: [], table: [], discard: [], createdAt: "0", updatedAt: String(revision),
  };
}
function snapshot(cards: CardDeck[] = []): Snapshot {
  return {
    session: { user: { id: userId } },
    membershipScope: { campaignId, userId, sessionEpoch: 1 },
    members: [{ user: { id: userId }, active: true, campaignId, permissions: ["campaign.read", "chat.read", "chat.write", "dice.roll"] }],
    cardDecks: cards,
  } as unknown as Snapshot;
}
const event = (payload: CardDeck) => ({ type: "cardDeck.updated", campaignId, targetId: payload.id, payload: { ...payload } });

describe("private card updates", () => {
  it("keeps a recovered creation private and rejects foreign, missing or unconfirmed receipts", async () => {
    const request = { campaignId, userId, campaignUpdatedAt: "0", controller: new AbortController() };
    const creation = { draftKey: "seat-key", idempotencyKey: newCreationKey(), replayOnly: true };
    const begin = vi.fn(), complete = vi.fn();
    const retry = () => submitCardDeckMutation(request, { kind: "create", input, creation }, begin, complete);
    const valid = { ...deck(1), contents: input.contents };
    const foreign = { ...valid, viewerUserId: "another seat" };
    const replay = (result: unknown) => api.apiPost.mockImplementationOnce((_path, _body, { onReplay }) => { onReplay(); return result; });
    for (const receipt of [null, foreign, { ...valid, hand: null }, { ...valid, campaignId: "another" }, deck(1)]) {
      replay(receipt);
      await expect(retry()).rejects.toThrow("verify");
    }
    api.apiPost.mockResolvedValueOnce(valid);
    await expect(retry()).rejects.toThrow("confirm");
    replay(valid);
    api.apiGet.mockResolvedValueOnce([foreign]);
    await expect(retry()).rejects.toThrow("verify");
    replay(valid);
    api.apiGet.mockResolvedValueOnce([]);
    await expect(retry()).rejects.toThrow("available");
    replay(valid);
    api.apiGet.mockResolvedValueOnce([valid]);
    expect((await retry()).deckId).toBe(valid.id);
    expect(api.apiPost).toHaveBeenLastCalledWith(expect.stringContaining("/card-decks"), input, {
      idempotencyKey: creation.idempotencyKey, replayOnly: true, signal: request.controller.signal, onReplay: expect.any(Function),
    });
    expect(begin).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it("accepts a response for this hand after other seats answered, and rejects it after a later choice or lost rights", async () => {
    const choosing = (revision: number, choiceUpdatedAt: string): CardDeck => ({
      ...deck(revision), round: { phase: "choosing", prompt: "Whose map?", answerCount: 1, choiceUpdatedAt },
    });
    const request = { campaignId, userId, campaignUpdatedAt: "0", controller: new AbortController() };
    const saved = choosing(4, "4");
    api.apiPost.mockResolvedValueOnce(saved);
    const result = await submitCardDeckMutation(request, {
      kind: "action", deckId: "deck/a", action: { type: "round.choose", cardId: "card" }, expectedUpdatedAt: "1",
    }, vi.fn(() => ({ fingerprint: "intent", idempotencyKey: "key" })), vi.fn());
    const others = snapshot([choosing(3, "1")]);
    expect(result.update(others).cardDecks).toEqual([saved]);
    const later = snapshot([choosing(6, "6")]);
    expect(result.update(later)).toBe(later);
    const denied = snapshot([choosing(3, "1")]);
    denied.members[0]!.permissions = ["campaign.read", "chat.read"];
    expect(result.update(denied)).toBe(denied);
    expect(cardDeckEventUpdate(event(saved), userId)!(denied)).toBe(denied);
  });

  it("rejects malformed events, cross-account, missing seat and no-longer-authorized views", () => {
    const first = event(deck(1));
    expect(cardDeckEventUpdate(first, "another")).toBeUndefined();
    expect(cardDeckEventUpdate({ ...first, campaignId: "other" }, userId)).toBeUndefined();
    expect(cardDeckEventUpdate({ ...first, targetId: "another" }, userId)).toBeUndefined();
    expect(cardDeckEventUpdate({ ...first, payload: { ...first.payload, hand: null } }, userId)).toBeUndefined();
    const update = cardDeckEventUpdate(first, userId)!;
    for (const current of [
      { ...snapshot(), session: undefined },
      { ...snapshot(), membershipScope: { userId: "promoted", campaignId, sessionEpoch: 1 } },
      { ...snapshot(), members: [] },
    ]) expect(update(current)).toBe(current);
    const current = snapshot();
    expect(cardDeckEventUpdate(event({ ...deck(2), contents: input.contents }), userId)!(current)).toBe(current);
    expect(cardDeckEventUpdate(event({ ...deck(2), visibility: "gm_only" }), userId)!(current)).toBe(current);
  });

  it("retains newer socket state, applies visibility removals and ignores repeated deliveries", () => {
    const add = cardDeckEventUpdate(event(deck(2)), userId)!;
    const latest = add(snapshot());
    expect(latest.cardDecks).toEqual([deck(2)]);
    expect(add(latest)).toBe(latest);
    expect(cardDeckEventUpdate(event(deck(1)), userId)!(latest)).toBe(latest);
    const remove = cardDeckEventUpdate({ type: "cardDeck.deleted", campaignId, targetId: "deck/a", payload: { id: "deck/a", campaignId, viewerUserId: userId } }, userId)!;
    const empty = remove(latest);
    expect(empty.cardDecks).toEqual([]);
    expect(remove(empty)).toBe(empty);
  });

  it("binds writes to the request, refreshes a replay and never resurrects a deck after a late action", async () => {
    const request = { campaignId, userId, campaignUpdatedAt: "0", controller: new AbortController() };
    const attempt = { fingerprint: "intent", idempotencyKey: "key" };
    const begin = vi.fn(() => attempt), complete = vi.fn();
    const collection = "/api/v1/campaigns/one%20%2F%20two/card-decks";
    const run = (mutation: CardDeckMutation) => submitCardDeckMutation(request, mutation, begin, complete);
    const action = { type: "draw" as const, count: 1 };
    const mutation: CardDeckMutation = { kind: "action", deckId: "deck/a", expectedUpdatedAt: "1", action };
    api.apiPost.mockRejectedValueOnce(new Error("offline"));
    await expect(run(mutation)).rejects.toThrow("offline");
    expect(complete).not.toHaveBeenCalled();
    api.apiPost.mockResolvedValueOnce(deck(2));
    const result = await run(mutation);
    expect(api.apiPost).toHaveBeenCalledWith(collection + "/deck%2Fa/actions", { expectedUpdatedAt: "1", action },
      expect.objectContaining({ signal: request.controller.signal, idempotencyKey: "key" }));
    expect(result.update(snapshot([deck(1)])).cardDecks).toEqual([deck(2)]);
    const removed = snapshot(), newer = snapshot([deck(3)]);
    expect(result.update(removed)).toBe(removed);
    expect(result.update(newer)).toBe(newer);
    api.apiPost.mockImplementationOnce((_path, _body, { onReplay }) => { onReplay(); return deck(1); });
    api.apiGet.mockResolvedValueOnce([]);
    const replay = await run({ kind: "create", input });
    expect(api.apiGet).toHaveBeenCalledWith(collection, { signal: request.controller.signal });
    expect(replay.update(removed)).toBe(removed);
    api.apiDelete.mockResolvedValueOnce({ id: "deck/a" });
    const deleted = await run({ kind: "delete", deckId: "deck/a", expectedUpdatedAt: "1" });
    expect(deleted.update(snapshot([deck(1)])).cardDecks).toEqual([]);
    expect(deleted.update(newer)).toBe(newer);
    expect(complete).toHaveBeenCalledTimes(3);
  });
});
