import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Check the resolved task graph without building or running the API suite.
function plan(seed) {
  const output = execFileSync(
    process.execPath,
    [
      fileURLToPath(import.meta.resolve("turbo")),
      "run",
      "test",
      "--dry=json",
      "--env-mode=strict",
      "--filter=@open-tabletop/api",
      "--filter=@open-tabletop/core",
    ],
    {
      cwd: new URL("../", import.meta.url),
      env: { ...process.env, OTTE_API_TEST_SEED: String(seed) },
      encoding: "utf8",
    },
  );
  const { tasks } = JSON.parse(output);
  const api = tasks.find((task) => task.taskId === "@open-tabletop/api#test");
  const core = tasks.find((task) => task.taskId === "@open-tabletop/core#test");
  assert.ok(api?.hash && core?.hash, "Expected API and core test tasks");
  assert.ok(api.dependencies.includes("@open-tabletop/core#build"));
  assert.ok(api.resolvedTaskDefinition.env.includes("OTTE_API_TEST_SEED"));
  return { api: api.hash, core: core.hash };
}

const first = plan(20_260_717);
const second = plan(20_260_718);
assert.notEqual(first.api, second.api, "API tests must be cached per seed");
assert.equal(
  first.core,
  second.core,
  "The API seed must not invalidate core tests",
);
