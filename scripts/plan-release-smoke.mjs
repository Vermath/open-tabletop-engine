import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const browserShards = 6;

/** Every Release Smoke job. Each runs on its own machine. */
export const releaseSmokeStages = [
  { name: "Tests and cold builds", stage: "checks" },
  { name: "Production dependency audit", stage: "audit" },
  ...Array.from({ length: browserShards }, (_, index) => ({
    name: `Browser journeys ${index + 1} of ${browserShards}`,
    stage: "browser",
    shard: `${index + 1}/${browserShards}`,
    artifact: `browser-${index + 1}`,
  })),
  { name: "First run, demo, built app and calls", stage: "browser-builds" },
  { name: "Firefox journeys", stage: "crossbrowser", engine: "firefox", artifact: "crossbrowser-firefox" },
  { name: "Safari engine journeys", stage: "crossbrowser", engine: "webkit", artifact: "crossbrowser-webkit" },
  { name: "Full combat, reconnects and board speed", stage: "tables" },
  { name: "Desktop app journeys", stage: "desktop" },
  { name: "Local sample and persistent table", stage: "local-play" },
  { name: "Runtime and recovery", stage: "runtime" },
  { name: "Production images and SBOMs", stage: "packages" },
].map((entry) => ({ artifact: entry.stage, ...entry }));

/** Prose only. Tests read the JSON under docs/demo, so data files count as code. */
export function isProse(path) {
  return /^docs\/.+\.(?:md|png|jpe?g|webp|gif|svg)$/i.test(path) || /^[^/]+\.md$/i.test(path);
}

/**
 * Unknown changes run everything. Deployment guides are checked by the runtime
 * stage, and the Docs Site workflow builds and checks the pages themselves.
 */
export function planReleaseSmoke({ event, files, alreadyPassed }) {
  if (event === "push" && alreadyPassed) return { reason: "This exact code already passed on its pull request.", stages: [] };
  if (event !== "workflow_dispatch" && files?.length && files.every(isProse)) {
    return { reason: "Only documentation changed.", stages: releaseSmokeStages.filter(({ stage }) => stage === "runtime") };
  }
  return { reason: "Code changed, or the change is unknown.", stages: releaseSmokeStages };
}

const run = (command, args) => execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const attempt = (ask, otherwise) => {
  try {
    return ask();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return otherwise;
  }
};

/** A pull request is checked out as its merge with the base, so the first parent is the base. */
export function changedFiles(event, before, git = (...args) => run("git", args)) {
  const base = event === "push" ? before : "HEAD^1";
  if (!base || /^0+$/.test(base)) return undefined;
  return attempt(() => git("diff", "--name-only", "--no-renames", base, "HEAD").split("\n").filter(Boolean), undefined);
}

/**
 * True only for a merge that added nothing the pull request had not tested: main was
 * already part of the branch, the merged files are identical, and every stage passed there.
 */
export function mergedAfterPassing(before, repository, git = (...args) => run("git", args), api = (path) => run("gh", ["api", path])) {
  return attempt(() => {
    const [, first, second, ...others] = git("rev-list", "--parents", "-n", "1", "HEAD").split(" ");
    if (!second || others.length || first !== before) return false;
    if (git("rev-parse", "HEAD^{tree}") !== git("rev-parse", `${second}^{tree}`)) return false;
    if (git("merge-base", first, second) !== first) return false;
    const { check_runs: checks } = JSON.parse(api(`repos/${repository}/commits/${second}/check-runs?filter=latest&check_name=${encodeURIComponent("pnpm release:smoke:offline")}`));
    return checks.length > 0 && checks.every(({ conclusion, app }) => conclusion === "success" && app?.slug === "github-actions");
  }, false);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const event = process.env.GITHUB_EVENT_NAME;
  const before = process.env.BEFORE;
  const plan = planReleaseSmoke({
    event,
    files: changedFiles(event, before),
    alreadyPassed: event === "push" && mergedAfterPassing(before, process.env.GITHUB_REPOSITORY),
  });
  const summary = `${plan.reason} Running ${plan.stages.length} of ${releaseSmokeStages.length} jobs.`;
  console.log(summary);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `stages=${JSON.stringify(plan.stages)}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
}
