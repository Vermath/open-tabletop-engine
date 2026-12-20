import assert from "node:assert/strict";
import test from "node:test";
import type { FullConfig, FullResult, Suite, TestCase, TestResult } from "@playwright/test/reporter";
import VerifyTestOrder from "./verify-test-order.js";

function exercise() {
  const reporter = new VerifyTestOrder();
  const first = { id: "a", location: { file: "a.spec.ts", line: 7 } } as TestCase;
  const second = { id: "b", location: { file: "b.spec.ts", line: 9 } } as TestCase;
  reporter.onBegin({} as FullConfig, { allTests: () => [first, second] } as Suite);
  return {
    first, second,
    start: (item: TestCase, retry = 0) => reporter.onTestBegin(item, { retry } as TestResult),
    finish: (status: FullResult["status"]) => reporter.onEnd({ status } as FullResult),
  };
}

test("the order check compares first attempts and preserves earlier failures", async () => {
  const run = exercise();
  run.start(run.first);
  run.start(run.first, 1);
  run.start(run.second);
  assert.equal(await run.finish("passed"), undefined);
  assert.equal(await exercise().finish("failed"), undefined);
});

test("a passing suite must start every test in discovery order", async (context) => {
  const error = context.mock.method(console, "error", () => {});
  for (const order of ["moved", "omitted", "extra"]) {
    const run = exercise();
    if (order === "moved") run.start(run.second);
    run.start(run.first);
    if (order === "extra") {
      run.start(run.second);
      run.start(run.first);
    }
    assert.deepEqual(await run.finish("passed"), { status: "failed" });
  }
  assert.equal(error.mock.callCount(), 3);
  assert.match(String(error.mock.calls[0]?.arguments[0]), /Expected a\.spec\.ts:7, ran b\.spec\.ts:9/);
});
