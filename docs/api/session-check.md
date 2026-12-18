# Check the table before play

In **Prep → Sessions**, choose **Check table**. Select a saved session first to include its linked scenes and encounters. The map picker opens the session’s selected starting map when available and marks the live map. Choose another scene to inspect it without moving anyone.

## What players see

Each active player and observer has a seat, including people who are offline. **Online** counts current connections by person. **On map** means that at least one connection has selected the map you are inspecting. Neither status confirms attendance.

Choose a name to see the server’s read-only map for that member. Zoom in to check a starting area, then use the percentage button to fit the map again. The map respects the seat’s fog, walls, lighting, foreground tiles and floor access. If a player cannot reach a linked floor, check their placement and level access. A missing preview never falls back to the GM board.

The surrounding notes are private to the GM. They distinguish pieces visible on the board from those the player controls, the pieces they can move and the number of distinct sight sources in the projection. Open an assigned character by name. **Inspect map** takes you to the relevant piece to review its layer, lock, ownership or vision. **Manage people** opens membership settings.

- A character owner and a directly assigned token controller both count. The desk suggests placement when another player already has a visible party piece there. Blank scenes and observers do not require pieces.
- A dynamic scene needs player vision and either light or a suitable sense. The desk samples the center of each controlled piece against the projected vision. Check the preview for partial cover, blocked paths and the rest of the room.
- A locked piece, an offline player or a dark opening can be intentional. Nothing in this check prevents starting a session.

## Map files and links

Review missing scene or encounter links, missing encounter tokens and broken sheet links. The desk also checks token centers against the map boundary and examines references to backgrounds, foreground tiles, token art and portraits. It reports missing or expired records, incompatible media types and missing managed storage.

Choose **Test files** to check up to 25 distinct managed files at a time. This sends authenticated HEAD requests to the engine and compares the returned content type. It skips external addresses. A successful response does not guarantee that every browser can decode the file. Check the player map as well.

Checks use the saved plan. Save any draft before following links away from the desk. After making changes, reopen **Check table** or choose **Run again**. Refreshing a preview never activates a scene, edits a token, starts a session or sends a message.

## Read-only API

Use the existing scene preview with the optional activation projection.

```ts
const preview = await client.scenePlayerPreview(sceneId, userId, { projection: "activation" });
```

`GET /api/v1/scenes/{sceneId}/player-preview?userId={userId}&projection=activation` requires `scene.update`, `campaign.update`, `actor.readPrivate`, `scene.activate` and `token.reveal`. The target must be an active player or observer with campaign and projected scene access. Both users’ read permissions apply. The server computes the normal player view with a temporary active scene flag. It preserves split-floor arrivals, scene revisions and history.

The response has `readOnly: true`, `projection: "activation"` and a snapshot for the requested seat. Chat, handouts and combats are empty in this mode. The response uses `Cache-Control: no-store`. Omitting `projection` retains the standard live player preview.
