# Live tabletop review, December 2026

Starting point `0c6c667`, the version of `main` that includes PR #114. This is a fresh comparison of playable workflows. The November plans predate several mergers. For example, the code already has weighted rollable tables, GM player preview, private annotations, reviewed party rolls, one-step compendium placement, map pins, a call embed and a canvas renderer. Keep those features, the existing AI modes and the server's permission boundaries.

## Walkthrough before changes

These are observations from headless Chromium against an isolated illustrated demo. They do not establish physical touch, screen reader or multiplayer quality on their own.

1. **Enter the demo.** Login and registration work as distinct choices. The visible Explore demo button is announced as Demo GM, making voice targeting unreliable.
2. **Run the map.** Five illustrated tokens load. Their initials cover their artwork. The right edge of the theme button is clipped at 1366 × 810. A short party-roll control takes an entire extra header row.
3. **Chat while running a turn.** Rolls, command entry and saved formulas work. Switching to the actor or combat tab costs the entire conversation. The dice tray dominates the log when space is short.
4. **Switch to the player.** The three unseen adversaries disappear. An empty Utilities heading remains, and seeing “No adversaries yet” implies more than the player knows.
5. **Chat from a phone.** At 390 × 844 the zoom and tools obscure much of the small map and the dice strip clips. Text entry remains accessible.
6. **Use the character sheet on a phone.** Hit points and defenses are quick to find. The first check is below the bottom navigation. A player needs an obvious way to focus on the sheet or map alone.
7. **Prepare the next scene.** The live badge and calibration control are helpful. It is easy to mistake the Actors header for the scene title.
8. **Manage scenes.** Bulk operations and filters are available. Scene search consumes a large part of the board when open. The grid editor supports only square and gridless maps.

## Reference and acceptance criteria

The comparison uses public documentation, not a logged-in competitor session. Linked pages were checked on December 17. Subscription tiers, licensed content catalogs, hosted community size and service uptime are separate from the open-source engine's capabilities.

| Workflow | Product reference | What to verify in this engine |
| --- | --- | --- |
| Read and act at once | [Tabletop](https://help.roll20.net/hc/en-us/categories/360003756553-Roll20-Tabletop), [mobile](https://help.roll20.net/hc/en-us/categories/4411213253015-Roll20-on-Mobile-Devices) | Keep conversation and rolls available beside a sheet. Give a phone user direct control of the usable viewport. |
| Play on different maps | [Grids](https://help.roll20.net/hc/en-us/articles/4416143791767-Map-Grid-Types), [measurement](https://help.roll20.net/hc/en-us/articles/360039674913-Measure-Tool) | Offer both hex orientations and projected diamond grids. Check rendering, keyboard and pointer snap, distance, alignment, import and archive compatibility. |
| Reveal and explore | [Foreground](https://help.roll20.net/hc/en-us/articles/30738192036887-Foreground-Layer), [reactions](https://help.roll20.net/hc/en-us/articles/32901366352919-Reactions), [lighting](https://help.roll20.net/hc/en-us/categories/360003712734-Dynamic-Lighting) | Support roofs, movement-driven reveals, changing floors and moving backgrounds. Preserve fog, GM-only data and reduced motion. |
| Play a card or draw from a table | [Collections](https://help.roll20.net/hc/en-us/articles/360039178754-Collections) | Bring cards alongside weighted tables. Server shuffles, private hands, public plays, discards and campaign portability must agree across seats. |
| Keep a group moving | [Communication](https://help.roll20.net/hc/en-us/articles/360041544734-Integrated-Voice-and-Video), [player view](https://help.roll20.net/hc/en-us/articles/41973886368151-Player-View) | Build on opt-in calls and filtered snapshots. Add coordination tools, a shared display and continuity when a player reconnects. |
| Reuse a campaign | [Game management](https://help.roll20.net/hc/en-us/categories/360003756593-Game-Management) | Preview import conflicts and copy a room and its clues to another game. Preserve the destination's memberships and check how much players can see. |
| Save prep time | [Content](https://help.roll20.net/hc/en-us/categories/360003712754-Content-Management), [automations](https://help.roll20.net/hc/en-us/categories/36128115617047-Automations) | Reuse user-owned campaign materials, make recurring actions faster, and surface useful preparation checks without requiring an AI provider. |

A checkbox on an old plan is insufficient evidence. Test each new capability in its consuming layer. Cross-seat tests should use separate clients and keep GM-only details out of player responses. Record limitations and commands alongside the results.

## Changes at the table

The [Ember Vault walkthrough](../dogfood/ember-vault-tour.md) uses a GM and a player in separate browser profiles. In an installed checkout, `pnpm sample` starts the illustrated game on the loopback interface. The sample has a disposable database. Use a [regular host](../deployment/self-hosting.md) for campaigns you want to keep.

| Goal | What to try | What to check |
| --- | --- | --- |
| Keep private writing | [Journal → My notes](../api/device-storage.md). Start a note and leave it unfinished. Add a clue, link and task. | Reopen the browser at the same address. The unfinished line returns to the editor. A second seat sees no journal entry. Select **Files** to opt into offline access, take a backup or switch to session-only storage. |
| Play from a phone | Select **Sheet**, **Chat**, **Split** or **Live Table**. Pin chat beside the sheet on a laptop. | At 390 × 844 the full sheet puts five ability checks above the rail. On the desktop, resize pinned chat with the arrow keys, reload and check the split. |
| Check a roll before announcing it | Compare [odds](../dogfood/dice-odds.md), edit a [dice pool](../api/dice-pools.md) or review a [macro](../api/dice-macros.md). Choose a target or audience, then roll. | Exploring probabilities stays private. A submitted roll has a server result. Retrying a lost receipt keeps the original result. A changed seat must not inherit queued actions. |
| Run a mystery | [Deal a custom deck](../api/card-decks.md), trade a face-down card, open a blind round or [draw from a table](../api/rollable-tables.md). | The player sees only their hand and any intentionally offered card. A revealed result and remaining counts agree on both screens. |
| Run a location | [Generate a dungeon](../dogfood/dungeon-builder.md), [trace a map](../dogfood/map-tracing.md), [align a grid](../dogfood/grid-alignment.md) or [import Universal VTT](../api/universal-vtt.md). | The GM reviews local work before creating shared geometry. Check square, hex in both orientations, projected and gridless layouts. The private room key stays out of the map download. |
| Connect rooms and floors | [Run the Gatehouse and Cistern](../dogfood/gm-map-guide.md). Add [roofs](../dogfood/scene-foreground.md), [moving maps](../dogfood/living-maps.md) and [ambient audio](../dogfood/soundboard.md). | The scout can see through glass, hear a muffled sound and cross floors. Players hear their own mix. A remembered corridor must not reveal a new enemy. |
| Resolve a turn | Check [line of fire](../dogfood/line-of-fire.md), plan a [route](../dogfood/movement-planner.md) over difficult terrain, then [review damage](../dogfood/review-damage.md). | Movement costs, a reaction point and an alternative route appear before committing. Check group movement and undo as well as a single character. |
| Coordinate the group | [Check each seat](../api/session-check.md), run a [private vote and shared clock](../api/table-tools.md), then link the alarm to a [table rule](../api/table-rules.md). | The host enforces audience and permission changes. A safety pause affects timers and rules. The shared display and opt-in calls can run alongside the map. |
| Resume next week | Review [session highlights](../api/session-highlights.md) or prepare a [handout clipping](../api/page-clips.md). | The public recap excludes private sources. A player can follow the shared entry while the GM keeps a different private draft. |
| Reuse your own content | Review an [archive](../api/archive-review.md), [copy linked material](../api/library-copy.md), move a [character file](../api/character-files.md) or import [Foundry exports](../api/foundry-world-import.md). | The GM can see what will be created, omitted or renamed. Inspect rights and credits. A copied deck starts with no hands and a copied scene starts inactive. |

## Storage decisions

- A personal notebook, working drafts, editor choices, camera position, recent public dice, pinned actions and sound preferences belong to the current browser. Scope depends on the item. The [device guide](../api/device-storage.md) covers cleanup, unavailable storage, multiple tabs and backups. Browser storage is unencrypted and can be evicted. Avoid shared profiles for private work.
- Profile sync for play preferences is optional. Public display names, submitted communications, game state and other records that need a common source of truth go through authenticated API commands. SQLite is the default host store. Uploaded media uses the configured file or object store.
- A submitted whisper and a private hand need server permissions even when their audiences are small. Pending deliveries stay in the sending tab until the server acknowledges them or the sender removes them. Presence, transient pointers and live call media do not become saved campaign records.
- The personal offline notebook shortcut and an owned character’s read-only offline sheet are separate choices. The offline client excludes authenticated API responses from its cache. Leaving a notebook shortcut enabled on a shared profile would let another person open it offline.
