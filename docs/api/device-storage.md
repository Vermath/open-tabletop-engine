# What stays on this device

Open **Journal → My notes** to write privately. By default, your notes and unfinished edits save as you type. Adding a task, changing a pin or checking a box also updates the copy in this browser. If **Files** says **This session** or you see a save warning, [back up your writing](#back-up-or-clear-your-work) before reloading.

To share something, create a journal entry, handout or message and choose its audience. The host checks that audience before saving and sending it. A GM opening the campaign on another computer can see shared records they have access to. They cannot fetch a player's notebook.

The [desktop app](../deployment/desktop-hosting.md) and [`pnpm table`](../deployment/self-hosting.md#run-a-persistent-local-table) each reuse the same local web address when you reopen their own profile. Keep your profile and its `desktop-web-port` file together. If you use an older version that changes addresses each launch, export your notes before upgrading. Browser and desktop copies are separate.

## Before joining a new link or changing roles

A new desktop share, membership or role opens a separate notebook, even if the campaign and account look the same. A desktop share can expire. Signing back in on a different link cannot reopen the earlier notebook.

1. While you can still use the old notebook, choose **My notes → Files → Save backup**. Finish your draft first or choose **Save draft file** separately. If only a draft exists, only the draft download is available.
2. Open **My notes → Files → Review backup** at the new table. Check the list and the **skipped** count before closing the review. By default, the app skips entries that match one already in your notebook or earlier in the file. It compares the type (note or task) and exact text after trimming whitespace at both ends. Dates, pins and completion status can differ.
3. To keep intentional repeats, select **Include repeated entries**. This puts every entry in the file on the list, even those already in your notebook. Choose **Add reviewed notes** to add fresh copies of the listed entries or **Cancel** to leave the notebook unchanged.
4. Check the imported entries and keep the original backup private. If **Files** says **This session**, reloading clears the imported copies. On a trusted device choose **Keep on device → Save on this device** to keep them. Confirm **This device** before reloading. If storage is blocked, keep the tab open and follow **When My notes can’t save** below.
5. To resume a downloaded draft, paste the text into an empty editor. The file contains only the text. Select **Task** again if needed and reconnect links by hand.

The backup preserves creation and edit dates, task status and pins. It omits entry IDs and record links. Importing leaves your existing entries and draft untouched. The backup and the resulting notebook must each fit within 200 entries and 512 KiB. Your draft counts toward the notebook’s size.

If the host has already stopped sharing, **keep the original tab open**. Try **Journal → My notes → Files** there before reloading. Once your seat has journal access, the table loads the editor code in the background. If it finished loading before the disconnect, you can open it for the first time, keep writing and download both files. This does not read your notes, open an offline shortcut or save a copy on the host. A closed link cannot reopen the app.

If you host a table, let players know before a planned role change or before you stop sharing. You can stop immediately. Their private writing stays on their devices.

## Where to look

| What you do | Where it lives | What happens next |
| --- | --- | --- |
| Write in My notes | Browser storage for this campaign seat | Reopen on this device. A link to a hidden record retains its ID. Its title and navigation return when that record becomes visible to you again. |
| Edit **Token settings → Shared token notes** | Browser draft for this seat and token. If storage fails or another tab changes the draft, copy your text before reloading, leaving the campaign or signing out. | **Save token notes** shares the text with table members who can see the token. The projector omits notes. Leaving the field keeps the draft private. |
| Prepare session highlights | This browser, separately for public and GM drafts | Saving one recap to the journal leaves the other draft alone. [Review the other draft](session-highlights.md#make-a-recap) if storage fails. |
| Start a campaign | This browser, for your account, organization and starting campaign | Resume within seven days. After creation, matching progress can also be resumed in the new campaign. One-time invite links are excluded. |
| Choose Step away | This browser, for your current seat | Catch up uses the saved position on your return. It only shows activity you can still access. |
| Draft a [character](character-creation.md) | Browser storage for this seat | D&D previews send rules choices without the name or owner. **Roll six scores** records a private roll in Chat. **Send to GM** shares the name and choices with the table’s GMs. |
| Send a [character plan](character-creation.md#share-a-plan-with-the-gm) or request changes | Host database, visible to the player and GMs | **Download plan** saves a separate file without feedback. **Withdraw plan** removes the shared plan and feedback. Campaign archives omit both. |
| Start a journal entry or handout | Browser storage for this seat | Players with journal creation rights can resume their own new entries, including drafts addressed to the GM. A change to your membership may start a separate draft. The host checks access when you submit. |
| [Run a session](./run-session.md) | This browser for this seat and session | The saved plan lives in the campaign. Your position, skipped steps and references to sent actions stay on this device. A submitted party roll keeps a separate local draft until the server confirms it, so a retry can use the same instructions and recipients. |
| Plan a session | Browser storage for this seat | If a scene or encounter disappears while you are writing, choose **Review unavailable links**. Remove the missing links to keep your writing, schedule and other choices. Save separately to publish. |
| Prepare or edit a [deck](card-decks.md) or [rollable table](rollable-tables.md) | This browser, for the current seat and design | New drafts and edits stay separate. Reopen the same editor to resume. A changed revision blocks saving an older draft. Only explicit saves publish a design. A blind-round prompt stays on this device for that deck and audience until you discard it or start the round. The host stores started rounds, hands, draws and scores. |
| Edit a campaign’s name or description | This browser, for the current campaign editor | **Keep my text** reviews a newer version without publishing. **Save Campaign** sends only changed fields. A reload drops unsubmitted visibility and rules changes. |
| Prepare custom D&D content, a monster variant or a reusable monster template | This browser, for the current campaign editor | Unfinished lines return as typed. Review the sources again before creating anything. Edits to existing shared entries, reviews and license URLs stay in memory. |
| Type an import in **Prep → Assets → Content import** | This browser, for the current editor’s seat | Pasted text and queued records return on this device. Re-enter the source URL or choose any required file again. **Preview Batch** sends the selected content to the host. |
| Prepare a scene, edit a wall or light, place a sound, or sketch a passage | Browser storage for eligible editors | The editor checks the current scene before applying saved work. Recovering an edit never activates the map for players. |
| Pan, zoom, save a view, pin tools, set up a hotbar or write personal macros | This browser, scoped to a table, account or seat | Different players can arrange the same table differently. Rolling a macro submits the roll to the server. |
| Choose a character sheet tab or inventory filter | This browser, for your seat and that character | Return from chat or reload to continue on the same tab. Searches and pending purchases stay in the current editor. |
| Choose **Target actor** for an action preview | Current editor | Previewing an action leaves the map unchanged. |
| Mark a token as **Targeted** | Host database | Anyone who can see that token can see the saved marker, including on **Table display**. |
| Change **Text size** under **Account** | This browser, for your account on this table | Changes apply immediately across campaigns. The offline sheet and notebook also use the selected size for the current account. Profile sync never sends this choice. Choose **System default** to use the browser’s normal text size. |
| Change theme, 3D dice, sound or chat notifications | This browser by default | **Manage → Account → Sync play preferences across devices** opts these settings into profile sync. Saving with sync off also stops future preference uploads from other tabs for this account at the same table address. A display name always goes to the host because other people see it. |
| Prepare a Soundboard track | This browser, for the current editor’s seat | Only the name and kind return. Choose the file or enter the link again. **Add** or an upload saves the track for the campaign. |
| Save cues and playlists in Soundboard | This browser, for your account and campaign | Private names, playlist order and the next position stay here. Playing a cue or choosing **Play next** shares the selected sound with the table. |
| Set push to talk, mute a speaker or adjust their volume in a [table call](../deployment/audio-video-integrations.md#built-in-table-calls) | This seat in this browser, with a separate mix per speaker | Join muted each time. Adjusting someone’s volume affects only what you hear. Clear these choices under **Audio cues and listening settings**. |
| Draft a plain message | This browser | Replies, whispers, GM messages and slash commands stay in the open editor. Sending is a separate action. |
| Edit a sent message | The open chat row | **Save** updates that message for its original audience. If you keep typing during a save, the new text stays in the editor. **Keep my text** after a conflict requires another **Save**. |
| Send a saved public draft or queue a supported message or roll while disconnected | The sending tab's outbox until delivery is confirmed | Keep the same tab, link and seat for retries. Copy pending text before changing links or seats. The server checks the action when it arrives and rolls the dice there. A lost response can leave a completed action in the outbox. |
| Send a message, whisper, roll, vote, card action or party check | Host database | Authorized participants can recover the shared result on another device. A private audience still requires server storage. |
| Change a map, token, character, inventory, combat, audio track or campaign | Host database and, for uploaded media, host file or object storage | Connected clients receive the allowed change. Reopening the campaign loads the current state. |

Private and shared refer to the intended audience. A GM-only handout, a face-down card and a delegated character sheet still need server-enforced permissions. A personal shortcut can point to a shared record without copying the record or granting access to it. Live pointers, temporary gestures and call media do not become campaign records.

### Switch tables or recover from a failed load

The browser remembers your campaign and scene once the table loads. While switching, you’ll see **Loading campaign**. If the switch fails, the app tries to reopen the previous campaign. A direct campaign link opens its own table first and uses your current permissions.

If the host copied or deleted a campaign but could not load the next screen, choose **Retry campaign load**. This reads the destination again. It does not copy or delete any more campaigns.

### Check a creation after a lost connection

If you refresh the page before a private ability roll returns, choose **Resume saved draft** and **Retry score roll** on Background. Only the browser draft stores the retry key. If the host can no longer recover the first roll, check private Chat before choosing **Clear pending roll**. Clearing the request keeps your draft, leaves Chat untouched and rolls no dice.

If you lose the reply after creating a character, return to the creator, choose **Resume saved draft**, then **Check original submission**. The host checks for the same character, including any changes since the first save. A check cannot add another character or grant extra gear.

A new [card deck](card-decks.md) or [rollable table](rollable-tables.md) has the same protection. **Retry save** checks the current collection. If the original no longer exists or never arrived, look through the party or collection before choosing **Edit as new**. This gives the draft a fresh submission the next time you create it. When browser storage is unavailable, keep the editor open to check the result.

### Reopen a campaign draft

If a different editor saved first, compare the current name, description, visibility and rules with your draft. **Keep my text** keeps only the text you edited and takes the latest visibility and rules. **Discard draft and load latest** abandons the local edit. Check the resulting values before saving.

In **Prep → Compendium**, the builders keep new entries separate from changes to existing ones. If a referenced monster or template changed, select it again. Re-enter any missing license URL or explicitly continue without it. Text with links or oversized fields can leave a draft in the editor only. Check the save notice before closing it. A review sends the proposed content to the host for validation. Creating a reviewed item publishes it to the campaign under its own permissions.

## Keep writing offline

1. In a trusted browser profile, open **My notes → Files**. If you see **This session**, choose **Keep on device → Save on this device** and confirm **This device** first. Turn on **Open My notes offline**. The option appears after the production web client installs its offline resources on a supported secure origin. The Electron app, desktop relay links and the development server do not install them.
2. Reopen the root address of the table while offline. Choose **My notes**. The shortcut opens your existing device notebook. You can keep editing, search, check off tasks and download a backup. The header says **Offline** if your device reports no connection or **Local copy** when the network is available. The host may still be stopped. Choose **Return to table** when it is back. Reopen My notes to follow links.
3. Choose **Remove shortcut** to hide it from the offline screen. Signing out normally removes the shortcut too. The writing stays in the browser unless you clear it. Only one notebook has an offline shortcut at a time.

An offline sheet is separate and optional. **Stats → Offline sheet** appears on supported character sheets you own once the web client’s offline resources are ready. Choose **Save sheet offline** for a read-only reference. Anyone using this browser profile can read it. The browser keeps one sheet at a time and normally removes it at sign-out. Update or replace it online after changes.

Messages and rolls you queue from the offline sheet are **public**. Keep the tab open. When you return to the same campaign with the same seat in that tab, the [outbox](#review-a-pending-message-or-roll) sends pending actions in order unless they need review. The host rolls the saved formulas then. These rolls spend no character resources.

Removing the sheet leaves queued actions in the tab. First copy unfinished text and choose **Remove** beside any action you want to cancel. Then choose **Remove copy** in Stats or **Remove offline sheet** while offline. If the sheet changed, review the latest copy before trying again. The offline client caches its code, public artwork used by the client and fonts. It never caches authenticated API responses.

When you open a table online, the client checks that your offline notebook still belongs to an active seat with the same role, even if you opened another campaign. Losing that seat or changing its role removes the shortcut. The device keeps your original notes. A disconnected device can only check changes when it reconnects.

If sign-out warns that offline access couldn’t be cleared, **keep this browser profile private**. A hidden shortcut or sheet while signed out doesn’t prove the browser erased it. Restore storage access for this site, then sign back in with the same account in that profile. Turn off **Open My notes offline** in the original notebook and use **Remove copy** for any saved sheet. Verify both settings, then sign out again and check that the warning is gone. Export any writing you want to keep before clearing site data.

## When My notes can’t save

**Save draft file** preserves your draft’s text and line breaks in a plain text file. It omits the Task setting, record links and finished entries.

- If **My notes** opens offline but storage is blocked or the notebook is unreadable, copy or download your draft before closing. The saved copy stays untouched. For a damaged notebook, return to the live table and open **My notes → Files**.
- If the live table opens **My notes** with storage blocked, download finished entries with **Files → Save backup** and any draft with **Save draft file** first. Restore storage access for this site, then close and reopen **My notes** in the same tab. **Do not reload the page.** Reloading erases temporary writing. To keep it, choose **Files → Keep on device → Save on this device** and check for **This device**. If a saved notebook already exists, leave it intact. Open the same seat in a fresh tab and use **Review backup** there to add your temporary entries.
- If the notebook opened normally but a later save fails, keep it open. Restore storage access or free space, then choose **Retry autosave**. If another tab changed the notebook, choose **Review saved copy** to [compare drafts](table-tools.md#recovering-a-personal-draft).
- If the offline editor loses access to browser storage or another tab removes its shortcut, **Unsaved draft** keeps only the unsaved text available for recovery. A reconnect leaves it open. Copy the text or choose **Save draft file** before closing, reloading, signing out or switching accounts. Returning access cannot reopen the old editor.

## Review a pending message or roll

Open **Chat → Outbox** in the tab that sent it. Up to 50 actions wait in order. The queue belongs to the signed-in user, campaign and seat, including its role and issue time. Signing out normally clears this tab’s queues. If the browser refuses removal, the app tries to replace the queued text with a blank value and checks the result. A warning means a message or roll could still send when you sign back in. Close that tab before sharing your device. Closing the tab or clearing site data can lose unfinished deliveries. If you see **Keep page open**, some actions only exist in memory. Leave the page open until they finish.

- If you reload during an online send, the tab can show a saved public message here instead of restoring it as a draft. It keeps your choice between rolling inline dice and sending the brackets literally. If tab storage is unavailable, check chat for the post before resending any restored draft.
- The server checks access on reconnect. After a queued action is rejected or interrupted, **Needs review** keeps the first action paused, even across a reload. Check the audience and chat history, then choose **Retry first action** or **Remove**. Retries reuse the original receipt key. An action older than a day must be removed.
- An older client or offline sheet may have saved actions for this account without identifying the seat. Check each one before choosing **Send first from this seat**. Update your saved offline sheet to record the current seat for future actions.
- Removing an item stops retries. It cannot recall a received message or roll. If removal fails, keep the page open, check storage access and try **Remove** again. Other pending actions resume in order when the first action clears.

## Back up or clear your work

- **My notes → Files → Save backup** downloads finished entries as plain JSON. **Save text** makes a readable copy. Both omit drafts and table links. Review an imported backup before merging. Each note can contain up to 20,000 characters. For a longer paste, choose **Save draft file** or shorten the text before closing.
- **Chat → Macros → Personal macro backups** lets you [save your personal rolls](dice-macros.md) before clearing them. Keep the unencrypted file private.
- **Manage → Account → On this device** shows the size of each local category for your current seat. **Clear** opens a review beside that category. Save unfinished work first. **Cancel** or Escape returns to the category without clearing it. Escape again closes the panel.
- **Clear from device** checks for changed, added or missing records before removing the reviewed copies. If the data changed or the browser removed only some records, cancel to see what remains. Clearing leaves campaign data, profile preferences, the offline sheet and downloaded files intact. Reload open tables after clearing. If the browser blocks access, check site permissions and choose **Refresh**.
- Where supported, **Ask browser to keep data** requests persistent storage for all tables and accounts on this site in this browser profile. It can reduce automatic removal when disk space is low. The browser may decline. Clearing site data still erases your local copies, and a full device can still prevent saves.
- **My notes → Files → Use session only** removes the saved notebook after confirmation. If the browser can store this choice, it applies on future visits. This switch applies only to My notes.
- **Export temporary notes and drafts first.** In **My notes → Files**, choose **Save backup** for finished entries and **Save draft file** for unfinished text. Reloading, closing the tab, changing your password, signing out or switching accounts clears session-only notes and drafts in this tab. Starting SSO leaves this page. Accepting an invitation starts a new session even if you use the same account. If this tab has temporary writing, **Account** and the **Join a game** form warn you. Export from each campaign.
- When your browser reports a sign-out or account switch in another tab, My notes closes and forgets temporary writing. Refresh to reopen it under the current account. A lost network connection alone leaves the editor open.
- Browser storage is unencrypted. Anyone who uses your browser profile could inspect it. Use a separate profile on shared computers. Private browsing, browser cleanup, changing to a different host address or a newly issued seat can make local work unavailable. Neither a campaign archive nor the host's backups contain these personal device copies.
- If **Discard draft** cannot remove a saved copy, keep the editor open and copy your writing. Check storage access and retry. If another tab changed the draft, save what you need from both tabs before reopening the editor. A warning about local cleanup after a successful submission does not mean you need to send it again.
- The disposable **pnpm sample** server creates fresh seats on every run. Export anything you want to keep before stopping it.

## For developers

Use the active seat from the authenticated snapshot. Use `localDraftKeyForSeat` and `useDeviceDraft` for unfinished work, and `devicePreferenceKeyForSeat` and `useDevicePreference` for replaceable settings. Other account-wide choices use an explicit account scope. Table publication paths separate independent relay addresses. Keep data small and versioned. Validate every recovered value, scope and source revision. If access changes, the old draft must never become a way to reopen a record without permission.

The character, deck and table creation APIs accept `X-OTTE-Replay-Only: 1` with the same POST body and original `Idempotency-Key`. This check runs the current permission checks and returns the live record with `Idempotency-Replayed: true` on success. A mismatched or missing creation returns a conflict. Use a new random key only for a deliberate new creation. Keep the key and the pending input together on the device until acknowledgment. Never store a copy of a hidden hand in a draft.

The host owns shared state. Submit a typed command through the API, check permissions, audience and observed revisions there, and use a stable request key for retries. Broadcast the permitted projection after the write. Test with two seats and a restarted store. The default host uses SQLite. See [host architecture](../architecture/overview.md), [deployment](../deployment/self-hosting.md), [chat privacy](chat-replies.md) and [notebook recovery](table-tools.md) for details.
