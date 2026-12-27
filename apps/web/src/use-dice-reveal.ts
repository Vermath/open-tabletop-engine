import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { DiceRoll } from "@open-tabletop/core";
import { diceCastPlan, newDiceCastRolls, type DiceCastPlan } from "./dice-3d.js";
import { castPhysicsDiceWhenReady, clearPhysicsDice, clearRevokedPhysicsDice, physicsDiceLabelDelayMs, physicsDiceLingerMs, primePhysicsDiceStage } from "./dice-box-stage.js";
import { rollHighlight } from "./dice-insights.js";
import { dice3dPreferenceEnvironment } from "./startup-state.js";

const rolling = "Rolling dice...";
type Options = {
  identity: string;
  rolls: DiceRoll[];
  ready: boolean;
  enabled: boolean;
  reducedMotion: boolean;
  /** The guided solo challenge already has one persistent result in its story. */
  latestOnly?: boolean;
  canReadGmRolls: boolean;
  isCurrent(): boolean;
  playCue(highlight: DiceCastPlan["highlight"]): void;
  setStatus: Dispatch<SetStateAction<string>>;
  setQuietStatus(value: string): void;
};

/**
 * The roll response and the filtered snapshot can arrive in either order.
 * Only the snapshot starts a cast. Never wait for a cast that has settled,
 * was filtered out, or fell outside the two-roll animation window.
 */
export function useDiceReveal(options: Options) {
  const { identity, rolls, ready, enabled, reducedMotion, latestOnly, canReadGmRolls, isCurrent, playCue, setStatus, setQuietStatus } = options;
  const [activeDiceCasts, setCasts] = useState<DiceCastPlan[]>([]);
  const [concealedRollIds, setHidden] = useState<Set<string>>(() => new Set());
  const seen = useRef<Set<string> | null>(null);
  const pending = useRef(new Set<string>());
  const timers = useRef(new Set<number>());
  const epoch = useRef(0);
  const status = useRef<{ id: string; result: string; fallback: number } | undefined>(undefined);
  const staticRoll = () => reducedMotion || dice3dPreferenceEnvironment().saveData || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => {
    if (!enabled || !ready || staticRoll()) return;
    const timer = window.setTimeout(() => void primePhysicsDiceStage(), 100);
    return () => window.clearTimeout(timer);
  }, [enabled, ready, reducedMotion]);

  useLayoutEffect(() => {
    seen.current = null;
  }, [identity]);

  useLayoutEffect(() => {
    setCasts([]);
    setHidden(new Set());
    return () => {
      epoch.current++;
      clearPhysicsDice();
      for (const timer of timers.current) window.clearTimeout(timer);
      timers.current.clear();
      pending.current.clear();
      if (status.current) setStatus((current) => current === rolling ? "Synced" : current);
      status.current = undefined;
    };
  }, [identity, enabled]);

  function schedule(action: () => void, ms: number) {
    const timer = window.setTimeout(() => {
      timers.current.delete(timer);
      action();
    }, ms);
    timers.current.add(timer);
    return timer;
  }

  function releaseStatus(id: string, revoked = false) {
    const current = status.current;
    if (!current || current.id !== id) return;
    window.clearTimeout(current.fallback);
    timers.current.delete(current.fallback);
    status.current = undefined;
    const result = revoked ? "Synced" : current.result;
    setStatus((value) => value === rolling || value === "Synced" ? result : value);
  }

  function setRollStatusAfterDiceReveal(roll: DiceRoll, result: string) {
    const id = roll.id;
    const alreadySettled = seen.current?.has(id) && !pending.current.has(id);
    if (!enabled || staticRoll() || alreadySettled || (roll.visibility === "gm_only" && !canReadGmRolls) || !diceCastPlan(roll, () => .5).dice.length) {
      status.current = undefined;
      setStatus(result);
      return;
    }
    // A dropped websocket event or failed refresh must not strand the roller.
    // A running animation owns its own precise reveal deadline.
    const fallback = schedule(() => { if (!pending.current.has(id)) releaseStatus(id); }, 2400);
    status.current = { id, result, fallback };
    setQuietStatus(rolling);
  }

  useLayoutEffect(() => {
    // A removed whisper can revoke a roll while the renderer is warming
    // up, tumbling the dice, or still showing the settled faces.
    const visible = (id: string) => ready && (latestOnly ? rolls.at(-1)?.id === id : rolls.some(roll => roll.id === id));
    clearRevokedPhysicsDice(visible);
    let revoked = false;
    for (const id of pending.current) {
      if (visible(id)) continue;
      pending.current.delete(id);
      releaseStatus(id, true);
      revoked = true;
    }
    if (revoked) setHidden(new Set(pending.current));
    if (activeDiceCasts.some(cast => !visible(cast.rollId))) setCasts(items => items.filter(cast => visible(cast.rollId)));
    if (!ready) return;
    const fresh = seen.current ? newDiceCastRolls(rolls, seen.current, Date.now()) : [];
    const known = seen.current ?? new Set<string>();
    for (const roll of rolls) known.add(roll.id);
    seen.current = known;
    const recent = latestOnly ? fresh.filter(roll => visible(roll.id)) : fresh.slice(-2);
    const casts = enabled ? recent.map((roll) => diceCastPlan(roll)).filter((cast) => cast.dice.length) : [];
    const still = staticRoll();
    const generation = epoch.current;
    const current = (cast: DiceCastPlan) => generation === epoch.current && isCurrent() &&
      (!cast.settleMs || pending.current.has(cast.rollId));
    function show(plan: DiceCastPlan) {
      if (!current(plan)) return;
      setCasts((items) => latestOnly ? [plan] : [...items.slice(-1), plan]);
      schedule(() => setCasts((items) => items.filter((item) => item.rollId !== plan.rollId)), plan.ttlMs);
      if (!plan.settleMs) return;
      schedule(() => {
        if (!pending.current.delete(plan.rollId)) return;
        setHidden(new Set(pending.current));
        playCue(plan.highlight);
        releaseStatus(plan.rollId);
      }, plan.settleMs);
    }
    // Firefox can settle the renderer promise while React is still rendering
    // the new roll. Publish on the next task and check visibility again then.
    function queueReveal(plan: DiceCastPlan) {
      if (current(plan)) schedule(() => show(plan), 0);
    }
    if (recent.length && !casts.length) playCue(rollHighlight(recent.at(-1)!.terms));
    for (const cast of casts) {
      if (still) {
        playCue(cast.highlight);
        // The guide displays the total, hero and consequence immediately.
        if (!latestOnly) show({ ...cast, dice: [], settleMs: 0 });
        continue;
      }
      pending.current.add(cast.rollId);
      setHidden(new Set(pending.current));
      const linger = physicsDiceLingerMs + (cast.highlight ? 400 : 0);
      // Fall back promptly when the optional renderer is still warming up.
      void castPhysicsDiceWhenReady(cast, linger, 700, () => current(cast)).then((physics) => {
        queueReveal(physics ? { ...cast, dice: [], settleMs: physicsDiceLabelDelayMs, ttlMs: physicsDiceLabelDelayMs + linger } : cast);
      }, () => queueReveal(cast));
    }
    const last = status.current;
    if (last && known.has(last.id) && !pending.current.has(last.id)) releaseStatus(last.id);
  }, [enabled, ready, rolls, identity, latestOnly]);

  return { activeDiceCasts, concealedRollIds, setRollStatusAfterDiceReveal };
}
