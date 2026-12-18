# Portable character files

Move one character between games or prepare a sheet for a GM to review. A character file contains private player data. Share it directly with the intended GM and keep the original sheet until the new one has been checked. A campaign archive remains the way to preserve an entire game.

## At the table

1. To take a character with you, select the character in **Party** and open **Stats → Export character → Download character JSON**. Owners and seats with private sheet access can export. Read the download notice for anything left out.
2. In the destination game, choose **Party → Import character**. Drop a file, select it or paste its contents. **Try a CSV example** fills in a sample for this game's active system.
3. Confirm you have permission to use the data, then choose **Review character**. The browser sends supported fields to the current table. It leaves the original file on your device. Leave out published text, private notes and account details.
4. Check the changes and skipped entries first. Expand matching fields or defaults to see the rest. **Edit file** returns to the original text. The review adds nothing to the party.
5. With creation permission, choose a current campaign member as owner and confirm any changes or duplicate name before importing. Each import creates a new character. **Open character** takes you to the new sheet. Place a token separately.
6. With read access alone, choose **Download for GM** to save a normalized file and give it privately to the GM. This file contains the reviewed destination values. The GM can review it again and choose you as the owner.

If the connection drops during import, use **Retry import** in the same dialog. This repeats the same request with the original idempotency key. If you closed the dialog or reloaded, check Party before trying again. A changed review requires a fresh preview. Fix a wrong owner through normal character management.

## Supported sources

- **Portable JSON** has format `open-tabletop.character`, version `1`, and a system identifier. You can move between games using the same bundled system. Generic Fantasy and the D&D SRD system can also exchange common fantasy fields. Review the new defaults and skipped entries. Stellar Frontiers and Mystic Noir each require a matching destination.
- **Character JSON** can contain `name` and a `data` object, place fields next to `name`, or use an `actor` wrapper. Optional `items` and `conditions` arrays use destination catalog IDs. Item objects can specify `entryId`, `quantity` and `equipped`. The D&D adapter also accepts spell names from `spellbook`, `cantrips` and `preparedSpells` if they resolve to an SRD catalog entry.
- **Attribute JSON** can contain an array of named attributes, either alone or in `attributes` or `attribs`. Each row has a `name` and `current` or `value`. The main pool also accepts `max`. Provide the character name in the outer object or a `character_name` row.
- **Spreadsheet CSV** uses one header and exactly one character row. Prefer plain numbers. Double a quote within a quoted cell. Formulas in numeric fields are rejected. CSV and attribute lists support identity fields, level or rank, the principal resource pool, and ability, skill or aptitude values. The D&D adapter also reads XP and compares AC, proficiency bonus and speed.

For a Foundry actor document use **Prep → Assets → Content import → Import Foundry documents**. The character file tool has no external account connection. It needs no credentials or public links.

A fantasy sheet can start with this CSV.

```csv
name,class,level,hp,hp_max,str,dex,con,int,wis,cha,ac
"Elm, the Swift",Ranger,3,14,21,12,14,13,10,15,8,18
```

Here is a Stellar Frontiers attribute file.

```json
{
  "name": "Kestrel",
  "attributes": [
    { "name": "background", "current": "Courier" },
    { "name": "rank", "current": 2 },
    { "name": "pilot", "current": 3 },
    { "name": "strain", "current": 5, "max": 6 }
  ]
}
```

The web importer accepts files up to 2 MiB. Each character can have up to 256 catalog item references, 64 conditions, and 64 pools per resource group. Use a single-line name of up to 120 characters.

## Coverage and limits

The file carries the main scores and pools, class or background, level or rank, and recognized catalog references. D&D files can also carry XP, proficiencies, feats, currency and spell selections. The destination computes the sheet using its own rules. AC, speed and proficiency in `calculated` are comparison values. They cannot create rule overrides. The sample ranger has no armor entry, so the destination shows the difference between the supplied AC and its calculated value.

The transfer leaves campaign IDs, permissions, tokens, portraits, sheet notes, approval records, GM rulings and custom item definitions behind. Check multiclass and subclass choices, progression, temporary effects, item attunement, charges and advanced features on the new sheet. Recreate any unsupported choices using that table's rules. Review is a comparison of supported fields and catalog references. The GM still determines which characters fit the campaign.

## REST flow

All three operations are relative to `/api/v1/campaigns/{campaignId}/systems/{systemId}`. Use the active rules system in the destination campaign.

| Operation | Access | Result |
|---|---|---|
| `GET /actors/{actorId}/character-export` | `actor.read` and ownership or `actor.readPrivate` | A `CharacterExport` with a versioned `file` and warnings about excluded content. Save the file object itself. |
| `POST /characters/import/preview` | `actor.read` | A read-only `CharacterImportPreview` with normalized file, warnings, field comparisons and `reviewHash`. |
| `POST /characters/import` | `actor.create` and an `Idempotency-Key` header | A new actor, associated items and the authorized sheet projection. |

The preview accepts a `CharacterImportDraft`. A small example follows.

```json
{
  "name": "Rowan",
  "data": { "class": "Fighter", "level": 2, "attributes": { "dexterity": 14 } },
  "items": [{ "entryId": "dagger", "quantity": 1, "equipped": true }],
  "conditions": [],
  "calculated": { "armorClass": 18 }
}
```

For a reviewed commit, send the **same draft used for preview** plus its `reviewHash` and the chosen `ownerUserId`. The server reruns the rules and compares the reviewed result before saving. A changed result returns HTTP 409. Existing direct-import clients can continue using their original request without a review hash.

The TypeScript client exposes `previewSystemCharacterImport`, `importSystemCharacter` and `exportSystemCharacter`. Export and preview responses use private, no-store caching.
