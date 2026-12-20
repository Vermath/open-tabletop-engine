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

The comparison draws on Roll20’s public help pages, checked on December 17. Testing used the local engine only. Subscription tiers, licensed content catalogs, hosted community size and service uptime are separate from the open-source engine's capabilities.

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
| Keep private writing | In [Journal → My notes](../api/device-storage.md), add a linked clue and a task. Start another note and leave it unfinished. | Reopen the same address in the same browser profile. The unfinished line returns to the editor. A second seat sees no journal entry. **Files** offers backups of finished entries, a separate draft download, session-only storage and offline access where supported. |
| Play from a phone | On the bottom rail, choose **Sheet** or **Chat** for full screen. Choose **Split** to bring the map back. Pin chat beside the sheet on a laptop. | In the illustrated 390 × 844 capture, five ability checks fit above the rail. On the desktop, resize pinned chat with the arrow keys, reload and check the split. |
| Check a roll before announcing it | Compare [odds](../dogfood/dice-odds.md), edit a [dice pool](../api/dice-pools.md) or review a [macro](../api/dice-macros.md). Choose a target or audience, then roll. | Exploring probabilities stays private. A submitted roll has a server result. Retrying a lost receipt keeps the original result. A changed seat must not inherit queued actions. |
| Run a mystery | [Deal a custom deck](../api/card-decks.md), play a card face down, offer a private trade, open a blind round or [draw from a table](../api/rollable-tables.md). | The trade recipient sees the offered card’s face. The rest of the hand stays private. A revealed result and remaining counts agree on both screens. |
| Run a location | [Generate a dungeon](../dogfood/dungeon-builder.md), [trace a map](../dogfood/map-tracing.md), [align a grid](../dogfood/grid-alignment.md) or [import Universal VTT](../api/universal-vtt.md). | The GM reviews local work before creating shared geometry. Check square, hex in both orientations, projected and gridless layouts. The private room key stays out of the map download. |
| Connect rooms and floors | [Run the Gatehouse and Cistern](../dogfood/gm-map-guide.md). Add [roofs](../dogfood/scene-foreground.md), [moving maps](../dogfood/living-maps.md) and [ambient audio](../dogfood/soundboard.md). | The scout can see through glass, hear a muffled sound and cross floors. Players hear their own mix. A remembered corridor must not reveal a new enemy. |
| Resolve a turn | Check [line of fire](../dogfood/line-of-fire.md), plan a [route](../dogfood/movement-planner.md) over difficult terrain, then [review damage](../dogfood/review-damage.md). | Review movement costs and any reaction warnings. Try **Avoid reactions** to look for a detour. Check single and group moves and undo. |
| Coordinate the group | [Check each seat](../api/session-check.md), run a [private vote and shared clock](../api/table-tools.md), then link the alarm to a [table rule](../api/table-rules.md). | The host enforces audience and permission changes. A safety pause affects timers and rules. The shared display and opt-in calls can run alongside the map. |
| Resume next week | Review [session highlights](../api/session-highlights.md) or prepare a [handout clipping](../api/page-clips.md). | The public recap excludes private sources. A player can follow the shared entry while the GM keeps a different private draft. |
| Reuse your own content | Review an [archive](../api/archive-review.md), [copy linked material](../api/library-copy.md), move a [character file](../api/character-files.md) or import [Foundry exports](../api/foundry-world-import.md). | The GM can see what will be created, omitted or renamed. Inspect rights and credits. A copied deck starts with no hands and a copied scene starts inactive. |

## Storage decisions

- A personal notebook, working drafts, editor choices, camera position, recent public dice, pinned actions and sound preferences belong to the current browser. Scope depends on the item. The [device guide](../api/device-storage.md) covers cleanup, unavailable storage, multiple tabs and backups. Browser storage is unencrypted and can be evicted. Avoid shared profiles for private work.
- Profile sync for play preferences is optional. Public display names, submitted communications, game state and other records that need a common source of truth go through authenticated API commands. SQLite is the default host store. Uploaded media uses the configured file or object store.
- A submitted whisper and a private hand need server permissions even when their audiences are small. Pending deliveries stay in the sending tab until the server acknowledges them or the sender removes them. Presence, transient pointers and live call media do not become saved campaign records.
- The personal offline notebook shortcut and an owned character’s read-only offline sheet are separate choices. The offline client excludes authenticated API responses from its cache. Leaving a notebook shortcut enabled on a shared profile would let another person open it offline.

## A table carried over from the previous build

A local upgrade rehearsal used the built API and web client from `0c6c667`, then reopened the same fictional SQLite database, upload directory and two Chromium profiles with `78d8a2f`. Only the original server seeded the table. The browser profiles kept their login cookies and storage between versions.

| Starting state | Result after upgrade and a second restart |
| --- | --- |
| A player sent a message and rolled dice. The GM also sent a GM-only message. | Both profiles received the public message once. The player did not receive the restricted text. Retrying returned the original message ID, roll ID and total. |
| A player edited a character. The GM created a public journal entry and uploaded a PNG. | The edited character and journal were in both views. The GM retrieved the original image bytes. A new message sent after the upgrade also survived the restart. |
| A GM left a public journal draft unfinished in the previous client. | The new client asked for review. The text returned with the audience reset to GM-only. Reopening the editor preserved that safer choice. |
| A player started a private note in the new client, then closed the tab. | The unfinished text returned in My notes. Neither private text marker appeared in host state, outgoing page requests or sent WebSocket frames. Each profile had only its own writing. |

SQLite integrity checks passed after all three shutdowns. This covered a normal upgrade on the same origin with a fresh fixture. For real campaigns, [back up the database and its assets together](../deployment/backup-restore.md) before upgrading. If the browser keeps an older interface, reload the page without clearing site storage. Clearing storage can erase personal notes and drafts.

## What changed under load

These are local development measurements with fictional records. Each pair compares the same input before and after an individual change. CPU time excludes network latency. Shared machines, different hardware and production data can change both the absolute times and the ratios.

| Work | Before | After | What was measured |
| --- | ---: | ---: | --- |
| Sign-in JavaScript | 1,208,808 bytes | 344,642 bytes | Sum of distinct JavaScript resources linked directly by the built `index.html`, from `0c6c667` to `b251e39`. Gzipping files separately gave 336,922 and 110,065 bytes. |
| Sign-in CSS | 327,176 bytes | 15,750 bytes | Same HTML and builds. Larger map and workspace resources still load when entering a campaign. |
| One large player snapshot | 63.3 ms | 17.1 ms | Median process CPU of 11 in-memory API reads per version after three warm-ups. The room had 240 pieces, 96 walls and 10 lights. |
| Chat and roll visibility for six viewers | 145.0 ms | 27.6 ms | Median thread CPU over seven samples. A shared history held 14,400 public, whispered and GM messages and 4,800 rolls. Membership and permission lists included 25 other campaigns. |
| Offline writing with 200 notes | 15.8–17.4 ms | 7.3–10.3 ms | Median input handling time in each of two runs per build, taking turns in opposite order. Synthetic edits in Chromium at 390 × 844, from `372b642` to `82208a1`. |
| Party placement | 17.07 ms | 2.12 ms | Median process CPU in the local Node fixture with 200 actors, 50 tokens and 150 placements. Checked 994 paired outputs with six grid types, overlapping pieces and blocked rooms. |
| SQLite change detection | 63.62 ms | 33.03 ms | Median process CPU to find pending records under shared load, excluding the transaction. Thirty alternating chat and movement edits on a 4,367-record fixture produced matching writes and deletions. |

For the offline writing test, the notebook was about 471,000 characters long. Each run dispatched 77 individual input events and confirmed each saved draft by reading it back. The timings exclude the first ten events and the reads. They cover synchronous input handling through the next microtask. Screen painting, a mobile device’s keyboard and real storage pressure can add time.

The visibility comparison checked 60 response pairs across scene and viewer changes. All matched after excluding generated server times and transient pending plugin review IDs and dates. Separate history checks covered 512 input orders and limits, including tied timestamps. Archive merging now indexes requested IDs in one pass when importing a batch. All 600 comparison cases matched, including repeated IDs and host account controls. A one-row change uses a direct lookup.

In the same two builds used for sign-in, the main web component fell from 11,136 to 4,478 lines, the API entry point from 29,242 to 22,921 and the central stylesheet from 17,385 to 15,084. The repository grew overall. Feature modules, tests and guides account for much of the added code.

## Six browsers and a host restart

The live test passed all four performance targets at `f313e24`. The comparison starts at `9ac070e`, an earlier build on this branch. Both runs used six password-authenticated Chromium contexts on one Linux machine with a four-CPU quota. The host held 100 scenes, 200 actors, 2,001 messages and 2,000 rolls. Each seat decoded the 4,096 × 3,072 map. Of its 50 pieces, 49 were public. Initial snapshots respected seat permissions and included up to 200 messages and 200 rolls.

| Measurement | Target p95 | Earlier p95 | Updated p95 | Updated median | Updated maximum |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chat visible on another seat | 250 ms | 485.6 ms | 232.9 ms | 114.7 ms | 719.2 ms |
| Token move visible on another seat | 250 ms | 284.7 ms | 127.3 ms | 60.1 ms | 341.3 ms |
| Frame interval during pan | 33.3 ms | 49.9 ms | 16.8 ms | 16.7 ms | 50.0 ms |
| Frame interval during token drag | 33.3 ms | 16.8 ms | 16.8 ms | 16.7 ms | 349.9 ms |

The earlier run finished 20 rounds in 184.0 seconds. The updated run finished 33 in 183.9 seconds. In each round, the six seats took turns sending a message and moving a token. The five recipients measured from keypress to the first animation frame with the result in view. That gave 600 observations per action in the earlier run and 990 in the updated run. Of those 990, 35 chat observations and two movement observations took over 250 ms. In a separate test, the first seat panned for five seconds and dragged a token for five seconds while the other five stayed connected.

Both runs reconnected an offline seat, killed the API process and restarted it from SQLite. In the updated run all 398 acknowledged commands survived. One more message lost its successful response on purpose. The sending browser retried it automatically and the database contained one copy. There were no duplicate writes.

Several changes contributed. Chat keeps existing rows and follows a live conversation before paint. The adventure guide no longer makes the browser search the whole workspace on each message. The connection light stops animating after it connects. Unchanged presence, actor and scene data trigger less rendering. The server reuses unchanged parts of its SQLite record index.

A separate 4,475-record comparison from `a608d1b` to `78062a1` measured elapsed time to prepare writes over 48 alternating edits, excluding database I/O. The median fell from 6.20 to 3.90 ms. Building the index for a first bulk insertion rose from 34.42 to 66.27 ms. Checking property descriptors on first capture keeps values read through getters out of the reuse path.

These [run summaries](tabletop-six-clients-2026-12-18.json) use nearest-rank percentiles with profiling and tracing disabled. They measure browser layout and local delivery. Physical displays, a wide-area network, more concurrent tables and other platforms can produce different results.

## Repeat the checks

Install Playwright Chromium and use disposable stores. `pnpm sample:check` builds a dedicated sample, pairs separate GM and player profiles and compares the same player across two profiles. Check a remembered camera, a sent message, a saved private note and an unfinished draft. Run the checks from the repository root.

```sh
pnpm check
pnpm sample:check
pnpm e2e:web-build
pnpm exec playwright test -c playwright.multiplayer.config.ts --workers=1
pnpm exec playwright test --workers=1 tests/e2e/personal-notebook.spec.ts \
  tests/e2e/device-storage.spec.ts tests/e2e/table-choices.spec.ts \
  tests/e2e/two-floor-encounter.spec.ts tests/e2e/session-replay.spec.ts
```

For two full checks on a clean Git revision, run `pnpm release:smoke:checks`. The command runs the workspace twice and changes the API file order. Each record in `artifacts/release-evidence` includes the requested `environment.apiTestSeed` and the API test task’s `reportedSeed` from Vitest. The pair requires these values to agree in each run, two distinct seeds, matching test totals and zero cached Turbo tasks. Older records with just the requested seed cannot establish this. Use `node scripts/check-release-gate-evidence.mjs <path>` for one record or `pnpm gate:evidence:check -- <first-path> <second-path>` for the pair.

To check slow reads during a live game, run the browser cases below. They hold real responses while another action completes, then release the old response and check both seats where applicable.

```sh
pnpm exec playwright test --workers=1 \
  chat-snapshot-race.spec.ts chat-linked-roll-delete.spec.ts search-recall.spec.ts \
  player-fog-activation.spec.ts rollable-tables.spec.ts card-decks.spec.ts \
  audio-follow.spec.ts soundboard-refresh.spec.ts
```

| Overlapping events | What must hold |
| --- | --- |
| The GM draws a ticket or recalls a message during a refresh | The ticket stays in chat. The deleted message cannot flash back. Search removes the stale match while the new results are still loading. |
| A moderator recalls the only whisper sharing a roll | The recipient loses the result and its replay. The moderator can still verify it. |
| The GM activates a fogged map using the same background as the last one | The new board appears with its mask and visible tokens, even when the old scene is still readable. Unrevealed manual fog is now opaque for players. Their browsers still receive the image, so keep secrets off the artwork. |
| A GM resumes a blind round after a reload | The unfinished prompt stays with the GM until the round starts. Cleanup after a confirmed save preserves newer edits in other tabs. |
| A token moves while the soundboard refreshes | The new track and the new position appear. Only one track is created. |
| A delayed cue overlaps its own broadcast | The GM follows the activated scene without a second play command. A newer manual choice takes priority. |

To check whether browser tests depend on a previous test's campaign data, run the main Chromium suite in both file orders. Use a fresh server for each run. The reverse command verifies the order in which tests start as well as their results. A worker-specific setting, even one matching the default, can silently move a file.

```sh
pnpm exec playwright test --workers=1
pnpm e2e:reverse
```

`pnpm e2e:reverse --list` compares discovery in both directions without starting a browser. Use `*.spec.ts` for Playwright tests. The adjacent `*.test.ts` files use Node's test runner. Run them with `pnpm test:e2e-support` or as part of `pnpm check`.

To check shared state after a restart, including two authors racing to edit a character, run the persistence tests with the API’s temporary stores.

```sh
pnpm --filter @open-tabletop/api exec vitest run \
  src/shared-state-persistence.test.ts src/scene-playback-persistence.test.ts \
  src/campaign-record-access.test.ts src/snapshot-history.test.ts src/archive-review.test.ts
```

For repeatable performance budgets, use `pnpm perf:smoke` and `pnpm perf:soak` on an idle machine. The comparisons above are specific to the development fixtures.
