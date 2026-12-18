# Draw and test a scene

Choose **Walls & lights** in Prep, or open it under **Layers** or **More** on the board. Anyone who can edit the scene can use this tool. Save or discard pending scene settings first.

The editor starts with the scene’s current walls, portals and lights. The grid keeps its original dimensions and offset. The preview uses your background image, a paused frame for video, or a blank surface. No player sees a change until you save.

## Build a room

1. Pick **Room**. Drag between opposite corners or select the two corners in turn. On irregular maps, use **Wall** to draw a connected outline. Press Escape to finish the chain.
2. Select **Door**. Choose a point on an existing wall to replace part of it with a closed door. Set **Opening** to one to four cells. Short walls become a single portal. Drag away from walls to draw a standalone door. **More → Window** works the same way. Closed windows block movement and allow sight by default.
3. Pick **Light** and place a source. Select it to adjust bright and total radius, colour, intensity, shadows and glow animation. Try **More → Darkness** for a dark region. The light preview shows the reach of sources through your drafted walls.
4. Pick **Sight** and choose an eye position. The shaded area shows where walls and closed doors block the view. This check uses geometry alone. Use the player preview to verify fog, darkness and token senses for a specific player.

## Give a balcony a one-way view

Draw a wall along a balcony’s eastern edge. The people on the balcony stand to the west. A guard on the street stands to the east.

1. Select the wall. In **Sight and light**, choose **West → East only**. The gold arrow points where sight can travel. The compass labels follow the segment, even if you drew it from the other end.
2. Choose **Test west**, then **Test east**. Watch the shaded map change as the eye crosses the balcony rail. Choose the same side again to turn off the test. **Flip direction** reverses the view while keeping the eye in place.
3. Leave **Blocks movement** checked for the railing. Clear it for a screen the party can walk through. Movement is always the same in both directions.
4. Choose **Save map edits**. Check [a sentry’s view](token-sight.md) or preview a player to see the effects of their own light and senses. Dynamic visibility and fog with limited reveals are the best places to try this. An open board with no fog already shows the whole scene.

Shadow-casting lights, darkness and [carried lamps](carried-light.md) follow the same arrow. A light with **Walls cast shadows** turned off ignores barriers. An open door or window admits both directions. Closing it restores its saved direction. Splitting a wall preserves the direction on both halves. Inserting a door leaves the surrounding wall intact and gives the opening its own settings.

An eye exactly on the line or one of its endpoints can look in the arrow’s direction. Beyond an endpoint the wall ends, so add connected spans to close gaps. The editor’s arrows stay off player and shared displays. Wall geometry and settings travel with the scene.

## Adjust existing features

- **Select** a segment or source, or use the feature list and step buttons. Drag a segment to translate it. Drag an endpoint to reshape it. **Join corners** moves attached ends together. Hold Alt to temporarily detach and place freely.
- Disable **Snap to grid** to trace a map freely. Snapping follows square, hex and diamond edges. Lights snap to cell centers. Gridless boards use free placement.
- **Split wall** inserts a midpoint that can be pulled into a corner. **Insert door** cuts an opening centered on a selected wall. Avoid stacking barriers in the same space, since another wall behind an open door will still block passage.
- Enter exact map-pixel positions in the inspector. With focus on the map, use the arrow keys to move the cursor or selection. Hold Shift to move one pixel. Press Enter to place a point. Use Delete or **Remove feature** to remove the selection. Ctrl or Command with Z undoes a draft edit. Add Shift to redo.

## Save and play

For [secret passages](interactive-doors.md#hide-a-secret-passage), check **Secret door** and use **Sight** to see the wall as it will appear to players. Select the crossed eye on your board and choose **Reveal door** when the party discovers it.

To [let players use nearby doors and windows](interactive-doors.md), select the opening and set **Player access** to **Ask GM** or **Nearby players**. Existing maps start with **GM only**.

Choose **Save map edits** to apply changed wall and light lists as a single undoable edit. The editor leaves background, grid, tokens, fog and annotations intact. If another GM edits the scene, **Review latest** merges independent changes for inspection before saving. A conflicting edit to the same feature or a changed map requires a fresh draft. Close and choose **Discard changes** to leave without saving.

During play, double-click a door to open it, or select it and choose **Lock door**. **Layers → Wall & light handles** controls the editing handles for this view. Illustrated Live Table maps start with only portals interactive. In Prep, smaller maps also show other handles by default. This preference does not change other people's views. **Undo scene edit** rolls back the latest scene edit. In Blank Canvas it restores the last local change to walls and lights, and the whole session stays in this tab.

For an existing image, try [Trace map](map-tracing.md) first. For an instant floor plan, try the [dungeon builder](dungeon-builder.md).
