import type { CardDeckTradeAction } from "@open-tabletop/api-contracts";
import { expect, it } from "vitest";
import { OpenTabletopClient } from "./index.js";

it("sends only the current player's choice or offer ID with the reviewed deck revision and retry key", async () => {
  const requests: Array<{ path: string; method?: string; body: unknown; key: string | null }> = [];
  const client = new OpenTabletopClient("https://api.test", {
    fetch: async (input, init) => {
      requests.push({ path: new URL(String(input)).pathname, method: init?.method,
        body: JSON.parse(String(init?.body)), key: new Headers(init?.headers).get("idempotency-key") });
      return Response.json({ id: "deck" });
    },
  });
  const actions: CardDeckTradeAction[] = [
    { type: "trade.offer", userId: "player", cardId: "own-card" },
    { type: "trade.counter", tradeId: "pending", cardId: "return-card" },
    { type: "trade.accept", tradeId: "pending" },
    { type: "trade.cancel", tradeId: "different" },
  ];
  const expectedUpdatedAt = "2026-12-17T13:00:00.000Z";
  for (const action of actions) {
    const body = { action, expectedUpdatedAt };
    const key = "review-" + action.type;
    await client.actOnCardDeck("c", "deck", body, key);
    expect(requests.pop()).toEqual({ path: "/api/v1/campaigns/c/card-decks/deck/actions", method: "POST", body, key });
  }
});
