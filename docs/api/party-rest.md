# Resting the party

Use **Live Table → Table tools → Rest** for D&D 5.5e SRD characters. A GM decides when the party had time to rest. Opening this tool leaves combat, the turn tracker and timekeeping alone.

## Run a rest

1. Select up to 24 characters. A short or long rest requires at least 1 HP. Dead or defeated characters cannot join. Resolve their condition on the sheet first.
2. For a long rest, choose **Long rest → Review long rest**. For a short rest without optional spending, choose **Review short rest**. To ask owners about Hit Dice, choose **Invite owners** instead.
3. Invited players open **Rest?** in the Live Table header. Add Hit Dice in the desired order, choosing the class for each die. A qualifying Sorcerer can also select **Use Sorcerous Restoration**. Choose **Send choices** or **Spend nothing**. You can change your answer until the GM starts the review. Only your own invitations are visible to you.
4. The GM checks the roster and chooses **Review short rest**. The GM can make choices for unowned characters or their own. Ordinary recovery works even if an owner is offline. No reply means no Hit Dice or Sorcerous Restoration. Use the individual sheet for other optional recovery choices.
5. Check each proposed change. The host rolls approved Hit Dice in order and stops spending at full HP. Only the GM sees this review. Closing or reloading keeps the same results. **Complete** applies all selected recoveries together and triggers any applicable [table rules](table-rules.md) once per character. **Cancel rest** followed by **Confirm cancellation** drops the choices and results without changing any sheet.

A safety pause blocks new rest commands apart from cancellation. If a sheet or its owner's seat changes, leave that character out or select its current version again without optional spending. To collect fresh choices, cancel and invite again. A change during review requires cancelling the review. **Refresh rest** retrieves the current state. If a request loses its reply, **Retry same request** repeats the same operation with its original key.

The host uses each class's current level for supported recharges, including on imported sheets. For example, a short rest restores Monk Focus and Action Surge, but only one use of Second Wind. It restores Bardic Inspiration starting at Bard level 5. Both rest types end [tracked potion effects](./dnd-inventory.md#end-a-potion-effect) on the selected characters. A Potion of Invisibility can also mark the combat tracker. If that combat changes during review, cancel and review the rest again.

## What is saved

Before the first invitation or review, the GM's selection stays on this device for the current account, campaign and seat. It contains the rest length, character IDs and revisions. **Discard selection** clears it. Unsent personal Hit Die picks last only in the open editor.

The host stores one shared rest per campaign, including replies and any reviewed rolls. A player can reply only for a character they own and can edit. GMs with combat management and private character read and update rights can manage the rest. Other players, observers and the projector do not receive private choices or results. Changes to completed sheets follow ordinary character visibility rules. Campaign exports and duplicates include the resulting sheets without any active invitations or approvals.

## API

Read the optional `partyRest` in the campaign snapshot. Use `updatePartyRest(campaignId, command, idempotencyKey)` or `POST /api/v1/campaigns/{campaignId}/party-rest` with `Idempotency-Key`. Include the signed-in `expectedUserId` and the current rest's `expectedUpdatedAt`. For a campaign without a rest, use `1970-01-01T00:00:00.000Z`.

- `invite` starts a short rest. Each target has `actorId` and `expectedActorUpdatedAt`.
- `choose` supplies the invitation `id`, `actorId` and `choice` with ordered `hitDice` entries and optional `sorcerousRestoration`. Each die accepts a `className`, required for multiclass characters. Use **that participant's** `updatedAt` for this command so other replies can arrive independently. Clients cannot submit rolled values.
- `prepare` supplies `restType` and the current targets. During an invitation it can omit characters. Set `skipStaleChoice` to true only when explicitly including a changed character without its previous choices.
- `apply` and `cancel` supply the current rest `id`. Application requires the same sheets, owner seats, choices and recovery as the saved review.

A successful command returns `{ "updated": true }`. Refresh the snapshot for the permitted view. The private `partyRest.updated` signal asks the relevant seats to refresh without carrying character data.
