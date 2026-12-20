# Release Workflow Evidence

Status: v1.0 candidate verification template. This document defines the live hosted workflow evidence required before v1.0 can be declared ready. It is not completed hosted evidence by itself.

Local commands such as `pnpm release:smoke` and `pnpm docs:site:check` are useful preflight checks, but final release evidence needs a successful hosted run for the release smoke workflow and successful public documentation publication through GitHub Pages or an owner-approved equivalent host.

## Local Preflight Evidence

- 2026-05-15: `pnpm release:smoke` passed locally on Windows from the repository root for pre-evidence-commit candidate `aa3ebb01984da59467207d3eb8c6b7bf0bacb0b5`.
- Covered gates: `pnpm check`, seeded and clean-bootstrap Playwright E2E, `pnpm security:smoke`, `pnpm migration:smoke`, `pnpm deployment:smoke`, `pnpm perf:smoke`, `pnpm docs:site:test`, `pnpm v1:evidence:test`, `pnpm v1:issues:test`, and live `pnpm v1:issues:check`.
- Notes: This clears the local release-smoke blocker for the pre-evidence-commit candidate only. Current `pnpm release:smoke` also includes `pnpm v1:worktree:check` and `pnpm perf:soak`, so final release acceptance still requires a fresh hosted workflow run tied to the final release candidate commit.

## Hosted Workflow Evidence: Release Smoke

- Date: 2026-05-14
- Operator: Codex
- Workflow file: `.github/workflows/release-smoke.yml`
- Trigger: pull_request
- Branch or ref: `v1-gap-closure-evidence`
- Commit SHA: `4ae5e1e1df3ed3ae751ce8a4aa8b49279d661b42`
- Run URL: https://github.com/Vermath/open-tabletop-engine/actions/runs/25871961476
- Job URL: https://github.com/Vermath/open-tabletop-engine/actions/runs/25871961476/job/76029272957
- Result: pass
- Release command or build command: `pnpm release:smoke`
- Duration: 8m 4s
- Required checks observed: `Run release smoke` completed successfully after dependency install and Playwright Chromium setup.
- Issues filed: none
- Blockers: none for hosted release-smoke CI on this PR run
- Notes: PR evidence for `https://github.com/Vermath/open-tabletop-engine/pull/1`.

## Hosted Workflow Evidence: Docs Site PR Build

- Date: 2026-05-14
- Operator: Codex
- Workflow file: `.github/workflows/docs-site.yml`
- Trigger: pull_request
- Branch or ref: `v1-gap-closure-evidence`
- Commit SHA: `4ae5e1e1df3ed3ae751ce8a4aa8b49279d661b42`
- Run URL: https://github.com/Vermath/open-tabletop-engine/actions/runs/25871961487
- Job URL: https://github.com/Vermath/open-tabletop-engine/actions/runs/25871961487/job/76029272961
- Result: build pass; deploy skipped
- Release command or build command: `pnpm docs:site:check`
- Duration: 21s
- Published URL, if docs-site deploy: not published from PR
- Required checks observed: `Build public docs site` completed successfully; `Deploy public docs site` skipped because publication is gated to `main`.
- Issues filed: none
- Blockers: live GitHub Pages publication still required after `main` publication or owner-approved equivalent
- Notes: This is hosted build evidence only, not public Pages deployment evidence.

## Hosted Workflow Evidence: Docs Site Publication Attempt

- Date: 2026-05-14
- Operator: Codex
- Workflow file: `.github/workflows/docs-site.yml`
- Trigger: configuration attempt before publication
- Branch or ref: `v1-gap-closure-evidence`
- Commit SHA: `cb6a033`
- Run URL: not created
- Result: blocked before workflow dispatch
- Release command or build command: `gh api --method POST repos/Vermath/open-tabletop-engine/pages -f build_type=workflow`
- Duration: immediate API response
- Published URL, if docs-site deploy: not published
- Required checks observed: GitHub API returned `422` with `Your current plan does not support GitHub Pages for this repository.`
- Issues filed: none
- Blockers: current GitHub plan does not support Pages for this private repository; final docs publication needs owner-supported Pages enablement, repo visibility/plan change by the owner, or an owner-approved equivalent hosted publication.
- Notes: `.github/workflows/docs-site.yml` now uploads and deploys the Pages artifact on either `main` push or explicit `workflow_dispatch` once Pages is available, while PR runs remain build-only.

## Latest PR Check Observation

- Date: 2026-05-15
- Operator: Codex
- PR: https://github.com/Vermath/open-tabletop-engine/pull/1
- Remote head SHA: `fe140d7bbe86526fbb45a3d288410f30b713175d`
- Release Smoke run: https://github.com/Vermath/open-tabletop-engine/actions/runs/25897361976
- Release Smoke job: https://github.com/Vermath/open-tabletop-engine/actions/runs/25897361976/job/76113166287
- Release Smoke result: pass
- Docs Site run: https://github.com/Vermath/open-tabletop-engine/actions/runs/25897361971
- Docs Site build result: pass
- Docs Site deploy result: skipped on PR
- Notes: This confirms the remote PR head checks were green, but the local branch has additional unpushed commits. Final acceptance still needs hosted release-smoke and docs evidence tied to the final verifier target commit.

## Hosted Workflow Evidence: Release Smoke

- Date: 2026-05-15
- Operator: Codex
- Workflow file: `.github/workflows/release-smoke.yml`
- Trigger: pull_request
- Branch or ref: `v1-gap-closure-evidence`
- Commit SHA: `87b0190b573302d7e5c2c3d503066c1f7b21ce30`
- Run URL: https://github.com/Vermath/open-tabletop-engine/actions/runs/25914505406
- Job URL: https://github.com/Vermath/open-tabletop-engine/actions/runs/25914505406/job/76167682085
- Result: pass
- Release command or build command: `pnpm release:smoke`
- Duration: 11m 53s
- Required checks observed: `Run release smoke` completed successfully after dependency install and Playwright Chromium setup, including the release-smoke issue audit step.
- Issues filed: none
- Blockers: none for hosted release-smoke CI on this PR run
- Notes: PR evidence for `https://github.com/Vermath/open-tabletop-engine/pull/1`. If this evidence document is committed after the hosted workflow run, set `OTTE_RELEASE_COMMIT=87b0190b573302d7e5c2c3d503066c1f7b21ce30` before running final acceptance gates.

## Hosted Workflow Evidence: Release Smoke

- Date: 2026-05-15
- Operator: Codex
- Workflow file: `.github/workflows/release-smoke.yml`
- Trigger: pull_request
- Branch or ref: `v1-gap-closure-evidence`
- Commit SHA: `eaefa345d2200d029a2d58af5a886d6d1b6f2a6d`
- Run URL: https://github.com/Vermath/open-tabletop-engine/actions/runs/25915135921
- Job URL: https://github.com/Vermath/open-tabletop-engine/actions/runs/25915135921/job/76169820528
- Result: pass
- Release command or build command: `pnpm release:smoke`
- Duration: 9m 41s
- Required checks observed: `Run release smoke` completed successfully after dependency install and Playwright Chromium setup, including the release-smoke issue audit step.
- Issues filed: none
- Blockers: none for hosted release-smoke CI on this PR run
- Notes: PR evidence for `https://github.com/Vermath/open-tabletop-engine/pull/1`. If this evidence document is committed after the hosted workflow run, set `OTTE_RELEASE_COMMIT=eaefa345d2200d029a2d58af5a886d6d1b6f2a6d` before running final acceptance gates.

## Hosted Workflow Evidence: Docs Site Publication

- Date: 2026-05-15
- Operator: Codex
- Workflow file: owner-approved equivalent hosted publication
- Trigger: Vercel CLI deployment from `dist/docs-site` after `pnpm docs:site:check`
- Branch or ref: `v1-gap-closure-evidence`
- Commit SHA: `eaefa345d2200d029a2d58af5a886d6d1b6f2a6d`
- Run URL: https://vercel.com/treys-projects-52eabdbc/docs-site/GLk7UZT25WyiCyJ1LoEye4ajpLzX
- Result: pass
- Release command or build command: `pnpm docs:site:check`
- Duration: 7s deployment after local docs-site check
- Published URL, if docs-site deploy: https://docs-site-seven-theta.vercel.app
- Required checks observed: `pnpm docs:site:check` passed locally before deployment; Vercel deployment `dpl_GLk7UZT25WyiCyJ1LoEye4ajpLzX` reported Ready; HTTPS checks returned 200 for `/` and `/docs/prd-v1-gap-closure.html`.
- Issues filed: none
- Blockers: none for owner-approved equivalent hosted publication
- Notes: GitHub Pages was unavailable under the current private-repository plan support, so this records the equivalent public HTTPS docs publication path allowed by the release rule and verifier.

## Hosted Workflow Evidence: Release Smoke

- Date: 2026-05-15
- Operator: Codex
- Workflow file: `.github/workflows/release-smoke.yml`
- Trigger: pull_request
- Branch or ref: `v1-gap-closure-evidence`
- Commit SHA: `def4f408a6c48cb297c9f08d04aee375d13fd382`
- Run URL: https://github.com/Vermath/open-tabletop-engine/actions/runs/25928669881
- Job URL: https://github.com/Vermath/open-tabletop-engine/actions/runs/25928669881/job/76216662615
- Result: pass
- Release command or build command: `pnpm release:smoke`
- Duration: 9m 17s
- Required checks observed: `Run release smoke` completed successfully after dependency install and Playwright Chromium setup, including the release-smoke issue audit step.
- Issues filed: none
- Blockers: none for hosted release-smoke CI on this PR run
- Notes: PR evidence for `https://github.com/Vermath/open-tabletop-engine/pull/1`. If this evidence document is committed after the hosted workflow run, set `OTTE_RELEASE_COMMIT=def4f408a6c48cb297c9f08d04aee375d13fd382` before running final acceptance gates.

## Hosted Workflow Evidence: Docs Site Publication

- Date: 2026-05-15
- Operator: Codex
- Workflow file: owner-approved equivalent hosted publication
- Trigger: Vercel CLI production deployment from `dist/docs-site` after `pnpm docs:site:check`
- Branch or ref: `v1-gap-closure-evidence`
- Commit SHA: `def4f408a6c48cb297c9f08d04aee375d13fd382`
- Run URL: https://vercel.com/treys-projects-52eabdbc/docs-site/4kwvC4RDU64YXcdrEhB7js1AYpWe
- Result: pass
- Release command or build command: `pnpm docs:site:check`
- Duration: 8s deployment after local docs-site check
- Published URL, if docs-site deploy: https://docs-site-seven-theta.vercel.app
- Required checks observed: `pnpm docs:site:check` passed locally before deployment; Vercel deployment `dpl_4kwvC4RDU64YXcdrEhB7js1AYpWe` reported Ready and was aliased to `https://docs-site-seven-theta.vercel.app`; HTTPS checks returned 200 for `/` and `/docs/prd-v1-gap-closure.html`.
- Issues filed: none
- Blockers: none for owner-approved equivalent hosted publication
- Notes: GitHub Pages was unavailable under the current private-repository plan support, so this records the equivalent public HTTPS docs publication path allowed by the release rule and verifier. The unique Vercel deployment URL is deployment-protected, but the production alias above is public and returned HTTP 200 for the release evidence checks.

## Required Hosted Runs

Collect evidence for both workflows before final v1 acceptance:

| Workflow | Required trigger | Required result | Evidence required |
| --- | --- | --- | --- |
| `.github/workflows/release-smoke.yml` | Trusted `main` push for the release commit | All Release Smoke stages pass, including the live `pnpm v1:issues:check` open-issue audit | Run URL, commit SHA, branch/ref, completion time, and pass summary |
| `.github/workflows/docs-site.yml` | `main` push or `workflow_dispatch` after Pages is enabled, or an owner-approved equivalent publication run | Docs build succeeds and the public docs URL is reachable | Run URL, commit SHA, published HTTPS URL, completion time, and pass summary |

If the release owner intentionally accepts a different hosted CI provider, record the provider, run URL, and the exact command parity with the GitHub Actions workflow.

When the evidence documents are updated in a follow-up commit after the hosted workflow runs, check the workflow commit explicitly:

```powershell
$env:OTTE_RELEASE_COMMIT = "<full-40-character-hosted-run-commit-sha>"
pnpm v1:completion:audit
pnpm v1:evidence:check
```

Without `OTTE_RELEASE_COMMIT`, the aggregate audit and evidence verifier check the current local `HEAD`.

## Evidence Template

Copy one block per workflow into the release evidence log:

```md
## Hosted Workflow Evidence: <workflow name>

- Date:
- Operator:
- Workflow file:
- Trigger: pull_request / push to main / workflow_dispatch / equivalent hosted CI
- Branch or ref:
- Commit SHA:
- Run URL: https://
- Result: pass / fail / skipped
- Release command or build command:
- Duration:
- Artifact URL, if any:
- Published URL, if docs-site deploy: https://
- Required checks observed: record the outcomes of `pnpm release:smoke:checks`, `pnpm security:audit`, `pnpm e2e`, `pnpm sample:check`, `pnpm table:check --trace retain-on-failure`, `pnpm release:smoke:runtime`, `pnpm release:smoke:packages` and the push-only `pnpm v1:issues:check` for release-smoke evidence.
- Issues filed:
- Blockers:
- Notes:
```

## Acceptance Criteria

The release-smoke hosted pass is acceptable only when:

- The workflow run is tied to the release candidate commit checked by `pnpm v1:completion:audit` and `pnpm v1:evidence:check`, or by setting `$env:OTTE_RELEASE_COMMIT = "<full-40-character-hosted-run-commit-sha>"` before both commands if evidence docs are committed afterward.
- The run completes successfully without rerunning with uncommitted local changes.
- The hosted `pnpm release:smoke:offline` summary requires all six matrix stages to pass. Local play checks the disposable sample and persistent table restarts in a separate Chromium job. The production dependency audit runs independently of tests and cold builds. On a trusted `main` push, the summary also runs `Audit open release issues` with read-only issue access.
- The hosted release-smoke output includes successful release-evidence self-tests and the push-only live open-issue P0/P1 audit. Pull-request runs are preflight evidence only because untrusted PR-controlled scripts are intentionally never given `GH_TOKEN`.
- Any manually rerun job records the final HTTPS run attempt URL.

The docs-site publication pass is acceptable only when:

- The docs build runs `pnpm docs:site:check`.
- The GitHub Pages deployment completes successfully for the release docs commit, or an owner-approved equivalent hosted publication completes successfully for the checked release commit.
- The HTTPS published URL is reachable by the release owner.
- The published documentation does not expose secrets, local filesystem paths, provider tokens, or non-public evidence attachments.
- The evidence block records the checked release commit SHA, using either the full 40-character SHA or an unambiguous Git prefix of at least 7 characters.
- Owner-approved equivalent publication evidence is recorded inside a non-template hosted workflow evidence block with an HTTPS published URL, commit SHA, result, and command parity.

## Failure Handling

If a workflow fails:

- Record the failing job and step name.
- Link the failing run URL.
- File or link the remediation issue.
- Re-run only after committing the fix or recording an explicit owner-approved infrastructure retry.
- Do not mark the release-smoke or docs-publication blocker complete until a successful hosted run is attached.

## Release Rule

The local docs renderer and local release smoke are preflight checks. v1.0 final acceptance still needs successful hosted evidence for both the release smoke workflow and the public documentation publication workflow, unless the release owner explicitly descopes or replaces a hosted workflow with an equivalent audited release gate.
