# D&D combat at the GM seat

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
