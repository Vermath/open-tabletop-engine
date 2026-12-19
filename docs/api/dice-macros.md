# Dice macros

In **Chat**, choose **Macros** to review a saved roll or build one from a formula. The **+** button in the dice tray starts a new personal macro using the current expression. The library also opens in pinned chat and from the command palette.

## Rolling at the table

For a one-off die inside a sentence, [roll directly in chat](inline-rolls.md) with `[[1d20+2]]` and **Roll and send**.

1. Choose **New macro**, give it a name and try `1d20 + @attributes.strength + @ask.bonus`.
2. Use a sample character to insert fields from that sheet. Only the expression is saved. Each person chooses their own character at roll time.
3. Choose **This device** for a personal shortcut. Campaign managers can choose **Campaign**, which starts at **GM only**. Choosing **Public** shares a campaign macro’s name and formula with seats that can roll.
4. Open the macro, check your character and the values being used, enter any adjustments and inspect the exact dice and modifiers. For a leading d20, choose normal, advantage or disadvantage. Confirm the audience with **Roll for everyone** or **Roll for GM**.

Pin a macro to a numbered slot on the current [personal hotbar page](../dogfood/personal-hotbar.md) for a single-key roll with a fixed expression. Sheet fields or prompts always open a review. The command palette behaves the same way. Typing `/macro Hold the bridge` in chat opens a review for an exact name. If several names match, the library opens with the search already filled. Use `/macros` to browse.

A character or macro edit during review requires checking the current version. Removed characters, lost control and missing numeric fields prevent the roll. **Roll again** in your own chat breakdown reviews the recorded numbers. Use the original macro to fetch current sheet values. **Replay recorded roll** checks the existing result without rolling again.

### Move your personal library

In **Chat → Macros → Personal macro backups**, choose **Save macro backup** to download an unencrypted JSON file. It includes personal names, formulas and roll audiences. It omits campaign macros, character values, IDs and hotbar bindings.

On another device or in another campaign, choose **Review macro backup**. Check the formulas and audiences and choose which to add. Exact duplicates are skipped. If two formulas have the same name, the library keeps both. Existing pins still use the original macro. A personal library holds up to 48 macros. Adding them only changes this browser. Roll or share one separately when ready.

If the browser has unreadable entries, you can still see and roll the readable ones. Edits to the personal library and imports pause. Choose **Save original macro data** and verify that the text file downloaded. It contains the full local record and can include private text. Keep it safe. Confirm the copy, then choose **Repair personal macros** to keep the readable entries with their original IDs. If none are readable, **Start empty library** lets you restore a separate JSON backup. A changed copy or blocked write stops the repair.

### Invite the table

In **Chat → Macros**, choose **Invite table** beside a public campaign macro. Write a prompt of up to 240 characters, check the public chat preview, then choose **Post invitation**. Keep character details and secrets out of the prompt. Commands and inline rolls are blocked. Publishing requires an online connection and never rolls dice.

Anyone who can read chat sees the prompt. Players with roll access can choose **Review**, pick a character they control if needed, fill in any prompts and check the exact expression. Even a fixed expression waits for **Roll for everyone** or **Roll for GM**. Each result replies to the prompt with its chosen audience. A player can skip it or answer again. Use [Party rolls](party-rolls.md) for a named group, a response deadline or a shared outcome.

Invitations stay in campaign chat and refer to the version the GM shared. The text cannot be edited. A moderator can delete the invitation. Changing, removing or making the macro private retires the old invitation, including an open review or a pending offline answer. Post a fresh invitation for a new version. Earlier public prompts and roll results can remain visible.

### Variable dice and pools

Open **Variable dice and pools** in the macro editor. Pick a die, then choose **Add faces**, **Count at least** or **Count at most**. For the dice count and any target face, choose a fixed number, a prompt or a numeric field from the sample sheet. **Replace formula** starts over with that term. **Add to formula** keeps the other terms.

For example, `{@ask.dice}d10>={@ask.target}` asks how many dice to roll and what face scores. With 6 dice and a target of 8, review shows `6d10>=8`. Each 8, 9 or 10 counts once. Start both inputs blank so each player chooses their own numbers. A count must be 1–1,000. A face target must be between 1 and the number of sides, subject to the prompt limit below. Reusing one name in different positions requires an answer valid for all of them. The server checks the resolved numbers, sheet control and revisions before rolling.

### Formula reference

| Input | Meaning |
| --- | --- |
| `1d20`, `2d20kh1`, `2d20kl1`, `adv`, `dis` | A leading d20 can switch modes in review. Ordinary dice notation, including keep, drop, reroll and explode, is supported. |
| `6d10>=8`, `3d6<=2`, `4dF+2` | [Count successes or roll signed dice](dice-pools.md). A trailing prompt such as `+@ask.bonus` adds to the result. |
| `{@level}d6`, `{@ask.focus}dF`, `6d10<={@skills.resolve}` | Bind the whole dice count or an inclusive target. The die size and scoring rule stay fixed. |
| `@attributes.strength` | The ability modifier, calculated as floor of (score − 10) / 2. The legacy spellings `@abilities.str.mod` and `@str-mod` also work. |
| `@level`, `@proficiencyBonus` | Existing numeric fields on the selected sheet. |
| `@aptitudes.pilot`, `@skills.resolve` | Numeric values directly under the named section, when present. |
| `@ask.bonus`, `@ask.cover_penalty` | A signed whole number per distinct name. A bonus starts at 0 unless the name also sets a count or target. |

Use `+` or `-` between terms. An expression accepts up to 4,096 characters, 100 terms and six distinct prompts. Prompt values range from −9,999 to 9,999. Start a name with a letter and use up to 32 ASCII letters, digits or underscores. Arbitrary property paths, nested commands and scripts are rejected. A request for an absent sheet field never substitutes zero.

### Privacy and offline play

- When building a **New macro**, choose **Keep draft** to finish later. Reopen **New macro** on the same device and seat to recover the name, expression, destination and audience. **Discard** or a successful save clears this [device draft](chat-replies.md#recover-a-draft). Copying or editing a saved macro, sample character data and answers given during a roll stay out of the draft.
- A personal library stays in local browser storage scoped by server, account and campaign. Clearing browser storage removes it. Anyone with direct access to that browser’s storage can read it. If **Keep draft** cannot verify the saved copy, the editor stays open so you can copy your work.
- Rolling sends the expression to the server for validation. The recorded roll and accompanying message use the resolved expression, its total and a label. A public roll exposes all numeric modifiers. A campaign macro uses its name as the label. Personal macros and one-off macro expressions use **Table roll**. A [roll inside a chat sentence](inline-rolls.md) uses **Inline roll**.
- **GM only** macros cannot be rolled publicly. The same restriction applies to a `/gmroll` expression and to repeating a private roll. A shortcut pinned while private remains restricted even if the original macro is later shared. Edit the shortcut to change that choice.
- Chat accepts `/r` and `/roll` for public rolls and `/gr` and `/gmroll` for private rolls. Use just one prefix. Expressions containing `@` go through review.
- A submitted roll can wait in the current tab’s [Outbox](device-storage.md#review-a-pending-message-or-roll). The server rolls when it receives the request. Reconnection retains the reviewed audience, values, revisions, submitting seat and original retry key. After a lost response, check chat before sending a fresh roll.

## API

Use `GET /api/v1/campaigns/{campaignId}/dice-macros` with `dice.roll`. Campaign managers with `campaign.update` can use `POST` on the same route to save `name`, `formula` and `visibility` (`public` or `gm_only`). Send the current `expectedUpdatedAt` in the body for `PATCH /api/v1/dice-macros/{macroId}` or in the query string for `DELETE`. Supply an `Idempotency-Key` on writes. Use a new key for a new operation and retain the same key when retrying an uncertain delivery.

Use the normal `POST /api/v1/dice/roll` route for a reviewed macro. For a character with Strength 14, a macro of `1d20 + @attributes.strength + @ask.bonus`, advantage and a −1 adjustment, the typed client request is

```ts
const retryKey = crypto.randomUUID();
const result = await client.roll({
  campaignId,
  expectedUserId: userId,
  formula: "2d20kh1+2-1",
  visibility: "public",
  macro: {
    macroId: saved.id,
    expectedMacroUpdatedAt: saved.updatedAt,
    actorId: actor.id,
    expectedActorUpdatedAt: actor.updatedAt,
    d20: "advantage",
    inputs: [{ name: "bonus", value: -1 }],
    visibility: "public"
  }
}, retryKey);
```

Use `macro.template` in place of the campaign macro ID and revision for an inline or personal formula. Omit actor fields unless the expression uses a sheet. Supply `inputs: []` for a fixed expression and omit the top-level `label` for all reviewed rolls. The public or GM-only audience must match in both places.

The server checks campaign membership, macro visibility, actor control, private sheet access and exact record revisions. It rebuilds the formula before rolling. A stale revision or formula mismatch returns HTTP 409. Malformed inputs, unresolved bindings and incompatible audiences return HTTP 400. Inaccessible actor and macro references return HTTP 404. Numeric table rolls without a macro continue to work. Use `GET /api/v1/campaigns/{campaignId}/rolls/{rollId}/verify` to check the stored roll against its recorded seed.

### Posting and answering an invitation

Use `POST /api/v1/chat/messages` with `campaign.update`, `chat.read`, `chat.write` and `dice.roll`. Send a new public message with the current user ID and an exact public campaign macro reference. The stored invitation contains the prompt and reference. It carries no character, formula, prompt answers or personal macro name.

```ts
const invitation = await client.sendChat({
  campaignId,
  expectedUserId: gmId,
  body: "Who takes first watch?",
  visibility: "public",
  macroInvite: { macroId: saved.id, expectedMacroUpdatedAt: saved.updatedAt }
}, crypto.randomUUID());
```

The responding account needs `chat.read` and `dice.roll`. Resolve the reference through that account's current public macro library, review the roll, then include `macro.inviteMessageId: invitation.id` in the roll request above. Supply the responder's own `expectedUserId` and a new idempotency key. A retry of the same action must keep its key. The server checks that the invitation, campaign macro and any character revision still match before rolling. The resulting chat message uses `replyToMessageId`. Deleting the invitation leaves past results intact.
