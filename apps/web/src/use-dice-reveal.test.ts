import type { DiceRoll } from "@open-tabletop/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as stage from "./dice-box-stage.js";
import { useDiceReveal } from "./use-dice-reveal.js";

// Re-render one seat with new server projections, running layout effects
// before the asynchronous renderer gets a chance to show any dice.
const hooks = vi.hoisted(() => ({ index: 0, slots: [] as unknown[] }));
vi.mock("react", async () => {
  function useRef<T>(value: T) {
    return (hooks.slots[hooks.index++] ??= { current: value }) as { current: T };
  }
  function useState<T>(initial: T | (() => T)) {
    const ref = useRef(typeof initial === "function" ? (initial as () => T)() : initial);
    return [ref.current, (next: T | ((value: T) => T)) => {
      ref.current = typeof next === "function" ? (next as (value: T) => T)(ref.current) : next;
    }];
  }
  function useLayoutEffect(effect: () => void, deps: unknown[]) {
    const last = useRef<unknown[]>([]);
    if (deps.some((value, index) => !Object.is(last.current[index], value))) effect();
    last.current = deps;
  }
  return { ...await vi.importActual<typeof import("react")>("react"), useState, useRef, useLayoutEffect, useEffect: () => {} };
});

const playCue = vi.fn(), cast = vi.fn();
function render(rolls: DiceRoll[], latestOnly = false, reducedMotion = false) {
  hooks.index = 0;
  return useDiceReveal({
    identity: "seat", rolls, latestOnly, ready: true, enabled: true, reducedMotion, canReadGmRolls: false,
    isCurrent: () => true, playCue, setStatus: vi.fn(), setQuietStatus: vi.fn()
  });
}

function whisper(id: string): DiceRoll {
  const at = new Date().toISOString();
  return { id, campaignId: "table", userId: "sender", createdAt: at, updatedAt: at, visibility: "whisper",
    formula: "1d20", terms: [{ type: "die", sides: 20, results: [7] }], total: 7 };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { matchMedia: () => ({ matches: false }), setTimeout, clearTimeout });
  hooks.slots.length = 0;
  vi.spyOn(stage, "castPhysicsDiceWhenReady").mockImplementation(async (plan, _linger, _wait, current) => {
    await Promise.resolve();
    if (!current?.()) return false;
    cast(plan.rollId);
    return true;
  });
  render([]);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each(["warming", "visible"] as const)("replaces the previous %s solo result on the next challenge", async phase => {
  const first = whisper("gate");
  const history = [first, whisper("sentry")];
  render([first], true);
  if (phase === "visible") {
    await vi.advanceTimersByTimeAsync(0);
    expect(render([first], true).activeDiceCasts.map(item => item.rollId)).toEqual(["gate"]);
  }
  render(history, true);
  expect(render(history, true).activeDiceCasts).toEqual([]);
  await vi.advanceTimersByTimeAsync(0);
  const view = render(history, true);
  expect(view.activeDiceCasts.map(item => item.rollId)).toEqual(["sentry"]);
  expect([...view.concealedRollIds]).toEqual(["sentry"]);
  await vi.runAllTimersAsync();
  expect(playCue).toHaveBeenCalledTimes(1);
});

it("keeps a single reduced-motion result in the guide and ordinary static rolls on the board", () => {
  const history = [whisper("gate")];
  render(history, true, true);
  expect(render(history, true, true).activeDiceCasts).toEqual([]);
  const chat = [...history, whisper("chat")];
  render(chat, false, true);
  expect(render(chat, false, true).activeDiceCasts).toMatchObject([{ rollId: "chat", settleMs: 0 }]);
  expect(playCue).toHaveBeenCalledTimes(2);
});

it("preserves overlapping dice for a shared table", async () => {
  const history = [whisper("one"), whisper("two")];
  render(history);
  await vi.advanceTimersByTimeAsync(0);
  expect(render(history).activeDiceCasts.map(item => item.rollId)).toEqual(["one", "two"]);
  await vi.runAllTimersAsync();
  expect(playCue).toHaveBeenCalledTimes(2);
});

it("cancels a revoked whisper during renderer warmup and preserves the other roll", async () => {
  const live = whisper("live");
  render([whisper("removed"), live]);
  render([live]);
  await vi.advanceTimersByTimeAsync(0);
  expect(cast.mock.calls).toEqual([["live"]]);
  const view = render([live]);
  expect(view.activeDiceCasts.map(item => item.rollId)).toEqual(["live"]);
  expect([...view.concealedRollIds]).toEqual(["live"]);
  await vi.runAllTimersAsync();
  expect(playCue).toHaveBeenCalledTimes(1);
});

it.each(["ready", "fallback"] as const)("waits for a new browser task before updating the %s dice overlay", async mode => {
  const roll = whisper("settled");
  const renderer = vi.mocked(stage.castPhysicsDiceWhenReady);
  if (mode === "ready") renderer.mockResolvedValueOnce(true);
  else renderer.mockRejectedValueOnce(new Error("Optional renderer unavailable"));
  const fresh = [roll];
  render(fresh);
  // Resolve the renderer promise without advancing the browser task queue.
  await Promise.resolve();
  expect(render(fresh).activeDiceCasts).toEqual([]);
  expect([...render(fresh).concealedRollIds]).toEqual([roll.id]);
  await vi.advanceTimersByTimeAsync(0);
  expect(render(fresh).activeDiceCasts.map(cast => cast.rollId)).toEqual([roll.id]);
  await vi.runAllTimersAsync();
  expect(playCue).toHaveBeenCalledTimes(1);
  expect(render(fresh).concealedRollIds.size).toBe(0);
});

it("does not show a roll revoked between renderer completion and the scheduled reveal", async () => {
  vi.mocked(stage.castPhysicsDiceWhenReady).mockResolvedValueOnce(true);
  render([whisper("revoked")]);
  await Promise.resolve();
  render([]);
  await vi.advanceTimersByTimeAsync(0);
  expect(render([]).activeDiceCasts).toEqual([]);
  await vi.runAllTimersAsync();
  expect(playCue).not.toHaveBeenCalled();
});

it("cancels the pending reveal and cue when the rolling dice lose their chat link", async () => {
  render([whisper("removed")]);
  await vi.advanceTimersByTimeAsync(0);
  expect(cast).toHaveBeenCalledTimes(1);
  render([]);
  const view = render([]);
  expect(view.activeDiceCasts).toEqual([]);
  expect(view.concealedRollIds.size).toBe(0);
  await vi.runAllTimersAsync();
  expect(playCue).not.toHaveBeenCalled();
});
