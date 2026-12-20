# Roofs, canopies and entry messages

Use **Foreground** at the bottom of the map to cover a room or put a cue on a path. A player looking at a building from outside sees its roof. When the centre of their token enters, the roof fades on their screen. The player can still click or move their token with the keyboard. Someone waiting outside sees the roof until their own token enters.

## Prepare a room

1. Open **Foreground** or **Board → Foreground** on small screens. Choose **Roof**, **Canopy**, **Image** for a picture uploaded in Assets, or **Entry cue** for a message without cover.
2. Give the area a name. Choose **Players** for a shared exterior or **GM only** for a private overlay or reminder. Turn on **Show name on map** to put a sign on the exterior.
3. Select a rectangle or ellipse. **Draw on map** lets you drag out the area, then drag it to move or use the corner handles to resize it. A tap centres the current shape. Arrow keys move one pixel and Shift with an arrow resizes. Press Enter or select **Use area**. You can also enter exact coordinates under **Position and size**.
4. Add an optional message such as “Someone is winding a clock behind the bar.” A cue always needs a message. Select **Save area**. Open **Foreground** again and choose its name under **Area** to adjust it, raise it for everyone or remove it. Scene undo restores the previous edit.

If you close **Foreground** or reload, return to the same scene and choose **Resume area**. One unfinished area per scene stays in this browser for your GM seat. **Use area** keeps the drawn bounds in the draft. **Save area** applies the change to the shared scene and clears the draft. **Discard draft** leaves the scene alone. A changed map can make a draft unavailable.

## During play

- A player sees an entry message while at least one visible, controlled player token is inside and the area is in sight. The player can collapse the message. It returns after the last of their tokens exits and one comes back. Moving a preview across a boundary does nothing until the move lands.
- A **GM only** reminder shows the GM who entered. Try “Ask the scout for a perception check.” Neither the reminder nor its boundary goes to players. GMs see translucent art so they can run the room.
- Fog, walls and light still apply inside. **Keep raised for everyone** uncovers the room without sending entry messages to people outside. A public roof also hides other tokens whose centres are underneath from players outside. Choose **More → Preview player view** to [check the result for a particular player](gm-map-guide.md#rehearse-and-play).
- The background image, shared roof art and independently published handouts remain shared. For a secret, use a private cue, hidden tokens or GM-only content. Avoid printing secrets on the shared map.

## For integrations

Each scene can hold up to 100 optional `foregroundTiles`. Storing them on the scene keeps decorative art and cues out of character ownership, combat, targeting and ordinary token movement. The API derives raised areas and current messages in `VisionSnapshot.foreground` for each seat. Old scenes need no migration. Campaign archives retain the areas and image references. Include asset files when transferring uploaded art.

Send one `foregroundTile` command in a scene PATCH, with the scene's `expectedUpdatedAt` and an `Idempotency-Key` header. Reuse the tile ID for edits or send `{"remove":"loft"}` as the command to delete it. Editing requires `scene.update`, `campaign.update` and `token.reveal`.

```json
{
  "expectedUpdatedAt": "2026-12-01T18:00:00.000Z",
  "foregroundTile": {
    "id": "loft",
    "kind": "roof",
    "audience": "players",
    "label": "Loft",
    "x": 300,
    "y": 200,
    "width": 250,
    "height": 200,
    "entryText": "A lamp flickers behind the barrels."
  }
}
```
