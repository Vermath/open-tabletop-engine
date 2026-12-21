# Make a D&D character from campaign rules

In **Compendium → Campaign builders**, select a content type. Start from an empty form or choose **Try example**. You can edit the example before you publish it. Enter your source and usage declaration, then choose **Preview → Create reviewed content**. Choose **New** to make the next entry.

## Try the river crew

The seven examples fit together. For a quick start, create **Lockkeeper** and **Ninth Lock**. Add **Otterfolk**, **Boater**, **Steady hands**, **Reed spear** and **River stone** for the full build.

1. Choose **Build or update a character**. Name your level 1 character and choose the player who will own the sheet.
2. Select your entries. For Otterfolk, choose a size. Assign 15 to Wisdom and pick Nature and Perception for the Lockkeeper. Selecting a score swaps it with the previous holder.
3. Choose **Preview character**. Check the owner, starting HP, skills, saves, expected rolls and any rulings left to the group. Select **Create reviewed character → Open character sheet**.
4. The owner can read **Campaign rules** on the sheet, then open **Actions** to roll **Sound the channel**. At Lockkeeper level 3, choose **Ninth Lock** in advancement to unlock **Slipstream**.

For an existing hero, choose **Add to existing character** and confirm with **Apply reviewed grants**. A class becomes a multiclass option if it has prerequisites. This keeps existing class levels and choices intact. A species or background can only fill an empty choice. Importing a class as an ordinary compendium reference does not grant its progression.

## What the rules do

- A class sets its hit die, saves, skill choices, spell progression, features, feat levels and subclass selection level. Attach a matching subclass before reaching that level. Track custom Pact Magic and subclass-specific spell progressions manually. A starter class supplies its core statistics. For the regular SRD path with bundled starting choices, use [Create a character](character-creation.md).
- Features, traits and benefits can include a roll, a timing and an optional damage or healing effect. Use dice and a constant such as `2d6+3`. Actions appear when the character learns the feature. The ordinary action preview and combat costs apply. The table still adjudicates descriptive effects and any limits written in prose.
- A species supplies movement, size and languages. A background adds one point to each listed ability, two skill proficiencies and any specified tool and starting gold. Add its named feat and gear separately.
- A direct feat grant checks its minimum level and applies its specified ability and skill benefits. Review written prerequisites yourself. A General feat from level 4 with no free-text prerequisites or skill grant can instead become an option for level-up.
- Gear and spells become owned items. Grant a spell to an eligible class with appropriate slots. It stays prepared and uses normal casting resources. Check any attunement requirements after adding equipment.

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
