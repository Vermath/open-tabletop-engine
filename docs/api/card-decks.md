# Card decks

Open **Live Table → Chat → Card decks**. The badge counts cards in your hands across decks. If chat is pinned, unpin it to reach the full controls.

This seat remembers your deck choice on this device. An active blind round opens first, followed by a trade that needs your choice. A missing deck or a change between **Whole table** and **GMs only** asks you to choose again. The picker stores only the deck ID and its visibility. The campaign database keeps hands, trades, table, draw order and scores.

## Resume a design

**New deck** and each **Edit deck** keep separate [device drafts](chat-replies.md#recover-a-draft) for this campaign and seat. Closing the editor, choosing **Cancel** or reloading keeps a saved draft. Reopen the same editor to resume. Drafts contain the current design, including imported cards once you apply them, and the original revision for edits. Switching to playing cards removes custom faces from the saved draft. Private hands, scores, trades and draw order stay out of drafts.

**Create deck** and **Save deck** write to the campaign database. A confirmed save or deletion clears the matching draft. **Discard draft** drops your local changes without changing the campaign. If the browser cannot save a draft, keep the editor open until the campaign confirms your save.

If **Discard draft** fails, your work stays in the editor. Check browser storage access and try again. If the host confirms a save or deletion but the local copy remains, the campaign change is complete. Review any remaining work before clearing it. [Manage → Account → On this device](device-storage.md) can clear a whole category, including drafts for other decks.

A play, deal or another GM’s edit changes the deck revision. You can still inspect your older draft, but saving or deleting from it is blocked. **Download draft JSON** keeps a reference copy, including unfinished cards. For reusable custom cards, export CSV or TSV. Choose **Discard draft** and reopen **Edit deck** to review the live design and visibility before reapplying changes. If another tab changed the device copy, download the work in this editor before closing and reopening to see that copy.

If the connection drops during creation, reopen **New deck** and choose **Retry save**. The editor checks the original request without shuffling again or restoring a deleted deck. If the save never arrived, check the deck list first. Choose **Edit as new** to reuse the design for a separate deck.

## Run a game

1. The GM creates a 52-card deck with optional jokers or chooses **Custom deck**. Give each custom card a name, symbol, effect and copy count, or select **Use six omens** to start with six prompts.
2. Choose **Whole table** or **GMs only**. Turn off player draws to run a dealer-led game. **Deal** gives each checked seat 1–20 cards, one per round. If the draw pile is short, the entire deal is refused.
3. Select a card in **Your hand** to play face up or down, pass privately to another player or discard privately. With a mouse, drag a card to either play area. The player who placed a card can take it back. The GM can use **Reveal all** for simultaneous bids.
4. **Shuffle** mixes the remaining draw pile. **Recall** returns the selected pile, all hands or everything in play and shuffles again. Recall everything before changing faces or visibility.

Only you receive your hand. A trade lets you show a single card to another player. Everyone who can view the deck sees seat counts, public faces and the backs of hidden cards. Even a GM sees no other hand. A public play or reveal leaves a chat message. A face-down play announces the move without a name for the card. A GM-only deck sends no chat messages. Deleting a deck leaves prior messages in place.

## Trade one card privately

1. Choose a card in **Your hand**. Under **Give to**, pick another player with cards in the same deck. **Pass privately** gives them your card immediately. For a swap, choose **Offer trade**, check the card and player, then **Send offer**. They can now see that card.
2. The recipient opens **Private trades**. They can **Decline trade** or select one **Return card** and choose **Offer return card**. Only the person who made the first offer receives this preview. Neither card has moved yet.
3. The first player reviews both faces and chooses **Accept trade** to swap them together. If the deck changes, review the current offer again. Either player can cancel until the exchange. Cancel and start over to change a card.

Each player can start one trade per deck. You can answer other offers with cards you haven't already offered. Playing, passing, discarding or recalling an offered card closes that trade. Starting a blind round closes all offers. Offers can wait for an offline player and survive a server restart with persistent storage. Losing access to the deck or changing campaign seats invalidates the offer. Portable copies start with empty hands and no offers.

Trades stay out of chat. Other viewers can see that the deck updated. The audit identifies the acting account, and the host can access saved game data. A partner may remember a face after cancellation.

## Tell a story together

Try a **Blind round** during session zero, a break or downtime. On a new **Custom deck**, choose **Use story deck · 24** for a set of original rumors and discoveries. Any deck works.

1. Deal a few cards to each interested player. The GM can join too. Select **Blind round**, write a prompt or try **Another prompt**. **Start blind round** saves the prompt and round to the campaign database and clears the submitted draft.
2. Each player can submit one card, change it, withdraw it or sit out. Cards stay in their hands until the reveal. Other players see the answer count. Closing the window leaves the round open.
3. Select **Reveal answers** when the group is ready. The server shuffles the submitted cards and displays them without names. The GM can continue even when a player disconnects. A disconnected member’s submitted answer still counts. An account that lost access is skipped.
4. Read the answers aloud and weave them into a story. Choose and confirm a favorite to name that player and award a point, or **Finish without a point**. Ending the round moves the revealed cards to the discard pile.

Before deleting a deck, use **Review private drafts on this device** to copy any unsent prompts. **Also clear these drafts from this device** is optional. It removes the reviewed copies only after the host confirms deletion. **Keep deck** leaves them in place. After deletion, a retained prompt cannot be reopened from the deck. **Manage → Account → On this device** lets you clear the seat’s unsent drafts together.

The GM’s unfinished prompt autosaves in this browser for the same campaign seat, deck and audience. Close setup or reload, then reopen **Blind round** to continue. Use **Discard prompt** to remove it. The device draft contains only the prompt. The campaign database keeps submitted cards and scores.

Before the reveal, the GM can **Cancel round** and keep all hands intact. Normal deck moves pause during a round. **Clear scores** removes every point on this deck. Before changing card faces or the audience, clear scores and recall every card.

The feature hides names on answers, but small groups, timing, hand counts or familiar cards may give away a choice. A public round posts the prompt, reveal count and favorite card name to chat. It also announces a pre-reveal cancellation. Private picks and withdrawals stay out of chat. The host can access stored game data. The audit records who used a round control without storing their answer. A restart with persistent storage preserves the round and points. Portable copies leave both behind.

## Reuse custom cards

Open **Import cards or paste a list**. Use one name per line, optionally followed by `| card text`, or choose a UTF-8 CSV or tab-separated file up to 256 KiB. Structured files require a `name` column and accept `text`, `symbol` and `copies` in any order. Quote cells with commas or line breaks. Double a quote to include it inside a quoted cell.

```csv
name,text,symbol,copies
The Key,"Open a door, then name who waits beyond.",key,2
Last Ember,Trade a possession for one more chance.,flame,1
```

Available symbols are `star`, `moon`, `sun`, `leaf`, `flame`, `eye`, `key`, `crown`, `sword` and `gem`. Names allow 80 characters, text allows 240 and the deck holds up to 200 cards including copies. Each existing design reserves at least one card, even if **Copies** is blank. Review the count before choosing **Add to draft** or **Replace draft cards**. Save to apply the draft.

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

For an uncertain creation, repeat the collection `POST` with the original key, body and `X-OTTE-Replay-Only: 1`. This checks the live deck for the same authorized creator. A match returns the current view with `Idempotency-Replayed: true`. Missing and mismatched creations return 409 without dealing, shuffling or writing a new deck.

An active member with `campaign.read` and `chat.read` can watch public decks. Playing requires `dice.roll` and `chat.write`. Managers with `campaign.update` can create, edit, delete, deal, recall, shuffle and reveal all. The server uses Fisher–Yates with cryptographic random integers. Audits summarize counts, revisions and the shuffle method without exposing the draw order.

`snapshot.cardDecks` and `cardDeck.updated` use the same seat-specific view. Match `viewerUserId` and `campaignId`, ignore older revisions and replace the entire deck view. A `cardDeck.deleted` event removes a deck, including when a manager makes it private. Refresh after reconnecting or missing events.

### Trade actions

Send one action with the full deck revision. A participant's `trades` list includes `id`, `partnerUserId`, `role`, their own committed `yourCardId` and the partner's offered `theirFace` where available. The partner's card ID stays private. Other viewers receive no trade entry. An old retry receipt excludes a closed offer and never adds a later return card.

| Action | Who | Input and effect |
| --- | --- | --- |
| `trade.offer` | Player with cards | `cardId` in your hand and another eligible `userId` with a card. Shares the chosen face with them. |
| `trade.counter` | Recipient | `tradeId` and your `cardId`. Shares that face and fixes the pair. |
| `trade.accept` | Original sender | `tradeId`. Exchanges both cards in their current hand positions and gives them fresh IDs. |
| `trade.cancel` | Either participant | `tradeId`. Closes the offer with both hands unchanged. |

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
