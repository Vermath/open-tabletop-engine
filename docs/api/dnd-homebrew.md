# Make a D&D character from campaign rules

In **Compendium → Campaign builders**, select a content type. Start from an empty form or choose **Try example**. You can edit the example before you publish it. Enter your source and usage declaration, then choose **Preview → Create reviewed content**. Choose **New** to make the next entry.

Classes, species, backgrounds and spells also appear in the regular [character creator](character-creation.md#use-classes-and-origins-from-your-books), for GMs and for players planning a character. Use the workshop below for an existing hero, or for a class that chooses its subclass at level 1.

## Try the river crew

The seven examples fit together. For a quick start, create **Lockkeeper** and **Ninth Lock**. Add **Otterfolk**, **Boater**, **Steady hands**, **Reed spear** and **River stone** for the full build.

1. Choose **Build or update a character**. Name your level 1 character and choose the player who will own the sheet.
2. Select your entries. For Otterfolk, choose a size. Assign 15 to Wisdom and pick Nature and Perception for the Lockkeeper. Selecting a score swaps it with the previous holder.
3. Choose **Preview character**. Check the owner, starting HP, skills, saves, expected rolls and any rulings left to the group. Select **Create reviewed character → Open character sheet**.
4. The owner can read **Campaign rules** on the sheet, then open **Actions** to roll **Sound the channel**. At Lockkeeper level 3, choose **Ninth Lock** in advancement to unlock **Slipstream**.

For an existing hero, choose **Add to existing character** and confirm with **Apply reviewed grants**. A class becomes a multiclass option if it has prerequisites. This keeps existing class levels and choices intact. A species or background can only fill an empty choice. Importing a class as an ordinary compendium reference does not grant its progression.

## What the rules do

- A class sets its hit die, saves, skill choices, spell progression, features, feat levels and subclass selection level. Attach a matching subclass before reaching that level. Track custom Pact Magic and subclass-specific spell progressions manually. A starter class supplies its core statistics. Its optional starting equipment and gold apply in the regular creator.
- Features, traits and benefits can include a roll, a timing and an optional damage or healing effect. Use dice and a constant such as `2d6+3`. Actions appear when the character learns the feature. The ordinary action preview and combat costs apply. The table still adjudicates descriptive effects and any limits written in prose.
- A species supplies movement, size and languages. A background adds one point to each listed ability, two skill proficiencies and any specified tool and starting gold. In this workshop, add its named feat and gear separately. The regular creator grants them.
- A direct feat grant checks its minimum level and applies its specified ability and skill benefits. Review written prerequisites yourself. A General feat from level 4 with no free-text prerequisites or skill grant can instead become an option for level-up.
- Gear and spells become owned items. Grant a spell to an eligible class with appropriate slots. It stays prepared and uses normal casting resources. Check any attunement requirements after adding equipment.

## Rules that run by themselves

Only a game master can add or change campaign rules. A player can equip an item they own or write notes on it, nothing else. Assistant GMs and players get `403` from every route that adds content.

A builder entry is plain data made of the pieces below. There are no scripts, links or references into a sheet. Anything the pieces can’t express belongs in the description or in **Manual adjudication notes**, where the table reads it.

| Piece | Where | What it does |
| --- | --- | --- |
| `resources` | class, subclass, species, feat | A pool such as Rage or Mana. `maximum` lists the total from each level, `ability` adds a modifier, `recovery` is `short`, `long` or `none`, and `startsEmpty` makes it build from nothing. |
| `ability` | one feature, trait or benefit | An action, bonus action or reaction with its own range, attack or save, damage or healing, and every shared piece below. It appears on the sheet when the character reaches the level. |
| `passive` | one feature, trait or benefit | Always on: a `boost`, `resistance`, `immunity` or `conditionImmunity`. |
| `triggers` | one feature, trait or benefit | Up to four “when this happens, do that” rules. They use the table rule events, tests and effects. `received` means it happened to the owner. A trigger never costs anything and never sets off another trigger. |
| `areaEffect`, `affects` | spell, ability | A `sphere`, `cylinder`, `cone`, `line`, `cube` or `emanation` aimed on the map, for everyone, `allies` or `enemies`. |
| `zone` | spell, ability with an area | Stays on the map for the duration and acts on `entry`, `start` or `end`. It can be difficult terrain, follow its caster, or wait until a later turn. |
| `conditions`, `conditionDuration`, `repeatSave`, `conditionsEnded` | spell, ability | Gives or ends conditions. |
| `boost`, `resistance`, `immunity`, `vulnerability` | spell, ability | Holds for the duration. |
| `secondaryDamageFormula`, `secondaryDamageType`, `temporaryHitPoints`, `targetCount` | spell, ability | A second damage type, temporary Hit Points instead of healing, more targets. |
| `upcastFormula`, `targetsPerSlot` | spell | Growth for each higher slot level. |
| `levelScaling` | spell, ability | Replaces the dice from a character level (cantrips) or class level (abilities). |
| `resourceCost`, `resourceGain` | spell, ability | Spends or builds a pool. |
| `creature` | spell, ability | Calls a `summon` for a while, a `companion` until dismissed, or a `transformation` of its user. Each form carries a full stat block. It can grow with level and use its caller’s attack bonus and save DC. |

Areas go through the same map review as bundled spells, and creatures through the same placement review. An undo of an attack also undoes what the character’s own triggers added to it. The game master sees each trigger in the table rule history and can undo it there.

## Keep content in a book

A book holds a set of campaign entries on the server, so you can use them again without rebuilding them. Open **Compendium** and find **Books** at the top of the campaign builders.

- **Save entries as a book** copies the entries you choose.
- **Turn on** adds the book's entries to the campaign you have open. You can use the same book in as many campaigns as you like.
- **Update** appears when the book has changed. Entries you edited or deleted in this campaign stay the way you left them.
- **Save changes to book** puts your edits from this campaign into the book, so other campaigns can update.
- **Turn off** takes the entries out of the campaign. Characters keep what they already have.
- **Delete** removes the book from the server. Campaigns that use it keep their entries.

Books belong to the GM who saved them. Another GM of the same campaign can see a book that is on there and can turn it off. Players and assistant GMs can't open, add or change books. Campaign archives carry the entries, not the books.

## Add a whole book from a PDF

The server's AI can read a rulebook you own and build its classes, subclasses, species, backgrounds, feats, spells, items, monsters, conditions and other rules. The campaign needs AI turned on, and you need to be a GM there.

1. Open **Compendium**, find **Books** and choose **Choose a PDF**. The PDF stays on your device. Only its text goes to the server and its AI account. A scanned book needs text recognition (OCR) first.
2. Several AI workers first list what is in the book, then build the entries. This runs on the server, so you can keep playing or close the page. You can pause it. After a restart it goes on where it stopped.
3. Every entry is tried in the rules engine and compared with the book's text. An entry that doesn't pass goes back to the AI for repair.
4. Choose **Review**. Each entry says whether it works by itself, is partly by hand, needs a look, or didn't work. Leave out what you don't want, or have an entry built again.
5. **Save** makes a book, turns it on in this campaign and removes the reading. Nothing reaches the campaign before that. Its classes, species, backgrounds and spells are then in the character creator.

The AI only fills in the same fields as the builders below. It never adds code. A rule that fits none of the existing pieces comes in as text for the table, and the entry says which part you run by hand.

A PDF can have up to 1,500 pages. A big book makes hundreds of AI requests, which count toward the account's usage limits. When the account reaches a limit, the reading pauses and you can continue later.

## Copy your books from D&D Beyond

If you own your books on D&D Beyond, the server can copy what your account can use and build from that copy.

1. Open **Compendium**, choose **Add a rulebook** and then **Copy from D&D Beyond**.
2. In the desktop app, choose **Sign in to D&D Beyond** and sign in on the page that opens. The copy then starts by itself. Google often refuses to sign people in inside other apps. If that happens, use the way below.

   In a browser, use a computer. Sign in on dndbeyond.com and open the browser's developer tools. Under **Application**, **Cookies** (in Firefox **Storage**, **Cookies**), copy the value of `CobaltSession` and paste it.
3. The server copies classes, subclasses, species, backgrounds, feats, spells, items and monsters, sorted by book. It asks one thing at a time, so this can take a while. You can close the page.
4. Open a copied book, choose the kinds you want and choose **Build with the AI**. It goes through the same review as a PDF. You can do this at any time, and D&D Beyond isn't needed again.

What the app already includes is left out unless you ask for it, because building it again only uses up your AI account. **Download copy** saves everything as one file, and **Load a copy** adds such a file on this or another server.

Know this before you start:

- The cookie works like your password. The server keeps it in memory while it copies, sends it only to D&D Beyond's sign-in address, and never saves or logs it.
- The desktop app's sign-in window shows D&D Beyond's own page, with the address of the current site in its title. The app reads only that one cookie, and drops everything the window stored when it closes.
- D&D Beyond doesn't offer this officially. It can stop working at any time, and its terms apply to your account. Copy only what you own, and keep the copy to your own table.
- D&D Beyond may turn a hosted server away. The app doesn't try to get around that. Make the copy in the desktop app or on another server at home, choose **Download copy**, and load that file on the hosted one.
- The copy belongs to the GM who made it. Other GMs, players and campaign archives never get it. The server's own backups include it.

The addresses come from the work of MrPrimate and others on [DDB Importer](https://github.com/MrPrimate/ddb-importer) for Foundry VTT.

## Privacy and changes

The editor needs `campaign.update`. Character review and application also require `actor.read`, `actor.readPrivate` and either `actor.create` or `actor.update` for the chosen operation. Before granting anything, check that its source information, license link and manual notes are appropriate for people who can read the character. Campaign rules on the sheet are copies. Changing or removing a library original leaves existing copies intact.

A new entry draft and the character workshop selections can recover on the same browser and campaign seat. Check the device notice before leaving. Re-enter a license URL if prompted. Unsaved edits to published entries stay in the open editor. A restored workshop needs a fresh review. Published entries and completed character changes live on the host.

## API

Under `/api/v1/campaigns/{campaignId}/dnd/custom-content`, get the editor's entries with `GET`. Use `POST characters/preview` with 1–24 distinct `entries` containing exact `itemId` and `updatedAt` pairs. Supply a target and the corresponding `expectedUpdatedAt`.

| Target | Revision | Additional fields |
| --- | --- | --- |
| `mode: "create"` | Campaign | `name`, optional `ownerUserId`, `standardArrayAssignment`, `classSkills`, and `templateId` only when no campaign class is selected |
| `mode: "grant"` | Character | `actorId` |

Pass `size` if needed and `featsForAdvancement: true` to offer eligible General feats later. Send the same input plus the returned `reviewHash` to `POST characters/apply` with an `Idempotency-Key`. Retry an uncertain response with that exact request and key. On a conflict, reload, review the current choices and use a new key. The typed client methods are `previewDndHomebrew` and `applyDndHomebrew`.

### Books

All routes need `campaign.update` in the campaign. Changes need an `Idempotency-Key`.

| Route | Purpose |
| --- | --- |
| `GET /api/v1/campaigns/:campaignId/dnd/rulebooks` | List your books and the books that are on here |
| `POST /api/v1/campaigns/:campaignId/dnd/rulebooks` | Save entries from this campaign as a book |
| `GET /api/v1/campaigns/:campaignId/dnd/rulebooks/:bookId` | Read a book with its entries |
| `PATCH /api/v1/campaigns/:campaignId/dnd/rulebooks/:bookId` | Rename it, add entries or save this campaign's edits |
| `DELETE /api/v1/campaigns/:campaignId/dnd/rulebooks/:bookId?expectedUpdatedAt=` | Delete it from the server |
| `POST /api/v1/campaigns/:campaignId/dnd/rulebooks/:bookId/campaign` | Turn it on or bring the campaign up to date |
| `DELETE /api/v1/campaigns/:campaignId/dnd/rulebooks/:bookId/campaign?expectedUpdatedAt=` | Turn it off |

### Reading a book

All routes need `campaign.update` and `ai.proposeChanges` in the campaign. A reading belongs to the GM who started it. Changes need an `Idempotency-Key`.

| Route | Purpose |
| --- | --- |
| `GET /api/v1/campaigns/:campaignId/dnd/book-readings` | List your readings and how far they are |
| `POST /api/v1/campaigns/:campaignId/dnd/book-readings` | Start one with a `name` and the `pages` text |
| `GET /api/v1/campaigns/:campaignId/dnd/book-readings/:readingId` | Get the entries to review |
| `POST /api/v1/campaigns/:campaignId/dnd/book-readings/:readingId` | `pause`, `resume` or `retry`, optionally for some `entryIds` |
| `DELETE /api/v1/campaigns/:campaignId/dnd/book-readings/:readingId` | Remove it with everything built from it |
| `POST /api/v1/campaigns/:campaignId/dnd/book-readings/:readingId/book` | Save the entries as a book and turn it on |

A D&D Beyond copy belongs to one GM. These calls need the same permissions.

| Call | What it does |
| --- | --- |
| `GET /api/v1/campaigns/:campaignId/dnd/beyond-copy` | What is copied, sorted by book, and how far a running copy is |
| `POST /api/v1/campaigns/:campaignId/dnd/beyond-copy` | Start a copy with a `cookie` |
| `DELETE /api/v1/campaigns/:campaignId/dnd/beyond-copy/run` | Stop a running copy |
| `DELETE /api/v1/campaigns/:campaignId/dnd/beyond-copy` | Delete the saved copy |
| `GET /api/v1/campaigns/:campaignId/dnd/beyond-copy/file` | The copy as one file |
| `POST /api/v1/campaigns/:campaignId/dnd/beyond-copy/file` | Add the books of such a file. Send a large one in several parts |
| `POST /api/v1/campaigns/:campaignId/dnd/beyond-copy/readings` | Have the AI build a `sourceId` and its `kinds`. Add `withIncluded` to build what the app already has too |
