# Cast an area spell on the map

## Try Fireball with a player and a GM

1. Use a live D&D 5e SRD scene with a calibrated five-foot grid. Put the caster and the other creatures on the map using tokens linked to their sheets. Give the caster a prepared Fireball from the compendium and a level 3 or higher slot. If using initiative, take the caster's turn.
2. As the caster's owner, select Fireball in the character's actions and choose **Cast on map**. Under **Cast with**, compare available slots. Level 3 rolls 8d6 fire damage. Level 4 adds 1d6. The cantrip Acid Splash needs no slot.
3. Tap the map or choose **Center on**. With the map focused, use the arrow keys to adjust by a grid interval or hold Shift for a single pixel. Drag to pan. Review the 20-foot radius and the distance to the center, up to 150 feet. Only tokens available to this seat appear in the estimate.
4. Choose **Ask GM to resolve**. A GM casting directly sees **Review cast**. No slot, Action or HP has changed. Close the window to leave the request pending, or use **Withdraw spell** to cancel it.
5. As GM, open **Spells** in Live Table. Check the full target list, including allies, the caster and hidden creatures in the area. Resolve any reactions. Choose **Roll and review**, then **Apply results**. Check Chat for the casting receipt and the sheets for slot and HP changes.

## Casting from a feature

If the spell has a tracked use from a feat or lineage, select it under **Cast with** to cast at the base level. For example, Magic Initiate can pay for three Magic Missile darts. Choose a higher slot instead to add darts and keep the feature use. Cantrips use neither. **Cast on map** always checks the selected resource again on confirmation. If the grant changed, withdraw the cast and aim again. The server never switches payment automatically.

## Reactions and rulings

**Ask players to react** sends private Counterspell invitations. A player chooses **React**, then **Pass** or an available casting option and **Use Counterspell**. The invitation identifies the reacting character without naming the incoming spell. The creature must see the caster within 60 feet, have a clear path and have a usable prepared Counterspell. In initiative it must also have an available Reaction. Sight uses that creature's own senses. Seeing the caster through another controlled token is insufficient.

Choose NPC reactions and order the attempts. Each attempted Counterspell spends the chosen slot or feature use and, in combat, its Reaction. The original caster makes a Constitution save against that character's spell DC. The first failure interrupts the spell. The original caster spends the Action in combat and keeps a selected spell slot. A separate feature use is still spent. Later reactions cost nothing. A GM cannot change a player's offered casting option.

Use **Resolution on this device** to choose the level of assistance.

| Choice | When the game changes |
| --- | --- |
| Roll, then review | Check the results, optionally **Adjust rulings**, then **Apply results**. Revisions reuse dice already rolled for each check. |
| Roll and apply together | **Roll and apply now** settles the cast in one confirmation unless a target can use Shield. |
| Use table dice | Supply shared damage and save outcomes, review, then apply. Concentration checks can still roll automatically. |

Record a **GM note** for manual changes, including accepting a blocked or distant point, skipping eligible player reactions, sparing a target or replacing a save. A target's damage override replaces the amount **after the save and before typed defenses**. Cover comes from five sample lines to the token. Total cover spares that creature. Half and three-quarters cover add 2 and 5 respectively on Dexterity saves. Check cover yourself for furniture, unusual terrain and partial walls.

Review temporary HP, resistance, immunity, vulnerability, the resulting HP and any effects on concentration, linked sheets and death saves. Controlled creatures tied to a broken concentration may require ending that link in **Controlled creatures** first. Cancel and aim again after changes to the map, combat, ownership or affected sheets. **Undo** uses the normal D&D rules history for the cast's sheet and combat changes. The chat and audit records remain. Separately triggered [table rules](table-rules.md) have their own effects.

## Spells that stay on the map

In initiative, these spells draw themselves on the map and keep working after the cast. Everyone who can see the scene sees the area. Choose **Cast on map** as usual.

| Spell | How to aim it | What the game does next |
| --- | --- | --- |
| Web | Tap the center of the square area | Asks for a save on entry and at the start of a turn. A failed save applies Restrained. |
| Grease | Tap the center | Asks for a save at the cast, on entry and at the end of a turn. A failed save applies Prone. |
| Entangle | Tap the center | Asks for one save at the cast. A failed save applies Restrained. |
| Spirit Guardians | Nothing to aim | Follows the caster and damages the other side on entry and at the end of a turn. Halve Speed inside it at the table. |
| Wall of Fire | Tap both ends of the wall, or choose the ring. **Burn on the other side** flips the hot side | Burns a creature that enters the wall or ends its turn by the hot side. |
| Cloudkill | Tap the center | Rolls 10 feet away from the caster at the start of each of their turns. |
| Insect Plague | Tap the center | Damages on entry and at the end of a turn. |
| Ice Storm | Tap the center | Damages once, then leaves difficult terrain until the end of the caster’s next turn. |
| Conjure Animals, Spiritual Weapon | Tap an empty space | Puts a piece on the map that the caster’s player can drag. Conjure Animals threatens creatures near the pack. |
| Misty Step | Tap an empty square you can see within 30 feet | Moves the caster there. |

Web, Grease, Entangle, Insect Plague and Ice Storm leave difficult terrain that **Plan move** and the ruler count. Square areas and Wall of Fire need a square grid.

A spell with nothing to roll, such as Web, applies as soon as you choose **Cast**. The GM sees **Area saves** when a creature needs one. Spirit Guardians and Conjure Animals skip the caster and pieces on the same side. Two neutral pieces only count as friends when the same player controls both, so set each piece’s disposition first. The GM can spare anyone in the review.

The area ends with the caster’s concentration, when its time runs out, or when its summoned piece is removed. **Undo** takes back the area, the slot, the piece and any movement. Wall of Fire is opaque, but the game doesn’t change sight for it. Burning webs, breaking a creature free and wind on Cloudkill stay with the GM.

## Effects that follow a hit

When you apply a cast from the map, these happen by themselves in initiative:

- **Ray of Frost** lowers Speed by 10 feet until the start of the caster’s next turn.
- **Shocking Grasp** stops Opportunity Attacks until the target’s next turn starts.
- **Guiding Bolt** gives the next attack roll against the target Advantage, then ends.
- **Starry Wisp** stops the target from benefiting from Invisible.
- **Chill Touch** stops healing and **Ray of Sickness** applies Poisoned until the listed turn.
- **Thunderwave** pushes each creature that fails its save up to 10 feet straight away. A wall stops it. Loose objects and noise stay with the GM.

## Place multiple areas and check mixed damage

For **Meteor Swarm**, choose four different centers within one mile that the caster can see. Tap to add each point or use the arrow keys and Enter. **Undo last** removes a misplaced center. **Clear** starts over. Check the farthest point, highlighted tokens and obscured sight. The GM must record a ruling for an unseen point. Each creature in one or more 40-foot spheres saves once. The clearest path determines the estimated cover.

**Ice Storm**, **Flame Strike** and **Meteor Swarm** roll each damage type once for the whole area. A successful save halves each part, rounding down before applying defenses. Apply temporary HP, concentration and death checks to the combined hit. With table dice, enter a total for each type. To adjust one creature only, open **Cover and damage**. A manual amount there replaces just that type after the save.

| Spell | What the GM should check |
| --- | --- |
| Thunderwave | Aim away from the caster. The 15-foot cube starts at the facing edge of its token. Move loose objects yourself. |
| Ice Storm and Flame Strike | Each cylinder rises 40 feet from the ground. |
| Circle of Death and Freezing Sphere | Check Circle of Death’s costly component. Use the instantaneous blast for Freezing Sphere. Rule on freezing water, swimmers or a held globe separately. |
| Fire Storm | Place two to ten 10-foot cubes. The first snaps to a grid intersection and the others line up with it. Each must share at least one face. Check flammable objects. |
| Sunburst | Failed saves can apply Blinded to combatants for up to one minute. In **Scheduled effects**, choose **End of turn**, **Preview** and record each repeat Constitution save before applying the reviewed outcomes. Track the condition outside initiative and dispel magical darkness manually. |
| Meteor Swarm | Check unattended objects and ignition separately. |

An Evoker’s **Potent Cantrip** can deal half damage on a missed attack or successful save. Enter full damage for table dice. The miss stays a miss. **Empowered Evocation** applies one positive Intelligence bonus per eligible Wizard Evocation spell. The default adds it to the first damage type or first damaging roll. Include the bonus in manual totals. A spell’s class source or explicit class assignment identifies Wizard spells. For older sheets the game accepts an untagged spell on the Wizard list for a single-class Wizard. Check uncertain imports and mixed grants manually.

## Split a spell across targets

Choose **Cast on map** in Actions or the spellbook. Tap a visible token once per shot, use **Assign target**, or move the map cursor with the arrows and press Enter. Choose **Add remaining** to put every unassigned shot on one creature. Choose a single token per character. Changing the slot changes the required count. Check the displayed distance and cover for each creature.

- **Magic Missile** has three darts at level 1 and one more per higher slot. The caster must see each target. The default groups simultaneous darts for one damage and concentration check per creature. Choose **Separate hits per dart** before rolling to check each separately. A properly worn and attuned Brooch of Shielding stops Magic Missile.
- **Scorching Ray** starts with three rays at level 2, adding one per higher slot. **Eldritch Blast** fires one beam at level 1, two at 5, three at 11 and four at 17. Each ray or beam gets a separate attack, critical check, damage and concentration save as needed.
- **Fire Bolt**, **Poison Spray**, **Chill Touch**, **Starry Wisp**, **Guiding Bolt**, **Ray of Sickness**, **Ray of Frost** and **Shocking Grasp** attack one creature. See [effects that follow a hit](#effects-that-follow-a-hit). Resolve anything else on the spell card at the table.
- **Sacred Flame**, **Inflict Wounds** and **Blight** use the same target picker and one saving throw. Sacred Flame ignores partial cover. Full cover still blocks the spell. Blight uses the target’s creature type to check for an automatic Plant failure. Both spells need sight. Inflict Wounds instead checks touch range. Check creatures without a stored creature type and objects without a sheet manually.

The GM checks AC and any nearby enemies. Use **Cover and damage** for a manual natural d20, attack total and damage before defenses. Record any critical dice in the manual damage total. **Apply results** charges a single cast across all the targets.

If a hit or dart allocation allows **Shield**, the GM can **Ask players about Shield** after rolling. A player opens **React** and chooses **Use Shield** or **Pass**. Review the player's chosen slot or feature use, or pick one for an NPC with **Preview Shield**. The original rolls stay fixed. Shield blocks Magic Missile and adds 5 AC starting with the triggering hit. A natural 20 can still hit. In initiative the selected resource and Reaction are spent on confirmation and the bonus lasts until the defender's next turn. Outside initiative the confirmation covers this cast only.

## Moonbeam and watched areas

On the caster's turn in a live combat, choose **Cast on map** for a prepared Moonbeam. End any existing concentration first. Choose a slot of level 2 or higher. The spell places a five-foot radius, 40-foot high cylinder within 120 feet. Resolve the initial Constitution saves just like an instant spell. A successful cast starts concentration for up to ten rounds. A countered cast leaves no area.

- Open **Areas** in Live Table. The dashed marker starts private to GMs. **Show beam on map** shares its current and future positions with every seat able to read that map, including coordinates in fog. It leaves fog and sight unchanged. Check dim light and shape-shifting effects at the table.
- On later turns of the caster, aim a new point up to 60 feet away and choose **Move beam · Magic action**. This costs the action and keeps the same duration and slot. The GM can see creatures swept by the move. End concentration on the caster's sheet to stop the beam.
- For a trap or environmental hazard, [watch a saved area template](../dogfood/area-templates.md#watch-a-hazard-in-combat). The template keeps its audience. Its watch and saves stay private to GMs.

Open **Area saves** when a creature enters, the beam passes over it or its turn ends inside. Each affected D&D sheet prompts at most once per turn per area, except in Grease, which asks on every entry and again at the end of the turn. A checked movement plan can cross an area without stopping there. A direct drag only reports entry if it lands inside. Verify the original contact and cover, including creatures that have since moved. The map shows their current positions. **Review saves** checks current sheets and rolls only new checks. Use **Apply saves**, **Adjust or refresh saves** or **Skip this contact**. If the turn or sheet changed after review, review again. Unchanged formulas keep their dice.

Resolve contacts before ending combat, changing the map scale or background, ending concentration or editing the source template. These changes can end a watch and retire outstanding prompts. A combat can have 16 active watches. One watch queues up to 24 contacts or 96 affected sheets, with at most 48 per contact. Check missed saves manually if warned about capacity.

Watches, shared beam positions and saved reviews remain on the original server across reloads. They do not travel in campaign archives. Existing templates and character data do travel. After importing, re-arm template watches and check concentration on the sheet. Track any remaining beam manually without spending the slot again.

## Scope and records

- Supported instant save areas include Acid Splash, Burning Hands, Shatter, Fireball, Lightning Bolt and Cone of Cold. Spheres center at ground level. Cones and lines follow the direction from the caster at its elevation. On projected grids use spheres or cylinders. Use [manual templates](../dogfood/area-templates.md) for other geometry and manual adjudication.
- A save area affects a sheet once even if multiple linked tokens overlap. Plain art has no HP. More than 48 affected sheets or 16 eligible reactors requires manual resolution.
- A player may propose a cast for their own character. Only a GM or owner with map, private sheet, combat and chat permissions can resolve it. Only the GM review includes hidden targets, saves and rulings. Private receipts report the caster's costs and visible hits, or the reactor's own costs and outcome.
- A submitted request persists on the game server for up to 30 minutes, including a rolled review and reaction choices. The campaign accepts up to 24 requests. Pending requests do not travel in campaign archives. The browser stores the resolution preference and recovers an unfinished GM note for the same seat and request. Unsubmitted placement and unsent ruling controls are temporary.

## API

Send `POST /api/v1/campaigns/{campaignId}/area-spells` with an `Idempotency-Key`, or call `client.areaSpell(campaignId, command, idempotencyKey)`. Use the same key to retry the same command. Include `expectedUserId` on every command and read the seat's projected `areaSpells` from the campaign snapshot after `areaSpell.updated`.

| Action | Inputs |
| --- | --- |
| `aim` | `aim` contains scene, token and spell item IDs, a map pixel point, `slot` (0 for cantrips, 1–9, `"pact"` or `"feature"` for a server-verified use at base level) and current scene, token, sheet and item revisions. |
| `invite` | The GM supplies eligible player `actorIds`. For Shield after a hit, also set `reaction` to `"shield"`. |
| `react` | Send the invited `actorId`, the offer’s optional `reaction`, an offered casting option or `"pass"`, and the offer's `invitedAt` as `expectedUpdatedAt` so independent replies can cross. |
| `roll` | Supply `rulings` and `applyNow`. With `false`, read the saved result from the GM review before applying. |
| `apply` | Commit the reviewed result against its verified inputs. |
| `cancel` | The original caster's seat or a GM can withdraw the pending cast. |

For Meteor Swarm and Fire Storm, send the first center as `aim.point` and the remaining centers as `aim.morePoints` in scene pixels. Split damage uses `review.components` for formulas, `rulings.components` for shared amounts and `rulings.targets[].components` for individual after-save amounts. Each entry uses `damageType` and `amount`. A returned impact distinguishes the incoming and adjusted damage by type. A Sunburst impact can report `condition` as `blinded`, `immune` or `manual`.

For directed spells, including single-target saves, include `aim.assignments` with each visible `tokenId`, its `expectedUpdatedAt` and its `count`. Use the first token's center for `aim.point`. A single save takes exactly one assignment with `count` 1. Its `review.targets` entry supplies a save formula and indicates any automatic failure or exemption from partial cover. A rolled `result.shieldTargets` lists eligible characters. Supply approved `rulings.shields` in a new `roll` using the same review. Even with `applyNow`, check for a `rolled` receipt and confirm eligible defenses before `apply`.

For Wall of Fire, send the first end as `aim.point` and the second as the only entry in `aim.morePoints`, or set `aim.ring`. `aim.flip` moves the heat to the other side. For Misty Step, Conjure Animals and Spiritual Weapon, `aim.point` is the landing point. An `aim` for a spell without a roll returns an `applied` receipt. Impacts can include `condition`, `note` and `pushed`.

All commands after `aim` include the request's `id` and `expectedUpdatedAt` from the latest snapshot, except for the invitation revision described above. See [command and receipt types](../../packages/api-contracts/src/area-spells.ts) and the [two-seat walkthrough](../../tests/e2e/area-spells.spec.ts).

### Combat areas

Use `POST /api/v1/campaigns/{campaignId}/combat-zones` or `client.combatZone(campaignId, command, idempotencyKey)` as an authorized GM. Supply an `Idempotency-Key`, `expectedUserId`, `expectedCombatUpdatedAt` and `expectedSceneUpdatedAt`. Read `combatZones` from the campaign snapshot on `combatZone.updated`. A shared area projects only its watch ID, scene ID, center point and, for a lingering spell, `spell` with its ID, shape and the piece it follows. Only the GM projection includes the source, timing, revision and pending contacts.

| Action | Inputs |
| --- | --- |
| `arm` | `combatId`, `sceneId`, `annotationId`, `timing` (`"enter"`, `"end"` or `"both"`) and `half`. |
| `disarm` | Stops watching a template. End concentration on the caster to end a beam. |
| `share` | `shared` toggles the visibility of a beam or lingering spell. |
| `move` | `point` in map pixels and `expectedActorUpdatedAt` for the caster. |
| `review` | `triggerId` and `rulings`, including an explanation of manual results. |
| `apply` or `skip` | `triggerId` of the pending contact. Only a reviewed result can be applied. |

All except `arm` also require the watch `id` and the review's `updatedAt` as `expectedUpdatedAt`. On conflict read the current snapshot and check the contact again. See the [command and receipt types](../../packages/api-contracts/src/combat-zones.ts).
