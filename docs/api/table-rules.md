# Table rules

A GM can connect a moment in play to character effects, a private reminder, public narration, a progress clock or a short sound. Open **Live Table → Table tools → Rules**. Each campaign can have up to 24 rules. Choose **New rule** or open an example to edit it.

## Try a watch alarm

1. In **Clocks**, add a four-segment clock named *Alarm*.
2. In **Rules**, make a new rule named *Sentries arrive*. Choose **A clock fills** and select *Alarm*.
3. Put *Bring in the guards from the east* under **GM reminder**. Put *A bell sounds in the tower* under **Public chat**. Choose a sound if desired.
4. Keep **Ask a GM first** and select **Save draft**. Check the activation preview, especially the separate **GMs only** and **Everyone** sections. **Arm rule** starts listening for the next trigger.
5. Advance the alarm to four segments. The GM sees a notification and a decision in **Rules**. **Approve and run** applies the effects together. **Skip** leaves the rule armed for another trigger.

A new rule is off until armed. By default it disarms after one successful run. **Keep armed after use** allows another trigger. A repeating clock rule needs the clock to leave full and fill again. Editing an armed rule disables it and clears its pending decision. Deleting a rule retains its recent history.

## Give a weapon a frost effect

1. Choose **Use Frostbite**. Select the wielder in **Source**, then choose their weapon under **Item, spell or action**. Leaving the source blank matches every eligible wielder.
2. Keep **A weapon attack hits**. The example chooses the first target without cold immunity. Use the recipient selector to affect every qualifying target instead.
3. Check the effects. This example deals `1d6` cold damage and reduces speed by 10 feet until the start of the wielder’s next turn. The arrow controls change the order. Each wielder can trigger it once per turn.
4. Choose **Save draft**, inspect the preview and choose **Arm rule**. The example asks the GM before it runs. A hit in combat opens a decision. **Approve and run** applies both effects. Choosing **Skip** preserves the use.
5. Check **History** for the die faces, damage after defenses and changes to the target. A missed swing, an immune target or a second use in the same turn spends nothing.

**Last stand** offers emergency temporary HP and advantage on saves for a badly hurt combatant. **Campfire blessing** grants temporary HP after a long rest. **Burning floor** appears once there is a foreground area to select. It checks for a token in that area when its turn starts.

### Design a rule

Use **Add character effects** to attach mechanics to a trigger. Choose the source, first qualifying target, all qualifying targets or a fixed character. A trigger without an acting character, such as a clock, needs a fixed recipient. An area entry can use the entering character and a gameplay event uses the acting character. An action that deals damage filters its targets to those who actually took damage.

- Each recipient must pass all tests. Check an HP percentage, available resources, conditions, damage defenses or position inside or outside a foreground area. A missing defense list or unknown position cannot satisfy a negative check.
- Set a source cost of one reaction or an amount from an existing resource. The source pays once for the group, only after at least one recipient qualifies. Limits can apply once per turn, round or combat, separately for each source.
- Apply up to six ordered effects with up to six tests on a group of at most 24 characters. A value can be a whole number from 1 to 999 or a dice pool such as `2d6+3`. Use 1–20 dice with 2–100 sides and one optional integer adjustment. Each recipient rolls separately.
- D&D supports typed damage, healing, temporary HP, resources, speed changes, temporary conditions, resistance, advantage and disadvantage. Consecutive damage effects on one recipient count as a single hit for concentration. Use full condition controls for life state, exhaustion and incapacitation. Systems with numeric `hp` or named `resources` pools containing `current` and `max` can use the basic HP and resource commands.
- A timed effect expires at the start of the source’s next turn, the start or end of the recipient’s turn, the start of the next round or the end of combat. Duration, reaction and usage limits require active initiative. Existing effects expire even if the GM later disables, deletes or pauses the rule. Renewing the same modifier refreshes its duration.

**Undo effects** reverses an eligible character batch, including its resource costs and tracker changes. **Replay effects** restores that result with the original dice. Neither operation repeats narration, sounds or clock changes. The server retains reversal data for the newest ten history entries and checks the underlying sheets, items and turn. Undo overlapping effects newest first, then undo the originating action if needed. A subsequent unrelated edit can make reversal unavailable.

## Unfinished rules

Your edits save automatically on this device for your current GM seat. Return to **New rule**, the same example, or **Edit** on an existing rule to continue. The browser copy can include private reminders. Anyone with access to the browser profile can read its unencrypted storage.

**Save draft** sends a disabled rule to the campaign for the GMs to preview. You must still review that preview and explicitly arm the rule. Device recovery never sends an approval or runs an effect. Changes to the rule, its linked definitions or its pending decision block an older edit. Review the latest version and copy anything you need before choosing **Discard draft**.

## Triggers

| When | What counts |
| --- | --- |
| On my command | After arming, open the rule and choose **Run now**. Each run requires a GM. |
| A character acts | A committed weapon hit, any hit, critical hit, miss, spell cast, resolved action, damaging or healing action, turn start or end, short rest or long rest. Optionally filter by a source, then a specific item or action. A damage follow-up never counts as another weapon hit. |
| A scene goes live | An inactive scene becomes active through direct scene activation, a level transition, a session start or a scene-changing audio cue. |
| A player token enters an area | Choose an existing foreground area. A visible player-owned token on the player layer ends a move with its center inside after starting outside on the live scene. A group move counts once. Passing through and stopping outside does not count. |
| A door opens | The chosen door changes from closed to open on the live scene. The editor identifies doors by both endpoints. |
| Combat reaches a round | A combat starts on, or advances to, a specific round from 1 through 999. Changing turns within the same round has no effect. |
| A clock fills | A GM directly sets a progress clock from below full to its final segment. |

A committed Counterspell or Shield counts as its own spell cast and action. Counterspell targets the original caster. Shield targets its caster. An attack stopped by Shield counts as a miss. A spell with multiple attack rolls can trigger a hit and a miss against the same creature, once for each applicable event. Magic Missile has no attack roll, so its darts can trigger spell and damage rules without triggering attack rules. Ongoing zones trigger damage rules when they hurt a creature, without casting the spell again.

When one action triggers several rules, automatic effects resolve before the GM receives new decisions. For example, a Shield reaction and the resulting miss can both affect the same defender. The GM sees the result of the automatic effects before deciding. A later, separate edit can still invalidate a pending decision. A healing trigger requires a real increase in current HP. A grant of temporary HP or healing at full HP does not count.

Only successful interactive gameplay commands can trigger a rule. An import, a replayed request or an effect from another rule cannot start a chain. Creating a token inside an area and arming a rule while its scene is already active have no immediate effect.

## Control and visibility

The GM sees a private reminder in the decision and in the history of successful runs. Only the exact public narration goes into chat. Use plain text up to 600 characters per field. Slash commands are rejected. Effects can also advance a different clock by one segment and play one built-in sound at half volume. Choose **Bronze bell**, **Signal horn**, **Rolling thunder** or **Magic chime**. Each listener’s audio settings still apply. Rule names, trigger details and reminders stay in the GM view.

To run without a decision each time, choose **Run automatically** in the editor, save, review the preview and explicitly allow automatic execution before arming. Automatic runs use the authority of the GM who armed the rule. A missing permission, changed linked definition or full destination clock can block a trigger and disarm the rule. Correct the issue, inspect the current preview and arm again. The server checks every effect before applying the batch.

**Pause rules** suspends all manual runs, approvals and automatic actions for the campaign. A table safety pause also stops these actions. Resume the rules and clear any safety pause when the group is ready. Triggers during either pause are skipped. Pending decisions remain available while their original conditions still hold. For instance, closing a door before approval prevents the GM from acting on that opening. **Skip** is still available.

One decision can wait per rule. Multiple matching tokens or repeated triggers cannot build an unbounded queue. **History** keeps the last 40 runs, skips and blocks, newest first. A trigger notification can be opened directly from the table or from another Table tools tab.

## API

The TypeScript client exposes `tableRules(campaignId)` and `updateTableRules(campaignId, command, idempotencyKey)`. Both use `/api/v1/campaigns/{campaignId}/table-rules`. The campaign snapshot includes `tableRules` only for authorized GMs. A `tableRules.updated` event asks those clients to refresh. Its payload carries no definitions or activity.

Access requires an active owner, GM or assistant GM with `campaign.read`, `campaign.update`, `scene.read`, `scene.update`, `token.read`, `token.reveal` and `combat.manage`. Character rules additionally require `actor.read`, `actor.readPrivate`, `actor.update` and `dice.roll`. Public narration also requires `chat.write`. The server verifies the original GM’s current account, membership and permissions at execution, as well as those of a reviewing GM.

Read the board with `GET`. Send each `POST` with an `Idempotency-Key` of 8–160 characters, the authenticated `expectedUserId` and the board’s `expectedUpdatedAt`. Use `null` as the revision before the first mutation. If delivery is uncertain, retry the same command with the original key and revision. The board retains digests for its latest 128 command receipts. A replay returns the current authorized view. A stale revision, changed preview or reuse of a key with different input returns a conflict.

```json
{
  "action": "create",
  "expectedUserId": "usr_gm",
  "expectedUpdatedAt": null,
  "rule": {
    "name": "Sentries arrive",
    "trigger": { "kind": "clock", "clockId": "clock_alarm" },
    "mode": "review",
    "repeat": false,
    "effects": {
      "notice": "Bring in the guards from the east.",
      "narration": "A bell sounds in the tower.",
      "sound": "bell"
    }
  }
}
```

| Action | Additional fields |
| --- | --- |
| `create` | `rule` |
| `edit` | `id`, `rule` |
| `arm`, `run` | `id`, `previewKey` from the rule’s current `preview.key` |
| `disarm`, `delete` | `id` |
| `approve`, `dismiss` | `promptId` from `pending` |
| `pause` | `paused` |
| `undo`, `replay` | `eventId` from an eligible history entry |

The editor and server accept only structured triggers, bounded dice and named effects. Rules cannot run scripts. A public outcome uses the normal chat, sound and [progress clock](./table-tools.md) updates. The gameplay change and its effects share a durable commit.

## Using a different game system

The MIT-licensed `@open-tabletop/system-sdk` exposes pure functions. The host supplies facts, permissions, rolls and persistence. For example, this program consumes one point of charge to restore a damaged shield.

```ts
import { gameRuleMatches, planRuleProgram, resolveRuleSteps } from "@open-tabletop/system-sdk";
import type { RuleProgram } from "@open-tabletop/api-contracts/table-rules";

const patch: RuleProgram = {
  target: "source", limit: "none",
  cost: { kind: "resource", resource: "charge", amount: 1 },
  predicates: [{ kind: "hp", atMostPercent: 50 }],
  steps: [{ kind: "heal", amount: "1d6+2" }],
};
const binding = { sourceActorId: "scout", targetActorIds: [] };
const world = {
  facts: (id: string) => id === "scout"
    ? { hp: { current: 4, max: 12 }, resources: { charge: 2 } }
    : undefined,
};
const trigger = { kind: "game", event: "turnStart" } as const;
if (gameRuleMatches(trigger, "turnStart", binding)) {
  const plan = planRuleProgram(patch, binding, world);
  if (plan.status === "ready") {
    const commands = resolveRuleSteps(patch, binding, world, plan, roll);
    // Check access and revisions, then commit plan.cost, commands and plan.uses together.
  }
}
```

Supply a trusted `roll(formula, actorId, kind)` function. Return `undefined` for unavailable facts. Timed rules also need an ordered list of turns and a stable turn ID, round and combat ID in `world.window`. Pass the last committed uses to the next plan. A skip does not consume anything. A blocked plan needs review. Resolve and commit on the host only, never from a client-supplied outcome.

## Moving campaigns

Keep campaign files private. The **Table rules (disabled)** archive collection includes GM reminders. Only authorized GMs can export or duplicate a campaign containing those definitions through the interactive routes. Copies and imports arrive paused, with each rule disabled. The archive omits authorizations, pending decisions, activity history and retry receipts. Include the linked scenes, clocks, characters and items when moving selected collections. Review links, arm the desired rules and choose **Resume rules** at the destination.
