# Floors, stairs and portals

Run a tower, a ship or a dungeon as one location with several maps. Each floor is a scene with its own art, grid, walls, lights, fog and [foreground](scene-foreground.md). A stairway or portal joins two maps. A scout can go ahead while the rest of the party stays downstairs.

## Prepare two floors

1. Open the map in **Prep** or **Live Table** and choose **Levels** near the lower left, or **Board → Levels** on small screens. If you need another map, choose **Create draft floor** and set it up as a scene. Open **Levels** on either floor.
2. Choose **Add passage** if the editor is not already open. Select the **Other floor**, then choose **Stairs** or **Portal**. Both work in either direction.
3. On each preview, click to place the highlighted area, drag outside it to draw a new rectangle, or drag the handles to resize. Arrow keys move one grid step. Hold Shift to resize or Alt for one pixel. Use **Position and size** for exact coordinates. Leave enough clear space for every token you intend to move together.
4. Name each end. For example, use “Spiral stair” at the entrance and “Back upstairs” at the landing. The labels can describe where to go without revealing a secret room's name.
5. For a private passage, leave **Allow players to cross** off. Turn it on to let a player decide when to cross with their character. Choose **Save passage**.

Close **Levels** or choose **Back** to pause an edit. Return to **Levels** on the starting floor and choose **Resume passage** or **Discard draft**. This browser keeps one unfinished passage per starting floor for your GM seat. The editor checks both floors again before resuming. Saving or removing the passage clears the draft. A draft never moves the party, picks travellers or changes the active floor.

The **Levels** window lists every connected floor. Select a floor to inspect it privately. The **Live** marker stays on the active floor. Editing either end changes both ends. To remove the last route to an occupied floor, bring the travellers back first.

## At the table

- **As a player**, move your token so its centre is over an entrance you can see. A button such as **Take Spiral stair** appears. Choose it to cross, or keep walking. When multiple choices are available, select the token and passage first. A return passage is available from the other end if it is visible and open to players.
- **As GM**, select **Move party** beside a passage. Choose visible player characters on this floor, even if they are away from the entrance. Leave **Switch the active table** off to split the party. Turn it on with the full party selected to bring spectators and the shared display along. During a live session with linked scenes, include the destination in that session before switching the table.
- **Undo crossing** restores the previous positions and active floor from either end. It expires when a floor or traveller changes. Resolve combat before moving a participant. A locked token, a second copy of the same character or a crowded landing can prevent a transfer. The GM can clear or enlarge the landing and try again.

A player sees the floor their character has reached. A player controlling several characters may have access to more than one floor. Placing an extra piece on a draft map during prep does not grant that access. The shared display follows the active scene.

In **Manage → Scenes**, check **Activation history** for the latest time this map went live. Expand **Earlier activations** to see prior visits. The host keeps the last 20 per scene. The previous scene uses its current name. If it was deleted or you no longer have access, the panel says **Previous scene unavailable**.

Only authorized prep roles receive the scene’s activation history. Players cannot see previous map IDs in that history, even after you remove the last passage. See [Run a two-floor encounter](gm-map-guide.md) to rehearse the route from a player’s viewpoint.

## Saves and integrations

Each map is a normal scene. The selected token keeps its ID and character link when its `sceneId` changes. Optional `Scene.levels` records hold paired links and the IDs of travellers who arrived. The server computes lighting and visibility per floor and exposes available choices in `VisionSnapshot.levelOffers`. A player choice contains only the local label, passage type, token ID and link ID. Use a full campaign archive to keep links and the party's positions. Include the assets when transferring map art. Undo is local to a live table. To duplicate a connected location, copy both ends together.

Restoring linked floors into an existing campaign requires the same permissions as editing passages (`campaign.update`, `scene.update` and `token.reveal`). If restoring an older map would leave a passage without its other end or a traveller on the wrong floor, the import stops before changing the table. Restore both floors and their tokens together, or bring the older map into a separate campaign copy.

The TypeScript client exposes `updateSceneLevels(sceneId, command, idempotencyKey)`. The REST endpoint is `POST /api/v1/scenes/{sceneId}/levels`. Send a unique `Idempotency-Key` per intent and the current `expectedUpdatedAt` of the source. Reuse the key and identical body for a retry. The command accepts `connect`, `remove`, `travel` and `undo`. The GM supplies the destination revision for passage edits and party transfers. Player travel uses one token with its current revision. Read a fresh campaign snapshot after a successful command or a `scene.levels.changed` event.

```json
{
  "action": "travel",
  "expectedUpdatedAt": "2026-12-01T18:00:00.000Z",
  "linkId": "spiral-stair",
  "tokens": [
    { "id": "tok_scout", "expectedUpdatedAt": "2026-12-01T18:04:00.000Z" }
  ]
}
```
