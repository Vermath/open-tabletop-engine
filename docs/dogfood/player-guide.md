# Player Guide

Before joining, check the [supported browser statement](./supported-browsers.md). Desktop Chromium is the automated compatibility baseline. Firefox 151.0 and WebKit 26.5 on Windows have [bounded join and play automation evidence](../verification/crossbrowser-2026-09-06.md); actual Safari, mobile devices, and assistive technology remain separately unverified.

## Join

1. Open the link your GM sent, or open the table and choose **Join a game**. Paste the link or code into **Invite link or code**.
2. Check the campaign name and role. Choose **Existing account** to use your current password on this server or **New account** to set one.
3. Enter your email and password, then choose **Accept Invite**. New players can also choose a display name.
4. Check your player name under **Manage → Account** or **Account**.
5. In **Live Table**, [select or claim your character](./invite-session-guide.md#choose-your-character).

Already playing on this server? Open **Account → Join a game** to paste another code. From an invitation link, choose **Return to my table** to go back without joining.

## At The Table

- Use the scene tabs for the current scene.
- On a phone, use the diagonal arrows on the map for focus mode. Close it to return to the same spot. If you pan or zoom in focus mode, the map keeps your new view.
- If you pan away from your hero, tap **Back to** followed by their name to return at the same zoom. **Find token** lets you choose a visible piece by name and zoom in.
- In split view, use the arrows next to **More** to expand a panel and bring the map back. Tap [**Actions**](./personal-hotbar.md) next to the map tools for ready rolls.
- Focus a token you control and press the arrow keys to move it. On a larger map the view stays still for small steps near the center and follows your piece as it approaches the edge.
- If a move fails, **Retry** checks the pieces again. If someone moved or resized one, choose **Dismiss**, check the current board and start a new move.
- Open **Actors → Stats** to review [conditions](./markers-and-auras.md) or check nearby targets in **Token settings** when a token has an aura.
- In D&D, choose **Review damage** beside your HP to [check defenses and temporary HP](./review-damage.md) before taking a hit.
- Roll from the dice bar or open **Actors → Actions** to [cast a spell, choose a slot or spend a class resource](./actor-actions.md).
- Use **Chat → Odds** to [compare dice formulas](./dice-odds.md) privately before rolling.
- Open **Table audio** to [control your volume and mute](./soundboard.md#control-what-you-hear) or turn off file playback to save data.
- Use chat for table-visible messages.
- Check Journal for public handouts and recap entries.

## Keep private notes

Open **Journal → My notes**. If Journal is hidden, look under **More**. You can also press Ctrl+K or Command+K and enter **private notes**. Type a clue or turn it into a task. By default, your draft saves on this device as you type. Check for **Draft saved on this device** before reloading. If the draft is temporary or a save failed, choose **Files → Save draft file** and keep this tab open. **Token settings → Shared token notes** has a different audience. Table members who can see the token can read its saved notes. An editor’s draft stays local until they choose **Save token notes**. The projector omits notes.

On a trusted browser, **My notes → Files** lets you make a backup or choose **Open My notes offline**. Browser storage is unencrypted. Notes saved there survive signing out. On a shared computer, choose **Use session only** before writing. This removes any existing browser copy after confirmation. Temporary notes disappear on reload, closing the tab or sign-out. Download finished entries with **Save backup** and unfinished writing with **Save draft file** before leaving. Keep both files private. See [what stays on this device](../api/device-storage.md) for recovery, backups and browser limits.

## Send a journal entry

If the GM has enabled player authoring, open **Journal → New journal record** or search for **shared notes**. Check **Visibility** before choosing **Create entry**. The default sends the record to GMs. You may want to send a secret to the GM that way. The game tells you if the entry will leave your journal when saved. To keep a private copy, write in **My notes** first.

## Expected Limits

- GM-only notes, hidden tokens, private actor data, and pending AI proposals should not appear to player accounts.
- If a token or journal is missing, ask the GM to verify visibility before filing a bug.
