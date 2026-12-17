# Table tools

Open **Table tools** in the Live Table header. The button shows unanswered questions, countdowns or the latest progress clock. A pause request takes priority. Use the arrow keys, Home or End to move between tabs and Escape to return to the table.

## At the table

- **Ready** lets the GM ask whether to keep playing. Each player can choose Ready or Wait and change that answer until the GM closes the check. Everyone sees the roster and named replies. Dismissing the check clears them.
- **Polls** accepts a question and two to six choices. Named voting shows who picked each option. With **Conceal votes** selected, everyone sees the number of ballots, and only the voter sees their current choice. The GM closes the poll to reveal totals. Saving the results keeps the five most recent questions, options and totals for the table. The GM can clear that history.
- **Timer** runs one shared countdown from one second through 24 hours. A GM can pause, resume, restart or clear it. Refreshing the browser or restarting the server preserves the deadline.
- **Clocks** tracks a goal or danger in 2–12 segments. GMs can add up to 24 clocks, change names and colors, advance or undo progress, and remove clocks. All players see the same progress.
- **Request pause** is available on every tab, including for observers. The signal shows no name and freezes a running countdown. Check in with the group before using **End pause**. The GM can resume the timer separately. The signal leaves the map, chat and other controls available.

## Privacy and storage

The server checks the current campaign membership on each action. A concealed poll sends neither voter identities nor individual choices to other seats, including GMs. Each voter can recover and revise their own choice after reconnecting. A poll-specific account digest keeps the same voter from casting a second ballot after leaving and rejoining. Removing a player leaves their concealed vote in the tally. Closing a concealed poll removes the individual ballots from live state.

Pause events omit sender metadata, even while a named roll call is active. The API stores the time of the signal and retry digests without a requester ID. Timing, presence and small-group totals can still let people infer who acted. Hosting operators can access server data, and infrastructure logs or backups may retain earlier information. Avoid sensitive details in shared questions and labels.

Live activities and saved results survive a restart on a persistent store. Campaign archives and duplicates carry only progress clocks (`tableClocks`). The installation-local `tableTools` collection stays empty in exports. Importing a nonempty live collection is rejected. To move just the clocks, select **Progress clocks** in the archive wizard.

## API and events

`GET /api/v1/campaigns/{campaignId}/table-tools` returns the same seat-specific `TableTools` object as `snapshot.tableTools`. A successful `POST` to that path returns the caller’s current view. The typed client exposes `tableTools(campaignId)` and `updateTableTools(campaignId, command, idempotencyKey)`. See [REST authentication](./rest.md) for session requirements.

Reading requires `campaign.read`. A human member with that permission may request a pause. Only a player with `chat.write` can submit a ready response or vote. Other actions require an owner, GM or assistant GM seat with `combat.manage`.

Use a fresh random `Idempotency-Key` of 8–160 characters for each action. Reuse that key and command to retry a lost response. The campaign retains digests for the latest 128 requests. A replay returns the latest view with `Idempotency-Replayed: true`. Reusing a key for a different action or sending a stale revision gives HTTP 409. Reload the current view before deciding whether to submit a new action.

Every command includes `action`. For all commands except `pause.request`, set `expectedUpdatedAt` to the exact value from the indicated source.

| Action | Additional fields | Revision source |
| --- | --- | --- |
| `pause.request` | None | Omit |
| `pause.resolve` | None | `pauseRequestedAt` |
| `ready.start`, `poll.clearHistory` | None | Tools `updatedAt` |
| `ready.answer` | Check `id`, `answer` of `ready` or `wait` | Own response `updatedAt`, initially `null` |
| `ready.close`, `ready.dismiss` | Check `id` | Check `updatedAt` |
| `poll.start` | `question` up to 160 characters, `choices` up to 80 characters each, boolean `concealed` | Tools `updatedAt` |
| `poll.vote` | Poll `id`, zero-based `choice` | `poll.myVote.updatedAt`, initially `null` |
| `poll.close`, `poll.dismiss` | Poll `id` | Poll `updatedAt` |
| `timer.start` | `label` up to 60 characters, integer `seconds` | Tools `updatedAt` |
| `timer.pause`, `timer.resume`, `timer.restart`, `timer.clear` | Timer `id` | Timer `updatedAt` |
| `clock.add` | `label` up to 60 characters, `segments`, `color` of `gold`, `jade`, `ember` or `sky` | Tools `updatedAt` |
| `clock.edit` | Clock `id`, `label`, `color` | Clock `updatedAt` |
| `clock.set` | Clock `id`, integer `filled` from zero through `segments` | Clock `updatedAt` |
| `clock.remove` | Clock `id` | Clock `updatedAt` |

For example, a GM can start a concealed poll with the typed client.

```ts
const tools = await client.tableTools(campaignId);
await client.updateTableTools(campaignId, {
  action: "poll.start",
  expectedUpdatedAt: tools.updatedAt,
  question: "Which route should we take?",
  choices: ["Windward trail", "The drowned pass", "Smugglers’ tunnel"],
  concealed: true,
}, crypto.randomUUID());
```

The WebSocket event `tableTools.updated` normally carries a complete view for the receiving seat. A pause request or resolution carries only `campaignId`, `updatedAt`, `serverNow`, `pauseRequestedAt` and `timer`. Merge those fields into the current view. Discard older revisions and fetch a fresh snapshot if the event sequence has a gap.

For an active timer, subtract `serverNow` from `timer.endsAt` and count down locally from receipt, clamping at zero. A paused timer has `remainingMs` instead. No per-second messages are needed. Starting, resuming and restarting are unavailable during a table pause.
