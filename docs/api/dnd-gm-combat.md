# D&D combat at the GM seat

## Start with initiative

Place linked tokens on the scene. Open **Combat → Review combatants**, select the participants and choose **Roll for characters without totals** to roll the blank D&D character entries. Enter a final number to keep a player’s own roll, including zero. The separate server roll option covers NPCs and monsters. Unlinked pieces need a total. **Use the reviewed order** keeps the list in your chosen order instead of sorting it by initiative.

Try a level 1 Rogue with Dexterity 17 and the Criminal background. Alert adds proficiency (+2) to Dexterity (+3), so the sheet and host both use `1d20+5`. Mark **Surprised** to take the lower of two d20s. A level 7 Barbarian with Feral Instinct would cancel that disadvantage. Having several sources on one side never breaks a tie between advantage and disadvantage.

- The calculation includes eligible equipped items on the bearer. The GM still checks who is nearby for an allied benefit. Agree on any Alert initiative swap with the other player and enter the exchanged totals manually.
- The host posts the dice and total in chat. Rolls for hidden tokens, the GM layer and scenes with linked floors stay GM-only. The tracker continues to respect each seat’s view of the floor. Rolling NPC initiative again leaves character totals unchanged.
- Starting a combat still requires any character approvals configured for this campaign. A GM rolling for a character needs sheet access and permission to roll dice.

## Check a monster from an older campaign

New placements use the updated SRD 5.2.1 stats. Existing actors keep their sheets. When **Review SRD defenses** appears on a stock monster, expand it to compare the proposed immunities, resistances and vulnerabilities with the sheet. Choose **Update defenses** to apply just those entries. Current hit points, conditions, equipment and other edits stay in place. Monsters with custom defenses need a manual comparison.

For a Giant Goat, use **Charge** only when it moved at least 20 feet straight toward a Large or smaller target immediately before the hit. Confirm this for each target. An ordinary Ram deals `1d6 + 3`. A qualifying charge adds `2d4` and Prone.

## Let the AI run the monsters

Turn on **Let the AI play the monsters** while starting a fight, switch them on later in **Combat**, or ask the AI agent to start one. The server then plays every D&D creature that has no player: it moves into range, attacks, rolls saves, takes opportunity attacks and ends the turn. It also confirms what players do, so nobody waits for the GM. Monsters never walk out of the reach of a hero who still has a Reaction, so the fight doesn’t stop for an opportunity attack. One that is surrounded and wants to flee Disengages. Take the monsters back whenever you like. It needs a map with a grid, because it has to measure distances.

| Style | How the monsters fight |
| --- | --- |
| Gentle | They go easy. Good for new players. |
| Fair | A tense fight that sensible players win. This is the default. |
| Tough | They play to win. |

- With an AI provider, each round gets a short plan: who goes for whom, and what they shout. The dice, damage and rules stay on the server. Without a provider, or when an answer is late, the monsters still fight.
- The server acts with the seat of the GM who switched it on and stops if that GM loses permission. Everything it does is in chat and the combat history, and can be undone.
- Rolls, saves and lines of a monster stay with the GM while it is hidden, or while anyone at the table can’t see it on a map with floors.
- It stops and says why when something needs a ruling.
- During a creature’s turn, walking back costs as much as walking out. Undoing the step gives the distance back: send the `undo` command from the move’s answer, or `"undo": true` with `x` and `y` on the token.
- `POST /api/v1/combats/{combatId}/monster-pilot` takes `enabled` and `style`. `POST /api/v1/combats/{combatId}/end-turn` lets whoever is up finish their own turn. Both need an `Idempotency-Key`.

## Multiattack

Select a monster token during its turn and open **Actors → Actions**. **Multiattack** shows the creature’s routine and lets you choose one part at a time. Check the target before each review. The first committed choice spends one Action. A miss still counts. You may change targets, use a Bonus Action or move between choices.

Try a Brown Bear against two nearby enemies. Pick **Bite Attack**, select the first enemy and check **Roll damage on a hit**. Review and commit. Pick **Claw Attack** against the second enemy. Review its damage separately on a hit and check the target’s size before applying Prone. The panel offers follow-ups for the selected target. When two attacks qualify, select the matching hit.

- The host checks fixed combinations, mutually exclusive attacks and replacements. A Young Brass Dragon may trade two Rends for Sleep Breath. A Clay Golem’s third Slam requires Hasten this turn. The Draconic Spirit gets one breath and half the reviewed spell level in Rends, rounded down.
- A named spell replacement such as **Declare Guiding Bolt (level 2)** records the choice. Check availability, resolve the actual spell at the table and handle eligibility such as grapples or shape changes.
- Variable Hydra heads, custom variants and older actors with changed or missing source actions require a table ruling. Saved stat blocks stay intact. Add a fresh copy from the current catalog to get a corrected routine.

The private sheet’s derived `data.monsterMultiattack` lists the opening options. Send a normal actor roll with a listed `rollId` and target. A committed or GM-approved turn records `resolution.action.ledger.uses[].multiattack` with the source, committed `picks`, eligible `next` roll IDs and maximum `remaining` choices. A separate hit or damage review still uses the normal continuation and revision checks. No client-supplied attack count or summary grants extra uses.

## Hits with two damage types

After a Giant Spider hits, select **Bite Damage** for that target. The sheet shows `1d8+3 piercing + 2d6 poison`. Turn on **Apply action effect** and review the roll. **Before defenses** shows how the dice split. Against a target with poison immunity and piercing resistance, a roll of 7 piercing and 5 poison deals 3 damage. A critical doubles both dice pools and keeps the flat +3.

The same flow works for 89 attacks across 85 SRD stat blocks. The server checks the original attack against the catalog and records both amounts in `resolution.action.metadata.damageBreakdown`. Confirmation reuses the reviewed dice. Older sheets qualify when the original action still matches. The separate attack and damage steps let the GM check the hit first.

When a player sends the roll for approval, **Combat → Pending combat actions** shows the GM the rolled amounts, the defenses that applied and the target’s HP change. If equipment changes before confirmation, reject the outdated request and review the damage again.

If the action needs a save or another ruling, uses a modified formula, or lacks a verified split, roll the damage and use **Reviewed typed damage** to enter each amount. The combined total alone cannot establish what an immunity blocks.

## Recharge

Try the Ape’s **Rock Attack**. A hit or miss spends Rock during combat. Review the damage separately on a hit. At the start of the ape’s next turn, **Combat** shows the GM a d6 roll. A 6 brings Rock back. Choose **Verify die** to check the saved result against its recorded seed.

The host checks each spent d6 power whose charge matches a current stat-block action. This includes opening turns in a new fight. A failed check waits for the next round. Stepping back and forward in the same round, retrying a request or reloading a sheet gives no extra chance. A Short or Long Rest restores these powers. Daily and rest-only counters keep their own schedules.

To honor a physical die instead, go to **Actors → Actions** on the monster’s turn. Choose the spent power, open **Use a table roll** and select the d6 result. A successful ruling recharges and spends that power when you confirm the reviewed action. Closing the choice before review cancels the ruling. You cannot use it to spend a power twice this turn. The original roll remains verifiable.

The manager needs actor edit, private-sheet and dice permissions. The roll log is GM-only. The current check and availability are part of the private actor record. A reviewed actor roll accepts an integer `rechargeCheck` from 1 to 6 for the table ruling. Custom recharge rules outside the supported ranges require manual resolution.

## Legendary turns

Add an SRD monster such as an Aboleth to the initiative order. Open **Combat** and advance past another creature's turn. Choose one of the listed options in **Between-turn legendary actions**. If the monster itself is up next, open **Last chance before recharge** as the current creature finishes, before clicking **Next turn**. This gives even a two-creature fight a window.

- On the first use, a monster with a larger lair pool offers **In lair**. This choice lasts for this encounter. Uses refresh at the start of the monster's own turn. Stepping back and forward in the same round cannot refill them again.
- Record one listed choice per eligible turn. Manual entry permits a different cost for table rulings. Options with an explicit once-until-next-turn restriction become available again on the next refresh. Defeated or incapacitated monsters cannot spend.
- For a supported strike, choose **Resolve**, an attack target and the roll mode. Check reach, cover and conditions at the table. **Spend 1 and roll** checks sheet AC, handles natural 1 and 20 and critical-hit protection, and rolls damage with separate damage types. The result is private. A miss spends the use too.
- Review the hit separately before applying it, including resistances, concentration and temporary HP. Closing the result or advancing without applying it leaves HP unchanged. A refresh can recover recent rolls in **Combat audit**. Applying damage and reversing a damage application are separate from spending the legendary use.
- The supported SRD options are Lash, Pounce, Tail Swipe, Arcane Prowl, Deathless Strike and Necrotic Strike on matching bundled stat blocks. Movement, grapples, curses and other riders still require a ruling. Modified attacks, other choices and unstructured prose stay manual.

### API

Read the manager's `legendaryActionPrompts` and `turnPresentation.legendaryAction` on the current combat. The latter is computed at read time. Send `POST /api/v1/combats/{combatId}/legendary-actions/{actorId}/spend` with an `Idempotency-Key`, `promptId`, `optionName`, `cost`, `expectedActorUpdatedAt` and `expectedCombatUpdatedAt`. A spend requires `combat.manage` and `actor.update`. Reuse the same key and body for a lost response.

The optional first-use `inLair` flag selects an available alternate pool. To roll, choose an exact name from the selected option's `strikes` and send `strike` with `name`, `targetActorId`, `expectedTargetUpdatedAt` and `mode` (`normal`, `advantage` or `disadvantage`). This also requires `actor.readPrivate` and `dice.roll`. The host checks all three revisions before spending. `use.strike` contains the attack dice, total, AC, outcome and any rolled damage components. No HP changes until a separate typed damage review is committed.

## Lair actions and regional effects

Open **Combat → Lair & regional mechanics**. Try **Use flood example** or write a name and description. Choose manual timing or a recurring round start, round end or initiative count. Leave **First round** blank to start in the round you save it. Choose **Add choice** for each alternative. A GM's unfinished editor stays with this seat, browser address and encounter when device storage is available. Saving publishes the definition to the host. If another GM changed or deleted the same rule, you can keep your edits as a new private draft.

**GM only** keeps the definition, triggers and combat audit entries private to combat managers. **Public** shares the entire current definition, including all alternative descriptions and formulas. Recorded uses retain the visibility they had at trigger time. A later change to public does not publish old private uses. Earlier public uses remain visible even if a mechanic is later hidden or removed. Trigger history retains the last 100 uses across mechanics.

A due reminder appears near the top of the combat tracker. Click it to jump to the rule. The host uses the full initiative order and skips defeated entries. Initiative timing is before the first live turn at or below the count, or after the last live turn if everyone beat the count. A trigger clears this round's reminder. The GM can still trigger manually, including a deliberate repeat.

For damage, enable **Offer a damage review** on a choice. Use a fixed amount for individual full, half and skip rulings, or a simple positive dice expression such as `2d6+3` for one shared roll. Triggering records the choice without changing a sheet. An authorized GM can copy map targets or select recipients in the resulting damage review. No one is selected by default. Review the defenses and final HP before applying. Resolve movement, saves and other story effects at the table.

### Environment API

Create, edit, delete and trigger through the existing [environment mechanics routes](rest.md). Each write needs `combat.manage`, the current combat's `expectedUpdatedAt` and an `Idempotency-Key`. Up to 20 options can include `damage` with `formula` and `damageType`. Use the returned option id on subsequent edits and as `optionId` when triggering. Trigger receipts retain a snapshot of the option and its damage settings. `turnPresentation.environmentActions` contains manager-only reminders with `mechanicId` and `when` (`before` or `after` the current turn). It is computed on read. The ordinary typed damage preview and commit check authorization separately.

## Familiars, steeds and dragons

1. On the caster’s sheet open **Actions**, choose **Find Familiar Effect** and check the spell slot or ritual. Leave **Review familiar placement** checked to include a token. The checked action opens **Compendium → Summons, transformations, and companions** for review before anyone spends resources. Uncheck it to resolve just the spell.
2. Choose a form, spirit type and name. A player without placement access can choose **Draft request to GM**. Read the private draft in Chat and send it when ready. An existing draft stays intact. This request spends nothing. The GM opens the same caster’s action independently and checks the payment and placement.
3. Select a token scene and coordinates. On a square grid, **Set position beside** suggests a clear footprint by the caster if one is available. Check the actual range, obstacles and size. Enter the familiar’s own initiative in combat. **Preview lifecycle** then **Confirm reviewed lifecycle** applies the reviewed action and placement together.
4. The caster’s active owner can control the token and **Dismiss** the creature in Compendium. Dismiss an active familiar or steed before replacing it. Permanent dismissal removes the token and leaves a record of the persistent companion. Adjudicate temporary pocket-dimension dismissal at the table.

The ordinary familiar choices use the bundled challenge 0 Beasts, without attacks. Check the incense cost at the table. **Wild Companion** uses a Fey form. Dismiss it after the caster’s Long Rest. Separate class exceptions to familiar attacks require a ruling.

**Find Steed** and **Faithful Steed** offer three spirit types with the corresponding Slam damage. For a Draconic Spirit, choose the breath damage type. Its defenses and Rend use the reviewed stat block. Use [Multiattack](#multiattack) on its turn. Check breath targets and the caster’s shared Resistance at the table. The steed’s Life Bond, mounted movement restrictions and special bonus actions also require manual adjudication. Dismiss the creature if it drops to 0 HP.

### API

To place an ordinary familiar, include `controlledCreature: {}` or a scene and token in the actor roll preparation. Omitting it keeps spell-only casting. When `controlledCreatureHandoff.forms` is present, take the reviewed prefill and select one form’s complete `data` for `actor.data`. Its `monster.statBlock.creatureType` must be one of that form’s `types`. The actor may be renamed. The host validates the stored choices again at preview and confirmation, including any caster-linked resource or combat revisions. The optional `action.payment` describes tracked spending. Prepared keys belong to one account and must never be sent in a placement request.
