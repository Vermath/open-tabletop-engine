# Make a playable character sheet

In **Prep → Plugins**, choose **Sheet builder**. The editor can make a [declarative-v1](declarative-v1.md) system with character fields, quick rolls and resource costs. You can practice, download and reopen a design without registering anything.

## Try a courier mission

1. Choose **Cloudbreak Crew**. Give your game a new name in **System**. The system ID follows the name until you customize it.
2. In **Fields**, choose **Nerve**. Set its starting value to 3. Keep **Spark** at 3 with a minimum of 0.
3. In **Rolls**, open **Ride the gale**. Keep two six-sided dice and the Nerve modifier. Set **Cost per roll** to 2 Spark.
4. Choose **Preview**. Ride the gale now rolls `2d6+3`. Try it once. The result shows both dice and the modifier. Spark drops from 3 to 1 even on a low result. The next attempt needs 2 Spark, so it stays disabled. **Read the wind** still works.
5. Choose **Reset sample** to practice again. You can also try different sample values. Practice stays on this device and never writes to a character or chat. Changing the design resets the sample.

For a different starting point, **Orbital Drift** combines two modifiers and an air supply. **Ink and Echo** uses a menu of alibis and a pool of favors. **Blank sheet** starts with no fields or rolls.

## Design your own

| Part | Choices |
| --- | --- |
| System | A name of 1–120 characters, a unique ID of up to 64 lowercase letters, digits and single hyphens, and a version such as `1.0.0` |
| Fields | 1–32 ordered fields with labels, initial values and an editable switch for each field |
| Number | Whole numbers within a minimum and maximum you choose |
| Text | A limit of 1–1,000 characters |
| Choice | 2–16 distinct options within the text limit, plus the starting choice |
| Checkbox | Checked or unchecked by default |
| Quick rolls | Up to 32 named rolls, each with 1–20 dice of one size drawn from d4, d6, d8, d10, d12, d20 and d100 |
| Modifiers | A fixed whole number, positive or negative, plus up to four different number fields |
| Cost | One optional positive whole-number expense per roll, drawn from a field whose minimum is at least zero |

Use the arrow controls to move fields and rolls. Renaming or moving a field preserves its roll links. Unlink it from the named rolls before deleting it or changing its type. **Undo** and **Redo** apply to the local design. On narrow screens, switch to **Preview** for a full-width practice sheet.

## Save a draft

Campaign managers who start with an example or a blank design get one automatic device draft per campaign and seat. Reopen **Sheet builder** to continue, including after a reload. Undo history, practice results and setup actions stay in memory. Links, incomplete numeric inputs and drafts above 64 KiB pause autosave and leave the last saved design in place. The editor shows when saving is unavailable or another tab changed the draft.

**System → Discard draft** removes this local design after confirmation. You can also clear it with the other unsent drafts in device storage. Publishing a version leaves the draft available for future edits. Device drafts use this browser profile, so on a shared computer download and discard your work before leaving.

**Download draft** saves a complete `.sheet.json` file once the design passes validation. If a draft has a problem, select the message at the bottom to jump back to the field or roll. Seats without campaign management and file-based designs use memory only. Download before changing panels, switching accounts or campaigns, or reloading the page.

**Open draft** reads a local UTF-8 file up to 64 KiB. You can keep your current design or replace it after the new file passes validation. Replacement clears the old undo history. Edits made to opened files stay out of device storage. Use **Close opened file** to return to any separate device draft. Files contain the design and starting values. Sample rolls, temporary field edits and live characters stay out of the file.

The editor uses flat character fields and an empty gear schema. It accepts only the supported builder format and rejects additional properties, scripts and unsupported schemas. For other supported declarative packages, including nested fields and custom item data, use **Install rules manifest** in Plugins.

## Bring a version to the table

In **Setup**, expand **Package details** to review permissions and the package checksum. Use a secure browser context such as HTTPS or localhost for checksum verification. Each live operation is separate.

1. **Register version** saves a fixed version in the server catalog. Registration requires a server administrator with `campaign.update` in this campaign. Anyone who can view the catalog may see the defaults, so keep secrets out of the design. If you lack access, download the draft for an administrator to review.
2. **Bind rules version** connects this campaign to the exact reviewed ID, version and checksum. This requires `campaign.update`. A new binding leaves the campaign default alone. To update a registered game, keep its ID and choose a new version. **Change rules version** checks existing characters and items for compatibility.
3. **Activate** makes the bound system the campaign default for new characters. This also requires `campaign.update`. Existing characters keep their own system IDs. You can skip activation to create one character with the bound system.
4. **Create character** requires `actor.create`. Enter a name. Campaign managers can choose an eligible member under **Sheet owner**. The server checks membership and ownership before creating the character with the registered defaults.

The owner opens the character in **Party** and saves or discards field edits before rolling. Live rolls use the saved values, go to chat and apply their costs together. Reading the private sheet requires access to the actor. Rolling requires `dice.roll` and `chat.write`. Spending a resource also requires permission to update that actor. The editor grants no new permissions.

If another seat changes the character or rules during editing, review any unsaved values before discarding the draft and refreshing. A roll that would go below the resource minimum shows the current balance and stays unavailable.
