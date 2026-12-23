# v1 Release Checklist

Status: release-owner checklist for the v1.0 release candidate. This checklist is not completion evidence by itself; attach pass/fail output to the linked verification documents.

## Preflight

- Confirm the release commit is the intended final candidate and has no uncommitted product or documentation changes.
- Run `pnpm install --frozen-lockfile`.
- Run `pnpm release:smoke`. For local checks without a GitHub token, `pnpm release:smoke:offline` runs tests and cold builds before the production dependency audit. The audit still needs network access to the npm advisory service.
- Check every hosted Release Smoke job. They run independently, and `pnpm release:smoke:offline` passes only when all of them do. A failed audit leaves test results available. A merge can reuse its pull request's result, so for release evidence choose **Run workflow** on `main`, which always runs everything. `CONTRIBUTING.md` lists what runs when.
- To reproduce the hosted local play stage, install Chromium with `pnpm exec playwright install chromium`, then run `pnpm sample:check` and `pnpm table:check --trace retain-on-failure` separately from `pnpm release:smoke`.
- For a failed browser test, download the artifact named `failed-…-traces`, such as `failed-browser-3-traces` or `failed-local-play-traces`, within one day for a pull request or seven days for a push to `main`. Extract the artifact and open a trace with `pnpm exec playwright show-trace <trace.zip>`. For cold check diagnostics, look for `open-tabletop-release-gate-evidence` when a run produced evidence. Pull request evidence and SBOMs expire after seven days.
- Run `pnpm docs:site:test` if verifying publication guards outside the full release smoke run.
- Run `pnpm docs:site:check`.
- Run `pnpm identity:smoke` only when real OIDC/SCIM sandbox variables are configured; skipped output does not satisfy provider readiness.
- Run `pnpm v1:release:handoff` to print the current release-evidence destinations and checked commit.
- Run `pnpm v1:evidence:templates` if release owners need ready-to-fill evidence blocks with the checked commit prefilled. If evidence is committed after the hosted run, set `OTTE_RELEASE_COMMIT` to the hosted workflow commit SHA when generating templates.
- Run `pnpm v1:completion:audit` to execute the final evidence verifier, live issue audit, and docs-site guard together. If evidence is committed after the hosted run, set `OTTE_RELEASE_COMMIT` to the hosted workflow commit SHA when running the aggregate audit.
- Run `pnpm v1:evidence:check`; it must pass before v1.0 is declared ready. If evidence is committed after the hosted run, set `OTTE_RELEASE_COMMIT` to the hosted workflow commit SHA when running the verifier.
- Optionally run `.github/workflows/v1-completion-audit.yml` with `workflow_dispatch` and the full hosted release-smoke commit SHA to perform the same aggregate audit in hosted CI with live GitHub issue access.
- Confirm `docs/verification/v1-gap-closure-completion-audit.md` has no unowned local/code gaps.
- Run `pnpm v1:issues:check` and confirm open GitHub issues have no P0/P1 labels, or record explicit owner approval for any accepted risk.

## External Evidence

- Record live OIDC/SCIM sandbox evidence in `docs/verification/identity-provider-smoke-evidence.md`, including exact `pnpm identity:smoke` command parity, exit code `0`, matching commit, non-placeholder API host/provider/sandbox/smoke-target details, and passing OIDC plus SCIM readiness summaries.
- Record assistive-technology pass evidence in `docs/verification/accessibility-assistive-tech-pass.md`, using one pass or pass-with-issues section per required environment with browser, assistive technology, input method, scenario data, and workflows completed.
- Record hosted release-smoke and docs-publication evidence in `docs/verification/release-workflow-evidence.md`, including matching commit, exact command parity, pass result, and concrete HTTPS hosted run URLs.
- If GitHub Pages is unavailable, record the owner-approved equivalent hosted publication provider, HTTPS URL, release commit SHA, concrete HTTPS run URL, command parity with `pnpm docs:site:check`, and public-site secret review.

## Publication

- Publish release notes from `docs/release/v1.0.md`.
- Publish public docs from `docs/site/index.md`.
- Confirm the published docs expose no secrets, local filesystem paths, provider tokens, private evidence attachments, or sandbox credentials.
- Tag the release only after the hosted release-smoke pass and public documentation publication are recorded for the verifier target commit.

## Rollback Plan

- Keep the previous release artifact, previous container image or deployment revision, SQLite backup, asset-storage backup, and current release commit SHA available before promotion.
- If release smoke fails before promotion, stop the release, keep the candidate untagged, file or link the blocker, and rerun only after committing a fix or recording an owner-approved infrastructure retry.
- If docs publication fails, leave the product release blocked unless the owner records an equivalent hosted publication.
- If hosted deployment fails after promotion, roll traffic back to the previous deployment revision and record the failed revision, rollback time, and user-visible impact.
- If storage migration or integrity checks fail, stop the app, restore the most recent verified SQLite backup and asset-storage backup, rerun the restore drill, and keep the failed store copy for investigation.
- If OIDC/SCIM readiness fails, disable the affected provider integration or keep local-account access as the supported path until a clean provider smoke is recorded.
- If assistive-technology evidence fails, keep v1.0 in candidate status and file issues for each failed scenario before another release decision.

## Final Decision

Only declare v1.0 ready when every required evidence document has a pass result or an explicit owner-approved substitution/descope, `pnpm v1:completion:audit` passes, `pnpm v1:evidence:check` passes, `pnpm v1:issues:check` passes or owner-approved P0/P1 risk acceptance is recorded, and `docs/verification/v1-gap-closure-completion-audit.md` no longer lists incomplete blockers. Override values must explicitly say the release owner accepted or approved the substitution/descope; placeholder, ambiguous, or template-choice values such as `none`, `n/a`, `tbd`, `pending`, `<approval summary>`, `<explicit owner approval summary>`, `Temporary reduced matrix`, `Internal GM substitute`, or `approved / not approved` do not count as owner approval.
