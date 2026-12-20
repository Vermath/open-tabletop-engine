# Import local Foundry VTT documents

Use **Prep → Assets → Content import → Import Foundry documents** to review exports you created or have permission to use in a private home game. A document can be an individual JSON object, an array, a world or Adventure object containing collections, or one complete JSON object per line. A package manifest alone has no playable documents. Database directories, binaries, ZIP files, installed modules and compendium downloads are outside this format.

## Review, apply and undo

1. Upload any images you want to reuse through **Assets**. Choose local `.json`, `.jsonl`, `.ndjson` or legacy UTF-8 text `.db` files in the importer. Select related scenes and actors together so token links resolve. Repeated IDs and deletion markers in a text `.db` use the last live revision.
2. In **Documents**, select a record to inspect its conversion. Rename duplicates, edit individual names or skip conflicts. Check each actor’s embedded items and choose a table category. Turn off **Match item names to installed D&D SRD rules** to keep items custom. Only an unambiguous compatible local match supplies rules. Review the matches in the saved preview.
3. In **Artwork**, check the image matches. The **Documents** map shows the managed background with converted geometry. Compare it using **Artwork only**, zoom and pan. Scene layer and padding choices affect every scene in this review. Uncheck **Subtract padding** for image-relative exports.
4. **Notes** lists skipped documents, unsupported fields, normalization and missing images. **Download report** saves those details locally. Replace the files to correct malformed data. Closing the dialog discards the local review.
5. **Preview selected** sends the converted selection and batch name to the campaign. Originals, omitted fields and the review report stay on the device. Inspect the private validation report and adjust the selection before **Apply Selected**. Excluding an actor leaves its tokens unlinked. If a name or image changed during review, exclude that document or start a new review.
6. Before play, inspect fog, lighting, actor resources and ownership in Prep. Imported scenes stay inactive until you activate them. **Rollback** removes the unchanged records together, leaving existing assets in place. Later edits or outside references block rollback so work is preserved. **Delete** removes a preview after rollback or before application.

## Mapping and review boundaries

| Source document | Imported representation | Review before applying |
| --- | --- | --- |
| Scene with modern `grid` object or legacy numeric `grid` | A new inactive scene with square, hex or gridless placement. Width, height, grid size and offsets use pixels. | Check the scene padding against the image and choose between padded and image-relative coordinates. |
| Walls with endpoint array `c` | Sight and movement blockers. Ordinary doors preserve closed, open and locked state. Transparent movement blockers become windows. | Secret doors arrive closed and concealed, keeping their locks. A GM can reveal each one during play. Direction, thresholds, terrain and sound behavior may need manual adjustments. |
| Ambient lights with `config` or legacy fields | Point lights or darkness. Distances use the pixels per grid cell divided by the source distance per cell. | Inspect the converted range. Cones, animation, color blending and elevation can differ. |
| Backgrounds, portraits, token textures and tiles | References to images already available in the destination campaign. Image tiles use the foreground layer. | Review matches by filename. Choose an alternate image or omit it. Unmatched tiles are skipped. No remote media is fetched. |
| Tokens | Scene pieces with position, footprint, facing, disposition, hidden state and basic vision. | Actor links require a unique matching source actor in this batch. Ownership and per-token actor overrides are omitted. |
| Actor, modern `system` or legacy `data` | Character or NPC, core abilities, hit points and supported D&D fields. Embedded items are created with their actor. | Review class, armor, proficiencies, slots and unsupported system-specific fields before play. |
| World or embedded item | An inventory record with quantity, equipped state and descriptive fields. Compatible names can match the installed D&D SRD. | Custom records retain their source and do not run imported activities, effects or macros. |
| JournalEntry with pages or legacy content | A private draft journal. Text pages become plain text with headings. | Media pages, rich layout and executable markup are omitted. |
| RollTable | A GM-only weighted table. Explicit positive weights or inclusive range widths determine relative odds. | Foreign document links become text where a readable name is present. Draw history and external formulas are omitted. |
| Unsupported fields and collections | Listed in the local review. | Recreate needed behavior manually. No scripts, module data, user accounts, permissions or ownership are imported. |

## Limits and permissions

- One review accepts 30 files, 8 MiB combined and up to 1,000 source documents. A saved preview allows 250 documents, 900 KiB of converted data and 1,000 combined embedded items and tokens. Split larger exports into related groups.
- A scene supports 32,768 pixels on either side, 512 walls, 256 lights, 100 foreground tiles and 200 tokens, subject to the shared vision budget. Omit an oversized layer and review the remaining geometry. An actor accepts 200 embedded items, a journal 60,000 characters and a roll table 100 weighted results.
- `foundry-world-json-v1` uses the [content import API](rest.md) with private home game usage. Preview and apply require `campaign.update` plus the appropriate `scene.create`, `token.create`, `actor.create`, `actor.update` for items, and `journal.create` grants. Actors and items require D&D SRD or Generic Fantasy. Rollback checks the corresponding delete permissions and `actor.update` for items. The server revalidates the selected documents, images, names and grants before applying.
- The importer has no connection to Foundry installations or accounts. It never follows media URLs from the source. Only authorized, active campaign image assets with successful security scans may be linked. The campaign controls visibility and access.
