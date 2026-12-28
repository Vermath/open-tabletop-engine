# OpenTabletop Public Documentation

Status: public documentation index for the v1.0 release candidate.

This page is the Markdown source for the public documentation site. `pnpm docs:site:check` renders the site to `dist/docs-site`, and `.github/workflows/docs-site.yml` publishes that artifact to GitHub Pages from `main` when Pages is enabled for the repository. The canonical source remains versioned in this repository.

## Start Here

- [README](../../README.md): product scope, local development, release tracks, content safety, and licensing.
- [Roadmap](../ROADMAP.md): what works, what is next and what needs people or hosting.
- [Changelog](../../CHANGELOG.md): versioned release history and upgrade notes.
- [v1.0 Release Notes](../release/v1.0.md): v1.0 candidate highlights, compatibility guarantees, known limitations, and release gate.
- [v1 Release Checklist](../release/v1-release-checklist.md): release-owner preflight, publication, evidence, and rollback plan.

## GM and Player Guides

- [Watch the Ember Vault walkthrough and play the soundboard](../media/Start.html)
- [Run the Ember Vault with hero voices, AI sound and desktop sharing](../media/guide/index.html)
- [The Bell at Low Water and twelve editable character plans](../demo/low-water.md)
- [From a new character to the first encounter](../dogfood/character-to-combat.md)
- [Try the Ember Vault with two seats](../dogfood/ember-vault-tour.md)
- [Connect an agent with MCP or WebMCP](../api/mcp.md)
- [What stays on this device](../api/device-storage.md)
- [Run a two-floor encounter](../dogfood/gm-map-guide.md)
- [First-run GM guide](../dogfood/first-run-gm-guide.md)
- [Invite and session guide](../dogfood/invite-session-guide.md)
- [Player guide](../dogfood/player-guide.md)
- [Roofs, canopies and entry messages](../dogfood/scene-foreground.md)
- [Floors, stairs and portals](../dogfood/scene-levels.md)
- [Plan solo and group movement through doors and difficult terrain](../dogfood/movement-planner.md)
- [Explore a map with individual or shared memory](../dogfood/map-memory.md)
- [Switch from daylight to night, change weather and add animated maps](../dogfood/living-maps.md)
- [Carry a torch or aim a bullseye lantern](../dogfood/carried-light.md)
- [Rehearse a sentry’s view and use senses from the sheet](../dogfood/token-sight.md)
- [Give a balcony a one-way view](../dogfood/walls-and-lights.md#give-a-balcony-a-one-way-view)
- [Open nearby doors and ask the GM to unlock one](../dogfood/interactive-doors.md)
- [Conceal a passage and reveal it during play](../dogfood/interactive-doors.md#hide-a-secret-passage)
- [Place sounds that change with distance and doors](../dogfood/soundboard.md#place-a-sound-on-the-map)
- [Cast spells from the sheet](../api/live-spells.md)
- [Check the dice are fair](../api/dice-fairness.md)
- [Hear about your turn](../api/push-notifications.md)
- [Play Stellar Frontiers](../system-sdk/stellar-frontiers.md)
- [Supported browsers](../dogfood/supported-browsers.md)
- [Run your first session checklist](../dogfood/run-your-first-session-checklist.md)
- [Troubleshooting](../dogfood/troubleshooting.md)
- [Issue reporting](../dogfood/issue-reporting.md)

## Operator Guides

- [Self-hosting](../deployment/self-hosting.md)
- [Hosted deployment recipes](../deployment/hosted-deployment-recipes.md)
- [Railway persistence](../deployment/railway-persistence.md)
- [Upgrade guide](../deployment/upgrade-guide.md)
- [Backup and restore](../deployment/backup-restore.md)
- [Identity provider setup](../deployment/identity-providers.md)
- [Audio and video integrations](../deployment/audio-video-integrations.md)
- [Security checklist](../deployment/security-checklist.md)
- [Deployment threat model](../deployment/threat-model.md)
- [Admin observability checklist](../deployment/admin-observability-checklist.md)

## Developer and Extension Guides

- [REST API](../api/rest.md)
- [API Client](../api-client.md)
- [Translations](../engineering/translations.md)
- [Plugin SDK](../plugin-sdk/overview.md)
- [System SDK](../system-sdk/overview.md)
- [Extension package CI](../extension-ci.md)
- [AI overview](../ai/overview.md)
- [Architecture overview](../architecture/overview.md)

## Verification and Release Evidence

- [Live tabletop workflow review](../verification/tabletop-review-2026-12-17.md)
- [v1.0 gap closure PRD](../prd-v1-gap-closure.md)
- [v1 gap closure completion audit](../verification/v1-gap-closure-completion-audit.md)
- [v1 release owner handoff](../verification/v1-release-owner-handoff.md)
- [Identity provider smoke evidence](../verification/identity-provider-smoke-evidence.md)
- [Release workflow evidence](../verification/release-workflow-evidence.md)
- [Assistive technology pass plan](../verification/accessibility-assistive-tech-pass.md)
- [v0.3 dogfood readiness](../verification/v0.3-dogfood-readiness.md)

## Publication Requirements

- Keep documentation in `docs/` and release history in `CHANGELOG.md` before publishing a hosted site.
- Run `pnpm docs:site:check` before changing the hosted documentation workflow.
- Run `pnpm release:smoke` and `pnpm v1:completion:audit` against the verifier target commit from a clean worktree before declaring v1.0 ready. The completion audit wraps `pnpm v1:worktree:check`, `pnpm v1:evidence:check`, `pnpm v1:issues:check`, and `pnpm docs:site:check`.
- Link each released version to its release notes and verification artifact.
- Do not publish v1.0 documentation as final until `docs/prd-v1-gap-closure.md` release gates are satisfied or explicitly descoped.
- Keep public docs free of secrets, provider tokens, proprietary content, and internal filesystem paths.
