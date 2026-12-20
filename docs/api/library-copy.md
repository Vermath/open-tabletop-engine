# Copy selected material between campaigns

Open the **destination** campaign, then **Manage → Campaign → Copy from another campaign**. Both campaigns must be active in the same workspace. You need an owner or GM seat in each, along with the relevant reading and creation permissions. A delegated scene or a standalone permission grant cannot open the source library.

1. Choose the source and search by name or type. Check each item you want to copy.
2. Open **Selection** on a phone. Add any linked targets you need, including map art, attachments or notes. Each checkbox is a separate decision. Adding a folder keeps the folder itself. Choose any desired children individually.
3. Edit copy names and enter the creator and usage terms or identify your own work. Use only materials you have permission to share with this campaign. Review automatic credits and supply any missing notices.
4. Choose **Review copies**. Check resolved names, text, selected links, omitted content and the credits journal. **Preview image** opens a selected original through your protected source access.
5. Confirm your rights and the destination, then choose **Copy selected items**. The original campaign and active scene stay unchanged. Matching names receive a suffix. Existing records are never overwritten.

## What arrives

| Selection | Result |
| --- | --- |
| Scene | An inactive template with its grid, walls, lights and weather. A fresh fog mask covers the whole map. Background art and GM-only map pins require their selected targets. |
| Journal | The current text as a private draft. Folder placement and direct links to scenes, journals or handouts are retained when both ends are selected. |
| Handout | Current text and only the selected attached images. An image-only handout needs at least one selected image. |
| Table or deck | A GM-only definition. Decks receive a fresh shuffle, empty hands, empty table and disabled player draws. |
| Image | A fresh PNG or lossless WebP in the destination Prep library, accessible to map editors. The same selected image can serve several records. |

The tool omits actor sheets, tokens, chat, user assignments, previous audiences, read receipts, combat, annotations, exploration, floor passages, overlays and record histories. It never follows an unchecked reference or imports a whole collection. Review free text for private details and external references before approval.

Each batch adds a **GM-only credits journal** with the credit you entered and the names of the new records. It preserves available license names, usage, attribution and public license URLs from applied content imports, plus creator and software credits from Universal VTT scene imports. The journal links to the copied scenes, handouts and notes. It omits uploader identities, source campaign details and import batch notes. Images are re-encoded without embedded metadata. Include any required image credits in the credit field. A later copy is a new publication decision. Check the prior credits journal and carry its terms forward.

## API and recovery

All routes below use `/api/v1/campaigns/{destinationId}` as the prefix. The TypeScript client exposes the same operations.

| Operation | SDK | Result |
| --- | --- | --- |
| `GET /library-copy` | `libraryCatalog(destinationId)` | Eligible source campaign names, IDs and revisions |
| `GET /library-copy?sourceCampaignId=…` | `libraryCatalog(destinationId, sourceId)` | Authorized item summaries and direct dependencies |
| `POST /library-copy/preview` | `previewLibraryCopy(destinationId, draft)` | A private review and fingerprint, with no saved preview or replay entry |
| `POST /library-copy` | `copyLibraryItems(destinationId, request, key)` | A `201` receipt with new IDs, revision, credits journal ID and storage usage |

A `LibraryCopyDraft` contains `sourceCampaignId`, `expectedSourceUpdatedAt`, destination `expectedUpdatedAt`, a credit of up to 300 characters and 1–40 distinct selections. Each selection specifies `kind`, `id`, `expectedUpdatedAt` and an optional new `name`. Use the same draft plus the returned `fingerprint` and `confirmRights: true` for the final request. Send a fresh `Idempotency-Key` for each confirmed batch.

Only clean, managed, static PNG, JPEG or WebP images are eligible. Each must meet the server upload limit and the 40-megapixel decode limit. A batch accepts 48 MiB of original images and up to 2 MiB of review details. Images are checked against stored checksums, re-encoded and scanned. New files and renditions count toward the destination quota. A failed copy removes staged files and restores the previous records.

After a conflict, **Reload library** refreshes the source and retains available choices and custom names. Check the new preview and confirm again. After a lost response, **Retry copy** repeats the same payload and key to recover the result without another batch. The audit entry contains counts and storage usage. Other seats receive an ordinary campaign refresh filtered by their existing permissions.
