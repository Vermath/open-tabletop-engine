# Explore a map together

A scout walks down a dim hall and turns a corner. The hall stays on the scout’s map in muted ink. A sentry who walks into the hall stays out of sight until someone can actually see them.

## Set up a scene

1. Give each player control of a token, turn on its vision and set a useful range. On a [dynamic map](../api/universal-vtt.md), choose [daylight](living-maps.md#change-the-time-of-day), place lights, attach a [carried lantern](carried-light.md) or give the character a suitable sense.
2. In **Map tools → More → Fog and vision → Map memory**, choose **Each player** for independent maps or **Party map** to share discoveries among players who can access that floor. Save the setting. New scenes start with memory **Off**.
3. Use **Preview player view** to check a starting position. A preview, camera pan or hover leaves discovery history untouched.
4. Move an owned piece. The host records what that piece could see at the start and end of the confirmed move. Undo restores position while the things already seen stay on the map.

Use [Plan move](movement-planner.md) to explore on the way. A torch carried around a corner can reveal the bend, even if the scout can no longer see it after the move. The host checks up to 11 intermediate positions along the verified route. Long routes, busy maps and large groups may leave gaps. Direct drags and teleports only record the endpoints.

These intermediate views reveal ground only. They never trigger a trap, cue, sound or level change. A route through a danger zone still needs a ruling from the GM.

**Authored fog.** With memory enabled, unexplored ground goes dark even before the first brush stroke. Players see through their pieces and in areas you explicitly reveal. A reveal alone leaves no permanent discovery. Turning memory off on a scene without active fog opens the whole map.

**Dynamic lighting.** A sight line needs light or an appropriate sense. Closed doors and solid walls block it. Darkvision works in ordinary darkness. Blindsight, tremorsense and truesight can also bypass magical darkness. Hide fog takes precedence. A closed roof or new patch of darkness covers previous discoveries until the ground is clear again.

## Read the map

**My map** or **Party map** shows the approximate percentage of this floor recorded so far. Click it to hide or show remembered ground on this device. The browser remembers this choice for your seat until the GM resets the map. The host stores the discoveries. Rejoining from another device uses your current map and sight permissions. Static backgrounds appear muted. Blank boards and video maps use hatching. At walls and narrow openings, the map leaves partially visible cells dark.

Even with a shared map, each seat keeps its own live sight. Only live sight can reveal another creature, trigger an entry message, offer a [stair or portal](scene-levels.md) or authorize a planned route. A shared table display receives no player's discoveries.

## Clear or replace a map

Choose **Clear map**, confirm that everyone’s discoveries on this floor will be erased, then choose **Clear discoveries**. Switching modes or turning memory off also clears discoveries. These changes require a GM and cannot be undone.

The host retains discoveries across reconnects and restarts. Each floor has separate records. Switching scenes and revisiting a linked floor preserve them. Replacing the background, changing the map dimensions, grid calibration or visibility mode starts fresh. A copied scene or portable campaign archive carries no discovery history. A full host backup includes it.

Fog and memory control presentation. A client that receives a background image can inspect the original artwork. Keep secrets in GM-only entries or layers. The server checks live sight separately before sending tokens and other restricted records.

## API

Send `PATCH /api/v1/scenes/{sceneId}` with an `Idempotency-Key`, the current `expectedUpdatedAt` and just one `mapMemory` command.

```json
{
  "expectedUpdatedAt": "2026-11-18T20:44:00.000Z",
  "mapMemory": { "mode": "individual" }
}
```

The mode can be `individual`, `party` or `off`. Send `{ "reset": true }` in `mapMemory` to keep the mode and erase discoveries. The command requires `campaign.update`, `scene.update` and `token.reveal`.

Read `GET /api/v1/scenes/{sceneId}/vision` afterwards. An enabled map returns `mapMemory.mode`, a generation ID and the matching scene revision. An eligible player can also receive `mapMemory.mask`. Its base64 bytes contain one bit per cell in row order, least significant bit first. Divide scene width by `columns` and height by `rows` for the cell dimensions. The host limits each dimension to 256 cells.

Paint an opaque cover for `strictVisibility` and dynamic fog, using the current vision polygons for the live openings. Clip a separate, muted copy of the artwork to the remembered cells over that cover. Never cut holes in live fog for remembered areas. Discard the mask when the user, scene, generation or matching scene revision changes.
