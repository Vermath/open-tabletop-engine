# Let a player open a door

A scout reaches a locked door and asks the GM to open it. The GM can ask for a roll, approve the request or decline. When the door opens, light can spill into the courtyard and the scout can see the guard outside.

## Set up the opening

1. Open **Prep → Walls & lights** on a campaign scene. Select an existing door or window, or [cut a door into a wall](walls-and-lights.md).
2. Choose **Player access**. **GM only** is the default, including for older maps. **Ask GM** requires approval for each change. **Nearby players** allows players within reach to open and close the opening themselves.
3. For a door, choose **Lock door** to close and secure it. Under **Nearby players**, only the GM can remove the lock. Under **Ask GM**, a player can ask for an unlock and the GM must explicitly choose **Unlock & open door**. Windows have no locks.
4. Check **Sight and light** and **Blocks movement** for the closed state. A window can admit light and still stop movement. Choose **Save map edits**.

These controls require permission to edit scenes and reveal tokens. Duplicating a scene or restoring a campaign archive keeps the settings. Copying a map to another campaign through the library preserves secret doors and resets player access to **GM only**. Requests stay on the host.

## Hide a secret passage

1. In **Walls & lights**, select a solid wall and choose **Insert door**, or select an existing door.
2. Check **Secret door**. The passage closes and blocks movement, sight and shadow-casting light from both sides. Choose **Once revealed** to decide who can use it after discovery. **Lock door** is independent.
3. Choose **Sight**. The crossed eye disappears and straight sections of masonry meet without a door marker. Choose **Save map edits**. Use player preview to check the result with the party's lighting and fog.
4. When someone discovers the passage, select the crossed eye on your board and choose **Reveal door**. Players now see the door. It stays closed and keeps its lock. If you prepared **Nearby players**, a scout in reach can open it once unlocked.

Double-clicking a secret door leaves it concealed. Revealing a door does not fire **Door opens** table rules. **Undo scene edit** can conceal it again, though players may remember the location.

The tabletop hides the door controls and sends a solid wall in their place. Check the background art for drawn hinges, handles or other clues. Use fog or dynamic sight to keep the room beyond out of view.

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
