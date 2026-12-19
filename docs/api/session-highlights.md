# Session highlights and replay

**Prep → Sessions → Session highlights** opens the editor for a selected live or completed session. A session starts at its recorded start time and runs through completion or the instant you open the editor. For a different window, open **Journal**, choose a session or **Campaign activity** and select **Generate recap**. Campaign activity starts at the newest prior recap visible to that audience, or 12 hours ago if none exists.

## Make a recap

1. Start with **For the table**. Check the time window, edit the title and add an opening note. Choose **GM only** to work in a separate private draft.
2. Review the suggested moments. They include the first and last public messages, the highest roll, kept natural 20s and 1s, and the first and last eligible combat events in GM mode. Up to 12 moments are suggested.
3. Click a row to jump to it, or move the slider with the arrow keys, Home and End. **View original** shows the source for your current selection. Change the caption or use **Reset text** to restore it. **Add moment** lets you write a note at the current time on the timeline, even when there are no eligible sources.
4. Check or uncheck rows to include up to 60 moments. **Undo** restores the previous selection after a bulk change. Clearing and restoring selections keeps your edits. Captions are single lines up to 280 characters. Edit long excerpts to capture what matters.
5. Choose **Preview recap**. Check the audience and read every selected caption. Use **Edit** to go back, **Download HTML** for a portable copy or **Save public recap** / **Save GM recap** to add the entry to the journal. If the server response is lost, retry from the same preview. An unchanged submission reuses its original request key.

Edits save on this device separately for each audience, campaign, seat and session. **Keep drafts and close** lets you return later. **Discard** clears both drafts for this session. Saving a recap to the journal clears only the submitted draft. If the browser cannot confirm the other copy, the editor stays open. Select **Review GM draft** or **Review public draft** to return to that version. A public save keeps the GM text hidden. If storage is unavailable, keep the editor open and download your work before leaving.

The device copy contains your title, opening text, custom moments, captions and selection references. It leaves the original chat, combat details and dice results on the server. Reopening a draft checks the references against the latest visible sources. Changed or missing moments stay out of the preview. Load earlier history again if needed. Device copies are unencrypted and can be read by anyone with access to this browser profile.

## What the editor reads

- Public recaps start with standalone public chat, emotes, out-of-character messages and public dice results. The shared version leaves out roll labels, actor bindings, party sheets, encounter records, prep titles and source IDs.
- GM mode adds private rolls and recorded combat starts, rounds and endings. Linked encounters narrow the session’s combat history. For older fights without detailed events, the latest recorded update is labeled separately. A GM-only journal requires the appropriate journal permissions.
- Both modes exclude whispers, threaded replies, commands, messages marked for follow-up, generated messages and card or table results. A roll linked to a restricted message is excluded from the public view. Results reserved for chat moderators stay out of both audiences, even after the original message is removed. Private drafts never supply public titles, notes, captions or selections. Check any text you write or paste before sharing.
- The editor starts with the bounded campaign snapshot. **Load earlier history** reads up to 1,000 additional records per stream from the campaign’s paginated chat and rolls APIs. Repeat if earlier pages remain. The editor may withhold unlinked rolls until chat history is complete. Combat evidence uses only the available snapshot. A partial recap includes a warning without exposing private counts.

The editor runs locally without an AI service. Loading earlier history requires a connection. Editing captions leaves original messages and rolls intact. Edits, moderation changes and deletions from the live table also apply to earlier chat you’ve loaded. If a change affects the preview, choose **Edit** to review your picks before saving. After a reconnect or a gap in live updates, use **Load earlier history** again to check older sources. Your own draft text stays on the device.

## Replay or share

A saved recap is an ordinary journal entry tagged **recap** and **session-highlights**. Anyone entitled to read it can choose **Replay highlights**, step through the timeline or press **Play**. Playback starts only on request. Use **Read transcript** for the plain text. The transcript uses UTC and the reader shows local time. Changing headings in a regular journal edit may make automatic playback unavailable. The transcript remains readable.

The downloadable HTML file works offline with internal links between moments. It contains the chosen title, opening note, captions and timestamps. It contains no scripts or network resources. Like any downloaded file, it stays accessible to whoever holds the copy, even if an entry’s journal permissions change later.

For a structured GM checklist, use **Session report** beside the session. For dates and RSVPs, see [Table tools](./table-tools.md).
