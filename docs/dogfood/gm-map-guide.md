# Run a two-floor encounter

A scout sees a guard through glass. Running water behind a door draws the party downstairs.

Start as GM with an active scene, [an invited player](first-run-gm-guide.md#invite-one-player), their scout and a guard. Search **Find tools** with `Ctrl+K` or `Cmd+K`. On small screens **Board** holds **Levels** and **Foreground**.

## Prepare the floors

Switching to **Prep** keeps the current scene live. If you see **Live to players** beside its name, choose **Work on a copy** to duplicate the scene and work privately. The new scene says **Draft preview**. Only activate it when you want the players to see it.

1. Use **Manage → Scenes → New scene** twice. Name the floors **Gatehouse** and **Cistern**. Choose **Player visibility → Dynamic lighting**, leave **Activate for players** unchecked and select **Add Scene**.
2. Use blank grids or [align](grid-alignment.md) your [still or animated maps](living-maps.md). Keep secrets out of shared artwork. Leave **Pin audience** set to **GM only** for secret locations. Readers of a linked entry can see a shared pin through fog on their own maps. To speed up prep, [trace walls](map-tracing.md), [import Universal VTT](../api/universal-vtt.md) or [generate a dungeon](dungeon-builder.md).
3. In **Prep**, select **Gatehouse** and open [Walls & lights](walls-and-lights.md). Draw a **Room**, cut a **Door** into a wall and add **More → Window** beside it. Set the door’s **Player access** to [Nearby players](interactive-doors.md). Place a **Light** inside and another outside. Choose **Save map edits**. Light the cistern landing too.
4. Use **Actors → Place actors** to put the scout outside the window and the guard inside. Check **Token settings → Owners** and unlock the scout. In [Sight & senses](token-sight.md), enable **Token vision**, set **Normal sight** and choose **Save sight**.

## Check cover, sound and stairs

**Check the window** with **Layers → Terrain & cover → [Line of fire](line-of-fire.md)**. Trace from scout to guard. Closed glass can allow **Sight** while blocking **Physical** paths. Choose **Use pair for ruling**, set **Cover** and choose **Save ruling**. Players who see both figures can read the note.

**Place running water** behind the gatehouse door in **Soundboard → Map → Add sound**. Select **Running water** and **Walls muffle**. Try **Listen here → Listen privately** on each side, then **Save map sounds**. Give the cistern its own source.

**Connect the floors** from **Gatehouse → [Levels](scene-levels.md)**. Choose **Add passage** if needed, **Other floor → Cistern** and **Stairs**. Draw an entrance and a clear landing large enough for everyone. Name the ends “Spiral stair” and “Back upstairs”. Check **Allow players to cross** and choose **Save passage**.

## Rehearse and play

1. In **Prep → Sessions → Plan session**, enter a title, tick both floors under **Linked scenes** and **Save**. In **Check table**, pick **Gatehouse** and the player. This previews an inactive map privately. Use **Open map** to fix **Movement locked** or **No sight source**, then **Run again**.
2. Select **Gatehouse** under **Activate on start** and choose **Start session**. In **Soundboard → Map**, choose [Play map ambience](soundboard.md#place-a-sound-on-the-map).
3. Choose **Live to players** beside the scene name, or search **Find tools** for “player preview”. Select the player under **View as**. Check the window, door and any [roof](scene-foreground.md) or [fog](map-memory.md). This preview is read-only. Choose **Exit player view** to return to the same GM selection. Have the player [move](movement-planner.md) beside the door, open it and listen for louder water.
4. For solo scouting, the player centres the scout on the entrance and chooses **Take Spiral stair**. For a group crossing, use **Levels → Move party** on the active floor, select the whole party and check **Switch the active table**. Avoid duplicate characters downstairs.
5. Finish crossing before combat. In **Live Table → Combat → Plan encounter**, select the party, add threats and choose **Place & review combat**. Check initiative before starting the fight.

[Back up the whole campaign](first-run-gm-guide.md#save-a-backup-and-return-next-time) with its asset files. [Drafts and personal settings](map-persistence.md) stay on the device.

## Check this workflow from source

With Playwright Chromium installed, run these checks from the repository root on a disposable table.

```sh
pnpm exec playwright test --workers=1 tests/e2e/scene-levels.spec.ts \
  tests/e2e/map-ambience.spec.ts tests/e2e/line-of-fire.spec.ts \
  tests/e2e/session-check.spec.ts tests/e2e/two-floor-encounter.spec.ts
```

The two-floor check uses a GM and a separate player. At the Gatehouse the player hears running water at 10%. After the crossing they see the Cistern keeper and hear cave drops at 80%. A step away lowers the drops to 40%. Only the GM sees the ambush. The player's snapshot omits both the ambush and the sound zones. The check also verifies that the scout keeps its owner and that the move leaves the prepared walls and sounds in place.
