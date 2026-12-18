# Let a player open a door

A scout reaches a locked door and asks the GM to open it. The GM can ask for a roll, approve the request or decline. When the door opens, light can spill into the courtyard and the scout can see the guard outside.

## Set up the opening

1. Open **Prep → Walls & lights** on a campaign scene. Select an existing door or window, or [cut a door into a wall](walls-and-lights.md).
2. Choose **Player access**. **GM only** is the default, including for older maps. **Ask GM** requires approval for each change. **Nearby players** allows players within reach to open and close the opening themselves.
3. For a door, choose **Lock door** to close and secure it. Under **Nearby players**, only the GM can remove the lock. Under **Ask GM**, a player can ask for an unlock and the GM must explicitly choose **Unlock & open door**. Windows have no locks.
4. Check **Blocks sight** and **Blocks movement** for the closed state. A window can admit light and still stop movement. Choose **Save map edits**.

These controls require permission to edit scenes and reveal tokens. Saved player access travels with the scene when you copy it or export it. Requests stay on the host.

## Use it at the table

Move a token you control beside the opening. A handle appears on the map with a button near the edge of the board. The label includes your token and the direction of the opening. If several choices are available, use **Token and opening** to move the handle to the one you want. Tap the button or tab to it and press Enter.

For **Ask GM**, you can withdraw while waiting. The GM sees **Door requests** on the board. Each request identifies the player, token, scene and map coordinates. This also works when players are on [different floors](scene-levels.md). Reviewing a request leaves the GM on the current map.

Requests expire after two minutes. Moving or editing the token, changing the scene, or losing access invalidates a request. The server checks sight and reach again before approval. If the GM declines, the player sees **GM declined** and can ask again. There is room for four pending requests per player and 32 across a campaign.

Opening or closing changes the wall and updates live sight and movement. **Undo scene edit** can restore the previous wall. An existing **Door opens** table rule fires on the transition from closed to open. Asking, declining, withdrawing, closing and retrying a completed action do not fire it.

## If there is no button

- Use a visible, unlocked player-layer token on your current floor. You need permission to read and move tokens and must control the piece directly or through its actor.
- Bring the piece within half a grid step of the opening. Gridless maps use half the smaller token dimension beyond the footprint.
- Leave a clear path from the center of the piece to the handle. A transparent barrier can still block reach. Hidden fog, covered roofs and darkness can block sight. On dynamic maps, the acting token needs its own sight. Try a [carried light](carried-light.md) or an appropriate sense. [Remembered ground](map-memory.md) does not grant live sight.
- Clear the opening before closing it. A GM can use the regular wall editor for exceptional situations.
- Look for the button in the live player seat. Table Display, player preview and the single-user Blank Canvas do not send door commands.
