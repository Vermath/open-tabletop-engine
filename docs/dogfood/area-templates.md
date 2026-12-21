# Aim an area template

Use **Area template** to mark a circle, cone or line and check who would be affected. Open it from the map toolbar or press **A**. On a phone, choose **More** → **Area template**. Placing a template does no damage.

For a prepared D&D spell such as Fireball, use [Cast on map](../api/area-spells.md) from the caster’s actions to include slot costs, Counterspell, saves and typed damage in a single GM review.

Use [directed spells](../api/area-spells.md#split-a-spell-across-targets) to split darts, rays and beams or check Shield against a hit.

For a lasting D&D spell, [Moonbeam](../api/area-spells.md#moonbeam-and-watched-areas) also tracks concentration, movement and new saves.

## Try a burst

1. Choose **Burst**. It fills in a 15-foot radius, Dexterity save DC 14 and 3d6 fire damage on a gridded map. **Frost** fills in a cone and **Bolt** a line. These are editable examples. Adjust the numbers to match the effect at your table.
2. Check **Visible to**. Select **GM only** for private prep. Close the settings and press on the map. Rings show which token footprints the area touches. Check cover, walls and other exceptions yourself.
3. Release to place the circle. For a cone or line, drag from the origin toward the target. A fixed length stops at the map edge. Clear **Radius** or **Length** to size by dragging. Fixed sizes can snap just the origin. Free dragging can snap both ends. A gridless map uses map pixels.
4. With a keyboard, focus the map and use the arrow keys to position the cursor. Enter begins the preview. Aim with the arrows and press Enter again to place. A fixed circle can be placed with two presses of Enter. Escape cancels the preview.
5. Return to **Select**. Move a template by its centre handle, or drag its edge handle to resize. From the keyboard, Tab to the handle and use arrows to preview. Enter saves and Escape cancels. Hold Shift for one-pixel adjustments on an unsnapped template.
6. Reopen **Area template** to review the selected template or the most recent one. Choose **Reuse** to load its visibility, shape, reach, colour, save and damage settings.

## Copy an area from another map

In **Area template**, expand **Copy from another map**. Choose a saved area on a map you can read. Review its shape, distance, save and damage details. Choose the audience for this placement and select **Aim this copy**. Public placement shares the save and damage details, including those from a GM-only template.

Distances stay in feet between square and hex maps and in pixels between gridless maps. When moving between feet and pixels, set the distance on the destination map or drag to size. Source labels, group names, coordinates and targets stay behind. Aim once to place the copy. The table checks the source again before saving. **Cancel copy** returns to your own settings.

## Review before resolving

Each seat receives only the target names and counts it is allowed to know. A GM’s list may include hidden figures. When figures move into or out of an area, **Refresh targets** updates the stored list. Review the new list before resolving. Untick anyone spared. Those exclusions apply to the current review.

- [**Check cover**](line-of-fire.md#check-a-burst-cone-or-line) lets a GM inspect paths from the origin and optionally uncheck figures behind movement barriers.
- **Target affected** marks the checked figures.
- **Roll damage** rolls without changing hit points.
- **Apply damage** makes its own damage roll for the checked figures.
- **Resolve saves** rolls damage once, rolls a save per checked figure and halves damage on success, rounding down. Multiple figures linked to one D&D character share one save and one hit.

D&D saves use the current sheet, including proficiency, monster bonuses, equipment and conditions. For example, a wizard with Intelligence 16 and a +2 proficiency bonus rolls **1d20+5** on an Intelligence save. Check the formula or automatic failure beside each outcome before applying damage. A sheet you cannot read requires a GM to resolve the hit. Figures without a D&D sheet use a d20 plus the available ability modifier.

Named save rolls in chat and roll history stay GM-only. Figures without hit points can still show the outcome in a condition on their token. Damage rolls for private templates stay GM-only. Shared templates use the current dice audience for damage.

If a D&D character needs a [concentration check](review-damage.md#resolve-concentration), roll the displayed Constitution save at the table. Choose **Record success** or **Review failed save**. Both paths keep the original damage roll and template saves. Ending a spell applies immediately after its own confirmation. Check the receipts in the final damage review before applying the hit.

The final review shows the base damage, then the HP change, save and defenses for each character. Expand **Exact changes** to inspect individual fields. For example, a successful save for half turns 21 fire damage into 10. Fire resistance lowers that to 5, and 3 temporary HP absorb all but 2.

If the template changes, a selected figure moves, or you switch scenes, the open review closes. Check the affected figures before trying again. Starting a new action rolls fresh dice.

When a template includes both D&D characters and other figures, review the two groups separately. D&D sheets update together first. The other figures update individually afterward. If a later figure changes during resolution, check which updates already landed before trying again.

Use one damage type for automatic resolution. For mixed damage such as “fire / cold”, resolve the components separately. **Try Blank Canvas** lets you practise aiming and targeting locally. Applying damage requires a connected campaign and suitable permissions.

## Watch a hazard in combat

1. With initiative running, select a template with a save, DC, damage formula and one D&D damage type. **Watch area** opens a GM-only prompt. Set **Entry only**, **Turn end only** or **Entry or turn end**. Choose whether a successful save halves or prevents damage, then **Start watching**.
2. Move a linked D&D token into the area or end its turn inside. A planned move can also cross a hazard and leave. For ordinary dragging, check crossings yourself. Existing occupants do not take an immediate hit when the watch starts.
3. Open **Area saves**. Check eligibility and cover at the time of contact. Use **Review saves** and **Apply saves** to settle one hit per character per turn. **Skip this contact** dismisses the prompt without rolling or applying damage. Avoid applying the same hit again through the template's ordinary damage buttons.
4. **Areas** → **Stop watching** → **Confirm stop** drops pending saves and keeps the template. Editing or moving the template can also end its watch. [Active watches stay on this server](../api/area-spells.md#moonbeam-and-watched-areas) when you export.

For movement costs, use [terrain painting](terrain-painting.md). To mark an idea during play, [sketch a route](tactical-sketches.md).
