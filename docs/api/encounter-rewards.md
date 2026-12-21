# Distribute encounter rewards

A GM can settle an active or recently ended D&D encounter from **Combat → Encounter rewards**. The suggested XP comes from defeated hostile combatants with listed monster XP. A downed hero still participates. Summons and familiars do not add XP or claim a share. Two defeated monsters with the same stat block count separately.

1. Uncheck foes that do not count. XP already awarded in this encounter is deducted from the suggestion. Enter a total to replace the suggestion, or enter zero for a milestone game.
2. Choose the recipients and total gold. The form selects participating PCs when available and lists other eligible characters. Every selected character receives the same number of whole XP and gp. The remainder stays unallocated.
3. Choose **Add item** for each stack. Enter a quantity and the weight of one item in pounds. Assign it to a selected hero or the party stash. The first shared stack can create the stash. The server checks existing capacity and the destination inventory.
4. **Review split** checks the latest sheets and shows who will be ready to level up. Review the shared note and item names for spoilers. **Distribute rewards** records the awards and updates inventories together. Open an eligible character to [plan advancement](./character-progression.md).

The working draft stays on the GM’s device under the current campaign, membership and combat. Opening the dialog fetches current data. Review sends the draft to the server without awarding anything. The GM sees opponent names and personal XP totals. The combat record includes recipients, awards, the note and loot names. The guided split is available once per combat. Quick awards remain available for additional objectives.

An approved character keeps that decision when a GM with the permissions below grants only XP or gold, including through quick awards. Assigning an item to that character or editing a balance directly still makes the review stale. A reward cannot renew a stale or pending review.

## API

Use `client.encounterRewards(combatId, command, idempotencyKey)` or `POST /api/v1/combats/{combatId}/dnd/settlement`. Supply an `Idempotency-Key` and an active owner, GM or assistant GM seat with `combat.manage`, `campaign.update`, `actor.read`, `actor.readPrivate`, `actor.update` and `token.reveal`. Each recipient must also be readable and editable by the GM.

```json
{
  "action": "preview",
  "expectedUserId": "usr_gm",
  "expectedUpdatedAt": "2026-12-20T12:30:00.000Z",
  "split": {
    "recipientActorIds": ["act_mira", "act_kit"],
    "totalGp": 41,
    "items": [
      { "name": "Silver telescope", "quantity": 1, "weightLb": 1.5, "recipientActorId": "act_mira" },
      { "name": "Amber bead", "quantity": 3, "weightLb": 0.01 }
    ],
    "note": "The old watchtower"
  }
}
```

An empty `split` requests the current suggestion. Use `omitCombatantIds` to exclude defeated opponents and `totalXp` to override the result. Select up to 100 recipients and 50 stacks. Amounts are whole numbers up to one billion. A stack accepts 1–999,999 items.

Check `blockers` and review the returned totals. To apply, send the same split and revision with `action` set to `distribute`, the returned `previewKey` and a fresh idempotency key. On a lost response, retry that **same** distribution with the **same** key. Changing the combat or a covered sheet invalidates the review. Refresh and review again on a conflict. A table safety pause blocks distribution.
