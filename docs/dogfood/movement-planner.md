# Plan a move

See how far a character can get before moving their piece. The preview stays private to your seat until you ask the GM to review a route. Other players see the final position after you confirm.

## Move without dragging

On a touch screen, open **Find token** near the lower left of the board. The same control appears on desktop for small or stacked pieces. It lists the visible tokens on the active layer. Choose a name to select and zoom in, or choose **Plan** beside a piece you can move. Search appears when the list has more than five entries.

Tap a destination in the highlighted range. On touch screens and at overview scale, the **Step** arrows let you adjust by one cell at a time. You can also start with the arrows alone. Hex maps have six directions. Gridless maps offer one-pixel adjustments. Review the cost and choose **Confirm move**. Closing the planner before confirmation leaves the piece where it was.

## Pick a route

1. Select one unlocked token on the active layer and choose **Plan move** near the lower left of the map. You can also right-click the token or press Shift+F10 to open its menu.
2. Check **Budget**. On a grid it starts with the character's effective speed when available, or 30 feet. Enter the distance available for this move. **Dash** doubles the allowance for this review. Resolve any action or resource cost at the table.
3. Hover over a reachable space to preview the cheapest route to it. Click or tap to select a destination. Teal marks the ordinary range, dashed gold marks the extra distance from Dash, and stripes show steps into difficult terrain. Drag to pan. The total includes terrain cost.
4. To go by a particular spot, select it and choose **Waypoint**. You can also Shift-click a spot. The remaining range now starts there. Add up to six stops, or remove the last waypoint to reconsider.
5. During combat, check potential opportunity reactions with the GM before confirming. Choose **Confirm move** to commit all legs together. **Undo move** restores the original position in one step. The board's Ctrl+Z or Cmd+Z shortcut also works while this move is the latest action. A changed map or token can invalidate the inverse.

On a keyboard, focus the map destination and use the arrow keys. Page Up and Page Down move along the third axis of a hex grid. Space adds a waypoint and Enter confirms a selected destination. Tab reaches the budget, Dash, waypoint, reaction and confirmation controls. Press Escape to cancel.

With [map memory](map-memory.md) on, confirming a route can record ground seen along the way. Passages, area cues and sounds still use the final positions. A preview leaves no discovery behind.

## Resume an interrupted plan

If you reload the table before confirming, open **Plan move** on the same leader in the same browser. Choose **Resume plan** to recover your waypoints, destination, budget, Dash, reaction setting and marching order. The planner checks the map and your control of every member again. A changed map or a missing, locked or moved piece can make an older plan unavailable. Review the new route and any reactions before confirming.

The draft belongs to your seat on this device. Other players cannot see it. It contains your inputs and piece references. The browser does not save the sight mask, opponent names, computed paths or reaction approvals with it. **Discard draft**, **Cancel move**, Escape or a successful move clears the draft. If you change seats before the table confirms a move, the browser keeps your draft. When you return, check where the pieces ended up before trying again. If browser storage is blocked, you can still move while the planner is open.

## Move a group

Select a leader, then Shift-click up to five more pieces and choose **Plan group move**. On a phone, choose **Find token**, use **Plan** beside the leader, then add each **Follower** in order. The pieces must be unlocked, on the same layer and yours to move. Tap a follower's name to make them the leader or remove them with the cross. Changing the group starts a fresh plan.

The highlighted area shows the leader's range. Each piece gets the same budget, initially the slowest speed in the group. Pick a destination and check the numbered landings, dashed follower paths and individual costs.

- **Keep shape** moves the group to the same relative positions, snapped to the map. Each member can take a different path around obstacles.
- **Single file** puts followers along the leader's trail. For a short move, the line extends back through the group's previous positions. A piece already in its slot shows **Hold**.

For example, if one follower can't fit through a narrow gate within budget, try **Single file**. Waypoints guide the leader. Each follower finds an affordable path to its own landing. The group can cross paths but must finish in separate slots. Other occupants remain a table ruling.

Review any visible reactions for each piece and choose **Confirm group move**. If a route is unavailable or another player has moved a piece, the group stays put. **Undo move** returns everyone together. Spend actions and resolve timing with the GM as usual.

## Avoid opportunity reactions

During combat, a red exclamation mark on a planned route shows the first step that takes a piece out of a visible opponent's reach. The review names each opponent and the step. Check with your GM before ticking the review box. Ticking the box never spends a reaction.

For a single D&D combatant on its turn, **Pause for reactions** lets the GM [check the route and resolve an attack](../api/opportunity-attacks.md) before anyone moves. While paused, **Close planner** or Escape keeps the pending request and any saved draft. Use **Reactions** to return or **Withdraw request** if the GM is away. After review, confirm the move separately. Undoing a move leaves the reaction in place.

Choose **Avoid reactions** to look for the cheapest route that skips those exits. For example, a scout can swing one square wide of a guard instead of running straight past. On a square grid that often costs no extra movement. It's still possible to approach the guard, stay nearby or finish next to them. If there's no affordable route, try a different destination, use Dash if allowed or turn avoidance off and review the original risks. In a group, every piece must have an affordable route.

Reach here means within one and a half grid units of the other piece's centre on the map, including diagonal neighbors on a square grid, and at most 7.5 feet apart vertically. A raven flying 20 feet above a guard skips that warning. Elevation stays constant along the route. It leaves terrain costs and wall checks unchanged.

The check compares friendly and hostile pieces on the player layer that you can see. Gridless maps and neutral pieces skip it. Longer weapons, cover, special abilities and whether an opponent can actually react are table decisions. A saved ruler checks only the move from the piece to its final position. Use **Plan move** to review each step.

## Reading the cost

On a square grid, each ordinary straight step costs 5 feet. A diagonal step also costs 5 feet, and when several routes cost the same the planner draws the shortest one. A 10-foot stretch with its middle 4 feet in deep mud costs 14 feet. Overlapping patches of mud count once. The planner and ruler use the same measurements. The budget check uses the full distance before rounding the display.

Hex maps follow the six neighboring cells. Isometric and dimetric maps count cells along the projected grid, with diagonals at 5 feet too. All grids honor calibration. Gridless maps use scene pixels with a starting budget of six token widths or heights, whichever is smaller. On those maps the planner checks a direct line to the exact destination and uses nearby sample points for detours, so an unusually narrow gap can be missed.

The planner checks the whole token against blocking walls and closed doors. Open doors allow passage. Paths for players stay in current sight, including through lit areas and around lowered roofs. A very large or detailed search can exceed the calculation limit. Try a smaller allowance or split the trip.

Other pieces can share a space. The table decides occupancy, reach, special movement, action costs and whether a character may act. During combat, leaving the vicinity of a visible enemy can prompt a review. Gridless maps leave reach entirely to the table. Ordinary dragging and ruler moves remain available for GM rulings, teleportation and exploration beyond sight.

**GM locked** prevents player movement, including when a player owns the linked character. A player can still inspect or target a visible locked piece. To move a group, leave locked pieces out of the selection. A GM can reposition a locked token directly or clear **Locked** in its inspector to allow planning again.

## Integrations

Send a move through `moveTokens(sceneId, input, idempotencyKey)` or `POST /api/v1/scenes/{sceneId}/tokens/move`. Include `Idempotency-Key` for the entire command. To check a plan, send the scene and token revisions you reviewed, each final top-left position and a `movementPlan`. The route and waypoints use token centres in scene pixels. A one-cell move of a 50-pixel token can look like this.

```json
{
  "expectedSceneUpdatedAt": "2026-12-01T18:00:00.000Z",
  "changes": [
    { "tokenId": "tok_scout", "x": 50, "y": 0, "expectedUpdatedAt": "2026-12-01T18:04:00.000Z" }
  ],
  "movementPlan": {
    "budget": 30,
    "dash": false,
    "via": [],
    "route": [{ "x": 25, "y": 25 }, { "x": 75, "y": 25 }],
    "cost": 5
  }
}
```

The core helper `movementRange(scene, token, { budget, dash, via }, vision).routeTo(destination)` returns the reviewed points and cost. Use the seat's current vision. Only a GM entitled to see all hidden pieces may omit it. During combat, include the visible opponent IDs from `movementReactions` in `reviewedReactions` after review. The host rebuilds the route and rejects changed costs, invalid paths, unseen segments, stale revisions and mismatched reviews. The base budget can be up to 300 feet or 10,000 scene pixels. A route can contain up to 256 points.

For a group, add `movementPlan.group` with `mode` set to `formation` or `single-file`, the `leaderTokenId`, and one to five `followers` in marching order. The leader uses the main plan. Compute the other routes with `followerRanges(scene, tokens, budget, dash, vision)` and `followerRoutes(scene, leader, route, mode, ranges)`. Each follower sends `tokenId`, `route`, `cost` and any `reviewedReactions`. A stationary follower sends just the starting point and a zero cost. Include exactly the same pieces in `changes`, in any order. The server uses the sight of the requesting seat before any piece moves.

During combat on a grid, set `movementPlan.avoidReactions` to `true` to reject exits from visible opponents' reach. Build that plan with `movementRange(scene, token, { budget, dash, via, avoidReactions: true }, vision, visibleCombatTokens)` and pass the same visible tokens as the sixth argument to `followerRanges`. Leave out `reviewedReactions`. The host determines which opponents are visible to the caller when recomputing all routes.

For a retry, reuse the original body and key. For undo, send the response's `undo` object to the same endpoint with a fresh key. Keep the returned revisions intact. A redo should include the original plan so the host checks it again.
