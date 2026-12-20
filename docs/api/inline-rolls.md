# Roll inside a message

Type **I keep watch for [[1d4+2]] hours.** in Chat. Check the expression and audience next to the composer, then choose **Roll and send** or press **Ctrl+Enter**. A total of 5 appears as **I keep watch for 5 hours.** The dice line beneath the sentence opens the individual dice and replay controls.

**Enter** and the ordinary send arrow keep the brackets as written. Reading, pasting, quoting, importing and editing text never roll dice. For several rolls, send separate messages. Use the [macro review](dice-macros.md) for sheet values and prompts.

| Try typing | Who can read the sentence and its roll |
| --- | --- |
| `/me takes [[2d6]] steps` | Everyone with chat access |
| `/w "Demo GM" I leave [[1d4]] marks` | The sender, the named player and moderators |
| `/gm I check the latch with [[2d20kh1+3]]` | The sender and GM channel readers |
| `I heard [[d6]] knocks` in a private reply | The same readers as a [private text reply](chat-replies.md) |

Use one expression with at least one die. The ordinary dice notation supports modifiers, keep, drop, rerolls and exploding dice. Commands, sheet references and nested brackets are invalid inside the expression. An ambiguous name or an invalid reply audience prevents delivery. A private reply keeps its recipients, even while offline.

On a live campaign, **Replay recorded roll** checks the stored roll against its recorded seed and formula. The host makes no pre-roll commitment. The local demo rolls in your tab and has no server replay. A submitted result cannot be edited.

A moderator can delete the message. The host keeps the separate roll record. Deletion cannot retract results people already saw or exported.

- After a whisper is deleted, only the sender and chat moderators with chat access can still verify its roll.
- After a GM note is deleted, verifying its roll requires GM channel access, even if you wrote the note.

## For API clients

Call `POST /api/v1/chat/messages` with an `Idempotency-Key` and a payload such as the following.

```json
{
  "campaignId": "camp_demo",
  "expectedUserId": "usr_demo_player",
  "body": "I keep watch for [[1d4+2]] hours.",
  "inlineRoll": true,
  "visibility": "whisper",
  "recipientUserIds": ["usr_demo_gm"]
}
```

- The sender needs `chat.write` and `dice.roll`. Replies also require access to the parent. Send a plain message, emote, out-of-character line, GM note or whisper. Set visibility explicitly. The inline request cannot include an existing `rollId`.
- Omitting `inlineRoll` or setting it to `false` sends literal text. The server validates the audience, parses one expression and saves the roll and message together. The response is a chat message with its resolved `body`, `rollId` and `inlineRollAt`, the zero-based UTF-16 offset of the total in the resolved text. An offset of zero is valid.
- The campaign snapshot and socket events link the records by ID. Only emphasize a total after checking the matching roll ID, author, campaign, visibility and text. With chat access, a reader can verify a visible result at `GET /api/v1/campaigns/:campaignId/rolls/:rollId/verify`. This grant for the author of an inline GM note leaves ordinary `/gmroll` access unchanged.
- When `chat.message.deleted` includes `payload.rollId`, hide the linked roll and refresh the campaign snapshot. Show the roll again only if the host returns it for this reader. Verification returns 404 when the reader loses access.
- Retry the original body with the original key. The web outbox preserves the explicit roll flag, recipient IDs, reply target and sender identity across a reconnect. An offline send rolls once on the server when accepted.
