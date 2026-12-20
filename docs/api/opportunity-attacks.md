# Resolve an opportunity attack before moving

In a D&D combat on a grid, the active creature can ask the GM to check [a planned move](../dogfood/movement-planner.md). This is optional. A review never moves a piece. Ordinary dragging, group moves, ruler moves and gridless maps still use table rulings.

1. Choose **Plan move**, select a destination and choose **Pause for reactions**. The active character’s player chooses **Request GM review** to share this route with the GM. A GM planning the move can choose **Check this route** directly. The planner’s warning about nearby visible opponents is an estimate. You can ask even without a warning.
2. The GM opens **Reactions** at the live table. Check whether the mover provokes an attack. For Disengage, teleportation or movement imposed without using the mover’s movement, Action, Bonus Action or Reaction, pick the reason and **Finish without rolling**. You can also pass or handle the attack manually.
3. Choose the attacker and one melee strike. The highlighted point marks the last position within reach. The attack happens there, just before the indicated step. Resolve earlier attacks first. Applying a later step passes earlier opportunities. Several creatures can react at the same step.
4. If another player owns the attacker, ask before spending their Reaction and check the agreement box. Choose any additional Advantage or Disadvantage and **Roll and review**. The server applies the normal attack modifiers and shows the kept die, AC, outcome, damage after defenses, temporary HP and any concentration save. Review even a miss.
5. Spend the Reaction to apply this exact roll, or choose **Discard roll and finish** to leave it unapplied. A spent Reaction becomes available at the start of the attacker’s next turn. Check any remaining attacks. Spending a Reaction and applying its damage share one undo, subject to the normal revision checks.
6. Check that the mover can still continue. A creature that falls stays at its original position until the GM adjudicates where it stopped. To continue, return to the planner, acknowledge any visible threats and choose **Confirm move**. Changing or cancelling a route or undoing a move leaves spent Reactions in place.

## Scope of the ruling

The host checks the active turn, approved sheets, current map, route and movement rights. It considers living, opposing combatants on that map with a Reaction available. Sight comes from each creature, including its senses and blocking walls. The GM’s ability to see the whole map gives no extra sight. Reach uses 5 feet per grid cell, vertical separation and diagonal adjacency on square grids. The host offers the first qualifying exit for each eligible strike.

Supported attacks include an equipped melee weapon outside a container, a damaging Unarmed Strike and individual melee attacks with explicit reach on a creature’s sheet. If a monster can use an attack in melee or at range, only the melee reach counts. The host applies [cover and visible conditions](weapon-targeting.md) at the last position in reach. For example, Prone gives the attacker Advantage at 5 feet, but Disadvantage at 10 feet with a glaive. An active Shield spell adds 5 AC. Check movement exceptions, weapon mastery, riders and special abilities at the table. Resolve grapples, shoves, recharge actions, form restrictions, neutral creatures and unlisted attacks manually. Reviews with more than 48 potential observers or 96 choices require a manual ruling.

Only GMs with the required permissions receive opponents, weapons and roll previews. The requester sees their pending request even when nobody can react. Applied changes to HP, combat and conditions use the usual sheet and tracker permissions. The detailed review stays private. The acting GM receives a private chat receipt and the host records the dice and audit entry.

## Recover a review

Closing the dialog leaves the request open. **Reactions** opens it again, including the same reviewed dice after a reload or host restart. The mover can **Withdraw request** if the GM is away. While paused, **Close planner** or Escape leaves the request open and preserves any route draft saved on this device. After withdrawal or resolution, reopen **Plan move** on that piece and use **Resume plan** if the draft is still current.

A changed map, turn, weapon, creature or permission can invalidate an attack. Finish without applying the roll, check the current situation and request a new review if needed. Previously applied strikes remain in force. Pending reviews expire after 30 minutes and stay out of campaign archives. Reopen the table to refresh an expired request if the connection was interrupted.

## Integration

Use `client.opportunityAttack(campaignId, command, idempotencyKey)` or `POST /api/v1/campaigns/{campaignId}/opportunity-attacks`. Every command requires `expectedUserId` and an `Idempotency-Key`. Reuse that key only to retry the identical command. Read the seat’s `opportunityAttacks` from the campaign snapshot.

| Action | Required values | Result |
| --- | --- | --- |
| `review` | `sceneId`, `expectedCombatUpdatedAt`, `move` with the complete single-token planned movement request | `requested` |
| `roll` | Review `id`, `expectedUpdatedAt`, zero-based `option`, `mode` and `ownerAgreed: true` for a player-owned attacker | `rolled` |
| `apply` | Review `id`, `expectedUpdatedAt` | `remaining` or `applied`, with the undo descriptor |
| `dismiss` | Review `id`, `expectedUpdatedAt`, `reason` | `closed` |

Use the current revision from your own snapshot. A player can request a review for a character they own and withdraw their own request with `reason: "cancel"`. Only a GM or campaign owner with movement, private sheet editing, scene management, combat, dice and chat permissions can roll or apply. The host accepts one open request per seat and at most twelve per campaign. A stale command requires a fresh snapshot. The host rechecks permissions and recalculates the reviewed outcome before applying it.
