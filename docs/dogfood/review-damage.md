# Review damage at the table

In a D&D 5.5e SRD game, open an editable character’s sheet and choose **Review damage** beside the HP meter. A GM can also expand a combatant in **Combat**. Both paths use the same review.

## Start with a number you already have

- On a character sheet, entering a higher **Target HP** heals immediately. A lower number opens a damage draft. For example, changing 12 to 5 starts a draft for 7 damage. Choose the damage type and check the resulting HP. Resistance or temporary HP can change how much the character loses. **Discard HP edit** clears the draft.
- In **Chat**, expand a public table roll and choose **Use total as damage**. The server checks the recorded result. Choose a type and recipients, then review the exact changes. This reuses the total without rolling again. No characters are selected automatically. Check whether the table has already applied the hit.

The chat shortcut requires a positive whole number from a replayable public roll and at least one D&D sheet you can read and edit. Private rolls, whispers and rolls linked to a sheet action are excluded. Switching seats, campaigns or scenes closes the draft.

## Choose who takes the hit

A new draft starts with the character whose sheet you opened. For a group, first mark tokens on the board or use **Target** from an [aura](./markers-and-auras.md#target-the-group). Choose **Use my marks** in the damage form. This **replaces** the list. If the caster is outside the area and unmarked, the caster is excluded.

Only your marks on visible player-layer pieces in this scene count. Multiple tokens linked to the same character count once. A token without an editable D&D character is skipped. Names that match have identifying text beside them.

Use **Choose characters manually** to include or remove an editable sheet, even one off the map. Up to 50 characters can share a review. If your marks change after copying them, choose **Use my marks** again or explicitly **Keep chosen names**. Nothing applies automatically.

## Enter the damage

- **Fixed amount** works well for physical dice. Enter the total and choose the damage type. For a known save outcome, choose **Full**, **Half**, or **Skip** beside each name. Half rounds down before defenses. A roll of 11 becomes 5 on a successful save for half. Fire resistance then reduces 5 fire damage to 2.
- **Server roll formula** rolls once for all recipients at review time. For example, enter `3d6+2`. Applying the review uses that exact result. Reviewing a formula again requests a fresh roll. During a concentration check the form keeps the rolled total as a fixed amount.
- **Mixed damage components** handles a single hit with several amounts and types. Enter each part separately, up to eight. The system applies defenses to each part and combines the results before subtracting temporary HP and HP.

**Skip** leaves a character out of the request entirely. Half damage requires a fixed amount. Switching modes never changes a previous half-damage choice to full without your input.

For a **Critical hit**, include the critical dice in the total or formula. The checkbox accounts for the extra failed Death Save when a character already at 0 HP takes damage.

## Check and apply

Choose **Review typed damage** or press Enter in the amount field. Read the results for every included character. Check defenses, HP and temporary HP changes, Death Saves and any pending saves. Expand **Exact changes** for the recorded fields.

### Resolve concentration

When prompted, roll the displayed Constitution save at the table. The DC uses the damage after defenses, before temporary HP. A mixed hit needs one save for its combined damage.

- If the character passes, choose **Record success**. This keeps the spell active and shows the result in the damage review. HP stays unchanged until you confirm the damage.
- If the character fails, choose **Review failed save**. Check the spell, linked effects and combat tracker changes. **End concentration** applies that change immediately and returns to the same damage total. **Cancel** leaves the spell active.
- A knockout can end concentration automatically. If the spell also affects other characters or conditions, choose **Review linked effects** first. Use **Controlled creatures** for a spell that also removes summoned creatures. Ask the GM to handle any linked sheets or combat updates you cannot edit.

To drop a spell voluntarily, use **End…** beside its concentration badge in the character overview. Ending a spell and applying a hit are separate changes. Use **Undo** on the concentration message before applying damage if you need to restore the spell.

### Confirm the damage

Choose **Edit damage** to change the draft. To commit, check the acknowledgment and choose **Apply typed damage**. The table applies the group together. If a character, item or relevant combat changed after review, review the current state again.

Choose **Undo** in the confirmation message or **Undo last D&D rules change** in the side rail to restore the whole group. On a phone, open **Tools** to find it. Undo checks revisions so it cannot overwrite later edits.
