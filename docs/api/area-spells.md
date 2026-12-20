# Cast an area spell on the map

## Try Fireball with a player and a GM

1. Use a live D&D 5e SRD scene with a calibrated five-foot grid. Put the caster and the other creatures on the map using tokens linked to their sheets. Give the caster a prepared Fireball from the compendium and a level 3 or higher slot. If using initiative, take the caster's turn.
2. As the caster's owner, select Fireball in the character's actions and choose **Cast on map**. Under **Cast with**, compare available slots. Level 3 rolls 8d6 fire damage. Level 4 adds 1d6. The cantrip Acid Splash needs no slot.
3. Tap the map or choose **Center on**. With the map focused, use the arrow keys to adjust by a grid interval or hold Shift for a single pixel. Drag to pan. Review the 20-foot radius and the distance to the center, up to 150 feet. Only tokens available to this seat appear in the estimate.
4. Choose **Ask GM to resolve**. A GM casting directly sees **Review cast**. No slot, Action or HP has changed. Close the window to leave the request pending, or use **Withdraw spell** to cancel it.
5. As GM, open **Spells** in Live Table. Check the full target list, including allies, the caster and hidden creatures in the area. Resolve any reactions. Choose **Roll and review**, then **Apply results**. Check Chat for the casting receipt and the sheets for slot and HP changes.

## Reactions and rulings

**Ask players to react** sends private Counterspell invitations. A player chooses **React**, then **Pass** or a slot and **Use Counterspell**. The invitation identifies the reacting character without naming the incoming spell. The creature must see the caster within 60 feet, have a clear path and have a usable prepared Counterspell. In initiative it must also have an available Reaction. Sight uses that creature's own senses. Seeing the caster through another controlled token is insufficient.

Choose NPC reactions and order the attempts. Each attempted Counterspell spends its slot and, in combat, its Reaction. The original caster makes a Constitution save against that character's spell DC. The first failure interrupts the spell. The caster spends the Action in combat and keeps the slot. Later reactions cost nothing. A GM cannot choose a different slot for a player's offered reaction.

Use **Resolution on this device** to choose the level of assistance.

| Choice | When the game changes |
| --- | --- |
| Roll, then review | Check the results, optionally **Adjust rulings**, then **Apply results**. Revisions reuse dice already rolled for each check. |
| Roll and apply together | **Roll and apply now** settles the cast in one confirmation. |
| Use table dice | Supply shared damage and save outcomes, review, then apply. Concentration checks can still roll automatically. |

Record a **GM note** for manual changes, including accepting a blocked or distant point, skipping eligible player reactions, sparing a target or replacing a save. A target's damage override replaces the amount **after the save and before typed defenses**. Cover comes from five sample lines to the token. Total cover spares that creature. Half and three-quarters cover add 2 and 5 respectively on Dexterity saves. Check cover yourself for furniture, unusual terrain and partial walls.

Review temporary HP, resistance, immunity, vulnerability, the resulting HP and any effects on concentration, linked sheets and death saves. Controlled creatures tied to a broken concentration may require ending that link in **Controlled creatures** first. Cancel and aim again after changes to the map, combat, ownership or affected sheets. **Undo** uses the normal D&D rules history for the cast's sheet and combat changes. The chat and audit records remain. Separately triggered [table rules](table-rules.md) have their own effects.

## Scope and records

- Supported instant spells are Acid Splash, Burning Hands, Shatter, Fireball, Lightning Bolt and Cone of Cold. Spheres center at ground level. Cones and lines follow the direction from the caster at its elevation. On projected grids use spheres. Use [manual templates](../dogfood/area-templates.md) for other geometry and manual adjudication.
- One sheet takes one hit even if multiple linked tokens overlap. Plain art has no HP. More than 48 affected sheets or 16 eligible reactors requires manual resolution.
- A player may propose a cast for their own character. Only a GM or owner with map, private sheet, combat and chat permissions can resolve it. Only the GM review includes hidden targets, saves and rulings. Private receipts report the caster's costs and visible hits, or the reactor's own costs and outcome.
- A submitted request persists on the game server for up to 30 minutes, including a rolled review and reaction choices. The campaign accepts up to 24 requests. Pending requests do not travel in campaign archives. The browser stores the resolution preference and recovers an unfinished GM note for the same seat and request. Unsubmitted placement and unsent ruling controls are temporary.

## API

Send `POST /api/v1/campaigns/{campaignId}/area-spells` with an `Idempotency-Key`, or call `client.areaSpell(campaignId, command, idempotencyKey)`. Use the same key to retry the same command. Include `expectedUserId` on every command and read the seat's projected `areaSpells` from the campaign snapshot after `areaSpell.updated`.

| Action | Inputs |
| --- | --- |
| `aim` | `aim` contains scene, token and spell item IDs, a map pixel point, a slot (0 for cantrip, 1–9 or `"pact"`) and current scene, token, sheet and item revisions. |
| `invite` | The GM supplies eligible player `actorIds`. |
| `react` | Send the invited `actorId`, the chosen slot or `"pass"`, and the offer's `invitedAt` as `expectedUpdatedAt` so independent replies can cross. |
| `roll` | Supply `rulings` and `applyNow`. With `false`, read the saved result from the GM review before applying. |
| `apply` | Commit the reviewed result against its verified inputs. |
| `cancel` | The original caster's seat or a GM can withdraw the pending cast. |

All commands after `aim` include the request's `id` and `expectedUpdatedAt` from the latest snapshot, except for the invitation revision described above. See [command and receipt types](../../packages/api-contracts/src/area-spells.ts) and the [two-seat walkthrough](../../tests/e2e/area-spells.spec.ts).
