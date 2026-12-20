import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DiceCastPlan } from "./dice-3d.js";
import { castPhysicsDiceWhenReady, diceBoxStatus, physicsDiceBoxConfig, physicsDiceLingerMs, primePhysicsDiceStage } from "./dice-box-stage.js";

const diceBoxMock = vi.hoisted(() => {
  let initializeResolve: (() => void) | null = null;
  const instances: Array<{
    selector: string;
    config: unknown;
    initialize: ReturnType<typeof vi.fn>;
    roll: ReturnType<typeof vi.fn>;
    clearDice: ReturnType<typeof vi.fn>;
    disableShadows: ReturnType<typeof vi.fn>;
  }> = [];

  class MockDiceBox {
    selector: string;
    config: unknown;
    initialize = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          initializeResolve = resolve;
        })
    );
    roll = vi.fn(async () => undefined);
    clearDice = vi.fn();
    disableShadows = vi.fn();

    constructor(selector: string, config: unknown) {
      this.selector = selector;
      this.config = config;
      instances.push(this);
    }
  }

  return {
    MockDiceBox,
    instances,
    reset() {
      initializeResolve = null;
      instances.length = 0;
    },
    resolveInitialize() {
      initializeResolve?.();
    }
  };
});

vi.mock("@3d-dice/dice-box-threejs", () => ({ default: diceBoxMock.MockDiceBox }));

describe("physics dice stage config", () => {
  beforeEach(() => {
    diceBoxMock.reset();
    vi.stubGlobal("window", {
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      setTimeout: globalThis.setTimeout.bind(globalThis)
    });
  });

  it("uses a lightweight WebGL profile for optional physics rolls", () => {
    expect(physicsDiceBoxConfig.sounds).toBe(false);
    expect(physicsDiceBoxConfig.shadows).toBe(false);
    expect(physicsDiceBoxConfig.framerate).toBe(1 / 45);
    expect(physicsDiceBoxConfig.strength).toBeLessThan(1.6);
    expect(physicsDiceLingerMs).toBeLessThanOrEqual(2200);
  });

  it("uses the layered cast without constructing the physics renderer when contexts are unavailable", async () => {
    vi.resetModules();
    const disabled = await import("./dice-box-stage.js");
    const probe = vi.fn(() => ({ getContext: () => null }));
    vi.stubGlobal("document", { getElementById: () => ({}), createElement: probe });
    await expect(disabled.primePhysicsDiceStage()).resolves.toBe(false);
    await expect(disabled.castPhysicsDiceWhenReady(testCastPlan())).resolves.toBe(false);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(disabled.diceBoxStatus()).toBe("unavailable");
    expect(diceBoxMock.instances).toHaveLength(0);
  });

  it("preloads the dice box and lets a first roll wait for initialization", async () => {
    const release = vi.fn();
    vi.stubGlobal("document", {
      getElementById: () => ({}),
      createElement: () => ({ getContext: (api: string) => api === "webgl" ? { getExtension: () => ({ loseContext: release }) } : null })
    });
    const preload = primePhysicsDiceStage();
    expect(release).toHaveBeenCalledTimes(1);
    expect(diceBoxStatus()).toBe("loading");
    await vi.waitFor(() => expect(diceBoxMock.instances).toHaveLength(1));

    const roll = castPhysicsDiceWhenReady(testCastPlan(), 10, 500);
    await Promise.resolve();
    expect(diceBoxMock.instances[0]?.roll).not.toHaveBeenCalled();

    diceBoxMock.resolveInitialize();

    await expect(preload).resolves.toBe(true);
    await expect(roll).resolves.toBe(true);
    expect(diceBoxMock.instances[0]?.roll).toHaveBeenCalledWith("1d6@4");
    expect(diceBoxStatus()).toBe("ready");
  });

  it("clears revoked faces immediately without clearing an unrelated newer cast", async () => {
    vi.resetModules();
    const stage = await import("./dice-box-stage.js");
    vi.stubGlobal("document", {
      getElementById: () => ({}),
      createElement: () => ({ getContext: () => ({ getExtension: () => null }) })
    });
    const first = stage.castPhysicsDiceWhenReady(testCastPlan());
    await vi.waitFor(() => expect(diceBoxMock.instances).toHaveLength(1));
    diceBoxMock.resolveInitialize();
    await expect(first).resolves.toBe(true);
    const box = diceBoxMock.instances[0]!;
    await stage.castPhysicsDiceWhenReady({ ...testCastPlan(), rollId: "newer" });
    stage.clearRevokedPhysicsDice(id => id === "newer");
    expect(box.clearDice).not.toHaveBeenCalled();
    stage.clearRevokedPhysicsDice(() => false);
    stage.clearRevokedPhysicsDice(() => false);
    expect(box.clearDice).toHaveBeenCalledTimes(1);
  });
});

function testCastPlan(): DiceCastPlan {
  return {
    rollId: "roll_test",
    label: "Test roll",
    formula: "1d6",
    total: 4,
    highlight: null,
    settleMs: 900,
    ttlMs: 2400,
    dice: [
      {
        id: "roll_test-0",
        sides: 6,
        value: 4,
        kept: true,
        delayMs: 0,
        spinXTurns: 1,
        spinYTurns: 1,
        fromXVmin: -30,
        fromYVmin: -8,
        restTiltDeg: 0
      }
    ]
  };
}
