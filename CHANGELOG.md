# Changelog

All notable OpenTabletop Engine release-track changes are recorded here. Release notes remain under `docs/release/`; this file is the versioned public index.

## Unreleased

- [Connect trusted agents with MCP and WebMCP](docs/api/mcp.md). Sign in from ChatGPT or Codex on OAuth-enabled servers, manage tokens or enable browser tools for the active table. Agents can read and act with your current permissions.

- [The Ember Vault heroes have voices](docs/dogfood/soundboard.md#give-the-ember-vault-heroes-a-voice). Choose from eight English lines for Mira and Valen. Preview a line in private or play it for the group. New sound effects follow dice, movement, spell launches and impacts.
- [AI Studio can make sound effects and ambient loops](docs/ai/overview.md#sound-effects-and-ambience). Describe a sound, listen to the result and add it to the soundboard. Auto-approve saves it immediately. You decide when to play it.
- Desktop hosts can [share a temporary Cloudflare Tunnel link](docs/deployment/desktop-hosting.md#share-a-game-from-the-desktop) or keep using the default relay. Copying a link uses the current campaign invitation.
- Desktop hosts can [connect a local Codex subscription](docs/deployment/desktop-hosting.md#use-a-local-codex-subscription) for AI Studio and the Agent. AI stays off until the host enables it.

- [Run session](docs/api/run-session.md) keeps the GM’s next step beside the live map. Prepare rolls, open encounters, present handouts and record discoveries for the recap. Skipping a step leaves the table unchanged.
- Join a game with a link or a code. Hosts can start a campaign directly or bring friends into a fresh Ember Vault after the solo adventure.
- The map keeps your hero in reach on phones. The action bar makes room for pinned actions and keeps the current page accessible.
- GMs can open **View as player** from the live scene label and **Work on a copy** before editing a live map. New illustrated demo tables give Valen a Fighter’s actions.
- Session recaps respect private roll audiences. Only public rolls contribute to the automatic public summary.

- Spells play on the map. Rays, bursts, blades and healing each have their own animation, in the color of their damage. Reduced motion is respected.
- [More spells run themselves](docs/api/area-spells.md#spells-that-stay-on-the-map). Web, Entangle, Grease, Spirit Guardians, Wall of Fire, Cloudkill, Insect Plague and Ice Storm stay on the map and ask for saves at the right moment. Misty Step moves you, and Conjure Animals and Spiritual Weapon place a piece you can drag.
- Ray of Frost slows, Thunderwave pushes, and Guiding Bolt, Chill Touch, Shocking Grasp and Ray of Sickness [apply their extra effects](docs/api/area-spells.md#effects-that-follow-a-hit).
- Changing scenes fades to the new map under its name, on every seat and the table display.
- Poisoned, Restrained, Invisible and other conditions change the look of the piece itself, with a colored icon you can read at any zoom.
- The invite box says you send the link yourself, and phones can share it straight to a chat.
- A new familiar starts in a free square beside its caster.
- The live table puts the map first. An action bar shows what your character can do right now, and rarely used map tools sit behind one button.
- Hits land. Damage and healing float off tokens whose health you can already see, a banner announces rounds and turns, and natural 20s and 1s get their own light and sound. Reduced motion is respected.
- The Compendium reads like a rulebook, with full stat blocks, spell cards and quick filters. Place a monster on the map straight from its page.
- Scenes are a gallery of maps. Pick one to change it, show it to players or move several at once.
- Server Admin opens on what needs attention and how to fix it. Archives has two choices: save a copy, or bring in a campaign.
- The first visit downloads less code.
- Rebuilt the character creator. It now fills the screen with one page per decision, a list of steps you can open in any order, and a live sheet that shows Armor Class, Hit Points, saves, attacks and skills as you choose. Classes, species, backgrounds, feats, skills, weapon masteries and spells explain what they do. Species, background and scores start on picks that suit the class.
- Starting combat includes everyone players can see on the map, with portraits. Pick two or more tokens first to start with just those.
- AI Studio's Results, Memory and Activity pages show what each result changes and say what to do when they're empty. The Results badge counts changes waiting for your decision. Open Applied for completed work.
- Manage → People starts with invites and members. The Encounter Builder has roomier fields.
- Fixed restoring or copying a campaign while an encounter draft is waiting for review.
- Fixed a see-through character sheet, map tools covering the Assets button, a misshapen auto-approve switch on phones and hard-to-see button icons.
- Shrink the sidebar to icons or drag it to any width, and fold away the map tools. Press `[` for the sidebar and `]` for the inspector. The table remembers your choice.
- AI Studio shows each step while it works, then the result, with buttons to open it, undo it or try again.
- AI encounter drafts come ready to run, with monsters and their stat blocks, enemies and party placed on a new scene, and a painted map.
- AI uses OpenAI's latest flagship model by default. Pick another in AI Studio.
- Auto-approve applies AI Studio results at once. Undo works on everything it applies, including new scenes.
- Meet Thistlewick, the [setup wizard](docs/dogfood/first-run-gm-guide.md#create-your-account-and-campaign). On a new server he creates your account, opens your first map, turns on AI, signs in to OpenAI and makes invite links. He talks, and you can mute him.
- Server admins can turn on AI from the table, with no environment variables. AI Studio notices the change without a reload.
- Codex creates its own settings folder, so a `CODEX_HOME` that doesn't exist yet no longer stops AI.
- A diagonal square counts as 5 feet for moves, the ruler, planned routes and spell range. Round areas keep their shape.
- Everyone in the Ember Vault starts inside a square, so the first step reads 5 feet instead of 7.
- Hide the banner, or clear everything but the map, on any screen. Phones and small tablets keep their tools off the map.
- When AI needs an OpenAI sign-in, every AI action opens it and carries on once you are signed in.
- Install the desktop app on Windows, Intel Macs and Apple silicon. The installers are unsigned, so [your computer warns you the first time](docs/deployment/desktop-hosting.md#open-an-unsigned-installer).
- Shared desktop tables reconnect on their own and keep their address. Expired tables are deleted, sign-in limits apply to each player, and a relay can give every table [its own origin](docs/deployment/desktop-hosting.md).
- A reviewed roll is held until someone uses it. The GM can see [reviews that were never used](docs/api/dice-fairness.md).
- [Cast more spells from the sheet](docs/api/live-spells.md), including healing, automatic damage and conditions.
- Turn on [notifications](docs/api/push-notifications.md) for turns, checks and sessions.
- Player screens are available in Spanish. [Add a language](docs/engineering/translations.md).
- [Stellar Frontiers](docs/system-sdk/stellar-frontiers.md) adds ships, defense, attacks and recovery.
- Long fights stay fast. Undo and history keep recent turns, not every full copy.
- Run `pnpm table` to [keep a campaign on this computer](docs/deployment/self-hosting.md#run-a-persistent-local-table). It reuses one local address for browser notes and stores shared records and uploads in your own profile.
- Try the two-seat [Ember Vault adventure](docs/dogfood/ember-vault-tour.md) with `pnpm sample`. The GM and player can use separate browser profiles on the same computer. The sample resets on restart.
- [My notes and unfinished edits](docs/api/device-storage.md) save as you type in this browser. Export a notebook, open it offline on a trusted device, compare competing drafts and review storage before clearing a category.
- Deal and trade hidden cards, compare dice odds, run blind checks and private votes, set shared clocks and review session highlights. Players can reconnect to shared records with their current permissions.
- Build connected floors, trace maps, generate dungeons and plan movement with cover, reactions and terrain costs. [Follow a scout through the Gatehouse and Cistern](docs/dogfood/gm-map-guide.md).
- Pin or resize chat, switch between the sheet and the map on a phone, catch up after stepping away and choose listening levels in [table calls](docs/deployment/audio-video-integrations.md).
- Reduced sign-in downloads and repeated work during map movement, chat and reconnects. The [tabletop review](docs/verification/tabletop-review-2026-12-17.md) includes the measured tradeoffs and instructions for repeating the checks.

## v1.0.0 - Candidate

Status: release candidate baseline. Do not publish as final until `docs/prd-v1-gap-closure.md` release gates are satisfied or explicitly descoped.

Release notes: [docs/release/v1.0.md](docs/release/v1.0.md)

### Added

- First-run owner bootstrap, login/register/account/MFA/reset, invite acceptance, organization workspace defaults, active-workspace switching, organization member management, and active-organization invite administration.
- SCIM group-to-campaign role mapping browser coverage now verifies both mapping creation and deletion from Organization Access.
- Clean-bootstrap browser coverage now verifies active-workspace organization invite creation and revocation from the visible roster after switching between owner workspaces.
- Clean-bootstrap browser coverage now verifies organization invites created or revoked in either owner workspace remain isolated from the other workspace invite roster after switching active workspaces.
- Clean-bootstrap browser coverage now verifies organization members added in either owner workspace remain isolated from the other workspace member roster after switching active workspaces.
- Organization removal coverage now verifies removed members cannot switch a fresh bearer session back into the removed workspace or see its campaigns.
- GM campaign and scene management flows for create/edit/archive/restore/delete, scene duplicate/reorder/activate, activation history, scene thumbnails, background asset assignment, and image-backed scene prep.
- Multi-scene prep filters for folder counts, scene search, and visible/total scene summaries.
- Selected-vs-active scene state comparison for dimensions, tokens, fog, walls, lights, annotations, background posture, and actionable drift details.
- Filtered bulk scene-folder moves for the currently visible scene prep set.
- Explicit multi-select scene prep controls for selecting visible scenes, clearing selection, moving the selected set to a folder, and duplicating selected prep scenes.
- Live tabletop workflows for token inspection, targeting, notes, conditions, auras, chat history/filter/export/moderation, dice roll history, saved formulas, shared dice macros, combat lifecycle/audit, and API-backed annotations.
- Browser coverage now downloads and parses Chat History JSON and NDJSON export records for public, GM-only, and threaded-reply messages.
- Mobile/tablet tabletop layout keeps scene filters and token creation controls inside the viewport while preserving touch-target coverage.
- Phone/tablet browser smoke now touch-drags the created mobile probe token and verifies the token coordinate change through the API before cleanup.
- Phone/tablet browser smoke now exercises footer dice rolling and chat sending in touch-enabled contexts, then verifies the mobile Chat history shows the sent message.
- Scene annotation layers, groups, create/update/delete history, grid-snapped circle/line/cone area templates, affected-token capture, bulk target application, rules-system stamping, and effect hints.
- Area-template save DC, damage metadata, and damage rolling through the existing dice history.
- Area-template damage application for affected tokens through existing actor HP or token condition updates.
- Area-template save resolution with full or half damage application based on affected-token save rolls.
- Area-template damage adjustment cues for resistance, immunity, vulnerability, and concentration checks.
- Combatant rules automation now drops concentration and syncs a `concentration lost` marker when concentrating combatants become stunned, incapacitated, defeated, dead, or stable.
- Browser annotation layer visibility toggles for bulk hiding measurement, effects, drawings, and notes overlays.
- Grouped annotation delete cleanup through the existing per-annotation delete route.
- Permissioned annotation update route plus browser group nudge/recolor controls for lightweight group move/style editing.
- Per-annotation drag handles in select mode for direct canvas movement of visible annotations through the permissioned annotation update route.
- Ruler/template endpoint handles in select mode for resizing two-point annotations while preserving server-side template radius and affected-token recalculation.
- Drawing path start/middle/end handles in select mode for first-pass freehand path reshaping through the permissioned annotation update route.
- Asset library workflows for upload, thumbnails, folders/tags, lifecycle, storage posture, delivery diagnostics, batch archive/restore/delete, and background assignment.
- Browser coverage now verifies deleted asset cards disable token placement, background assignment, and signed delivery before restore recovery.
- Browser archive coverage now verifies `reject_conflicts` failure/recovery for valid archives with ID conflicts before dry-run, skip-conflict, and upsert paths.
- AI review diff/timeline surfaces, proposal failure recovery, memory metadata, and memory deletion.
- Plugin/system marketplace flows for trust, review, registry sync, source/provenance, core compatibility, version install/upgrade/rollback, and permission review.
- Clean-bootstrap admin browser coverage now verifies Plugin Operations can invoke configured registry sync.
- SDK marketplace browser coverage now verifies seeded local-catalog source filtering, registry-source empty-state behavior, and installed-vs-upgrade status filtering around the versioned plugin workflow.
- SDK/system browser coverage now verifies a GM can activate an available Generic Fantasy system from the System Registry and see the active-system state update.
- Actor action browser coverage now verifies D&D Fighter Second Wind applies healing and consumes the Second Wind resource before checking Action Surge roll-only guardrails.
- Player read-only browser coverage for SDK marketplace/system registry posture, including disabled plugin install, registry sync, system activation, and character-template creation controls.
- Admin operations for production readiness, SQLite backups and restore drills, backup and restore-drill worker job queueing, job ledger recovery, Admin Users reset/session/disable controls, individual Active Sessions revocation, Auth Operations risk-session cleanup and expired-reset pruning, failed email retry, asset-storage migration/cleanup recovery, audit export, redacted auth setup, OIDC/SCIM connection testing, and job metrics/alert dry-run plus configured send-alert browser coverage.
- Clean-bootstrap admin browser coverage now exercises Admin AI Operations stale thread, stale tool-call, and stale pending-proposal recovery controls.
- Clean-bootstrap admin browser coverage now also exercises the Admin AI Operations stale approved-proposal rejection control.
- Optional `pnpm identity:smoke` harness for release owners to verify redacted OIDC/SCIM readiness against real sandbox env without making skipped local runs count as final evidence.
- Clean-bootstrap admin browser coverage for asset-integrity quarantine recovery from a missing-byte report.
- Clean-bootstrap admin browser coverage now exercises the Asset Integrity Purge CDN action before archive-broken-assets quarantine recovery.
- Release gates for security, migration, deployment, performance, browser E2E, and release smoke.
- Public documentation index at `docs/site/index.md` and external audio/video handoff documentation.
- Hosted deployment recipes for single-VM systemd, container-host, Kubernetes-style, managed-volume, and preview-only deployments.
- Assistive-technology pass plan for manual accessibility evidence beyond automated Playwright checks.
- Explicit ARIA labels for core tabletop toolbar and visible icon-only shell controls, with browser coverage that does not accept `title` alone as a control name.
- Local public-docs HTML renderer plus GitHub Pages workflow for hosted documentation publication.

### Changed

- v1 self-hosting support is explicitly scoped to a single-writer SQLite JSON-record store plus configured asset storage.
- API/OpenAPI/client contracts now cover the main public route surface with shared error, auth, idempotency, pagination, and rate-limit policy.
- The existing AI proposal and automatic-execution modes remain supported and unchanged; plugin execution remains permission-checked and auditable through application commands.

### Known Limitations

- Live provider-specific OIDC/SCIM smoke evidence still requires real IdP sandboxes; skipped `pnpm identity:smoke` output is not sufficient for final release acceptance.
- Full assistive-technology audits remain outside the current automated Playwright accessibility smoke.
- Built-in voice/video, recording storage, and provider-side RTC moderation are not included in v1.
- Hosted deployments without durable writable SQLite and asset storage are preview-only.

## v0.3.0 - Outside Dogfood

Release evidence: `docs/verification/v0.3-dogfood-acceptance.md` (internal repository record)

### Added

- Outside-GM dogfood guides, issue reporting, and redacted report bundle flow.
- Multi-session beta dogfood archive reuse and export/import proof.
- Expanded AI, plugin, system, backup, restart recovery, failed-import recovery, and dogfood verification paths.

## v0.2.0 - Beta Dogfood

Release notes: [docs/release/beta-v0.2.md](docs/release/beta-v0.2.md)

### Added

- Three-session Ember Vault beta dogfood fixture and runbook.
- Archive `0.2.0` export, public-alpha archive import compatibility, and beta deployment/operations docs.
- Safe content import primitives with preview, apply, rollback, delete, provenance, license metadata, and audit logs.

## v0.1.0 - Public Alpha

### Added

- SRD-only Ember Vault one-shot demo archive.
- Local GM/player realtime proof for scene visibility, owned-token movement, dice, chat, and combat.
- Campaign export/import portability for scenes, assets, actors, tokens, journals, combat, rolls, permissions, and AI proposal records.
- Initial plugin and system module examples with explicit permission boundaries.
