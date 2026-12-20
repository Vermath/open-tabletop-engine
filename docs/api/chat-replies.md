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

## Recover a draft

**Show dice** and **Hide dice** remember your choice separately for short chat panes, full phone chat and wide layouts. Opening rollable tables or making room for a phone reply temporarily hides the tray. In **Account → On this device**, clear **View and play settings** to reset the tray layout, recent public formulas and your deck and table selections.

Unsent plain public text returns after a reload on the same device, account, campaign and seat. Check the restored text before sending. Opening chat never posts a draft or rolls bracketed dice. Clearing the text or sending it removes the saved draft.

Replies, slash commands, whispers and GM notes stay in the open editor until you send or clear them. Adding a reply or command removes the public draft from device storage. Even if you then remove a private command prefix, the text stays in memory until you clear or send it. Confirm the named recipients again before sending. The outbox separately protects explicit sends during a connection loss.

The dice tray remembers its selected audience and last valid numeric expression together. Commands, unresolved sheet references and invalid expressions reopen with an empty formula. Sent chat and recorded rolls are stored in the campaign database and filtered for each reader.

Under **Saved formulas**, choose one of your last twelve distinct public dice expressions to put it back in the tray. Check the current audience and choose **Roll dice** when ready. This device list accepts confirmed numeric rolls up to 512 characters from the tray, hotbar, palette or slash rolls. It excludes private rolls, inline prose, actor and macro results, unsent requests and older browser presets with no known owner.

People with direct access to this browser’s storage can read saved drafts. Use a separate browser profile on a shared computer. Clearing site data removes local drafts. If storage is unavailable, keep your editor open. A draft saved by another tab takes precedence over later edits made against an older copy.

## API behavior

`POST /api/v1/chat/messages` accepts an optional `replyToMessageId`. Include the intended `visibility`, plus `recipientUserIds` for whispers. The web composer chooses the defaults above. API clients must supply a private audience explicitly when replying to a private message.

- The sender needs `chat.write`, `chat.read` and access to the original in the same campaign. A missing target returns 400. An unreadable target returns 403.
- Replies to a whisper must be whispers. Explicit recipients must be drawn from the author and recipients of the original. The API removes duplicate recipients and the sender.
- Replies to a GM-only message may use `gm_only` or whisper directly to the author. Broadening a private reply returns 403.
- Every whisper requires at least one active campaign recipient with chat access. Offline players can receive whispers. Disabled accounts and users who left the workspace cannot.
