# Invite And Session Guide

Players need a browser and the table address from their GM. They do not need to install the API, run developer checks, or use a demo account. Check the [supported browser statement](./supported-browsers.md) before the session.

## GM: create and share an invitation

1. Select the intended campaign and open **Manage → People**.
2. Under **Invite someone**, choose **Player** for an ordinary participant. **Observer**, **Assistant GM**, and **GM** grant different access; choose them only for those table roles. To stop anyone else from using the link, fill in **Only for this email**.
3. Choose **Create invite link**, then **Copy link**, or **Share** on a phone. Send the link to that player yourself in a text or chat. The app doesn’t email it.
4. Create a separate invitation for each player. After acceptance, check the campaign members list and the player's role.

Use the address of your running server. A link beginning with `localhost` or `127.0.0.1` works only on the computer hosting that address. Ask the server administrator for its player-facing address if the copied link is local.

### Replace a lost starter invite

If setup stopped after you requested a starter invite, choose **Retry Campaign Setup**. The server may have saved the invitation even if its one-time link never reached you.

As campaign GM, you can replace a lost link without workspace admin access. In **Manage → People → Invite someone**, search for the player’s email and check the campaign and role. On the matching **pending** row, choose **Revoke invite** and wait for **revoked**. Enter the role and any email again, choose **Create invite link**, then **Copy link** and send the new link privately. If the player already accepted, ask them to sign in instead.

### Desktop hosts

In the desktop app, create the campaign invitation first. Choose **Host** in the main navigation, select **Share**, wait for **Connected**, then use **Copy**. The desktop link includes the invitation currently selected for this campaign. Keep the desktop app running and internet sharing active while remote players are using the table.

For additional players, create a new invitation for each person. Choose **Copy link** in **Manage → People** for the player you just invited. To share an address without a token, choose **Show table address** under **Host**. The player can use **Join a game** on the sign-in screen. Do not send a local desktop address to a remote player. If sharing reports an error, resolve it with the host before expecting the invite to open. See [Desktop Hosting](../deployment/desktop-hosting.md) for host setup.

## Player: accept your invitation

1. Open the link your GM sent, or choose **Join a game** and paste it into **Invite link or code**. You can also paste a code that begins with `oti_`. A link must match the server and table you opened. For a link to a different table, verify the address with your GM and open that link directly.
2. Check the game and role in **Invitation details**. If you are already signed in, select **Use** with your account and skip to step 4. If your table offers **Sign in with SSO in a new tab**, return here after signing in and select that account. Your invitation stays in this tab.
3. Otherwise, choose **New account** or **Existing account** and enter the email used for your invitation. You can switch between them without losing the invitation or your email. For a new account, add an optional display name and choose a password of at least eight characters. For an existing account, use your current password.
4. Choose **Accept Invite**. If prompted, enter your MFA code or recovery code and try again.
5. Confirm the campaign opens. Check your name and email under **Account** or **Manage → Account**, then return to **Live Table**. Keep the table address for next time.

If you are already signed in, a direct link still shows **Invitation details**. Choose **Return to my table** to dismiss it without joining. To paste a code from the table, open **Account → Join a game**. GMs with access to **Manage → People** can find **Join a game** there.

If another tab changes the signed-in account, check the name or email and choose again. If a different account is open, log out under **Account** and open the invitation again.

An expired, revoked, or invalid invitation needs a new link from the GM. If the invitation says it has already been accepted, use **Login** with the account that accepted it and select the campaign. Accepting an invitation is a one-time step.

## Choose your character

If the campaign allows it, select **Create a character** to [build your own hero](../api/character-creation.md#let-players-join-with-their-own-characters) and play right away. If the creator asks you to choose a position, pick the reserve character whose map spot you want. You can choose any available class.

You can see a name in **Party** before you can read that character’s sheet. If you already own a character, select it in **Party**. Otherwise, open **Live Table → Choose your character** and pick an offer such as **Claim Valen Ash**. Claiming makes you the owner, selects your token and opens your sheet. You keep that character when you return.

If no offer appears, ask your GM to place a visible token on the active map for an unassigned character or one they own. They can then offer that character under **Manage → People → Offer player characters**.

You can control a token and still see **This sheet is private**. To let you read a sheet, the GM can select the character and your name under **Manage → People → Private sheet sharing** and choose **Share private sheet view**. This grants no editing or movement rights. The GM can end that sharing with **Remove private view access**.

## Player: get ready to play

Check that you see your token on the scene the GM activated. Make one token move, send a short **Chat** message, and make a roll from the dice tray. Ask the GM to confirm all three appear on their screen. Use **Handouts** or **Journal** for material the GM has shared.

Your campaign role does not automatically give you control of every token. If your token is missing or cannot move, tell the GM which character and scene you expect. They should check the token's **Owners**, lock, visibility, and the active scene. Private GM content is not part of the player view.

## Reconnect or return for the next session

**Keep the original tab open.** Before reloading, signing out or switching to a replacement link, open **Journal → My notes → Files**. If you see **This session**, a save warning or you are changing links, download finished entries with **Save backup** and unfinished writing with **Save draft file**. A new link can open a separate notebook. See [how to move your notes](../api/device-storage.md#before-joining-a-new-link-or-changing-roles).

- **Brief connection loss:** the app retries automatically. Wait through **Reconnecting** and **Syncing** for **Connected**, then check the current scene, chat, and token position before repeating an action.
- **Still disconnected:** check your connection and ask the GM whether the server is running. A desktop host must keep the app open and **Desktop Host** sharing connected. Once the host is available, reload the page.
- **Sign-in requested:** use **Login** with the same account and select the campaign. You do not need a fresh invitation for every session. Use **Forgot password?** if needed; contact the server administrator if the reset message does not arrive.
- **Wrong account or campaign:** check **Manage → Account**, log out if necessary, and sign in with the account that joined. If your membership was removed, ask the GM to restore access.
- **State still looks wrong after reconnect:** stop repeating the failed action and tell the GM what you last did and what the screen shows. The GM can download a **problem report** under **Manage → Archives** for [Issue Reporting](./issue-reporting.md).

The GM should save a campaign archive before the first session and after play using the [backup steps in the GM guide](./first-run-gm-guide.md#save-a-backup-and-return-next-time). Refreshing or signing back in should use the server's current campaign; restoring an archive is a separate recovery decision.
