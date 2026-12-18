# Copy selected material between campaigns

Open the **destination** campaign, then **Manage → Campaign → Copy from another campaign**. Both campaigns must be active in the same workspace. You need an owner or GM seat in each, along with the relevant reading and creation permissions. A delegated scene or a standalone permission grant cannot open the source library.

1. Choose the source and search by name or type. Check each item you want to copy.
2. Open **Selection** on a phone. Choose links individually or use **Add linked items** to include nested links, maps and shared artwork in one step. Review the proposed additions first. **Undo linked items** restores your initial selection until the next edit. Each record counts once, including when two journals link to one another. Folders bring only the folder itself. Select children individually.
3. Edit copy names and enter the creator and usage terms or identify your own work. Use only materials you have permission to share with this campaign. Review automatic credits and supply any missing notices.
4. Choose **Review copies**. Check resolved names, text, selected links, omitted content and the credits journal. **Preview image** opens a selected original through your protected source access.
5. Confirm your rights and the destination, then choose **Copy selected items**. The original campaign and active scene stay unchanged. Matching names receive a suffix. Existing records are never overwritten.

## What arrives

| Selection | Result |
| --- | --- |
| Scene | An inactive template with its grid, walls, lights and weather. A fresh fog mask covers the whole map. Background art and GM-only map pins require their selected targets. |
| Journal | The current text as a private draft. Folder placement and direct links to scenes, journals, encounters or handouts are retained when both ends are selected. |
| Encounter | A saved name and compatible threat roster. Its new summary uses this table’s party. Maps suggested by linked tokens are separate, optional copies. |
| Handout | Current text and only the selected attached images. An image-only handout needs at least one selected image. |
| Table | A GM-only definition with the same results and weights. Select a linked journal to reconnect its rows to the new private copy. Review shows the new journal name or **Link omitted** for unchecked, unavailable, actor and item links. |
| Deck | A GM-only definition with a fresh shuffle, empty hands, empty table and disabled player draws. |
| Image | A fresh PNG or lossless WebP in the destination Prep library, accessible to map editors. The same selected image can serve several records. |

The tool omits actor sheets, tokens, chat, user assignments, previous audiences, read receipts, combat, annotations, exploration, floor passages, overlays and record histories. It never follows an unchecked reference or imports a whole collection. Review free text for private details and external references before approval.

Each batch adds a **GM-only credits journal** with the credit you entered and the names of the new records. It preserves available license names, usage, attribution and public license URLs from applied content imports, plus creator and software credits from Universal VTT scene imports. The journal links to the copied scenes, encounters, handouts and notes. It omits uploader identities, source campaign details and import batch notes. Images are re-encoded without embedded metadata. Include any required image credits in the credit field. A later copy is a new publication decision. Check the prior credits journal and carry its terms forward.

## Reuse an encounter

Only a nonempty, saved threat roster for the destination’s default system can be copied. Every entry must still exist in that system’s encounter catalog. The library counts incompatible plans without revealing their titles. Encounter copying requires combat management in both campaigns and access to the destination’s character sheets. Source party assignments, freeform summaries and world links stay behind. The review recalculates difficulty for up to 100 compatible destination characters. With no eligible party or more than 100 characters, the copy starts unrated.

Choose **Open encounter** on the receipt or use **Combat → Plan encounter** later. Check the selected scene before placing anything. The receipt leaves the current scene selected even when you copied a map. To stage on a copied map, select it in Prep and reopen the plan. Choose the party, adjust the threats and save any changes.

### Continue an unfinished encounter

With combat management permission, **Plan encounter** keeps one new composition per seat, campaign and rules system on this device. It contains a plain name, selected party IDs and threat counts. Opening an existing saved plan leaves this draft alone. Use **Open device draft** to return. Changes to a saved encounter stay in memory until you choose **Update encounter**. A newer version requires review and cancels any previous delete confirmation.

After a reload, check the restored selections and choose **Resume draft** before calculating difficulty. If a character or threat is unavailable, **Use available choices** removes only the missing references. No substitute is selected. **Discard draft** removes the unsaved composition after confirmation. You can also clear it with this seat’s unsent drafts under device storage. Link text, staging details and live previews stay out of device storage.

**Save encounter** creates one shared plan. An interrupted save keeps its campaign revision with the local composition. **Retry encounter save** sends the original request and refreshes the current library. If the table has since changed, the older receipt cannot restore a deleted plan or replace newer edits. Check saved encounters before choosing **Edit as new**. That starts a separate attempt and may create a duplicate. If storage is unavailable, keep the editor open to retain unsaved work.

### Place the encounter

For D&D SRD encounters, the diagram distinguishes linked monsters, other occupied space and proposed positions. Choose a region using the nine map controls, then **Group**, **Row** or **Column**. The formation uses the map grid, searches nearby cells and avoids blocking walls and other tokens. It checks rectangular token footprints even on projected maps. If space is tight, change regions, clear space or reduce the saved group. Check **Place new monsters on GM layer** for a hidden ambush. The default player layer can reveal new monsters.

**Place monsters on scene** creates only the missing monsters in one batch. Hostile tokens already linked to this encounter on the selected scene fill matching slots. Surplus tokens stay on the board outside the reviewed roster. **Place & review combat** reuses placed monsters and opens initiative review once all selected party members are on the map. It does not start combat. If an earlier placement response was interrupted, retry from that encounter on the same map to recover the result.

## API and recovery

All routes below use `/api/v1/campaigns/{destinationId}` as the prefix. The TypeScript client exposes the same operations.

| Operation | SDK | Result |
| --- | --- | --- |
| `GET /library-copy` | `libraryCatalog(destinationId)` | Eligible source campaign names, IDs and revisions |
| `GET /library-copy?sourceCampaignId=…` | `libraryCatalog(destinationId, sourceId)` | Authorized item summaries and direct dependencies |
| `POST /library-copy/preview` | `previewLibraryCopy(destinationId, draft)` | A private review and fingerprint, with no saved preview or replay entry |
| `POST /library-copy` | `copyLibraryItems(destinationId, request, key)` | A `201` receipt with new IDs, revision, credits journal ID and storage usage |

A `LibraryCopyDraft` contains `sourceCampaignId`, `expectedSourceUpdatedAt`, destination `expectedUpdatedAt`, a credit of up to 300 characters and 1–40 distinct selections. Each selection specifies `kind`, `id`, `expectedUpdatedAt` and an optional new `name`. Use the same draft plus the returned `fingerprint` and `confirmRights: true` for the final request. Send a fresh `Idempotency-Key` for each confirmed batch.

Use `kind: "encounter"` for a saved roster. The preview’s `encounter` field lists threat names, counts, destination party size and optional difficulty. The review fingerprint covers the eligible party’s revisions. An `encounter map` dependency suggests an optional scene and does not bind the plan to that scene.

To place a reviewed formation, call `placeEncounterMonsters(sceneId, input, key)` or `POST /api/v1/scenes/{sceneId}/encounter-monster-placements`. Send `encounterId`, `systemId`, the scene’s `expectedUpdatedAt`, the saved plan’s `expectedEncounterUpdatedAt` and 1–100 `placements`. Each uses a bundled `threatId`, top-left scene coordinates `x` and `y`, one cell for both `width` and `height`, hostile disposition, and the player or GM layer. The server requires actor and token creation, combat management and read access including hidden tokens and private sheets. It verifies both revisions, the exact missing roster and clear space before creating anything. Review a conflict against current state. For a lost response retry the exact body and key. Legacy freeform batches without the encounter revision still require every footprint to fit the scene.

Only clean, managed, static PNG, JPEG or WebP images are eligible. Each must meet the server upload limit and the 40-megapixel decode limit. A batch accepts 48 MiB of original images and up to 2 MiB of review details. Images are checked against stored checksums, re-encoded and scanned. New files and renditions count toward the destination quota. A failed copy removes staged files and restores the previous records.

After a conflict, **Reload library** refreshes the source and retains available choices and custom names. Check the new preview and confirm again. After a lost response, **Retry copy** repeats the same payload and key to recover the result without another batch. The audit entry contains counts and storage usage. Other seats receive an ordinary campaign refresh filtered by their existing permissions.
