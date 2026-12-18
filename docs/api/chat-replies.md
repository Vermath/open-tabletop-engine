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

## API behavior

`POST /api/v1/chat/messages` accepts an optional `replyToMessageId`. Include the intended `visibility`, plus `recipientUserIds` for whispers. The web composer chooses the defaults above. API clients must supply a private audience explicitly when replying to a private message.

- The sender needs `chat.write`, `chat.read` and access to the original in the same campaign. A missing target returns 400. An unreadable target returns 403.
- Replies to a whisper must be whispers. Explicit recipients must be drawn from the author and recipients of the original. The API removes duplicate recipients and the sender.
- Replies to a GM-only message may use `gm_only` or whisper directly to the author. Broadening a private reply returns 403.
- Every whisper requires at least one active campaign recipient with chat access. Offline players can receive whispers. Disabled accounts and users who left the workspace cannot.
