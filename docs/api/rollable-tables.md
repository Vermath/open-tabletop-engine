# Rollable tables

Open **Chat → Rollable tables**. Campaign managers can choose **New table**, enter results, paste a list or start with a preset. New tables default to **GM only**. A public table exposes every result and its odds to players who can roll dice.

Opening the table controls temporarily hides the dice tray so you can see new results. Close the controls to restore your previous layout or choose **Show dice** to switch back.

Reopen **New table** on the same device and seat to recover unfinished results and weights. The [device draft](chat-replies.md#recover-a-draft) includes imports after you apply them. Source files and unconfirmed previews stay out of the draft. **Discard draft** clears it. **Save table** stores the table in the campaign database and clears the draft after success.

**Edit table** stores unfinished changes separately for each existing table on this device. Closing the editor keeps the draft. **Discard draft** removes it. Only **Save table** shares the edits. If another GM has saved a newer version, review your writing and export any results you want to keep before choosing **Load latest table**. This replaces the older draft with the current table. If a draft changed in a second tab, copy your text before reopening the editor. Save or discard a local edit before deleting that table. If the browser blocks removal, the editor keeps your draft in view for another try.

If a save is unconfirmed, reopen **New table** and choose **Retry save**. This checks the original request and preserves later edits, even after a reload. It cannot recreate a deleted table. Check the list before using **Edit as new** to start a separate save. Keep the editor open if the browser reports that it could not save the draft.

This seat remembers your selected table and draw mode on this device, including a unique count or the other tables in a mix. The picker stores IDs and visibility so it can check each choice against the live collection. Missing tables and changed visibility require a fresh selection. Always choose the audience with **Draw to chat** or **Draw GM only**. Opening a saved selection never draws.

## Link a clue to a result

Choose **Link record** beside a result, search for a journal, character or item, then select it. A new-table draft on this device stores the record type and ID. The picker reads the current title from the campaign. Use **Remove link** to detach the record. CSV and TSV leave the links out.

For example, write “A sealed envelope” as the public result. Link a GM-only journal to keep the letter's contents private until the party breaks the seal. Draw to chat and open **Draw details**. The GM can open the journal in place. When the GM shares the journal, players can open it on that same result.

**Everyone who can read the draw sees its result text and rolls.** Put secrets in the restricted record. Its shortcut appears only for seats that can read both the table and the record. Removing access or changing the table revision hides that shortcut. This cannot retract information someone already read.

## Make an encounter in a minute

1. Choose **Presets → On the night watch**. Review the six outcomes, choose **Add to draft** and save the table.
2. Make another table from **Low tide finds**. Both tables use twenty weighted chances. A result with a weight of 6 has a 30% chance on the first draw.
3. Select the encounter table, choose **Mix**, select the loot table and draw privately. The encounter and the find appear together in one chat message. Add **Whispers on the quay** for a third roll.

Each of the three settings offers a loot, encounter and rumor table. Edit any wording or weight in the draft. **Odds** shows exact roll ranges alongside the percentage for each outcome. Select a row to highlight it. Use the arrow keys to move between outcomes.

## Bring your own results

**Paste or import** reads UTF-8 plain text, CSV and TSV locally, up to 256 KiB. Review the preview, then choose **Add to draft** or **Replace results**. **Undo import** restores the previous draft until your next edit. Only **Save table** writes the definition to the campaign. A table holds 1–100 results, each with 1–500 characters and an integer weight of 1–10,000.

A plain list takes one result per line. A vertical bar can separate the result from a weight. Weights default to 1.

```text
A sealed letter
A folded map | 3
2 | A brass key
```

For spreadsheet data, prefer a header naming the `result` and optional `weight` columns in either order. `text` and `entry` are aliases for `result`. Headerless two-column lists can put a numeric weight first or last. Choose the format explicitly if a comma or number in the first result makes automatic detection ambiguous. Quoted fields support commas, line breaks and doubled quotes.

```csv
result,weight
"Salt, silver",3
Copper,2
"An engraved ""K""",1
```

Die ranges become weights. The faces must start at 1, run in order without gaps or overlaps and cover the entire die when a size is given. Use `d100` or `d%` for percentile tables where `00` means 100.

```text
d6
1–2 | Chalk
3–5 | Wax
6 | A lantern
```

**Export CSV** and **Export TSV** download only the result text and weights of the current draft. The same spreadsheet helpers protect [card exports](./card-decks.md). Data cells are quoted, and formula-like values receive a leading apostrophe that the importer removes. Original leading apostrophes are escaped for round trips. Text stays literal in chat.

## Draw modes

| Mode | What the server draws |
| --- | --- |
| One | One weighted result. Existing hotbar shortcuts still draw once. |
| Unique | Two to six different results from one table. Matching text shares all its weight on the first draw. After a hit the server removes every matching row from the temporary pool and recalculates the odds. |
| Mix | A result from each of two or three different tables in the same campaign, in selection order. |

**Draw details** lists each weighted roll and the row it hit. A pool with 20 tickets shows a d20. A pool with just one ticket shows **Guaranteed**. The server uses `crypto.randomInt` to choose a uniform ticket and evaluates it as one die with the current pool size. Matching ignores surrounding whitespace and normalizes Unicode to NFC. Matching is case-sensitive. A fresh draw starts with the full table. Previously posted messages keep their audience and text when the source table changes or is removed.

**Draw GM only** uses the campaign's existing GM chat audience. With chat access, the author and seats with `chat.moderate`, `journal.readSecret` or `ai.readGmMemory` can read those results. The table definition itself still requires `campaign.update` when private.

The live chat history determines which results are visible. If a delayed reply confirms a draw that the GM has already removed, the result stays out of chat. If the table confirms a draw but cannot refresh, save any unfinished work, reload the page and check chat before drawing again.

## REST and SDK

Paths below are relative to `/api/v1/campaigns/{campaignId}/rollable-tables`. Send an `Idempotency-Key` with each write. Reuse the same key only for the same request after an uncertain response.

For an uncertain creation, repeat the collection `POST` with the original key, body and `X-OTTE-Replay-Only: 1`. The same authorized creator receives the current definition and `Idempotency-Replayed: true` if the table still exists. A missing or mismatched creation returns 409 without writing another table.

| Request | Contract |
| --- | --- |
| `GET` | Return visible definitions. Requires `campaign.read` and either `dice.roll` or `campaign.update`. |
| `POST` | Create a table with `name`, `category` (`loot`, `encounter` or `rumor`), `visibility` (`gm_only` or `public`) and `entries` containing `text` and `weight`. Requires `campaign.update`. |
| `PATCH /{tableId}` | Send the changed fields and the table's `expectedUpdatedAt` in the body. Requires `campaign.update`. |
| `DELETE /{tableId}` | Send `expectedUpdatedAt` in the query. Requires `campaign.update`. |
| `POST /{tableId}/draw` | Requires `campaign.read`, `dice.roll` and `chat.write`. Private definitions and private draws also require `campaign.update`. |

The client accepts the original audience string or a typed `RollableTableDraw`. The examples assume `encounters` and `finds` are definitions returned by `client.rollableTables(campaignId)`. For retries, keep each generated key with its original request.

```ts
const singleKey = crypto.randomUUID();
await client.drawRollableTable(campaignId, encounters.id, "gm_only", singleKey);

const uniqueKey = crypto.randomUUID();
await client.drawRollableTable(campaignId, encounters.id, {
  visibility: "gm_only", expectedUpdatedAt: encounters.updatedAt, count: 3,
}, uniqueKey);

const mixKey = crypto.randomUUID();
await client.drawRollableTable(campaignId, encounters.id, {
  visibility: "gm_only", expectedUpdatedAt: encounters.updatedAt,
  linked: [{ tableId: finds.id, expectedUpdatedAt: finds.updatedAt }],
}, mixKey);
```

The JSON body for a single draw is `{"visibility":"gm_only"}` or `{"visibility":"public"}`. For a batch send the object shown above. `count` and `linked` are mutually exclusive. A public draw requires every selected table to be public. The server validates access and all supplied revisions before drawing. Success persists a single system `ChatMessage` with the primary `rollableTableId`. The same authorized retry can recover this recorded draw even after the general idempotency ledger rotates, while the tables and message remain available.

A row can have a `link` with a `kind` of `journal`, `actor` or `item` and the record's `id`. The writer must be able to read that record in this campaign. Table reads, revision conflicts and retried responses omit links that have become inaccessible. Leave `entries` out of a metadata-only `PATCH` to preserve every row, including links hidden from the editor. Supplying `entries` replaces the result list.

A new draw records `tableDraws` in pick order. Each entry has `tableId`, `tableUpdatedAt`, zero-based `entryIndex` in the original definition, one-based `ticket` and the current `ticketCount`. The receipt contains no linked record IDs or titles. An older draw may have no receipts. Show the saved message either way. Use only the exact table revision to look up a record and check the current reader's access.

A bad count, duplicate table or invalid audience returns `400`. A disallowed seat returns `403`. An inaccessible or unknown table returns `404`. A stale definition or reused key with different input returns `409`. Reopen or reload changed definitions and review them before submitting a new draw.
