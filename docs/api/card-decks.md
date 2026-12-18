# Card decks

Open **Live Table → Chat → Card decks**. The badge counts cards in your hands across decks. If chat is pinned, unpin it to reach the full controls.

This seat remembers your deck choice on this device. An active blind round opens first. A missing deck or a change between **Whole table** and **GMs only** asks you to choose again. The picker stores only the deck ID and its visibility. The campaign database keeps the hands, table, draw order and scores.

While building a **New deck**, you can close the editor and reopen it on the same device and seat to resume. The [device draft](chat-replies.md#recover-a-draft) saves the current design, including imported cards once you apply them. Switching to playing cards removes custom faces from the saved draft. Choose **Discard draft** to start over. **Create deck** moves the design into the campaign database and clears the draft. Edits to an existing deck, private hands, scores and draw order never enter device drafts.

## Run a game

1. The GM creates a 52-card deck with optional jokers or chooses **Custom deck**. Give each custom card a name, symbol, effect and copy count, or select **Use six omens** to start with six prompts.
2. Choose **Whole table** or **GMs only**. Turn off player draws to run a dealer-led game. **Deal** gives each checked seat 1–20 cards, one per round. If the draw pile is short, the entire deal is refused.
3. Select a card in **Your hand** to play face up or down, pass privately to another player or discard privately. With a mouse, drag a card to either play area. The player who placed a card can take it back. The GM can use **Reveal all** for simultaneous bids.
4. **Shuffle** mixes the remaining draw pile. **Recall** returns the selected pile, all hands or everything in play and shuffles again. Recall everything before changing faces or visibility.

Only you receive your hand. Everyone who can view the deck sees seat counts, public faces and the backs of hidden cards. Even a GM sees no other hand. A public play or reveal leaves a chat message. A face-down play announces the move without a name for the card. A GM-only deck sends no chat messages. Deleting a deck leaves prior messages in place.

## Tell a story together

Try a **Blind round** during session zero, a break or downtime. On a new **Custom deck**, choose **Use story deck · 24** for a set of original rumors and discoveries. Any deck works.

1. Deal a few cards to each interested player. The GM can join too. Select **Blind round**, write a prompt or try **Another prompt**, then start the round.
2. Each player can submit one card, change it, withdraw it or sit out. Cards stay in their hands until the reveal. Other players see the answer count. Closing the window leaves the round open.
3. Select **Reveal answers** when the group is ready. The server shuffles the submitted cards and displays them without names. The GM can continue even when a player disconnects. A disconnected member’s submitted answer still counts. An account that lost access is skipped.
4. Read the answers aloud and weave them into a story. Choose and confirm a favorite to name that player and award a point, or **Finish without a point**. Ending the round moves the revealed cards to the discard pile.

Before the reveal, the GM can **Cancel round** and keep all hands intact. Normal deck moves pause during a round. **Clear scores** removes every point on this deck. Before changing card faces or the audience, clear scores and recall every card.

The feature hides names on answers, but small groups, timing, hand counts or familiar cards may give away a choice. A public round posts the prompt, reveal count and favorite card name to chat. It also announces a pre-reveal cancellation. Private picks and withdrawals stay out of chat. The host can access stored game data. The audit records who used a round control without storing their answer. A restart with persistent storage preserves the round and points. Portable copies leave both behind.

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

### Blind round actions

Use the same action endpoint and retry rules. For `round.choose` and `round.withdraw` send your own `round.choiceUpdatedAt` as `expectedUpdatedAt`. This lets different seats answer at once. The full deck revision is also accepted. All other moves require the exact deck revision.

| Action | Who | Input and effect |
| --- | --- | --- |
| `round.start` | Manager | `prompt`, one line up to 180 characters. At least one eligible seat must have a card. |
| `round.choose` | Player with cards | `cardId` from your hand. Replaces any earlier choice. Only you receive `round.selectedCardId`. |
| `round.withdraw` | Player with an answer | Clears your choice and advances your personal revision. |
| `round.reveal` | Manager | Reveals at least one eligible answer. Each receives a fresh random ID. |
| `round.award` | Manager | `answerId` from `round.answers`. Sets `round.winner` and increases the winner’s score once. |
| `round.close` | Manager | Cancels before reveal or discards the revealed cards. |
| `round.resetScores` | Manager | Clears scores between rounds. |
