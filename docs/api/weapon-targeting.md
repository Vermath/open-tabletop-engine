# Check a weapon attack on the map

In **Actors → Actions**, choose a weapon attack, choose another D&D character on the current gridded map, then turn on **Check range and cover**. If a sheet has several pieces, choose the attacker and target on the map. You can mark one target first to select that piece. A thrown melee weapon such as a javelin also offers **Weapon attack type**.

Read the distance, reach or range, and cover before continuing to final review. Turn on **On-hit damage** where available to review both parts of a strike. Screen readers announce **Roll damage on a hit**. The host checks the map again before applying a prepared strike and before approving a pending one. If a participant, weapon, map or relevant permission changes, review again. A failed check spends no action or ammunition.

A new guided character with starting weapons has one equipped for the first encounter. To use a different weapon, open **Actors → Loadout** and check **Equipped** for it. Check the ammunition link if the weapon needs one.

## Savage Attacker

On your turn, choose one enemy in combat. If your character has **Savage Attacker** and you are using an equipped weapon, turn it on alongside **On-hit damage**. You can also wait until the attack hits and select the feat on the matching damage card when you apply the effect.

The host rolls the whole weapon damage pool twice. A critical hit doubles the weapon dice in each pool. The review shows both totals after Great Weapon Fighting, when applicable, and keeps the higher one. A tie keeps the first. Only the kept roll appears in the roll history, with its original dice. Resistance and other defenses apply once to the kept damage.

A miss, including one caused by Shield, spends no use. A pending hit holds the choice until the GM approves or rejects it. Approval uses the feat once for the turn, including across Extra Attack and Action Surge. Rejection releases the choice. For weapons with extra damage dice or custom formulas, resolve the feat with your GM and handle any riders separately.

## What the host checks

- One cell represents 5 feet. Diagonal neighbors count as adjacent on a square grid. A larger square piece uses the nearest occupied square. On hexes and projected grids the host uses cell centers. Use the greater of horizontal and vertical separation.
- Melee weapons reach 5 feet or 10 with Reach. Ranged and thrown weapons use the listed range. Between the first and second numbers the attack has Disadvantage. Beyond the second number it is blocked.
- Monster attacks use the selected stat block’s reach or range. If the attack offers both, choose **Melee** or **Ranged**. Special restrictions such as a required form need a manual ruling.
- The host checks five paths from the attacker to the target. No clear path means total cover. One clear path gives +5 AC, two or three give +2 AC. A GM’s saved cover ruling for this exact direction takes precedence. An active Shield spell still adds +5 AC.
- Each creature uses its own sight. An unseen target gives Disadvantage and an unseen attacker gives Advantage. Attacking a Prone creature within 5 feet gives Advantage, otherwise Disadvantage. A visible, opposing, capable creature within 5 feet that can see the attacker imposes Disadvantage on ranged attacks. A hidden or neutral piece needs a table ruling.
- A hit against a Paralyzed or Unconscious target within 5 feet becomes a critical hit. The attack must still hit and protection against critical hits still works. Without the distance check the table must adjudicate this rule.
- Multiple sources of Advantage and Disadvantage cancel when both occur. These checks also apply at the instant of an [opportunity attack](opportunity-attacks.md), which requires seeing the mover.

Use **GM ruling for this attack** for an exception. The GM chooses the final roll mode, ignores reach, range and cover for this one attack, and keeps ordinary numeric bonuses, defenses and costs. Changing the attack type or moving a piece clears this exception. Review unusual sizes, special abilities and unmarked terrain at the table. Leaving the check off uses the ordinary sheet workflow.

## Respond to a hit

When a combined strike hits in combat and the defender can react, the strike waits for a response. On the live table select **Defense** or open **Combat → Pending GM Confirmation**. The defender’s owner and the GM can see the available choices. If other actions also need approval, the GM sees a single **Review** button with the combined count. Players see only their own unanswered defenses in that count.

- **Shield** uses one of the defender’s available spell slots, Pact Magic slots or granted uses. It adds +5 AC until the start of their next turn. The host checks the original attack against the new AC. The card warns when the die guarantees a hit, such as a natural 20. Shield can still protect the defender from later attacks.
- **Uncanny Dodge** halves attack damage for a level 5+ Rogue who can see the attacker. Confirm sight when sending the response.
- **Deflect Attacks** rolls the reduction shown for a level 3+ Monk against bludgeoning, piercing or slashing damage. From Monk level 13 it applies to other damage types too. Resolve any redirection separately.
- **Pass** keeps the Reaction and accepts the original hit.

Choose once and send the defense. The attacker’s **Resources** toggle only applies to the attack. The defense card shows the defender’s separate Reaction and any cost for Shield. The GM can use **Rule for the defender** to answer on a player’s behalf. Only the first answer applies. The GM reviews the outcome and chooses **Confirm** to apply it or **Reject** to cancel. The pending strike changes no hit points and spends no slots or Reactions before confirmation. If the map or sheets change and the strike is stale, reject it and review a new attack.

If the GM sees **Action confirmed** with a refresh warning, the hit has already been resolved. Select **Retry** while still in Combat. The table reloads the result and checks whether **Undo last D&D rules change** is available. This retry cannot spend a second slot or repeat the attack.

Resolve the current review first. Changing the turn or rejecting an older action expires the current review. If a new review arrives while the GM is changing turns, the table pauses and opens **Combat**. The GM can resolve it or choose the turn control again to move on. Undoing a confirmation restores an expired review. Reject that entry and prepare a fresh action to try again.

When a player rolls damage separately after a hit, the same hit cannot be rolled again while its GM review is current. If either side changes equipment, reject the outdated request and review the action again. Pending damage from older versions may also require a fresh review.

## API

Pass optional `weaponTargeting` on the existing D&D actor roll request. Supply exactly one other target actor, `sceneId`, `sourceTokenId`, `targetTokenId`, and the three corresponding revisions in `expectedSceneUpdatedAt`, `expectedSourceUpdatedAt` and `expectedTargetUpdatedAt`. Optional `mode` is `melee`, `thrown` or `ranged`. A GM can include `ruling` set to `normal`, `advantage` or `disadvantage`. Omit it to apply the map checks.

The authenticated seat must be able to use the acting character and see both pieces. The host derives all distances, cover, sight and roll modes. Invalid choices and blocked attacks return 400, unavailable pieces or unauthorized rulings return 403, and expired revisions return 409. A preview does not roll dice. Use the same selection for preparation and commit the returned prepared key once. Retry a failed transfer with the same idempotency key and request body.

For an unanswered `CombatAction.defense`, send `POST /api/v1/combats/{combatId}/actions/{actionId}/defense` with an `Idempotency-Key`, `expectedUserId`, the combat’s `expectedUpdatedAt` and a `choice` of `shield`, `dodge`, `deflect` or `pass`. For Shield include a `slot` from `defense.shieldSlots` (a number, `pact` or `feature`). Review the revised pending action before GM confirmation.
