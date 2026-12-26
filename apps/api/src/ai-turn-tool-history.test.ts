import { createTimestamped } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { AiTurnToolHistory } from "./ai-turn-tool-history.js";

function call(input: unknown) {
  return createTimestamped("tool", { threadId: "turn", toolName: "lookup", input, output: undefined, status: "started" as const });
}

it("matches equal results to their callbacks even when same-name calls finish out of order", () => {
  const history = new AiTurnToolHistory();
  const first = call({ id: 1, scope: "table" });
  const second = call({ id: 2, scope: "table" });
  history.start(first);
  history.start(second);
  const output = { matches: [], ok: true };
  history.recordCallback("lookup", { scope: "table", id: 2 }, output, false);
  history.recordCallback("lookup", { scope: "table", id: 1 }, output, false);
  expect(history.takeCompletion("lookup", { ok: true, matches: [] })?.started).toBe(second);
  expect(history.takeCompletion("lookup", output)?.started).toBe(first);
  expect(history.count).toBe(2);

  const third = call({ id: 3 });
  history.start(third);
  expect(history.takeCompletion("lookup", output)).toBeUndefined();
  history.recordCallback("lookup", third.input, output, false);
  expect(history.takeCompletion("lookup", output)?.started).toBe(third);
  expect(history.count).toBe(3);
});

it("counts a missing start once and keeps other starts available for older providers", () => {
  const history = new AiTurnToolHistory();
  const pending = call({ id: 1 });
  history.start(pending);
  const input = { id: 2 };
  const output = { found: true };
  history.recordCallback("lookup", input, output, false);
  expect(history.takeCompletion("lookup", output)).toEqual({ started: undefined, input });
  expect(history.takeCompletion("lookup", output)).toBeUndefined();
  expect(history.takeCompletion("lookup", { found: false })?.started).toBe(pending);
  expect(history.count).toBe(2);
});
