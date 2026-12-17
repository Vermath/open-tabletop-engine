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
| Save prep time | [Content](https://help.roll20.net/hc/en-us/categories/360003712754-Content-Management), [automations](https://help.roll20.net/hc/en-us/categories/36128115617047-Automations) | Reuse user-owned campaign materials, make recurring actions faster, and surface useful preparation checks without requiring an AI provider. |

A checkbox on an old plan is insufficient evidence. Test each new capability in its consuming layer. Cross-seat tests should use separate clients and keep GM-only details out of player responses. Record limitations and commands alongside the results.
