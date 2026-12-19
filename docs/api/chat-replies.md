# Replying in chat

Use the reply arrow on a message. Check the audience above the text box before sending. A reply carries the original message ID. The quoted text comes from the reader’s own visible chat history.

| You reply to | Where ordinary text goes |
| --- | --- |
| A public message | Public chat. Use `/gm` or `/w "Name"` for a smaller audience. |
| A whisper | The other participants in that message, including its author. Use `/w "Name"` to address one of them. |
| Your own GM note | The GM channel. |
| A GM note written by someone else | A whisper to its author. This lets a GM answer a player directly. Type `/gm` to write to the GM channel instead. An ordinary player cannot read the GM’s new GM-only message. |

Every sender can read their own sent messages while they retain chat access. **Moderators can read whispers.** The GM channel includes users with chat moderation, secret journal or GM memory access. This normally includes assistant GMs. Moderators and other GM readers do not become explicit participants just by viewing a message.

The same private audience applies to `/me`, `/ooc` and [inline rolls](inline-rolls.md). Type `I hear [[d6]] knocks` and choose **Roll and send** to roll directly in a reply. Slash rolls and macros have separate audiences. Clear a private reply before invoking them. Clearing a reply with unsent private text asks whether to keep the reply attached or keep only the text. Check the audience again after detaching it.

If someone removes the original message or a recipient loses access, chat keeps your draft and blocks sending. A late response cannot remove the audience from a newer draft. Offline replies keep the chosen user IDs and parent ID in the tab’s outbox. On reconnect the server checks access again. A rejected queued message stays available for review or removal.

**Player view → Chat** shows the part of the player’s chat that you can preview. It includes public messages and private posts you sent or that named you as a recipient. A player’s GM-channel message or roll can appear in both your regular chats and still be absent from the preview. Moderation access alone does not put that post in the preview.

## Whisper to a group

In **Live Table → Chat**, choose the lock beside the message box, **Whisper recipients**. Check one or more members, then choose **Use recipients**. Review the names at the message box before sending. People with the same display name have their account IDs beside their names. The sender, selected recipients and **chat moderators** can read the message, its recipient list and any linked inline roll.

The host saves sent whispers in campaign chat. For a reminder that stays in your browser, use [Journal → My notes](device-storage.md).

Search **Chat log** by a recipient’s current display name. Matching names are highlighted in the whispers you can read. Search only uses messages already loaded on this device. Export still downloads your authorized history regardless of search filters.

- Your selection stays active for the next message in this tab. Use ordinary text, `/me`, `/ooc` or `[[1d20]]` with **Roll and send**. A character chosen through **Speak as** still applies to one message. For a one-off whisper from public chat, use `/w "Name" message`.
- A private reply can go to fewer people from the original message. If a recipient loses access, sending stops for the whole group. Reopen **Whisper recipients**, uncheck unavailable members and review the new list.
- Choose **End whisper** to return to public chat or use a separate roll command, macro or audience. If there is unsent text, choose **Keep whisper** or **Discard and end**. The private text never moves into a public draft.
- The selection and unsent text disappear on reload or when leaving the seat. A message explicitly sent while offline retains its recipient IDs in the tab outbox for retry. The server checks membership and chat access before saving the message and roll together.

## Speak as a character

In **Live Table → Chat**, choose the masks button **Speak as a character** beside the message box. Pick one of your characters. GMs and assistant GMs can also choose unassigned characters. Another player's character stays under their control, even if they share a sheet with you.

Check the exact name and audience in the preview before sending. Everyone who can read this message will see **your account name alongside the character name**, including moderators who can read whispers. The choice lasts for one message. **Clear speaker** keeps your text and reply. A rename, ownership change or other sheet update requires a fresh choice.

- Use ordinary text, `/me`, `/w`, `/gm`, [inline rolls](inline-rolls.md) or a direct reply. Clear the speaker before `/ooc`, a separate dice roll or a macro.
- **Chat log** finds the message by character name, sender or text. Renaming or deleting the character leaves the posted name intact. Messages sent as a character are read-only. Normal moderation and deletion still apply.
- Choosing a character removes the public device draft. The active message stays in memory. When you explicitly send offline, the tab outbox retains the reviewed actor ID and revision, intended audience and message for retry. If the character changes, the server rejects the queued message. Remove it from the outbox and review the current name before sending again.

## Recover a draft

**Show dice** and **Hide dice** remember your choice separately for short chat panes, full phone chat and wide layouts. Opening rollable tables or making room for a phone reply temporarily hides the tray. In **Account → On this device**, clear **View and play settings** to reset the tray layout, recent public formulas and your deck and table selections.

Unsent plain public text returns after a reload on the same device, account, campaign and seat. Check the restored text before sending. Opening chat never posts a draft or rolls bracketed dice. Clearing the text or sending it removes the saved draft.

When you send a saved public draft, the tab first tries to keep a receipt for that exact message and your choice to roll or send the brackets as text. If you reload while the host is answering, open **Chat → Outbox** in the same tab. **Needs review** means the host may already have accepted it. Check the conversation before retrying. **Retry first action** uses the original receipt. Retyping it makes a new post. If tab storage is blocked, check the conversation before sending any restored text.

Messages can contain up to 4,096 characters after chat commands and surrounding whitespace are removed. Plain public drafts save up to 20,000 characters, including whitespace. If you paste more, the editor keeps the full text in this tab and leaves the last device copy intact. Shorten it before closing the tab to resume autosave. Oversized messages stay out of the outbox.

Replies, slash commands, whispers and GM notes stay in the open editor until you send or clear them. Adding a reply or command removes the public draft from device storage. Even if you then remove a private command prefix, the text stays in memory until you clear or send it. Confirm the named recipients again before sending. The outbox separately protects explicit sends during a connection loss.

The dice tray remembers its selected audience and last valid numeric expression together. Commands, unresolved sheet references and invalid expressions reopen with an empty formula. Sent chat and recorded rolls are stored in the campaign database and filtered for each reader.

Under **Saved formulas**, choose one of your last twelve distinct public dice expressions to put it back in the tray. Check the current audience and choose **Roll dice** when ready. This device list accepts numeric rolls up to 512 characters confirmed directly from the tray, hotbar, palette or slash commands. Rolls delivered later through the outbox appear in chat and stay out of this list. Private rolls, inline prose, actor and macro results, unsent requests and older browser presets with no known owner also stay out.

People with direct access to this browser’s storage can read saved drafts. Use a separate browser profile on a shared computer. Clearing site data removes local drafts. If storage is unavailable, keep your editor open. A draft saved by another tab takes precedence over later edits made against an older copy.

## API behavior

For a [queued message or roll](device-storage.md#review-a-pending-message-or-roll), send `expectedUserId` and `expectedSeat: { id, role, createdAt }` from the original campaign membership to `POST /api/v1/chat/messages` or `POST /api/v1/dice/roll`. A stale seat returns 403, including on receipt replay. Reuse the same idempotency key and payload on retry. A receipt from before seat checks may be retried after review by adding only `expectedSeat`. If a previous session’s receipt cannot be returned, the host replies with 409 to prevent a second post.

`POST /api/v1/chat/messages` accepts an optional `replyToMessageId`. Include the intended `visibility`, plus `recipientUserIds` for whispers. The web composer chooses the defaults above. API clients must supply a private audience explicitly when replying to a private message.

- The sender needs `chat.write`, `chat.read` and access to the original in the same campaign. A missing target returns 400. An unreadable target returns 403.
- Replies to a whisper must be whispers. Explicit recipients must be drawn from the author and recipients of the original. The API removes duplicate recipients and the sender.
- Replies to a GM-only message may use `gm_only` or whisper directly to the author. Broadening a private reply returns 403.
- Every whisper requires at least one active campaign recipient with chat access. Offline players can receive whispers. Disabled accounts and users who left the workspace cannot.

To speak in character, include `expectedUserId`, an explicit `visibility` and `speakAs: { actorId, expectedActorUpdatedAt }` in `POST /api/v1/chat/messages`. The server checks the same-campaign actor, active membership, ownership or GM role, and current read and update permissions. A stale actor revision returns 409 before any inline roll. Retry a lost response with the same body and idempotency key. Use a new key after a fresh review.

The response, live event, export and archive carry only `speakerName` alongside the original `userId`. Display both. The name must be a single trimmed line of up to 120 characters without control or bidirectional formatting characters. The chat record contains no actor reference or portrait. Replies address the sending user, even after a character changes owners.

For a lost response to `POST /api/v1/chat/messages` or `POST /api/v1/dice/roll`, retry the same request with the same key and session. For new posts, the server checks the saved message and roll even after the short-term response cache expires. A replay returns the current authorized record with `Idempotency-Replayed: true`. If the post was removed, the input changed or the session can no longer confirm the attempt, check the table before deciding to send again. A fresh key requests a new post or roll. Posts made by older versions with random IDs still rely on their original cached receipt.
