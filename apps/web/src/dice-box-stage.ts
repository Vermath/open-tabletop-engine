import { diceBoxNotation, type DiceCastPlan } from "./dice-3d.js";
import { tableRoot } from "./table-path.js";

export const diceBoxContainerId = "dice-box-stage";
export const physicsDiceLingerMs = 2000;
export const physicsDiceLabelDelayMs = 1700;
export const physicsDiceReadyWaitMs = 3200;
export const physicsDiceBoxConfig = {
  assetPath: tableRoot + "assets/dice-box/",
  framerate: 1 / 45,
  sounds: false,
  shadows: false,
  light_intensity: 0.75,
  gravity_multiplier: 520,
  strength: 1.15,
  iterationLimit: 700,
  theme_customColorset: {
    name: "arcane-midnight",
    background: "#151226",
    foreground: "#e7d4a8",
    outline: "#08070d",
    texture: "none",
    material: "plastic"
  }
} as const;

export type DiceBoxState = "idle" | "loading" | "ready" | "unavailable";

interface DiceBoxLike {
  initialize(): Promise<unknown>;
  roll(notation: string): Promise<unknown>;
  clearDice(): void;
  disableShadows?(): void;
  setDimensions?(size: { x: number; y: number }): void;
}

let boxPromise: Promise<DiceBoxLike | null> | null = null;
let readyBox: DiceBoxLike | null = null;
let state: DiceBoxState = "idle";
let clearTimer = 0;
let currentRoll: { id: string } | undefined;

export function diceBoxStatus(): DiceBoxState {
  return state;
}

// The WebGL constructors can exist even when the browser has no graphics
// driver. Check once before fetching the physics module, and free the probe.
function canRenderDice() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
  if (!context) return false;
  context.getExtension("WEBGL_lose_context")?.loseContext();
  return true;
}

/**
 * Lazily loads the WebGL dice box so the physics bundle never weighs down first paint.
 * A missing container (the app may still be on its loading screen) is NOT cached as a
 * failure - the next call simply tries again once the shell has rendered.
 */
export function prepareDiceBox(): Promise<DiceBoxLike | null> {
  if (boxPromise) return boxPromise;
  if (typeof document === "undefined" || !document.getElementById(diceBoxContainerId)) return Promise.resolve(null);
  state = "loading";
  boxPromise = (async () => {
    try {
      if (!canRenderDice()) {
        state = "unavailable";
        return null;
      }
      const mod = await import("@3d-dice/dice-box-threejs");
      // A table can close while the module is in flight. Try again when it returns.
      if (!document.getElementById(diceBoxContainerId)) {
        boxPromise = null;
        state = "idle";
        return null;
      }
      const box = new mod.default(`#${diceBoxContainerId}`, physicsDiceBoxConfig);
      await box.initialize();
      box.disableShadows?.();
      readyBox = box;
      state = "ready";
      return box;
    } catch (error) {
      state = "unavailable";
      console.warn("3D physics dice unavailable; using the layered dice cast instead.", error);
      return null;
    }
  })();
  return boxPromise;
}

// The physics library only observes window resizes. While signed out, the
// detached canvas can shrink to zero. A new board can also have a different
// aspect ratio without a window resize. Fit once on return and before a roll.
export function fitPhysicsDice() {
  if (!readyBox) return false;
  if (!readyBox.setDimensions) return true;
  const host = document.getElementById(diceBoxContainerId);
  const canvas = host?.querySelector("canvas");
  if (!host || !canvas) return false;
  const { clientWidth: x, clientHeight: y } = host;
  if (!x || !y) return false;
  try {
    if (canvas.width !== x || canvas.height !== y) readyBox.setDimensions({ x, y });
    return true;
  } catch {
    return false;
  }
}

export async function primePhysicsDiceStage(): Promise<boolean> {
  await prepareDiceBox();
  return fitPhysicsDice();
}

export function clearPhysicsDice(): void {
  currentRoll = undefined;
  if (clearTimer && typeof window !== "undefined") {
    window.clearTimeout(clearTimer);
    clearTimer = 0;
  }
  try {
    readyBox?.clearDice();
  } catch (error) {
    console.warn("3D dice cleanup failed.", error);
  }
}

/** The WebGL canvas can outlive the React result label and its chat link. */
export function clearRevokedPhysicsDice(visible: (id: string) => boolean): void {
  if (currentRoll && !visible(currentRoll.id)) clearPhysicsDice();
}

function runPhysicsDiceRoll(box: DiceBoxLike, rollId: string, notation: string, lingerMs: number): boolean {
  if (clearTimer) window.clearTimeout(clearTimer);
  const roll = { id: rollId };
  currentRoll = roll;
  box
    .roll(notation)
    .then(() => {
      if (roll !== currentRoll) return;
      clearTimer = window.setTimeout(clearPhysicsDice, lingerMs);
    })
    .catch((error) => {
      console.warn("3D dice roll failed.", error);
      if (roll !== currentRoll) return;
      clearTimer = window.setTimeout(clearPhysicsDice, 1200);
    });
  return true;
}

async function waitForReadyDiceBox(maxWaitMs: number): Promise<DiceBoxLike | null> {
  if (readyBox) return readyBox;
  const pendingBox = prepareDiceBox();
  if (maxWaitMs <= 0) return pendingBox;
  let timeoutId = 0;
  try {
    return await Promise.race([
      pendingBox,
      new Promise<null>((resolve) => {
        timeoutId = window.setTimeout(() => resolve(null), maxWaitMs);
      })
    ]);
  } finally {
    if (timeoutId) window.clearTimeout(timeoutId);
  }
}

/** Waits briefly for a warming dice box so cold-start rolls do not immediately downgrade. */
export async function castPhysicsDiceWhenReady(plan: DiceCastPlan, lingerMs = physicsDiceLingerMs, maxWaitMs = physicsDiceReadyWaitMs, isCurrent = () => true): Promise<boolean> {
  const notation = diceBoxNotation(plan);
  if (!notation) return false;
  const box = await waitForReadyDiceBox(maxWaitMs);
  if (!box || !isCurrent() || !fitPhysicsDice()) return false;
  return runPhysicsDiceRoll(box, plan.rollId, notation, lingerMs);
}
