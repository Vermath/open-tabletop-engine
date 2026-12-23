import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { changedFiles, isProse, mergedAfterPassing, planReleaseSmoke, releaseSmokeStages } from "./plan-release-smoke.mjs";

const names = (input) => planReleaseSmoke(input).stages.map(({ stage }) => stage);

test("the browser suite is split without a gap, and every job has its own artifact name", () => {
  const shards = releaseSmokeStages.filter(({ stage }) => stage === "browser").map(({ shard }) => shard);
  deepStrictEqual(shards, shards.map((_, index) => `${index + 1}/${shards.length}`));
  for (const key of ["name", "artifact"]) strictEqual(new Set(releaseSmokeStages.map((entry) => entry[key])).size, releaseSmokeStages.length);
});

test("prose skips the app tests, and anything else runs everything", () => {
  for (const event of ["pull_request", "push"]) {
    deepStrictEqual(names({ event, files: ["docs/api/rest.md", "README.md", "docs/images/map.png"] }), ["runtime"]);
    for (const files of [undefined, [], ["README.md", "apps/web/src/App.tsx"], ["docs/demo/characters/hero.json"], ["packages/system-sdk/CONTENT_NOTICE.md"], [".github/workflows/release-smoke.yml"]]) {
      strictEqual(names({ event, files }).length, releaseSmokeStages.length);
    }
  }
  strictEqual(names({ event: "workflow_dispatch", files: ["README.md"] }).length, releaseSmokeStages.length);
  strictEqual(isProse("docs/deployment/config.yml"), false);
});

test("only a push can reuse a pull request's result", () => {
  deepStrictEqual(names({ event: "push", files: ["apps/web/src/App.tsx"], alreadyPassed: true }), []);
  strictEqual(names({ event: "pull_request", files: ["apps/web/src/App.tsx"], alreadyPassed: true }).length, releaseSmokeStages.length);
});

test("a merge reuses a result only when it adds nothing untested and every stage passed", (context) => {
  const root = mkdtempSync(join(tmpdir(), "otte-plan-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8", stdio: "pipe" }).trim();
  const commit = (file) => { writeFileSync(join(root, file), file); git("add", "."); git("commit", "-qm", file); return git("rev-parse", "HEAD"); };
  git("init", "-qb", "main");
  const base = commit("base.ts");
  git("switch", "-qc", "topic");
  const head = commit("topic.ts");
  git("switch", "-q", "main");
  git("merge", "-q", "--no-ff", "--no-edit", "topic");
  const asked = [];
  const api = (...checks) => (path) => { asked.push(path); return JSON.stringify({ check_runs: checks }); };
  const passed = { conclusion: "success", app: { slug: "github-actions" } };

  strictEqual(mergedAfterPassing(base, "owner/repo", git, api(passed)), true);
  strictEqual(asked[0], `repos/owner/repo/commits/${head}/check-runs?filter=latest&check_name=pnpm%20release%3Asmoke%3Aoffline`);
  deepStrictEqual(changedFiles("push", base, git), ["topic.ts"]);
  deepStrictEqual(changedFiles("pull_request", undefined, git), ["topic.ts"]);
  strictEqual(changedFiles("push", "0".repeat(40), git), undefined);
  for (const checks of [[], [{ ...passed, conclusion: null }], [{ ...passed, conclusion: "failure" }], [{ ...passed, app: { slug: "other" } }]]) {
    strictEqual(mergedAfterPassing(base, "owner/repo", git, api(...checks)), false);
  }
  strictEqual(mergedAfterPassing(base, "owner/repo", git, () => { throw new Error("offline"); }), false);
  strictEqual(mergedAfterPassing(head, "owner/repo", git, api(passed)), false);

  // Main moved on while the pull request was open, so nobody has tested the two together.
  const moved = git("rev-parse", "HEAD");
  git("switch", "-qc", "late", base);
  commit("late.ts");
  git("switch", "-q", "main");
  git("merge", "-q", "--no-ff", "--no-edit", "late");
  strictEqual(mergedAfterPassing(moved, "owner/repo", git, api(passed)), false);
  const last = git("rev-parse", "HEAD");
  commit("direct.ts");
  strictEqual(mergedAfterPassing(last, "owner/repo", git, api(passed)), false);
});
