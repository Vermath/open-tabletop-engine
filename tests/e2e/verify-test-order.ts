import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult } from "@playwright/test/reporter";

/** Playwright can regroup tests by worker settings after reporting a correct --list. */
export default class VerifyTestOrder implements Reporter {
  private expected: TestCase[] = [];
  private started: TestCase[] = [];

  onBegin(_config: FullConfig, suite: Suite) {
    this.expected = suite.allTests();
  }

  onTestBegin(test: TestCase, result: TestResult) {
    if (!result.retry) this.started.push(test);
  }

  async onEnd(result: FullResult) {
    if (result.status !== "passed") return;
    const mismatch = this.expected.findIndex((test, i) => test.id !== this.started[i]?.id);
    if (mismatch < 0 && this.started.length === this.expected.length) return;
    const index = mismatch < 0 ? this.expected.length : mismatch;
    const at = (test?: TestCase) => test ? `${test.location.file}:${test.location.line}` : "end of suite";
    console.error(`Test order changed at #${index + 1}. Expected ${at(this.expected[index])}, ran ${at(this.started[index])}.`);
    return { status: "failed" as const };
  }
}
