# Contributing

OpenTabletop Engine is organized as a TypeScript monorepo. Keep changes API-first: if the UI can perform an action, the public API must expose the same capability.

## Local Setup

Use Node.js 26.15.1 and pnpm 10.28.0. With nvm, run `nvm install` in the repository root to use the version in `.nvmrc`. Node.js 26 ships without Corepack. If you need pnpm, run `npm install --global pnpm@10.28.0` once.

```bash
pnpm install --frozen-lockfile
pnpm check
pnpm --filter @open-tabletop/api dev
pnpm --filter @open-tabletop/web dev
```

The current-source web dev server verifies both the semantic browser/API compatibility version and an exact fingerprint of the API, shared packages, lockfile, and bundled-plugin source before proxying API traffic. Docker images persist their build-time fingerprint. If another retained process, checkout, or Docker stack owns port `4000`, requests fail with `api_compatibility_check_failed` instead of silently exercising that build. Stop the retained API, or point Vite at the intended current-source API explicitly:

```powershell
$env:OTTE_DEV_API_URL = "http://127.0.0.1:4010"
pnpm --filter @open-tabletop/web dev
```

`OTTE_DEV_API_URL` must be an HTTP(S) origin with no path or credentials. The browser bootstrap performs the same compatibility check when `VITE_API_URL` sends requests directly rather than through the Vite proxy.

## Check browser test order

Use `pnpm e2e:reverse` to run the default `playwright.config.ts` suite in reverse
file order with one worker. Each file keeps its declared test order. The suite
shares the usual API and web servers, settings and reporter. Run
`pnpm e2e:reverse --list` to compare every source location and test title against
normal discovery without starting a browser or servers.

Use `pnpm e2e` for the full forward gate, including the separate bootstrap, demo,
built-web and call fixtures.

Run the longer browser suites for the area you changed:

| Command | Covers |
| --- | --- |
| `pnpm e2e:crossbrowser` | Core play in Firefox and WebKit, including phone and tablet sizes |
| `pnpm e2e:tables` | Several players reconnecting, a full level 3 fight and the board's frame budget |
| `pnpm e2e:desktop` | The desktop app hosting and sharing a table |

`pnpm e2e:tables` runs three suites. Use `pnpm e2e:multiplayer`, `pnpm e2e:full-combat` or `pnpm perf:board` for one of them. All run on every pull request.

## Expectations

- Add tests for shared package behavior and permission boundaries.
- Keep campaign data portable.
- Preserve the AI agent's existing governed manual and automatic-execution modes. Route plugin changes through typed, permission-checked application commands rather than direct storage writes.
- Do not bundle proprietary tabletop content, Roll20 assets/workflows, D&D Beyond content, or non-SRD D&D material.
- Keep public demo content original, SRD, open, or otherwise legally reusable.
- Keep SDK packages reusable under their package licenses; do not pull AGPL-only platform code into MIT SDK surfaces.

## Pre-push and release evidence

Run the fast gate before pushing root script, workflow, contract, or deployment changes:

```bash
pnpm gate:fast
```

It runs the deployment wiring smoke and API contract package tests. It is intentionally smaller than `pnpm check` and the browser suites; release candidates still need the full gates.

### What runs when

`scripts/plan-release-smoke.mjs` picks the Release Smoke jobs for each change:

- **Code, or anything it doesn't recognise:** every job. The browser journeys are split across six machines. Run one part with `pnpm e2e:journeys --shard=3/6`, or all of them with `pnpm e2e`.
- **Only Markdown or images in `docs/`, or Markdown in the root folder:** the runtime checks, which read the deployment guides. The Docs Site workflow checks the pages.
- **Merging a pull request:** nothing more, if its branch was up to date with `main` and every job passed. Otherwise the merge is tested like any other change.

The run's summary says which rule applied. To run everything, open Release Smoke in the Actions tab and choose **Run workflow**.

### GitHub Actions costs

Pull requests use standard Ubuntu runners. [GitHub covers standard runner time for public repositories](https://docs.github.com/en/billing/concepts/product-billing/github-actions). Check the separate storage allowances for artifacts and caches. A newer Release Smoke run on the same pull request cancels the earlier one. Download failed browser traces within one day. Pull request gate evidence and software bills of materials are retained for seven days. On `main`, traces last seven days and other release artifacts follow the repository policy.

For a backup of a review branch, `[skip actions]` in the head commit [skips workflows for push and pull request events](https://docs.github.com/en/actions/managing-workflow-runs-and-deployments/managing-workflow-runs/skipping-workflow-runs). Already running jobs continue. Skipped required checks can stay pending and block merging. Push a normal commit when ready to run the checks. Switching a draft to ready for review alone does not start these workflows.

The repository owner can set an [Actions budget](https://docs.github.com/en/billing/how-tos/set-up-budgets). Where available, select **Stop usage when budget limit is reached** to block additional metered usage. An alert alone only sends a notification.

### Full release evidence

To persist a full-gate run as machine-readable evidence, use one of these commands from a clean release-candidate worktree:

```bash
pnpm gate:evidence:record -- check
pnpm gate:evidence:record -- canonical
pnpm gate:evidence:check -- artifacts/release-evidence/<artifact>.json
```

Artifacts are written to `artifacts/release-evidence/` with the full commit SHA, exact commands, timestamps and durations, per-package results, test counts, environment, and worktree state. The standalone checker rejects failed runs, stale commits, incomplete package results, and dirty evidence whose workspace fingerprint no longer matches. `pnpm v1:evidence:check -- --gate-artifact <artifact>` additionally requires a clean release worktree. Keep routine local artifacts uncommitted; intentionally commit or attach the JSON for tagged release candidates so later audits can reproduce the cited run.
