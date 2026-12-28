import { deepStrictEqual, doesNotMatch, match, strictEqual } from "node:assert";
import { readFileSync } from "node:fs";
import { join, parse } from "node:path";
import {
  currentWorkspaceState,
  discoverWorkspacePackages,
  expectedCheckTasks,
  parseCachedTaskCount,
  parsePlaywrightSummary,
  parseVitestTaskSummaries,
  releaseGateEvidenceKind,
  releaseGateEvidenceSchemaVersion,
  releaseGatePresets,
  releaseGateStepTimeoutsMs,
  sumCountSummaries,
  validateReleaseGateEvidence,
  validateReleaseGateEvidenceSet,
} from "./release-gate-evidence.mjs";
import { releaseSmokeStages } from "./plan-release-smoke.mjs";
import {
  appendBoundedOutput,
  boundedRedactedDiagnostic,
  releaseEvidenceDiagnosticMaxBytes,
  releaseEvidenceOutputDigestScope,
  summarizeReleaseEvidenceOutput,
} from "./release-evidence-diagnostics.mjs";
import { ensureReleaseEvidenceOutputDirectory } from "./release-evidence-output.mjs";
import "./test-release-evidence-process.mjs";

// The v1 fixtures use synchronous child processes. Wait for the timed process
// tree test to finish before blocking its startup and shutdown events.
await import("./test-v1-release-evidence.mjs");
await import("./test-api-seed.mjs");

const repoRoot = process.cwd();
const canonicalConfig = readFileSync(join(repoRoot, "playwright.canonical.config.ts"), "utf8");
const testBudget = Number(canonicalConfig.match(/^  timeout: ([\d_]+),/m)?.[1].replaceAll("_", ""));
strictEqual(releaseGatePresets.canonical.maxDurationMs >= testBudget + 2 * 60_000, true,
  "The release gate must allow the canonical journey and its two startup windows");
// Lint is a public alias of the same package compiler check. Give it its
// own release stage again if any package introduces distinct lint work.
for (const { name, scripts } of discoverWorkspacePackages(repoRoot)) {
  strictEqual(scripts.lint, scripts.typecheck, `Review the check preset for ${name}`);
}
const turboTasks = JSON.parse(readFileSync(join(repoRoot, "turbo.json"), "utf8")).tasks;
deepStrictEqual(turboTasks.lint, turboTasks.typecheck);
const scripts = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")).scripts;
strictEqual(scripts.check, releaseGatePresets.check.stepCommands.join(" && "));
match(currentWorkspaceState(repoRoot).fingerprint, /^[0-9a-f]{64}$/);
const recorderSource = readFileSync(
  join(repoRoot, "scripts", "record-release-evidence.mjs"),
  "utf8",
);
match(recorderSource, /args\[index\] === "--"/);
match(recorderSource, /OTTE_GATE_TIMEOUT_DIAGNOSTIC/);
match(recorderSource, /appendBoundedOutput/);
match(recorderSource, /terminateGateProcessTree/);
match(recorderSource, /summarizeReleaseEvidenceOutput/);
let existingDirectoryCreationAttempted = false;
const existingFilesystemRoot = parse(repoRoot).root;
ensureReleaseEvidenceOutputDirectory(
  join(existingFilesystemRoot, "release-evidence.json"),
  {
    createDirectory() {
      existingDirectoryCreationAttempted = true;
      throw Object.assign(new Error("simulated Windows drive-root failure"), {
        code: "EPERM",
      });
    },
  },
);
strictEqual(existingDirectoryCreationAttempted, false);
let missingDirectoryCreation;
const missingDirectory = join(repoRoot, "missing-release-evidence-directory");
ensureReleaseEvidenceOutputDirectory(join(missingDirectory, "evidence.json"), {
  pathExists: () => false,
  createDirectory(directory, options) {
    missingDirectoryCreation = { directory, options };
  },
});
deepStrictEqual(missingDirectoryCreation, {
  directory: missingDirectory,
  options: { recursive: true },
});
const diagnostic = boundedRedactedDiagnostic(
  `${"build output\n".repeat(2_000)}Authorization: Bearer release-token-value\nOTTE_ASSET_URL_SIGNING_SECRET=signing secret with spaces\nhttps://operator:password@example.com/path?X-Amz-Credential=query-credential&X-Amz-Signature=query-signature\n{"password":"json-secret","safe":"retained"}\ngithub_pat_abcdefghijklmnopqrstuvwxyz1234567890\n-----BEGIN PRIVATE KEY-----\nprivate-key-value\n-----END PRIVATE KEY-----\nuseful compiler failure`,
  { maximumBytes: 1_024, sourceTruncatedBytes: 5 },
);
strictEqual(diagnostic.capturedBytes <= 1_024, true);
strictEqual(diagnostic.maximumBytes, 1_024);
strictEqual(diagnostic.truncated, true);
strictEqual(diagnostic.redactionApplied, true);
match(diagnostic.text, /useful compiler failure/);
match(diagnostic.text, /\[REDACTED/);
doesNotMatch(
  diagnostic.text,
  /release-token-value|signing secret with spaces|query-credential|query-signature|json-secret|private-key-value|github_pat_/,
);
strictEqual(releaseEvidenceDiagnosticMaxBytes, 16 * 1_024);
for (const [secret, output] of [
  [
    "super-secret words",
    String.raw`{"password":"super-secret words with an escaped \" quote"}`,
  ],
  ["secret words", 'tool --password "secret words"'],
  ["horse-battery", "curl -u alice:horse-battery https://example.com"],
  ["fragment-secret", "https://example.com/#access_token=fragment-secret"],
  [
    "unterminated-private-key-value",
    "-----BEGIN PRIVATE KEY-----\nunterminated-private-key-value",
  ],
]) {
  const redacted = boundedRedactedDiagnostic(output, { maximumBytes: 512 });
  strictEqual(redacted.redactionApplied, true);
  match(redacted.text, /\[REDACTED/);
  doesNotMatch(redacted.text, new RegExp(secret));
}
const emoji = String.fromCodePoint(0x1f600);
const multibyteTail = appendBoundedOutput("", `a${emoji}b`, 5);
deepStrictEqual(multibyteTail, { output: `${emoji}b`, truncatedBytes: 1 });
strictEqual(Buffer.byteLength(multibyteTail.output, "utf8") <= 5, true);
const firstSecretSummary = summarizeReleaseEvidenceOutput(
  "password=first low entropy secret",
);
const secondSecretSummary = summarizeReleaseEvidenceOutput(
  "password=second low entropy secret",
);
strictEqual(firstSecretSummary.outputSha256, secondSecretSummary.outputSha256);
strictEqual(
  firstSecretSummary.outputDigestScope,
  releaseEvidenceOutputDigestScope,
);
doesNotMatch(JSON.stringify(firstSecretSummary), /first low entropy secret/);

const releaseWorkflow = readFileSync(
  join(repoRoot, ".github", "workflows", "release-smoke.yml"),
  "utf8",
);
const workflowSteps = releaseWorkflow.split(/^      - name: /m).slice(1);
function workflowStep(name) {
  const step = workflowSteps.find((text) => text.split(/\r?\n/, 1)[0] === name);
  if (!step) throw new Error(`Missing Release Smoke step: ${name}`);
  return step;
}

match(releaseWorkflow, /timeout-minutes: 120/);
match(releaseWorkflow, /fail-fast: false/);
doesNotMatch(releaseWorkflow, /^\s*continue-on-error:/m);
match(workflowStep("Install dependencies"), /run: pnpm install --frozen-lockfile/);
const chromium = workflowStep("Install Playwright Chromium");
// Desktop journeys open player browsers next to the Electron window.
strictEqual(chromium.includes(`if: contains(fromJSON('["browser", "browser-builds", "tables", "desktop", "local-play"]'), matrix.stage)`), true);
match(chromium, /run: pnpm exec playwright install --with-deps chromium/);
strictEqual(releaseWorkflow.match(/run: pnpm security:audit/g)?.length, 1);
const failedBrowserSteps = [];
for (const [stage, name, command, traceId] of [
  ["checks", "Run tests and cold builds", "pnpm release:smoke:checks"],
  ["audit", "Audit production dependencies", "pnpm security:audit"],
  ["browser", "Run browser journeys", "pnpm e2e:journeys --shard=${{ matrix.shard }}", "journeys"],
  ["browser-builds", "Run first run, demo, built app and call journeys", "pnpm e2e:builds", "builds"],
  ["crossbrowser", "Run ${{ matrix.engine }} journeys", "pnpm e2e:crossbrowser", "engines"],
  ["tables", "Run a full combat, reconnects and board measurements", "pnpm e2e:tables", "tables"],
  ["desktop", "Run desktop journeys", `xvfb-run -a -s "-screen 0 1536x1080x24" pnpm e2e:desktop`, "desktop"],
  ["desktop", "Package the desktop app", "pnpm --filter @open-tabletop/desktop dist --linux dir --publish never"],
  ["desktop", "Open the packaged desktop app", `xvfb-run -a -s "-screen 0 1536x1080x24" pnpm e2e:desktop:packaged`, "packaged"],
  ["local-play", "Check the disposable sample", "pnpm sample:check", "sample"],
  ["local-play", "Check persistent table restarts", "pnpm table:check --trace retain-on-failure", "table"],
  ["runtime", "Run runtime and recovery checks", "pnpm release:smoke:runtime"],
  ["packages", "Verify packages and generate SBOMs", "pnpm release:smoke:packages"],
]) {
  strictEqual(releaseSmokeStages.some((entry) => entry.stage === stage), true);
  const step = workflowStep(name);
  strictEqual(step.includes(`if: matrix.stage == '${stage}'`), true);
  strictEqual(step.includes(`run: ${command}\n`), true);
  if (traceId) {
    strictEqual(step.includes(`id: ${traceId}\n`), true);
    failedBrowserSteps.push(`steps.${traceId}.outcome == 'failure'`);
  }
}

match(releaseWorkflow, /name: pnpm release:smoke:offline\s+needs: \[plan, stages\]\s+if: always\(\)/);
const aggregate = workflowStep("Require every stage to pass");
match(aggregate, /STAGES_RESULT: \$\{\{ needs\.stages\.result \}\}/);
match(aggregate, /test "\$PLAN_RESULT" = success/);
match(aggregate, /then test "\$STAGES_RESULT" = skipped; else test "\$STAGES_RESULT" = success; fi/);

const uploadEvidence = workflowStep("Upload release gate evidence");
match(uploadEvidence, /steps\.checks\.outcome == 'success'/);
match(uploadEvidence, /hashFiles\('artifacts\/release-evidence\/\*\.json'\)/);
match(uploadEvidence, /uses: actions\/upload-artifact@[0-9a-f]{40}/);
match(uploadEvidence, /name: open-tabletop-release-gate-evidence/);
match(uploadEvidence, /path: artifacts\/release-evidence\/\*\.json/);
match(uploadEvidence, /if-no-files-found: error/);

const uploadTraces = workflowStep("Upload failed browser traces");
strictEqual(uploadTraces.includes(`if: failure() && (${failedBrowserSteps.join(" || ")})`), true);
// Some jobs share a stage, so each has its own artifact name.
strictEqual(uploadTraces.includes("name: failed-${{ matrix.artifact }}-traces\n"), true);
for (const output of ["test-results", "output", "artifacts/e2e"])
  strictEqual(uploadTraces.includes(`            ${output}/**/trace.zip\n`), true);
strictEqual(uploadTraces.includes("retention-days: ${{ github.event_name == 'pull_request' && 1 || 7 }}"), true);

const issueAudit = workflowStep("Audit open release issues");
match(issueAudit, /if: github\.event_name == 'push'/);
match(issueAudit, /GH_TOKEN: \$\{\{ github\.token \}\}/);
match(issueAudit, /run: node scripts\/check-v1-open-issues\.mjs/);
strictEqual(releaseWorkflow.match(/GH_TOKEN:/g)?.length, 2);

const uploadSboms = workflowStep("Upload API service SBOM");
match(uploadSboms, /steps\.packages\.outcome == 'success'/);
match(uploadSboms, /name: open-tabletop-api-sbom/);
match(uploadSboms, /\.codex-artifacts\/sbom\/open-tabletop-api\.cdx\.json/);
match(uploadSboms, /\.codex-artifacts\/sbom\/open-tabletop-api-image\.cdx\.json/);
match(uploadSboms, /include-hidden-files: true/);
match(uploadSboms, /if-no-files-found: error/);
match(workflowStep("Start and probe production images"), /run: bash scripts\/smoke-compose-images\.sh/);

const commitSha = "a".repeat(40);
const expectedTasks = expectedCheckTasks(repoRoot);
const vitestOutput = [
  "@open-tabletop/core:test: Test Files  2 passed (2)",
  "@open-tabletop/core:test: Tests  4 passed | 1 skipped (5)",
  "@open-tabletop/api:test: Test Files  1 failed | 3 passed (4)",
  "@open-tabletop/api:test: Tests  1 failed | 8 passed | 1 skipped (10)",
].join("\n");
const parsed = parseVitestTaskSummaries(vitestOutput);
deepStrictEqual(parsed.get("@open-tabletop/core"), {
  testFiles: { total: 2, passed: 2, failed: 0, skipped: 0 },
  tests: { total: 5, passed: 4, failed: 0, skipped: 1 },
});
deepStrictEqual(parsed.get("@open-tabletop/api"), {
  testFiles: { total: 4, passed: 3, failed: 1, skipped: 0 },
  tests: { total: 10, passed: 8, failed: 1, skipped: 1 },
});
const groupedVitestOutput = [
  "\u001b[36m::group::@open-tabletop/web:test\u001b[0m",
  "\u001b[32m Test Files  3 passed (3)\u001b[0m",
  "      Tests  10 passed | 2 skipped (12)",
  "::endgroup::",
  "Tests  99 passed (99)",
  "::group::@open-tabletop/plugin:test",
  "No test files found, exiting with code 0",
  "::endgroup::",
].join("\r\n");
const groupedParsed = parseVitestTaskSummaries(groupedVitestOutput);
deepStrictEqual(groupedParsed.get("@open-tabletop/web"), {
  testFiles: { total: 3, passed: 3, failed: 0, skipped: 0 },
  tests: { total: 12, passed: 10, failed: 0, skipped: 2 },
});
deepStrictEqual(groupedParsed.get("@open-tabletop/plugin"), {
  testFiles: { total: 0, passed: 0, failed: 0, skipped: 0 },
  tests: { total: 0, passed: 0, failed: 0, skipped: 0 },
});

const unrelatedGroupParsed = parseVitestTaskSummaries(
  [
    "::group::@open-tabletop/core:test",
    "Test Files  1 passed (1)",
    "Tests  2 passed (2)",
    "::group::@open-tabletop/web:build",
    "Test Files  99 passed (99)",
    "Tests  99 passed (99)",
    "::endgroup::",
  ].join("\n"),
);
deepStrictEqual(unrelatedGroupParsed.get("@open-tabletop/core"), {
  testFiles: { total: 1, passed: 1, failed: 0, skipped: 0 },
  tests: { total: 2, passed: 2, failed: 0, skipped: 0 },
});
strictEqual(unrelatedGroupParsed.has("@open-tabletop/web"), false);

const mixedParsed = parseVitestTaskSummaries(
  [
    "::group::@open-tabletop/core:test",
    "Test Files  2 passed (2)",
    "@open-tabletop/api:test: Test Files  3 passed (3)",
    "@open-tabletop/api:test: Tests  6 passed (6)",
    "Tests  4 passed (4)",
    "::endgroup::",
    "@open-tabletop/web:test: No test files found",
  ].join("\n"),
);
deepStrictEqual(mixedParsed.get("@open-tabletop/core"), {
  testFiles: { total: 2, passed: 2, failed: 0, skipped: 0 },
  tests: { total: 4, passed: 4, failed: 0, skipped: 0 },
});
deepStrictEqual(mixedParsed.get("@open-tabletop/api"), {
  testFiles: { total: 3, passed: 3, failed: 0, skipped: 0 },
  tests: { total: 6, passed: 6, failed: 0, skipped: 0 },
});
deepStrictEqual(mixedParsed.get("@open-tabletop/web"), {
  testFiles: { total: 0, passed: 0, failed: 0, skipped: 0 },
  tests: { total: 0, passed: 0, failed: 0, skipped: 0 },
});
deepStrictEqual(
  parsePlaywrightSummary(
    `[WebServer] started\n${JSON.stringify({
      config: {},
      stats: { expected: 1, unexpected: 0, skipped: 0, flaky: 0 },
    })}\n[WebServer] stopped {status: 0}`,
  ),
  { total: 1, passed: 1, failed: 0, skipped: 0, flaky: 0 },
);

const apiName = "@open-tabletop/api";
const banner = 'Running tests with seed "20260718"';
const seedFrom = (...lines) =>
  parseVitestTaskSummaries(lines.join("\r\n")).get(apiName)?.reportedSeed;
strictEqual(seedFrom("  " + apiName + ":test:   " + banner), 20_260_718);
strictEqual(
  seedFrom(
    "::group::@open-tabletop/api:test",
    '@open-tabletop/core:test: Running tests with seed "1"',
    "\u001b[32m" + banner + "\u001b[0m",
    "::endgroup::",
    banner,
  ),
  20_260_718,
);
strictEqual(seedFrom("::group::@open-tabletop/api:build", banner), undefined);
strictEqual(seedFrom("::group::@open-tabletop/api:test", banner, banner), null);
strictEqual(
  seedFrom(
    "::group::@open-tabletop/api:test",
    banner,
    'Running tests with seed "1"',
  ),
  null,
);
const cold = "\u001b[32mCached:    0 cached, 25 total\u001b[0m\r\n";
strictEqual(parseCachedTaskCount(cold), 0);
strictEqual(parseCachedTaskCount("Cached:    1 cached, 12 total"), 1);
strictEqual(parseCachedTaskCount("no cache summary"), null);
strictEqual(parseCachedTaskCount(cold + cold), null);

const now = "2026-07-16T12:00:00.000Z";
const later = "2026-07-16T12:00:01.000Z";
const checkCompleted = "2026-07-16T12:00:05.000Z";
const tasks = expectedTasks.map((task) => ({
  ...task,
  ...(task.package === apiName && task.task === "test"
    ? { reportedSeed: 20_260_717 }
    : {}),
  result: "pass",
  ...(task.task === "test"
    ? {
        testFiles: { total: 1, passed: 1, failed: 0, skipped: 0 },
        tests: { total: 2, passed: 2, failed: 0, skipped: 0 },
      }
    : {}),
}));
const testFiles = sumCountSummaries(tasks.map((task) => task.testFiles));
const tests = sumCountSummaries(tasks.map((task) => task.tests));
const artifact = {
  kind: releaseGateEvidenceKind,
  schemaVersion: releaseGateEvidenceSchemaVersion,
  gate: "check",
  command: releaseGatePresets.check.command,
  commitSha,
  workspace: {
    dirty: false,
    statusEntries: [],
    fingerprint: "f".repeat(64),
    changedDuringRun: false,
  },
  environment: { turboForce: true, apiTestSeed: 20_260_717 },
  startedAt: now,
  completedAt: checkCompleted,
  durationMs: 5_000,
  result: "pass",
  exitCode: 0,
  steps: releaseGatePresets.check.stepCommands.map((command, index) => ({
    command,
    startedAt: new Date(Date.parse(now) + index * 1_000).toISOString(),
    completedAt: new Date(Date.parse(now) + (index + 1) * 1_000).toISOString(),
    durationMs: 1_000,
    timeoutMs: releaseGateStepTimeoutsMs[command],
    ...(command === "pnpm e2e:typecheck" ? {} : { cachedTasks: 0 }),
    timedOut: false,
    result: "pass",
    exitCode: 0,
    outputSha256: "b".repeat(64),
    outputDigestScope: releaseEvidenceOutputDigestScope,
  })),
  tasks,
  totals: { testFiles, tests },
};

strictEqual(
  validateReleaseGateEvidence(artifact, {
    expectedCommit: commitSha,
    repoRoot,
  }).ok,
  true,
);

const withSeed = (reportedSeed) =>
  tasks.map((task) =>
    task.package === apiName && task.task === "test"
      ? { ...task, reportedSeed }
      : task,
  );
const secondArtifact = {
  ...artifact,
  tasks: withSeed(20_260_718),
  environment: { ...artifact.environment, apiTestSeed: 20_260_718 },
  startedAt: "2026-07-16T12:00:06.000Z",
  completedAt: "2026-07-16T12:00:11.000Z",
  steps: artifact.steps.map((step) => ({
    ...step,
    startedAt: new Date(Date.parse(step.startedAt) + 6_000).toISOString(),
    completedAt: new Date(Date.parse(step.completedAt) + 6_000).toISOString(),
  })),
};
strictEqual(
  validateReleaseGateEvidenceSet([artifact, secondArtifact]).ok,
  true,
);
const overlappingPair = validateReleaseGateEvidenceSet([
  artifact,
  { ...secondArtifact, startedAt: "2026-07-16T12:00:04.500Z" },
]);
strictEqual(overlappingPair.ok, false);
match(overlappingPair.errors.join("\n"), /sequential, not overlapping/);
const repeatedSeedPair = validateReleaseGateEvidenceSet([
  artifact,
  { ...secondArtifact, environment: artifact.environment },
]);
strictEqual(repeatedSeedPair.ok, false);
match(
  repeatedSeedPair.errors.join("\n"),
  /distinct recorded API file-order seeds/,
);

function rejectSeedEvidence(candidate, reason) {
  const single = validateReleaseGateEvidence(candidate, {
    expectedCommit: commitSha,
    repoRoot,
  });
  const pair = validateReleaseGateEvidenceSet([artifact, candidate]);
  for (const result of [single, pair]) {
    strictEqual(result.ok, false);
    match(result.errors.join("\n"), reason);
  }
}

// Two different requested seeds used to pass even when Turbo dropped the
// variable and Vitest ran the exact same seed twice.
for (const seed of [20_260_717, null, undefined]) {
  rejectSeedEvidence(
    { ...secondArtifact, tasks: withSeed(seed) },
    /API Vitest must report the requested seed/,
  );
}
for (const seed of [0, 2_147_483_648]) {
  rejectSeedEvidence(
    {
      ...secondArtifact,
      tasks: withSeed(seed),
      environment: { ...secondArtifact.environment, apiTestSeed: seed },
    },
    /apiTestSeed must be an integer/,
  );
}
for (const cachedTasks of [1, null, undefined]) {
  rejectSeedEvidence(
    {
      ...secondArtifact,
      steps: secondArtifact.steps.map((step) =>
        step.command === "pnpm test" ? { ...step, cachedTasks } : step,
      ),
    },
    /pnpm test must report zero cached tasks/,
  );
}
const reduced = { ...tests, passed: tests.passed - 1, total: tests.total - 1 };
const changedCounts = validateReleaseGateEvidenceSet([
  artifact,
  { ...secondArtifact, totals: { testFiles, tests: reduced } },
]);
match(changedCounts.errors.join("\n"), /cold pair tests/);

const timedOutStep = validateReleaseGateEvidence(
  {
    ...artifact,
    steps: artifact.steps.map((step, index) =>
      index === 0 ? { ...step, timedOut: true } : step,
    ),
  },
  { expectedCommit: commitSha, repoRoot },
);
strictEqual(timedOutStep.ok, false);
match(timedOutStep.errors.join("\n"), /timedOut must be false/);

const overlappingSteps = validateReleaseGateEvidence(
  {
    ...artifact,
    steps: artifact.steps.map((step, index) =>
      index === 1
        ? {
            ...step,
            startedAt: now,
            completedAt: later,
            durationMs: 1_000,
          }
        : step,
    ),
  },
  { expectedCommit: commitSha, repoRoot },
);
strictEqual(overlappingSteps.ok, false);
match(overlappingSteps.errors.join("\n"), /must not overlap the previous step/);

const firstTestTaskIndex = artifact.tasks.findIndex(
  (task) => task.task === "test",
);
const failedCount = validateReleaseGateEvidence(
  {
    ...artifact,
    tasks: artifact.tasks.map((task, index) =>
      index === firstTestTaskIndex
        ? {
            ...task,
            tests: { total: 2, passed: 1, failed: 1, skipped: 0 },
          }
        : task,
    ),
  },
  { expectedCommit: commitSha, repoRoot },
);
strictEqual(failedCount.ok, false);
match(failedCount.errors.join("\n"), /failed must be 0 for passing evidence/);

const stale = validateReleaseGateEvidence(artifact, {
  expectedCommit: "c".repeat(40),
  repoRoot,
});
strictEqual(stale.ok, false);
match(stale.errors.join("\n"), /does not match checked commit/);

const dirty = validateReleaseGateEvidence(
  {
    ...artifact,
    workspace: {
      dirty: true,
      statusEntries: [" M package.json"],
      fingerprint: "e".repeat(64),
      changedDuringRun: false,
    },
  },
  { expectedCommit: commitSha, repoRoot },
);
strictEqual(dirty.ok, false);
match(dirty.errors.join("\n"), /workspace\.dirty must be false/);
strictEqual(
  validateReleaseGateEvidence(
    {
      ...artifact,
      workspace: {
        dirty: true,
        statusEntries: [" M package.json"],
        fingerprint: "e".repeat(64),
        changedDuringRun: false,
      },
    },
    {
      expectedCommit: commitSha,
      repoRoot,
      allowDirty: true,
      expectedWorkspaceFingerprint: "e".repeat(64),
    },
  ).ok,
  true,
);

const missingTask = validateReleaseGateEvidence(
  { ...artifact, tasks: artifact.tasks.slice(1) },
  { expectedCommit: commitSha, repoRoot },
);
strictEqual(missingTask.ok, false);
match(missingTask.errors.join("\n"), /missing per-package task result/);

const canonicalArtifact = {
  ...artifact,
  gate: "canonical",
  command: releaseGatePresets.canonical.command,
  steps: [
    {
      command: releaseGatePresets.canonical.command,
      startedAt: now,
      completedAt: later,
      durationMs: 1000,
      timeoutMs:
        releaseGateStepTimeoutsMs[releaseGatePresets.canonical.command],
      timedOut: false,
      result: "pass",
      exitCode: 0,
      outputSha256: "d".repeat(64),
      outputDigestScope: releaseEvidenceOutputDigestScope,
    },
  ],
  tasks: [
    {
      package: "open-tabletop-engine",
      task: "canonical",
      command: releaseGatePresets.canonical.command,
      result: "pass",
      tests: { total: 1, passed: 1, failed: 0, skipped: 0, flaky: 0 },
    },
  ],
  totals: {
    tests: { total: 1, passed: 1, failed: 0, skipped: 0, flaky: 0 },
  },
};
strictEqual(
  validateReleaseGateEvidence(canonicalArtifact, {
    expectedCommit: commitSha,
    repoRoot,
  }).ok,
  true,
);

const v1Checker = readFileSync(
  join(repoRoot, "scripts", "check-v1-release-evidence.mjs"),
  "utf8",
);
match(v1Checker, /--gate-artifact/);
match(v1Checker, /validateReleaseGateEvidence/);

console.log(
  `Release-gate evidence tests passed (${expectedTasks.length} package task results checked).`,
);
