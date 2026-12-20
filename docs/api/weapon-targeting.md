# Check a weapon attack on the map

In **Actors → Actions**, choose a weapon attack, choose another D&D character on the current gridded map, then turn on **Check range and cover**. If a sheet has several pieces, choose the attacker and target on the map. You can mark one target first to select that piece. A thrown melee weapon such as a javelin also offers **Weapon attack type**.

Read the distance, reach or range, and cover before continuing to final review. Choose **Roll damage on a hit** where available to review both parts of a strike. The host checks the map again before applying a prepared strike and before approving a pending one. If a participant, weapon, map or relevant permission changes, review again. A failed check spends no action or ammunition.

## What the host checks

- One cell represents 5 feet. Diagonal neighbors count as adjacent on a square grid. A larger square piece uses the nearest occupied square. On hexes and projected grids the host uses cell centers. Use the greater of horizontal and vertical separation.
- Melee weapons reach 5 feet or 10 with Reach. Ranged and thrown weapons use the listed range. Between the first and second numbers the attack has Disadvantage. Beyond the second number it is blocked.
- The host checks five paths from the attacker to the target. No clear path means total cover. One clear path gives +5 AC, two or three give +2 AC. A GM’s saved cover ruling for this exact direction takes precedence. An active Shield spell still adds +5 AC.
- Each creature uses its own sight. An unseen target gives Disadvantage and an unseen attacker gives Advantage. Attacking a Prone creature within 5 feet gives Advantage, otherwise Disadvantage. A visible, opposing, capable creature within 5 feet that can see the attacker imposes Disadvantage on ranged attacks. A hidden or neutral piece needs a table ruling.
- Multiple sources of Advantage and Disadvantage cancel when both occur. These checks also apply at the instant of an [opportunity attack](opportunity-attacks.md), which requires seeing the mover.

Use **GM ruling for this attack** for an exception. The GM chooses the final roll mode, ignores reach, range and cover for this one attack, and keeps ordinary numeric bonuses, defenses and costs. Changing the attack type or moving a piece clears this exception. Review unusual sizes, special abilities and unmarked terrain at the table. Leaving the check off uses the ordinary sheet workflow.

## API

Pass optional `weaponTargeting` on the existing D&D actor roll request. Supply exactly one other target actor, `sceneId`, `sourceTokenId`, `targetTokenId`, and the three corresponding revisions in `expectedSceneUpdatedAt`, `expectedSourceUpdatedAt` and `expectedTargetUpdatedAt`. Optional `mode` is `melee`, `thrown` or `ranged`. A GM can include `ruling` set to `normal`, `advantage` or `disadvantage`. Omit it to apply the map checks.

The authenticated seat must be able to use the acting character and see both pieces. The host derives all distances, cover, sight and roll modes. Invalid choices and blocked attacks return 400, unavailable pieces or unauthorized rulings return 403, and expired revisions return 409. A preview does not roll dice. Use the same selection for preparation and commit the returned prepared key once. Retry a failed transfer with the same idempotency key and request body.
