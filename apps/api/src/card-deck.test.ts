import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CampaignArchive, CardDeck, CardDeckAction, CardDeckInput, EngineEvent, StoredCardGame } from "@open-tabletop/core";
import { makeArchive } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { cardDeckSummary, cardFaces, restoreCardDeck, shuffleCards, type DeckFaceCache } from "./card-deck.js";
import { cardDeckEventForUser } from "./card-deck-routes.js";
import { activeCampaignSeat } from "./campaign-seat.js";
import { readCardDeckInput } from "./card-deck-validation.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { MemoryStateStore, type StateStore } from "./store.js";
import { SqliteStateStore } from "./sqlite-store.js";

const campaign = "/api/v1/campaigns/camp_demo";
const collection = campaign + "/card-decks";
const gm = "usr_demo_gm", player = "usr_demo_player", other = "usr_other", observer = "usr_spectator";
const headers = (userId: string, key: string = randomUUID()) => ({ "x-user-id": userId, "idempotency-key": key });
const standard: CardDeckInput = {
  name: "High card", visibility: "public", allowPlayerDraw: true, back: "indigo", contents: { kind: "standard", jokers: true },
};
const custom: CardDeckInput = {
  ...standard, name: "Fate", allowPlayerDraw: false, contents: { kind: "custom", cards: [
    { name: "Falling star", text: "Trade your luck for a wish.", symbol: "star", copies: 2 },
    { name: "camp_demo", text: "The threshold", symbol: "key", copies: 1 },
  ] },
};

function sandbox() {
  const store = new MemoryStateStore();
  for (const userId of [other, observer]) {
    store.state.users.push({ ...store.state.users[1]!, id: userId, email: userId + "@example.test" });
    store.state.members.push({ ...store.state.members[1]!, id: "mem_" + userId, userId, role: userId === observer ? "observer" : "player" });
    store.state.organizationMembers.push({ ...store.state.organizationMembers[1]!, id: "orgmem_" + userId, userId });
  }
  store.save();
  store.flush();
  return store;
}

function verifyCards(game: StoredCardGame, size: number) {
  const answers = game.round?.phase === "revealed" ? game.round.answers : [];
  const cards = [...game.table, ...game.discard, ...game.hands.flatMap((hand) => hand.cards), ...answers];
  expect(new Set(cards.map(({ id }) => id)).size).toBe(cards.length);
  expect([...game.drawPile, ...cards.map(({ position }) => position)].sort((a, b) => a - b))
    .toEqual(Array.from({ length: size }, (_, i) => i));
}

async function harness(store: StateStore = sandbox()) {
  const app = await buildApp({ store });
  await app.ready();
  const create = (input = standard, as = gm, key?: string) => app.inject({ method: "POST", url: collection, headers: headers(as, key), payload: input });
  const act = (deck: CardDeck, action: CardDeckAction, as = gm, key?: string) => app.inject({
    method: "POST", url: collection + "/" + deck.id + "/actions", headers: headers(as, key), payload: { expectedUpdatedAt: deck.updatedAt, action },
  });
  const view = async (as: string, path = campaign) => {
    const response = await app.inject({ method: "GET", url: path + "/snapshot", headers: headers(as) });
    expect(response.statusCode, response.body.slice(0, 300)).toBe(200);
    return response.json<{ cardDecks: CardDeck[] }>().cardDecks;
  };
  const success = async (response: ReturnType<typeof create>) => {
    const result = await response;
    expect(result.statusCode, result.body).toBe(200);
    return result.json<CardDeck>();
  };
  const listen = async (as: string) => {
    const client = new Socket();
    const socket = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + as, wsUpgradeContext(client));
    const events: EngineEvent[] = [];
    socket.on("message", (message: unknown) => {
      const event = JSON.parse(String(message)) as EngineEvent;
      if (event.type?.startsWith("cardDeck.") || event.type === "chat.message.created") events.push(event);
    });
    return { events, close: () => { socket.terminate(); client.destroy(); } };
  };
  return { app, store, create, act, view, listen, success };
}

describe("card deck rules", () => {
  it("maps each sequence of uniform integer picks to exactly one permutation and expands standard cards once", () => {
    const outcomes = new Set<string>();
    for (let a = 0; a < 4; a++) for (let b = 0; b < 3; b++) for (let c = 0; c < 2; c++) {
      const picks = [a, b, c], pile = [0, 1, 2, 3];
      shuffleCards(pile, (max) => { expect(max).toBe(picks.length + 1); return picks.shift()!; });
      expect(picks).toEqual([]);
      outcomes.add(pile.join(""));
    }
    expect(outcomes.size).toBe(24);
    for (const jokers of [true, false]) {
      const faces = cardFaces({ kind: "standard", jokers });
      expect(faces.length).toBe(jokers ? 54 : 52);
      expect(new Set(faces.map((face) => face.name)).size).toBe(faces.length);
    }
    expect(cardFaces(custom.contents).map((face) => face.name)).toEqual(["Falling star", "Falling star", "camp_demo"]);
  });

  it("shares custom faces without sharing hands, visibility or subsequent definitions", () => {
    const store = sandbox();
    const time = "2026-01-01T00:00:00.000Z";
    const game: StoredCardGame = {
      drawPile: [1], hands: [{ userId: player, cards: [{ id: "mine", position: 2 }] }],
      table: [{ id: "hidden", position: 0, userId: other, faceDown: true }], discard: [],
    };
    const deck = { id: "deck", campaignId: "camp_demo", createdAt: time, updatedAt: time, input: custom, game };
    store.state.cardDecks.push(deck);
    const event: EngineEvent = {
      id: "event", timestamp: time, campaignId: deck.campaignId, targetId: deck.id, type: "cardDeck.updated", payload: { wasPublic: true },
    };
    const cache: DeckFaceCache = new Map();
    expect(cardDeckSummary(deck)).toMatchObject({ size: 3, draw: 1, hands: 1, table: 1 });
    for (const userId of [player, gm, observer, other]) {
      const view = cardDeckEventForUser(store, event, userId, cache);
      expect(view).toEqual(cardDeckEventForUser(store, event, userId));
      expect(view?.payload).toMatchObject({ viewerUserId: userId, hand: userId === player ? [{ id: "mine" }] : [] });
      expect((view?.payload as CardDeck).table[0]).not.toHaveProperty("face");
    }
    expect(cache.size).toBe(1);
    deck.input = { ...standard, visibility: "gm_only" };
    expect(cardDeckEventForUser(store, event, player, cache)?.type).toBe("cardDeck.deleted");
    expect(cache.size).toBe(1);
    expect(cardDeckEventForUser(store, event, gm, cache)?.payload).toMatchObject({ size: 54 });
  });

  it("bounds the expanded definition and rejects forged fields", () => {
    const card = { name: "Key", symbol: "key", copies: 1 };
    for (const cards of [[], [{ ...card, copies: 1.5 }], [{ ...card, copies: 0 }], [{ ...card, copies: 200 }, card], [{ ...card, symbol: "?" }], [{ ...card, text: "x".repeat(241) }]]) {
      expect(readCardDeckInput({ ...custom, contents: { kind: "custom", cards } })).toBeUndefined();
    }
    for (const input of [{ ...standard, name: "   " }, { ...standard, drawPile: [0] }, { ...standard, contents: { kind: "standard", jokers: "true" } }]) {
      expect(readCardDeckInput(input)).toBeUndefined();
    }
  });

  it("deals round-robin, scopes snapshots and sockets to each seat and keeps stale conflicts private", async () => {
    const { app, store, create, act, view, listen, success } = await harness();
    const first = await listen(player), second = await listen(other);
    try {
      const hidden = await success(create({ ...standard, name: "Secret fortune", visibility: "gm_only" }));
      expect((await act(hidden, { type: "draw", count: 1 }, player)).statusCode).toBe(404);
      expect(await view(player)).toEqual([]);
      expect((await app.inject({ method: "GET", url: collection, headers: headers(player) })).json()).toEqual([]);
      expect((await act(hidden, { type: "deal", userIds: [player], count: 1 })).statusCode).toBe(400);
      const deck = await success(create());
      const initial = store.state.cardDecks.find((item) => item.id === deck.id)!.game!.drawPile.slice().reverse();
      const dealt = await success(act(deck, { type: "deal", count: 2, userIds: [player, other] }));
      expect(dealt).toMatchObject({ hand: [], size: 54, drawCount: 50, handCounts: [{ userId: player, count: 2 }, { userId: other, count: 2 }] });
      expect(dealt).not.toHaveProperty("game");
      expect(dealt).not.toHaveProperty("creation");
      const a = (await view(player))[0]!, b = (await view(other))[0]!;
      const faces = cardFaces(standard.contents);
      expect(a.hand.map((card) => card.face)).toEqual([faces[initial[0]!], faces[initial[2]!]]);
      expect(b.hand.map((card) => card.face)).toEqual([faces[initial[1]!], faces[initial[3]!]]);
      expect(a).not.toHaveProperty("contents");
      expect((await view(observer))[0]!.hand).toHaveLength(0);
      const outdated = await act(deck, { type: "draw", count: 1 }, player);
      expect(outdated.statusCode).toBe(409);
      expect(outdated.json()).toMatchObject({ code: "stale_write", resourceType: "card_deck", current: a });
      await expect.poll(() => first.events.length).toBe(2);
      await expect.poll(() => second.events.length).toBe(2);
      expect(first.events.at(-1)?.payload).toEqual(a);
      expect(second.events.at(-1)?.payload).toEqual(b);
      for (const data of [outdated.body, JSON.stringify(first.events), JSON.stringify(dealt), JSON.stringify(store.state.auditLogs)]) {
        expect(data).not.toContain("Secret fortune");
        for (const card of b.hand) {
          expect(data).not.toContain(card.id);
          expect(data).not.toContain(card.face.name);
        }
        expect(data).not.toContain("drawPile");
      }
      const forbiddenPlay = { type: "play", cardId: b.hand[0]!.id, faceDown: false } as const;
      for (const as of [player, gm]) expect((await act(dealt, forbiddenPlay, as)).statusCode).toBe(404);
      const privateDraw = () => act(dealt, { type: "draw", count: 1 }, player, "private-move");
      const drawn = await success(privateDraw());
      expect((await privateDraw()).headers["idempotency-replayed"]).toBe("true");
      const returned = await success(act(drawn, { type: "recall", from: "hands" }));
      const hiddenAgain = await success(act(returned, { type: "edit", input: { ...standard, visibility: "gm_only", name: "New secret" } }));
      await expect.poll(() => first.events.at(-1)?.type).toBe("cardDeck.deleted");
      expect(JSON.stringify(first.events)).not.toContain("New secret");
      expect(await view(player)).toEqual([]);
      expect((await act(hiddenAgain, { type: "draw", count: 1 }, player)).statusCode).toBe(404);
      expect((await privateDraw()).statusCode).toBe(404);
    } finally { first.close(); second.close(); await app.close(); }
  });

  it("enforces who can play and moves each card exactly once through hidden plays, passes and selective recall", async () => {
    const { app, store, create, act, view, success } = await harness();
    try {
      expect((await app.inject({ method: "POST", url: collection, headers: { "x-user-id": gm }, payload: standard })).statusCode).toBe(400);
      expect((await create(standard, player)).statusCode).toBe(403);
      let deck = await success(create(custom));
      const url = collection + "/" + deck.id;
      for (const action of [{ type: "draw", count: "2" }, { type: "draw", count: 21 }, { type: "draw", count: 1, userId: other }, { type: "deal", count: 1, userIds: [player, player] }, { type: "play", cardId: "a" }, { type: "shuffle", order: [0] }]) {
        const bad = await app.inject({ method: "POST", url: url + "/actions", headers: headers(gm), payload: { expectedUpdatedAt: deck.updatedAt, action } });
        expect(bad.statusCode, bad.body).toBe(400);
      }
      expect((await app.inject({ method: "POST", url: url + "/actions", headers: headers(gm), payload: { action: { type: "shuffle" } } })).statusCode).toBe(400);
      expect((await app.inject({ method: "POST", url: url + "/actions", headers: { "x-user-id": gm }, payload: { expectedUpdatedAt: deck.updatedAt, action: { type: "shuffle" } } })).statusCode).toBe(400);
      expect((await act(deck, { type: "draw", count: 1 }, observer)).statusCode).toBe(403);
      for (const action of [{ type: "draw", count: 1 }, { type: "shuffle" }, { type: "recall", from: "all" }, { type: "deal", count: 1, userIds: [player] }, { type: "edit", input: standard }] as CardDeckAction[]) {
        expect((await act(deck, action, player)).statusCode).toBe(403);
      }
      for (const userIds of [[player, "absent"], [observer], [player, player]]) {
        expect((await act(deck, { type: "deal", count: 1, userIds })).statusCode).toBe(400);
      }
      expect((await act(deck, { type: "deal", count: 2, userIds: [player, other] })).statusCode).toBe(409);
      expect((await view(gm))[0]).toEqual(deck);
      async function move(action: CardDeckAction, as = gm) {
        deck = await success(act(deck, action, as));
        verifyCards(store.state.cardDecks[0]!.game!, 3);
      }
      await move({ type: "shuffle" });
      await move({ type: "deal", count: 3, userIds: [player] });
      expect((await act(deck, { type: "edit", input: standard })).statusCode).toBe(409);
      expect((await act(deck, { type: "draw", count: 1 })).statusCode).toBe(409);
      const hand = (await view(player))[0]!.hand;
      await move({ type: "give", cardId: hand[0]!.id, userId: other }, player);
      const gift = (await view(other))[0]!.hand[0]!;
      expect(gift.id).not.toBe(hand[0]!.id);
      expect(gift.face).toEqual(hand[0]!.face);
      await move({ type: "play", cardId: gift.id, faceDown: true }, other);
      const onTable = deck.table[0]!;
      expect(onTable).not.toHaveProperty("face");
      expect((await view(gm))[0]!.table).toEqual(deck.table);
      expect(store.state.chat.at(-1)?.body).not.toContain(gift.face.name);
      expect((await act(deck, { type: "reveal", cardId: onTable.id }, player)).statusCode).toBe(403);
      expect((await act(deck, { type: "take", cardId: onTable.id }, gm)).statusCode).toBe(403);
      await move({ type: "discard", from: "hand", cardId: hand[1]!.id }, player);
      expect(deck.discard).toEqual([{ id: expect.any(String) }]);
      await move({ type: "play", cardId: hand[2]!.id, faceDown: true }, player);
      await move({ type: "revealAll" });
      expect(deck.table.map((card) => card.face)).toEqual([gift.face, hand[2]!.face]);
      await move({ type: "discard", from: "table", cardId: onTable.id }, other);
      expect(deck.discard[1]?.face).toEqual(gift.face);
      await move({ type: "recall", from: "discard" });
      expect(deck).toMatchObject({ drawCount: 2, discard: [] });
      await move({ type: "take", cardId: deck.table[0]!.id }, player);
      await move({ type: "play", cardId: deck.hand[0]!.id, faceDown: false }, player);
      const message = store.state.chat.at(-1)!;
      expect(message.body).toContain(hand[2]!.face.name);
      expect(message).toMatchObject({ type: "system", cardDeckId: deck.id, userId: player });
      const edit = await app.inject({ method: "PATCH", url: "/api/v1/chat/messages/" + message.id, headers: headers(player), payload: { body: "Cheat", expectedUpdatedAt: message.updatedAt } });
      expect(edit.statusCode).toBe(400);
      await move({ type: "recall", from: "table" });
      const previous = deck;
      await move({ type: "draw", count: 2 });
      await move({ type: "recall", from: "all" });
      expect(deck).toMatchObject({ drawCount: 3, table: [], hand: [], handCounts: [] });
      const remove = (as: string, expectedUpdatedAt: string) => app.inject({ method: "DELETE", url: url + "?expectedUpdatedAt=" + encodeURIComponent(expectedUpdatedAt), headers: headers(as) });
      expect((await remove(player, deck.updatedAt)).statusCode).toBe(403);
      expect((await remove(gm, previous.updatedAt)).statusCode).toBe(409);
      expect((await remove(gm, deck.updatedAt)).json()).toEqual({ id: deck.id });
      expect(await view(player)).toEqual([]);
      expect(store.state.chat.at(-1)).toEqual(message);
      expect(store.state.auditLogs.filter((log) => log.action === "cardDeck.shuffle")[0]?.after).toMatchObject({ shuffle: "fisher-yates-crypto-random-int-v1", draw: 3 });
      expect(JSON.stringify(store.state.auditLogs)).not.toContain("Falling star");
    } finally { await app.close(); }
  });

  it("takes simultaneous answers without showing picks, shuffles fresh IDs, and awards a single public favorite", async () => {
    const { app, store, create, act, view, listen, success } = await harness();
    const watch = await listen(observer);
    const prompt = "Which token would you leave at the gate?";
    try {
      const deck = await success(create());
      const dealt = await success(act(deck, { type: "deal", count: 2, userIds: [player, other] }));
      const started = await success(act(dealt, { type: "round.start", prompt }));
      const [a] = await view(player), [b] = await view(other);
      const mine = a!.hand[0]!, yours = b!.hand[0]!;
      expect(started.round).toEqual({ phase: "choosing", prompt, answerCount: 0 });
      expect(a!.round).toEqual({ ...started.round, choiceUpdatedAt: started.updatedAt });
      const play = () => act(started, { type: "round.choose", cardId: mine.id }, player, "pick-once");
      const baseline = store.state.chat.length;
      const [left, right] = await Promise.all([success(play()), success(act(started, { type: "round.choose", cardId: yours.id }, other))]);
      expect(left.round).toMatchObject({ selectedCardId: mine.id, choiceUpdatedAt: left.updatedAt });
      expect(right.round).toMatchObject({ selectedCardId: yours.id, choiceUpdatedAt: right.updatedAt });
      expect((await play()).headers["idempotency-replayed"]).toBe("true");
      const stale = await act(started, { type: "round.withdraw" }, player);
      expect(stale.statusCode).toBe(409);
      expect(stale.body).not.toContain(yours.id);
      const gmView = (await view(gm))[0]!;
      expect(gmView.round).toEqual({ phase: "choosing", prompt, answerCount: 2 });
      expect(gmView.handCounts).toEqual(started.handCounts);
      await expect.poll(() => watch.events.at(-1)?.payload).toMatchObject({ updatedAt: gmView.updatedAt });
      for (const event of watch.events.slice(-2)) {
        expect(event.actorUserId).toBeUndefined();
        expect(event.payload).not.toHaveProperty("round.selectedCardId");
      }
      for (const card of [mine, yours]) {
        for (const data of [watch.events, gmView, store.state.auditLogs]) expect(JSON.stringify(data)).not.toContain(card.id);
        expect(JSON.stringify(watch.events)).not.toContain(card.face.name);
      }
      expect(store.state.chat).toHaveLength(baseline);
      const withdrawn = await success(act(left, { type: "round.withdraw" }, player));
      expect(withdrawn.round).toEqual({ phase: "choosing", prompt, answerCount: 1, choiceUpdatedAt: withdrawn.updatedAt });
      expect((await act(left, { type: "round.choose", cardId: mine.id }, player)).statusCode).toBe(409);
      const again = await success(act(withdrawn, { type: "round.choose", cardId: mine.id }, player));
      const last = a!.hand[1]!;
      const revised = await success(act(again, { type: "round.choose", cardId: last.id }, player));
      expect((await act(again, { type: "round.reveal" })).statusCode).toBe(409);
      const shown = await success(act(revised, { type: "round.reveal" }));
      if (shown.round?.phase !== "revealed") throw new Error("Expected the blind reveal");
      const answers = shown.round.answers;
      expect(answers.map((answer) => answer.face.name).sort()).toEqual([last.face.name, yours.face.name].sort());
      for (const answer of answers) {
        expect([last.id, yours.id]).not.toContain(answer.id);
        expect(Object.keys(answer).sort()).toEqual(["face", "id"]);
      }
      expect((await view(observer))[0]!.round).toEqual(shown.round);
      expect((await view(player))[0]!.hand).toEqual([mine]);
      const game = () => store.state.cardDecks[0]!.game!;
      verifyCards(game(), 54);
      const winner = answers.find((answer) => answer.face.name === last.face.name)!;
      const award: CardDeckAction = { type: "round.award", answerId: winner.id };
      expect((await act(shown, award, other)).statusCode).toBe(403);
      const saved = await success(act(shown, award, gm, "award-once"));
      expect((await act(shown, award, gm, "award-once")).headers["idempotency-replayed"]).toBe("true");
      expect((await act(saved, award)).statusCode).toBe(409);
      expect(saved.round).toMatchObject({ winner: { answerId: winner.id, userId: player } });
      expect(saved.scores).toEqual([{ userId: player, points: 1 }]);
      const response = await app.inject({ method: "GET", url: campaign + "/export?scope=selected_collections&collections=cardDecks", headers: headers(gm) });
      expect(response.statusCode, response.body.slice(0, 250)).toBe(200);
      expect(response.json<CampaignArchive>().data.cardDecks[0]).not.toHaveProperty("game");
      expect(response.body).not.toContain(winner.id);
      const closed = await success(act(saved, { type: "round.close" }));
      expect(closed.round).toBeUndefined();
      expect(closed.discard.map((card) => card.face)).toEqual(answers.map((answer) => answer.face));
      expect(closed.scores).toEqual(saved.scores);
      verifyCards(game(), 54);
      const recalled = await success(act(closed, { type: "recall", from: "all" }));
      expect((await act(recalled, { type: "edit", input: custom })).statusCode).toBe(409);
      const reset = await success(act(recalled, { type: "round.resetScores" }));
      expect(reset.scores).toBeUndefined();
      expect(reset.drawCount).toBe(54);
    } finally { watch.close(); await app.close(); }
  });

  it("keeps rounds voluntary, recoverable and isolated from ordinary moves and departed players", async () => {
    const { app, store, create, act, view, success } = await harness();
    const start: CardDeckAction = { type: "round.start", prompt: "What rumor reaches the party?" };
    try {
      const deck = await success(create(custom));
      expect((await act(deck, start)).statusCode).toBe(409);
      const dealt = await success(act(deck, { type: "deal", count: 1, userIds: [player, other] }));
      for (const prompt of ["", "  ", "two\nlines", "a".repeat(181)]) {
        expect((await act(dealt, { type: "round.start", prompt })).statusCode).toBe(400);
      }
      expect((await act(dealt, start, player)).statusCode).toBe(403);
      const started = await success(act(dealt, start));
      const left = (await view(player))[0]!.hand[0]!;
      const right = (await view(other))[0]!.hand[0]!;
      const answer: CardDeckAction = { type: "round.choose", cardId: left.id };
      expect((await act(started, answer, other)).statusCode).toBe(404);
      expect((await act(started, answer, observer)).statusCode).toBe(403);
      for (const action of [start, { type: "round.reveal" }, { type: "edit", input: custom }, { type: "recall", from: "all" },
        { type: "shuffle" }, { type: "draw", count: 1 }] as const) expect((await act(started, action)).statusCode).toBe(409);
      expect((await act(started, { type: "give", cardId: left.id, userId: other }, player)).statusCode).toBe(409);
      const picked = await success(act(started, answer, player));
      expect((await act(picked, { type: "round.close" }, player)).statusCode).toBe(403);
      const cancelled = await success(act(picked, { type: "round.close" }));
      expect(cancelled.round).toBeUndefined();
      expect((await view(player))[0]!.hand).toEqual([left]);
      const next = await success(act(cancelled, start));
      expect((await act(started, answer, player)).statusCode).toBe(409);
      await success(act(next, answer, player));
      const both = await success(act(next, { type: "round.choose", cardId: right.id }, other));
      store.state.users.find((row) => row.id === other)!.disabledAt = new Date().toISOString();
      const revealed = await success(act(both, { type: "round.reveal" }));
      expect(revealed.round).toMatchObject({ phase: "revealed", answers: [{ face: left.face }] });
      expect(revealed.handCounts).toEqual([{ userId: other, count: 1 }]);
      const closed = await success(act(revealed, { type: "round.close" }));
      expect(closed.scores).toBeUndefined();
      expect(closed.discard).toHaveLength(1);
      verifyCards(store.state.cardDecks[0]!.game!, 3);
    } finally { await app.close(); }
  });

  it("skips an answer after workspace removal even if a campaign membership record remains", async () => {
    const { app, store, create, act, success } = await harness();
    try {
      const deck = await success(create());
      const hand = await success(act(deck, { type: "draw", count: 1 }, player));
      const started = await success(act(hand, { type: "round.start", prompt: "What was lost?" }));
      const picked = await success(act(started, { type: "round.choose", cardId: hand.hand[0]!.id }, player));
      const seat = activeCampaignSeat(store.state, deck.campaignId, player)!;
      expect(seat.member.role).toBe("player");
      const workspace = seat.campaign.organizationId;
      expect(workspace).toBeTruthy();
      store.state.organizationMembers = store.state.organizationMembers.filter((row) => row.organizationId !== workspace);
      expect(activeCampaignSeat(store.state, deck.campaignId, gm)).toBeDefined();
      expect(activeCampaignSeat(store.state, deck.campaignId, player)).toBeUndefined();
      expect((await act(picked, { type: "round.reveal" })).statusCode).toBe(409);
      const cancelled = await success(act(picked, { type: "round.close" }));
      expect((await act(cancelled, { type: "deal", count: 1, userIds: [player] })).statusCode).toBe(400);
      const recalled = await success(act(cancelled, { type: "recall", from: "hands" }));
      expect(recalled.drawCount).toBe(54);
    } finally { await app.close(); }
  });

  it("restores a reserved answer after interruption and keeps a GM-only round and its points out of public play", async () => {
    const dir = mkdtempSync(join(tmpdir(), "otte-card-round-"));
    const path = join(dir, "private.sqlite");
    let db = new SqliteStateStore(path, { seedDemo: true });
    let h = await harness(db);
    try {
      const baseline = db.state.chat.length;
      const deck = await h.success(h.create({ ...custom, visibility: "gm_only" }));
      const hand = await h.success(h.act(deck, { type: "draw", count: 1 }));
      const started = await h.success(h.act(hand, { type: "round.start", prompt: "Which secret should we keep?" }));
      const answer = await h.success(h.act(started, { type: "round.choose", cardId: hand.hand[0]!.id }));
      await h.app.close();
      db.close();
      db = new SqliteStateStore(path, { seedDemo: false });
      h = await harness(db);
      expect((await h.view(gm))[0]).toEqual(answer);
      expect(await h.view(player)).toEqual([]);
      const shown = await h.success(h.act(answer, { type: "round.reveal" }));
      if (shown.round?.phase !== "revealed") throw new Error("Expected the saved answer");
      const scored = await h.success(h.act(shown, { type: "round.award", answerId: shown.round.answers[0]!.id }));
      const closed = await h.success(h.act(scored, { type: "round.close" }));
      const fresh = await h.success(h.act(closed, { type: "recall", from: "all" }));
      expect(db.state.chat).toHaveLength(baseline);
      expect(await h.view(player)).toEqual([]);
      expect((await h.act(fresh, { type: "edit", input: custom })).statusCode).toBe(409);
      const cleared = await h.success(h.act(fresh, { type: "round.resetScores" }));
      await h.success(h.act(cleared, { type: "edit", input: custom }));
      const publicDeck = (await h.view(player))[0]!;
      expect(publicDeck.drawCount).toBe(3);
      expect(publicDeck.scores).toBeUndefined();
      expect(publicDeck.round).toBeUndefined();
    } finally {
      await h.app.close();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("shows only the two offered faces to the two seats and exchanges fresh IDs after both agree", async () => {
    const { app, store, create, act, view, listen, success } = await harness();
    const watch = await listen(observer), receive = await listen(other);
    try {
      const deck = await success(create());
      await success(act(deck, { type: "deal", count: 2, userIds: [player, other] }));
      const before = (await view(player))[0]!, recipient = (await view(other))[0]!;
      const [first, spare] = before.hand, [second, untouched] = recipient.hand;
      const baseline = store.state.chat.length;
      const offer = { type: "trade.offer", userId: other, cardId: first!.id } as const;
      for (const userId of [gm, player, observer, "missing"]) {
        expect((await act(before, { ...offer, userId }, player)).statusCode).toBe(400);
      }
      expect((await act(before, { ...offer, cardId: second!.id }, player)).statusCode).toBe(404);
      const sent = await success(act(before, offer, player, "private-offer"));
      const tradeId = sent.trades![0]!.id;
      expect(sent.trades).toEqual([{ id: tradeId, role: "sender", partnerUserId: other, yourCardId: first!.id }]);
      expect((await act(sent, { ...offer, cardId: spare!.id }, player)).statusCode).toBe(409);
      const request = (await view(other))[0]!;
      expect(request.trades).toEqual([{ id: tradeId, role: "recipient", partnerUserId: player, theirFace: first!.face }]);
      expect(JSON.stringify(request)).not.toContain(spare!.face.name);
      expect(JSON.stringify(request)).not.toContain(first!.id);
      await expect.poll(() => receive.events.at(-1)?.payload).toEqual(request);
      const accept = { type: "trade.accept", tradeId } as const;
      expect((await act(sent, accept, player)).statusCode).toBe(409);
      const counter = { type: "trade.counter", tradeId, cardId: second!.id } as const;
      expect((await act(before, counter, other)).statusCode).toBe(409);
      expect((await act(sent, { ...counter, cardId: spare!.id }, other)).statusCode).toBe(404);
      const answer = () => act(sent, counter, other, "return-once");
      const offered = await success(answer());
      expect(offered.trades![0]!.yourCardId).toBe(second!.id);
      expect((await act(offered, { ...counter, cardId: untouched!.id }, other)).statusCode).toBe(409);
      expect((await act(offered, accept, other)).statusCode).toBe(404);
      expect((await act(offered, accept, gm)).statusCode).toBe(404);
      expect((await act(offered, { type: "trade.cancel", tradeId }, gm)).statusCode).toBe(404);
      expect((await act(sent, accept, player)).statusCode).toBe(409);
      const final = (await view(player))[0]!;
      expect(final.trades).toEqual([{ ...sent.trades![0], theirFace: second!.face }]);
      expect(JSON.stringify(final)).not.toContain(untouched!.face.name);
      expect(JSON.stringify(final)).not.toContain(second!.id);
      const previous = await success(act(before, offer, player, "private-offer"));
      expect(previous.trades).toEqual(sent.trades);
      await expect.poll(() => watch.events.at(-1)?.payload).toMatchObject({ updatedAt: offered.updatedAt });
      for (const event of watch.events.slice(-2)) expect(event.actorUserId).toBeUndefined();
      for (const row of [watch.events, await view(gm), store.state.auditLogs]) {
        const payload = JSON.stringify(row);
        for (const card of [first!, second!]) {
          expect(payload).not.toContain(card.id);
          expect(payload).not.toContain(card.face.name);
        }
        expect(payload).not.toContain(tradeId);
      }
      const swapped = await success(act(final, accept, player));
      const swappedOther = (await view(other))[0]!;
      expect(swapped.trades).toBeUndefined();
      expect(swapped.handCounts).toEqual(before.handCounts);
      expect(swapped.hand).toEqual([{ id: expect.any(String), face: second!.face }, spare]);
      expect(swappedOther.hand).toEqual([{ id: expect.any(String), face: first!.face }, untouched]);
      for (const id of [first!.id, second!.id]) {
        expect(JSON.stringify([swapped, swappedOther])).not.toContain(id);
      }
      const replay = await answer();
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.body).not.toContain(tradeId);
      expect(replay.body).not.toContain(first!.face.name);
      expect(store.state.chat).toHaveLength(baseline);
      expect((await act(swapped, accept, player)).statusCode).toBe(404);
      verifyCards(store.state.cardDecks[0]!.game!, deck.size);
    } finally { watch.close(); receive.close(); await app.close(); }
  });

  it("cancels either way, retires trades on a moved card, role change, blind round or recall, and strips archive links", async () => {
    const { app, store, create, act, view, success } = await harness();
    try {
      const deck = await success(create());
      await success(act(deck, { type: "deal", count: 2, userIds: [player, other] }));
      const mine = (await view(player))[0]!.hand;
      const offer = async () => success(act((await view(player))[0]!, { type: "trade.offer", cardId: mine[0]!.id, userId: other }, player));
      for (const side of [player, other]) {
        const sent = await offer();
        const end = await success(act(sent, { type: "trade.cancel", tradeId: sent.trades![0]!.id }, side));
        expect(end.trades).toBeUndefined();
        expect((await view(player))[0]!.hand).toEqual(mine);
      }
      const submitted = await offer();
      const archived = makeArchive(store.state, deck.campaignId).data.cardDecks[0]!;
      expect(archived.game).toBeUndefined();
      expect(JSON.stringify(archived)).not.toContain(submitted.trades![0]!.id);
      expect(restoreCardDeck(archived).game?.trades).toBeUndefined();
      const member = store.state.members.find((item) => item.userId === other)!;
      member.role = "observer";
      store.save();
      store.flush?.();
      expect((await view(player))[0]!.trades).toBeUndefined();
      expect((await view(other))[0]!.trades).toBeUndefined();
      member.role = "player";
      member.id = "replacement-seat";
      store.save();
      store.flush?.();
      expect((await view(other))[0]!.trades).toBeUndefined();
      const started = await success(act(await offer(), { type: "round.start", prompt: "A new hand?" }));
      expect(store.state.cardDecks[0]!.game?.trades).toBeUndefined();
      await success(act(started, { type: "round.close" }));
      const give = await success(act(await offer(), { type: "give", cardId: mine[0]!.id, userId: other }, player));
      expect(give.trades).toBeUndefined();
      const sent = await success(act(give, { type: "trade.offer", userId: other, cardId: mine[1]!.id }, player));
      await success(act(sent, { type: "recall", from: "hands" }));
      expect(store.state.cardDecks[0]!.game?.trades).toBeUndefined();
      verifyCards(store.state.cardDecks[0]!.game!, deck.size);
    } finally { await app.close(); }
  });

  it("keeps consent across a SQLite restart and exchanges the exact pair only once", async () => {
    const dir = mkdtempSync(join(tmpdir(), "otte-trade-"));
    const path = join(dir, "deck.sqlite");
    let db = new SqliteStateStore(path, { seedDemo: true });
    let h = await harness(db);
    try {
      const deck = await h.success(h.create());
      const dealt = await h.success(h.act(deck, { type: "deal", count: 1, userIds: [gm, player] }));
      const offered = await h.success(h.act(dealt, { type: "trade.offer", cardId: dealt.hand[0]!.id, userId: player }));
      const tradeId = offered.trades![0]!.id;
      const received = (await h.view(player))[0]!;
      const ready = await h.success(h.act(received, { type: "trade.counter", tradeId, cardId: received.hand[0]!.id }, player));
      await h.app.close();
      db.close();
      db = new SqliteStateStore(path, { seedDemo: false });
      h = await harness(db);
      expect((await h.view(player))[0]).toEqual(ready);
      const current = (await h.view(gm))[0]!;
      expect(current.trades![0]!.theirFace).toEqual(received.hand[0]!.face);
      const accept = () => h.act(current, { type: "trade.accept", tradeId }, gm, "trade-once");
      const [first, second] = await Promise.all([h.success(accept()), h.success(accept())]);
      expect(second).toEqual(first);
      expect(first.hand[0]!.face).toEqual(received.hand[0]!.face);
      expect((await h.view(player))[0]!.hand[0]!.face).toEqual(dealt.hand[0]!.face);
      expect(db.state.cardDecks[0]!.game?.trades).toBeUndefined();
      verifyCards(db.state.cardDecks[0]!.game!, deck.size);
    } finally {
      await h.app.close();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("serializes simultaneous moves and preserves order, private hands and replay records across SQLite restarts", async () => {
    const dir = mkdtempSync(join(tmpdir(), "otte-decks-"));
    const path = join(dir, "deck.sqlite");
    let db = new SqliteStateStore(path, { seedDemo: true });
    let h = await harness(db);
    try {
      const created = await h.success(h.create(standard, gm, "create-once"));
      const draw = () => h.act(created, { type: "draw", count: 3 }, player, "draw-once");
      const [first, replay] = await Promise.all([draw(), draw()]);
      expect(first.statusCode, first.body).toBe(200);
      expect(first.json()).toEqual(replay.json());
      const drawn = first.json<CardDeck>();
      expect(drawn.hand.length).toBe(3);
      const [left, right] = await Promise.all([h.act(drawn, { type: "draw", count: 1 }, gm), h.act(drawn, { type: "draw", count: 1 }, player)]);
      expect([left.statusCode, right.statusCode].sort()).toEqual([200, 409]);
      const persisted = structuredClone(db.state.cardDecks);
      const before = await h.view(player);
      await h.app.close();
      db.close();
      db = new SqliteStateStore(path, { seedDemo: false });
      h = await harness(db);
      expect(db.state.cardDecks).toEqual(persisted);
      expect(await h.view(player)).toEqual(before);
      const recover = () => h.app.inject({ method: "POST", url: collection, payload: standard,
        headers: { ...headers(gm, "create-once"), "x-otte-replay-only": "1" } });
      const live = (await h.view(gm))[0]!;
      const receipt = await recover();
      expect(receipt.headers["idempotency-replayed"]).toBe("true");
      expect(receipt.json()).toEqual(live);
      expect(receipt.body).not.toContain(drawn.hand[0]!.id);
      const retried = await draw();
      expect(retried.headers["idempotency-replayed"]).toBe("true");
      expect(retried.json()).toEqual(drawn);
      expect((await h.act(created, { type: "draw", count: 2 }, player, "draw-once")).statusCode).toBe(409);
      db.state.idempotencyRecords = [];
      expect((await draw()).statusCode).toBe(409);
      expect((await recover()).json()).toEqual(live);
      expect((await h.create(custom, gm, "create-once")).statusCode).toBe(409);
      expect((await h.create(standard, gm, "create-once")).headers["idempotency-replayed"]).toBe("true");
      expect(db.state.idempotencyRecords.some(({ key }) => key === "create-once")).toBe(true);
      expect(db.state.cardDecks).toEqual(persisted);
      expect(db.state.auditLogs.filter(({ action }) => action === "cardDeck.draw")).toHaveLength(2);
      const deleted = await h.app.inject({ method: "DELETE", headers: headers(gm),
        url: collection + "/" + created.id + "?expectedUpdatedAt=" + encodeURIComponent(live.updatedAt) });
      expect(deleted.statusCode, deleted.body).toBe(200);
      expect((await recover()).statusCode).toBe(409);
      db.state.idempotencyRecords = [];
      expect((await recover()).statusCode).toBe(409);
      expect(db.state.cardDecks).toHaveLength(0);
      expect(db.state.auditLogs.filter(({ action }) => action === "cardDeck.create")).toHaveLength(1);
    } finally {
      await h.app.close();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("round-trips definitions and public history with fresh piles, even when IDs regenerate", async () => {
    const { app, store, create, act, view, listen, success } = await harness();
    const observerSeat = await listen(observer);
    try {
      const deck = await success(create(custom));
      const drawn = await success(act(deck, { type: "draw", count: 2 }));
      const played = await success(act(drawn, { type: "play", cardId: drawn.hand[0]!.id, faceDown: false }));
      const response = await app.inject({ method: "GET", url: campaign + "/export?scope=selected_collections&collections=chat", headers: headers(gm) });
      expect(response.statusCode, response.body.slice(0, 300)).toBe(200);
      const archive = response.json<CampaignArchive>();
      expect(archive.data.cardDecks).toEqual([{ id: deck.id, campaignId: deck.campaignId, input: custom, createdAt: deck.createdAt, updatedAt: played.updatedAt }]);
      expect(response.body).not.toContain(drawn.hand[1]!.id);
      expect(response.body).not.toContain("drawPile");
      const fromArchive = (payload: object) => app.inject({ method: "POST", url: "/api/v1/import/campaign", headers: headers(gm), payload });
      const imported = await fromArchive({ archive, regenerateIds: true });
      expect(imported.statusCode, imported.body.slice(0, 300)).toBe(200);
      const [newCampaign] = imported.json().importedCampaignIds;
      const copy = (await view(gm, "/api/v1/campaigns/" + newCampaign))[0]!;
      expect(copy.id).not.toBe(deck.id);
      expect(copy).toMatchObject({ ...custom, drawCount: 3, hand: [], table: [], discard: [] });
      expect(store.state.chat.find((entry) => entry.campaignId === newCampaign)?.cardDeckId).toBe(copy.id);
      expect((await act(copy, { type: "shuffle" })).statusCode).toBe(404);
      const restore = { archive, scope: "selected_collections", collections: ["cardDecks"], expectedUpdatedAt: store.state.campaigns.find((item) => item.id === deck.campaignId)!.updatedAt };
      for (const patch of [{ game: store.state.cardDecks[0]!.game }, { input: { ...custom, contents: { kind: "custom", cards: [] } } }]) {
        const invalid = structuredClone(restore);
        Object.assign(invalid.archive.data.cardDecks[0]!, patch);
        expect((await fromArchive(invalid)).statusCode).toBe(400);
      }
      const restored = await fromArchive(restore);
      expect(restored.statusCode, restored.body.slice(0, 300)).toBe(200);
      const fresh = (await view(gm))[0]!;
      expect(fresh).toMatchObject({ ...custom, drawCount: 3, table: [], handCounts: [] });
      await expect.poll(() => observerSeat.events.at(-1)?.payload).toMatchObject({ id: deck.id, updatedAt: fresh.updatedAt, drawCount: 3, table: [] });
      expect((await act(played, { type: "shuffle" })).statusCode).toBe(409);
      const operation = restored.json().operation.id;
      const rollback = await app.inject({
        method: "POST", url: campaign + "/archive-import-operations/" + operation + "/rollback", headers: headers(gm),
        payload: { confirmOperationId: operation, expectedUpdatedAt: store.state.campaigns.find((item) => item.id === deck.campaignId)!.updatedAt },
      });
      expect(rollback.statusCode, rollback.body).toBe(200);
      const original = (await view(gm))[0]!;
      expect(original).toEqual({ ...played, updatedAt: original.updatedAt });
      expect(original.updatedAt > fresh.updatedAt).toBe(true);
      await expect.poll(() => observerSeat.events.at(-1)?.payload).toMatchObject({ id: deck.id, updatedAt: original.updatedAt, hand: [], table: played.table });
      const recalled = await success(act(original, { type: "recall", from: "all" }));
      const draw = await success(act(recalled, { type: "draw", count: 3 }));
      expect(draw.hand.map((card) => card.face.name).sort()).toEqual(["Falling star", "Falling star", "camp_demo"]);
    } finally { observerSeat.close(); await app.close(); }
  });
});
