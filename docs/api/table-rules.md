# Table rules

A GM can connect a moment in play to a private reminder, public narration, a progress clock or a short sound. Open **Live Table → Table tools → Rules**. Each campaign can have up to 24 rules. Choose **New rule** or open an example to edit it.

## Try a watch alarm

1. In **Clocks**, add a four-segment clock named *Alarm*.
2. In **Rules**, make a new rule named *Sentries arrive*. Choose **A clock fills** and select *Alarm*.
3. Put *Bring in the guards from the east* under **GM reminder**. Put *A bell sounds in the tower* under **Public chat**. Choose a sound if desired.
4. Keep **Ask a GM first** and select **Save draft**. Check the activation preview, especially the separate **GMs only** and **Everyone** sections. **Arm rule** starts listening for the next trigger.
5. Advance the alarm to four segments. The GM sees a notification and a decision in **Rules**. **Approve and run** applies the effects together. **Skip** leaves the rule armed for another trigger.

A new rule is off until armed. By default it disarms after one successful run. **Keep armed after use** allows another trigger. A repeating clock rule needs the clock to leave full and fill again. Editing an armed rule disables it and clears its pending decision. Deleting a rule retains its recent history.

## Unfinished rules

Your edits save automatically on this device for your current GM seat. Return to **New rule**, the same example, or **Edit** on an existing rule to continue. The browser copy can include private reminders. Anyone with access to the browser profile can read its unencrypted storage.

**Save draft** sends a disabled rule to the campaign for the GMs to preview. You must still review that preview and explicitly arm the rule. Device recovery never sends an approval or runs an effect. Changes to the rule, its linked definitions or its pending decision block an older edit. Review the latest version and copy anything you need before choosing **Discard draft**.

## Triggers

| When | What counts |
| --- | --- |
| On my command | After arming, open the rule and choose **Run now**. Each run requires a GM. |
| A scene goes live | An inactive scene becomes active through direct scene activation, a level transition, a session start or a scene-changing audio cue. |
| A player token enters an area | Choose an existing foreground area. A visible player-owned token on the player layer ends a move with its center inside after starting outside on the live scene. A group move counts once. Passing through and stopping outside does not count. |
| A door opens | The chosen door changes from closed to open on the live scene. The editor identifies doors by both endpoints. |
| Combat reaches a round | A combat starts on, or advances to, a specific round from 1 through 999. Changing turns within the same round has no effect. |
| A clock fills | A GM directly sets a progress clock from below full to its final segment. |

Only successful interactive gameplay commands can trigger a rule. An import, a replayed request or an effect from another rule cannot start a chain. Creating a token inside an area and arming a rule while its scene is already active have no immediate effect.

## Control and visibility

The GM sees a private reminder in the decision and in the history of successful runs. Only the exact public narration goes into chat. Use plain text up to 600 characters per field. Slash commands are rejected. Effects can also advance a different clock by one segment and play one built-in sound at half volume. Choose **Bronze bell**, **Signal horn**, **Rolling thunder** or **Magic chime**. Each listener’s audio settings still apply. Rule names, trigger details and reminders stay in the GM view.

To run without a decision each time, choose **Run automatically** in the editor, save, review the preview and explicitly allow automatic execution before arming. Automatic runs use the authority of the GM who armed the rule. A missing permission, changed linked definition or full destination clock can block a trigger and disarm the rule. Correct the issue, inspect the current preview and arm again. The server checks every effect before applying the batch.

**Pause rules** suspends all manual runs, approvals and automatic actions for the campaign. A table safety pause also stops these actions. Resume the rules and clear any safety pause when the group is ready. Triggers during either pause are skipped. Pending decisions remain available while their original conditions still hold. For instance, closing a door before approval prevents the GM from acting on that opening. **Skip** is still available.

One decision can wait per rule. Multiple matching tokens or repeated triggers cannot build an unbounded queue. **History** keeps the last 40 runs, skips and blocks, newest first. A trigger notification can be opened directly from the table or from another Table tools tab.

## API

The TypeScript client exposes `tableRules(campaignId)` and `updateTableRules(campaignId, command, idempotencyKey)`. Both use `/api/v1/campaigns/{campaignId}/table-rules`. The campaign snapshot includes `tableRules` only for authorized GMs. A `tableRules.updated` event asks those clients to refresh. Its payload carries no definitions or activity.

Access requires an active owner, GM or assistant GM with `campaign.read`, `campaign.update`, `scene.read`, `scene.update`, `token.read`, `token.reveal` and `combat.manage`. Public narration also requires `chat.write`. The server verifies the original GM’s current account, membership and permissions at execution, as well as those of a reviewing GM.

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

The editor and server accept only these structured triggers and literal effects. There is no script or expression execution. A public outcome uses the normal chat, sound and [progress clock](./table-tools.md) updates. The gameplay change and its effects share a durable commit.

## Moving campaigns

Keep campaign files private. The **Table rules (disabled)** archive collection includes GM reminders. Only authorized GMs can export or duplicate a campaign containing those definitions through the interactive routes. Copies and imports arrive paused, with each rule disabled. The archive omits authorizations, pending decisions, activity history and retry receipts. Include the linked scenes and clocks when moving selected collections. Review links, arm the desired rules and choose **Resume rules** at the destination.
