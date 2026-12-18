# Party rolls

In **Live Table**, a GM can open **Party rolls**, choose a skill check or save, and select one or more player characters. The roster shows each character’s current player. Use **Select all** for the eligible roster or check up to 100 individual characters. Only built-in sheet checks and saves without action costs are available.

Instructions are optional. They go to the selected players and the GMs. A difficulty class (DC) can stay with the GMs or be shown to the selected players. When a DC is present, the GM chooses how many characters must meet or beat it.

- **At least one** needs one passing roll.
- **At least half** rounds up. A party of five needs three successes.
- **Everyone** needs a success from every selected character.

The GM draft saves on this device while you edit. **Discard draft** clears that copy. **Request roll** sends it to the server. The server rechecks the selected seats, so a character transfer can require refreshing the roster. Closing the editor never sends a request.

## Answering and closing a check

Use **My rolls** to review requests and results. A plain request has a one-click roll button on the live table. **Review** opens the instructions or visible target first. Each answer uses the current sheet and produces one server roll. The player sees their own characters. GMs see the group and the results. Chat moderators retain their normal access to whispered dice. A hidden DC and the group result never appear on a player’s request.

GMs can withdraw an unanswered request or close one with outstanding answers. Confirming stops further rolls. Recorded rolls remain private. An unavailable or unanswered character stays in the original group size and does not count as a failed roll. The group shows **Incomplete** if missing rolls leave the outcome undecided. An authorized Heroic Inspiration replacement updates the recorded roll and the group result.

Requests, answers and closures stay in the campaign database across reloads and server restarts. The snapshot prioritizes unanswered requests and normally returns at most 200 recent checks. Portable campaign archives omit party requests.

## API

Use `GET /api/v1/campaigns/{campaignId}/party-roll-requests/choices` to review the available checks and the current owner of each eligible character. Only an owner, GM or assistant GM with `combat.manage` can list choices, request rolls or close requests.

Send a fresh `Idempotency-Key` with each new command to `POST /api/v1/campaigns/{campaignId}/party-roll-requests`. Retrying the same command with the same key returns the original ID. The client supports `requestPartyRoll` and `closePartyRoll`.

```json
{
  "rollId": "skill-perception",
  "actorIds": ["act_valen"],
  "instruction": "Listen at the door.",
  "challenge": { "dc": 14, "rule": "half", "audience": "gm_only" }
}
```

Include `expectedRecipients` from the choices to protect the reviewed audience. Supply one `{ actorId, recipientVersion }` pair for each character. The browser includes these guards. Instructions have a 180-character limit. DCs are whole numbers from 1 to 100. When supplying a challenge, choose a rule of `any`, `half` or `all` and an audience of `gm_only` or `recipients`.

To close, send `{ action: "close", requestId, expectedUpdatedAt }` to the same endpoint using the current revision. A 409 response requires reviewing the current request or roster before retrying.

Only the current selected player with `actor.read` and `dice.roll` can answer at `POST /api/v1/campaigns/{campaignId}/party-roll-requests/{requestId}/actors/{actorId}/roll`. Retrying an answered check returns the recorded roll ID, even after closure. The server rejects new rolls for closed requests. The `partyRoll.updated` event and campaign snapshot apply the same seat-specific projection.
