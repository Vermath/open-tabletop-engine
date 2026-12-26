# First-Run GM Guide

Use this guide to take a new campaign from account setup to a playable table. Check the [supported browser statement](./supported-browsers.md): desktop Chromium is the automated compatibility baseline, and Firefox 151.0/WebKit 26.5 on Windows have [bounded owner-setup and play evidence](../verification/crossbrowser-2026-09-06.md). Actual Safari, mobile-device, and assistive-technology certification remain separate.

## Open your table

Choose the access path you have:

- **A server already exists:** open the web address supplied by its administrator. Use **Login** with your account or **Join a game** with a GM invitation. For public registration, choose **New account**, enter your details and select **Register**.
- **You have a desktop installer/build:** install and launch the supplied OpenTabletop desktop app. It starts its local server and opens the table. See [Desktop Hosting](../deployment/desktop-hosting.md) and the [desktop release/build instructions](../../README.md#desktop-releases) for packaging details; this guide does not assume a published installer is available.
- **You are setting up the server yourself:** complete [Self-Hosting](../deployment/self-hosting.md), then return here. Contributors running from source can use the separate [Development instructions](../../README.md#development).

A remote player needs your reachable table address. A `localhost` address opens that player's own computer; it does not connect to your table. Desktop internet sharing is covered in the [invite guide](./invite-session-guide.md#desktop-hosts).

## Create your account and campaign

On a completely new installation, Thistlewick the setup wizard walks you through it:

1. Choose a language and **Let's begin**. The speaker button beside Thistlewick turns the voice off.
2. Enter your **Name**, **Email** and **Password** (at least eight characters). Save the password. A server without email can't send a reset link.
3. Start with **The Ember Vault**, which is ready to play, or **An empty map**. Name the campaign and choose **Make my table**.
4. Decide what AI may read, or choose **No AI for now**. If you turn it on, sign in to OpenAI with the code shown. The whole server shares that account.
5. Make an invite link for each player, or do it later.

You can close the wizard after step 3. To open it again, search for **Setup wizard** with **Find tools**.

On a server with accounts, choose **Start a campaign** when available, then sign in or use **New account** if registration is open. You can also sign in directly and open **Manage**. Registering alone leaves your campaign list unchanged.

After either ending of the solo adventure, eligible hosts can choose **Run this with friends**. **Continue to setup** ends the solo run in this tab. After you sign in, setup opens with **Play Ember Vault** selected for a fresh, private campaign. Your solo rolls and edits stay local. To keep an edited map, download it from **Manage → Campaign** before leaving the demo. If the browser already has a setup draft, choose whether to keep it or discard it before starting fresh.

To finish setup, follow these steps.

1. Open **Manage → Campaign → New campaign**.
2. In **Campaign**, choose **Blank campaign** or **Play Ember Vault** under **Starting adventure**. Ember Vault uses D&D 5.5e SRD and suggests a name. Set the campaign name and visibility, then select **Next: Scene & map**.
3. A blank campaign offers **First Session** and welcome notes. Clear **Include starter content** to customize the opening scene. Ember Vault opens on the calibrated **Vault Entry** map with Valen Ash, Mira Vale, three guards, and **The Ember Key** player handout. Run **The Vault Watch** from the Encounter Builder to review initiative and start combat.
4. In **Invitation**, optionally enable **Create starter invite**, enter the player's email, and select **Player**. You can also use **Skip for now** and invite people later.
5. Review the settings and choose **Create Campaign Setup**. If setup reports that the campaign already exists but a later step failed, use **Retry Campaign Setup** to finish it, or **Keep campaign as-is** to continue with the existing campaign.

If **Campaign** is unavailable, ask the server administrator to confirm your workspace or GM access. Do not use a demo identity to gain access to a real campaign.

## Invite one player

Select the campaign, then open **Manage → People → Invite someone**. Choose **Player** and **Create invite link**, then **Copy link**. Send it yourself in a text or chat, because the app doesn’t email it, and ask the player to complete **Accept Invite**. Create a separate invitation for each player.

Check that the player appears in the campaign members list. The [invite and session guide](./invite-session-guide.md) covers [replacing a lost starter invite](./invite-session-guide.md#replace-a-lost-starter-invite), existing accounts, desktop sharing, expired invites, and returning to the table.

## Bring an existing character

Choose **Party → Import character** to review a portable character file, a JSON sheet, an attribute list or one CSV row. The table shows changed values and skipped entries before creating anything. A player can use **Download for GM** and give you the checked file privately. When importing, choose the player as owner. Each import adds a separate character.

To take a character to another game, select it in **Party**, then use **Stats → Export character → Download character JSON**. Keep the file private. See [portable character files](../api/character-files.md) for examples, supported systems, limits and recovery.

## Prepare the first scene

The **First-session steps** card under **Manage → Campaign** links to character creation, invitations, scene preparation, encounters, and play. You can return to it as you prepare.

1. Open **Prep** and select the scene you want to prepare. To create another scene, use **Manage → Scenes → New scene**.
2. In **Manage → Scenes**, confirm the selected scene's name, then choose **Upload map to [scene name] & calibrate** and select your map image. An empty scene takes the image's dimensions when they can be read. If the scene already has a map or prepared content, review the preview: **Keep canvas and replace map** preserves the canvas and placed content; **Create new scene at image size** prepares a separate scene; **Keep image in library only** leaves scene content alone. Wait for the upload and chosen placement to finish, then check the intended scene.
3. In **Prep**, choose **Calibrate grid**. On a square map, try **Find printed grid** or use **Block** and drag across three cells in each direction. Check alignment near both edges, then choose **Apply square grid**. See [grid alignment](grid-alignment.md) for other shapes and fine adjustments. For gridless play, choose **Gridless** in the scene's grid settings and save.
4. Use **Open character creator** in the **Party** rail or **Create a character** in the first-session card. Complete the creator, choose the player under **Played by** on **Finish**, and select **Create character**. The player must already be a campaign member to appear in that selector.
5. Open **Actors → Place actors**, then click the character to place a token on the selected scene, or drag the character to a specific map position. Select the token and check its **Owners** in the token controls. Make sure the intended player can see it and it is unlocked for movement.
6. In **Manage → Scenes**, save any scene edits and choose **Activate** for the opening scene. Selecting a different prep scene is separate from activating the scene for players.

A player sees the next map with its own fog, even if they can still read the previous scene. Unrevealed areas of manual fog appear black to players. Fog covers the board on screen. The browser still loads the map image, so keep GM-only labels, solutions and secrets off that image.

You can add encounters and handouts later. For the first check, one scene, one player character, and one controllable token are enough.

## Play and confirm the shared table

Open **Live**. Have the invited player open the same campaign using their own account and confirm:

- Both of you see the active scene and the player's token.
- The player can move that token and you see the move without reloading.
- A message in **Chat** and a roll from the dice tray appear for both of you.
- The player can open the intended character sheet and shared handouts; private GM material stays private.

If a player cannot move a token, check its owner, lock, visibility, and active scene before changing their campaign role. Invite roles and character/token ownership are separate settings.

## Set a difficulty

Enter `1d20+5` in the **Chat** dice tray and open **Odds**. At a target of **15**, the chance of rolling at least that total is **55%**. Choose **Compare** to see how advantage changes it to **79.75%**. Drag the target on the chart or use the arrow keys to try another difficulty.

The [dice odds guide](./dice-odds.md) explains comparisons, exact totals and supported formulas. Close the dialog to leave your tray unchanged, or use a formula in the tray and roll separately.

## Mark the party on the map

Select a token and open **Token settings**. Choose **Leader** to mark it, then **Add aura** to draw a measured ring. Use the preview to see who’s inside. The [markers and auras guide](./markers-and-auras.md) explains targeting, distance and character conditions.

In a D&D game, choose **Review damage** beside a character’s HP and **Use my marks** to bring those targets into one [damage review](./review-damage.md). Check each result before applying the hit.

## Change the mood

Open **Soundboard** and use the headphones beside **Fireside** to listen privately. Choose the cue’s play button to bring harp music and a crackling fire to the whole table. No files or links are required. Use **Stop all** to end playback for everyone.

The [soundboard guide](./soundboard.md) explains how to save a cue that changes the scene and weather, add your own tracks and advance an ordered playlist.

## Bookmark and share a view

Use **Back** and **Forward** to revisit a campaign, scene, inspector panel or record. Select a journal title to focus that entry. Bookmark the resulting address to return to it later. Save or discard pending Scene Manager changes before navigating away.

To send a link to a player, choose the chain icon beside the selected scene, on a character card or in a journal entry’s actions. If your browser blocks clipboard access, copy the selected address in the dialog. Use the table’s reachable web address when sharing remotely.

These links open **Live Table**. A record link leaves your current prep scene out of the address. The recipient signs in with their own account and needs existing access. A scene link never activates the scene. Players can follow it only when the scene is active. Private or missing records produce the same unavailable message.

## Show the map on a TV or projector

Use **Table display** for in-person play with an extended desktop. The second window runs on your signed-in computer. Keep control of that computer and show only the display window to the table. Its address alone cannot pair a screen.

1. In **Live Table** or **Prep**, choose **Table display → Open display**. Allow pop-ups for your table if prompted. Move the new window to the TV and press **F** there for full screen.
2. Use the camera panel in the GM window to zoom. Drag the miniature map or focus it and use the arrow keys to pan. **Fit** shows the whole scene. Closing the controls leaves the display running.
3. For physical miniatures, choose **1-inch grid**. Hold a real ruler against the TV and adjust the slider or **Pixels per inch** until the gold line measures one inch (25.4 mm). Select **Set scale**. Choose **Hide digital tokens at 1 inch** to leave room for your pieces while keeping the scenery. The browser remembers the calibration. Check it again after changing the monitor, system scaling or browser zoom. A gridless scene always uses visual zoom.
4. **Combat turns** shows only visible participants. **Reduce motion** pauses moving map effects on the display. Use **Hide map** for an intermission, **Show map** to resume and **Stop display** to close the window.

The screen follows the active scene while you prepare other scenes. It uses the sight of a visitor with no owned tokens. Shared fog reveals work on the screen. A scene that requires personal token sight stays dark. Private notes, sheets, chat and GM layers stay off the display. If the connection fails, the map clears while the GM window retries.

## Save a backup and return next time

Before the first session and after play, open **Manage → Archives**. Under **Save a copy**, select **The whole campaign** and choose **Save campaign file**. **Save as JSON** is available for small campaigns and older tooling. Keep the completed file somewhere you can find outside the table's data folder.

Campaign archives omit **My notes**. Before ending a desktop share, give each player time to download finished entries with **My notes → Files → Save backup** and unfinished text with **Save draft file**. Your table keeps its address for the next share, so the notebook stays in each player's browser. Replacing the link opens a separate notebook.

To check an archive without applying it, under **Bring in a campaign**, select **Only check the file** and **Everything**, then choose **Check a file** and your saved file. Read the validation result. Applying an archive is a deliberate import/restore operation; it is not a reconnect step. Server owners should also follow [Backup and Restore](../deployment/backup-restore.md) for installation recovery.

Next time, start the desktop app or ensure the server is running, open the same table address, and use **Login** if needed. Select your campaign and opening scene. For a connection interruption, wait through **Reconnecting** and **Syncing** until **Connected**; the app reloads shared state automatically. If it stays disconnected, check the host and network. Back up any temporary or unsaved writing in the original tab before reloading and signing in with the same account. See [session recovery](./invite-session-guide.md#reconnect-or-return-for-the-next-session).

If something blocks play, choose **Download problem report** in **Manage → Archives** and include the steps, expected result, and actual result using [Issue Reporting](./issue-reporting.md). Review the bundle before sharing it.
