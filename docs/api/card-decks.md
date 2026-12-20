# Card decks

Open **Live Table → Chat → Card decks**. The badge counts cards in your hands across decks. If chat is pinned, unpin it to reach the full controls.

## Run a game

1. The GM creates a 52-card deck with optional jokers or chooses **Custom deck**. Give each custom card a name, symbol, effect and copy count, or select **Use six omens** to start with six prompts.
2. Choose **Whole table** or **GMs only**. Turn off player draws to run a dealer-led game. **Deal** gives each checked seat 1–20 cards, one per round. If the draw pile is short, the entire deal is refused.
3. Select a card in **Your hand** to play face up or down, pass privately to another player or discard privately. With a mouse, drag a card to either play area. The player who placed a card can take it back. The GM can use **Reveal all** for simultaneous bids.
4. **Shuffle** mixes the remaining draw pile. **Recall** returns the selected pile, all hands or everything in play and shuffles again. Recall everything before changing faces or visibility.

Only you receive your hand. Everyone who can view the deck sees seat counts, public faces and the backs of hidden cards. Even a GM sees no other hand. A public play or reveal leaves a chat message. A face-down play announces the move without a name for the card. A GM-only deck sends no chat messages. Deleting a deck leaves prior messages in place.

## Reuse custom cards

Open **Import cards or paste a list**. Use one name per line, optionally followed by `| card text`, or choose a UTF-8 CSV or tab-separated file up to 256 KiB. Structured files require a `name` column and accept `text`, `symbol` and `copies` in any order. Quote cells with commas or line breaks. Double a quote to include it inside a quoted cell.

```csv
name,text,symbol,copies
The Key,"Open a door, then name who waits beyond.",key,2
Last Ember,Trade a possession for one more chance.,flame,1
```

Available symbols are `star`, `moon`, `sun`, `leaf`, `flame`, `eye`, `key`, `crown`, `sword` and `gem`. Names allow 80 characters, text allows 240 and the deck holds up to 200 cards including copies. Review the count before adding or replacing draft cards. Save to apply the draft.

**Export CSV** and **Export TSV** download only the custom card designs and copy counts. The editor prefixes formula-like values with an apostrophe for spreadsheet use and reverses the escape on import. Campaign archives and duplicates also carry deck settings. Importing a deck starts a fresh shuffle with empty hands, table and discard pile. A normal reconnect or restart with persistent storage restores the live game. The hosting operator has access to saved server data.

## API

The [typed client](./rest.md) exposes `cardDecks`, `createCardDeck`, `actOnCardDeck` and `deleteCardDeck`. The collection lives at `/api/v1/campaigns/{campaignId}/card-decks`. Use `GET` for your seat’s views and `POST` to create a deck. Send moves to `POST /{deckId}/actions`. Use `DELETE /{deckId}?expectedUpdatedAt=…` to remove a deck.

```ts
const deck = await client.createCardDeck(campaignId, {
  name: "High card", visibility: "public", allowPlayerDraw: true, back: "indigo",
  contents: { kind: "standard", jokers: false },
}, crypto.randomUUID());
const dealt = await client.actOnCardDeck(campaignId, deck.id, {
  expectedUpdatedAt: deck.updatedAt,
  action: { type: "deal", userIds: [playerId], count: 3 },
}, crypto.randomUUID());
```

Every write requires a new `Idempotency-Key`. Retry a lost response with the same key and payload. On a replay, refresh before continuing. Every move and deletion needs the exact current revision. An HTTP 409 stale-write response includes the caller’s latest view for review.

An active member with `campaign.read` and `chat.read` can watch public decks. Playing requires `dice.roll` and `chat.write`. Managers with `campaign.update` can create, edit, delete, deal, recall, shuffle and reveal all. The server uses Fisher–Yates with cryptographic random integers. Audits summarize counts, revisions and the shuffle method without exposing the draw order.

`snapshot.cardDecks` and `cardDeck.updated` use the same seat-specific view. Match `viewerUserId` and `campaignId`, ignore older revisions and replace the entire deck view. A `cardDeck.deleted` event removes a deck, including when a manager makes it private. Refresh after reconnecting or missing events.
