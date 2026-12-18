# What can a group bring from Roll20?

Reviewed December 18, 2026 for [WP‑3.3](../plans/PLAN-parity-roadmap.md). This is a review of public product documentation and terms. No account, live campaign, private API or browser extension was used. The linked pages can change.

**Keep the original files.** A group can use its own writing and local source material, subject to the rights of the people who contributed it. Among the official pages reviewed, I found downloads for individual products when enabled by their creators. I did not find a documented, general-purpose file containing a playable Roll20 campaign and all its assets for import into another engine.

## What the official controls do

| Material | What the documentation says | Practical next step |
| --- | --- | --- |
| A character | [Roll20 Characters](https://help.roll20.net/hc/en-us/articles/360037258594-Roll20-Characters) discusses adding, moving and copying characters between Roll20 Characters and games. Some operations transfer a snapshot. | Keep a copy of the statistics you authored. A transfer between games does not establish an external file format. |
| A map page, journal handout, deck, table or macro | [Transmogrifier](https://help.roll20.net/hc/en-us/articles/360037774433-Transmogrifier) copies supported objects between games owned by the same user. The help page lists Pro and Elite. | For a move outside Roll20, start with your original map, text or source spreadsheet. Check permissions for every separately sourced asset. |
| Artwork and product files | [Art Packs](https://help.roll20.net/hc/en-us/articles/360048923734-Art-Packs) describes **Download Complete Set** when the artist enables it. In a bundle, open the individual item page to find eligible downloads. | Check the actual product license before using or sharing a file. A download button alone does not establish redistribution rights. |
| Personal information | The [privacy policy](https://help.roll20.net/hc/en-us/articles/360037770793-Terms-of-Service-and-Privacy-Policy) describes portability rights in certain circumstances. | Treat an account data request as a privacy process. The page does not specify a playable world archive. |

## Which rights to check

The [terms](https://help.roll20.net/hc/en-us/articles/360037770793-Terms-of-Service-and-Privacy-Policy), under **Intellectual Property Rights**, distinguish campaign contributions from Roll20 materials and third-party assets. Roll20 disclaims ownership of campaigns and uploaded content. A group still needs the contributors' permission for the intended use. Artwork, sound, compendium text and Marketplace products can have different rights holders. The terms also restrict copying Roll20 materials and reverse engineering its software. Check the current terms and product license for the intended use, especially before publication. This review is not a legal determination.

## A move the group can try today

1. Gather original files, separate private player writing and GM-only material, and confirm who should see each part. Keep the original campaign intact.
2. In a new private game, use [Import character](../api/character-files.md) for a supported single-character CSV or attribute JSON you have permission to use. Check fields, defaults and omissions. Supported fields go to your host when you request review. Give the reviewed file privately to the GM if you cannot create characters.
3. Start with one map and a small [rollable table](../api/rollable-tables.md). Check that the player view has the expected lighting, links and handouts before inviting the group. Bring privately written notes into the player's [device notebook](../api/device-storage.md).
4. Check one encounter and a restoration into a separate test campaign before committing to the move.

This build includes no Roll20 login or automated importer. To evaluate a dedicated adapter, first identify a documented export format, obtain a small redistributable fixture and confirm the rights to each field and asset. The roadmap calls for a decision after this research step.
