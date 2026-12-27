import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import type { Scene, Token, TokenMoveBatchResult } from "../../packages/core/src/types.js";
import { openTable, placeSceneToken, test } from "./active-scene-fixture.js";
import { observeInterfaceAudio } from "./interface-audio.js";
import { dragByTouch } from "./map-drawing.js";
import { tableApi, tableSeat } from "./table-seats.js";

/** Remember each mark even if the animation ends between checks. */
async function record(page: Page) {
  await page.addInitScript(() => {
    const seen = { marks: [] as string[] };
    Object.assign(window, { otteCues: seen });
    new MutationObserver((rows) => {
      for (const { target } of rows) if (target instanceof HTMLElement && target.dataset.cast) seen.marks.push(target.dataset.cast);
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-cast"] });
  });
  return () => page.evaluate(() => (window as unknown as { otteCues: { marks: string[] } }).otteCues);
}

test("steps, doors and conditions show on the map and make a sound", async ({ page, activeTestScene }, info) => {
  test.slow();
  const url = tableApi + "/scenes/" + activeTestScene.id;
  const headers = () => ({ "x-user-id": "usr_demo_gm", "idempotency-key": randomUUID() });
  const door = { id: "gate", kind: "door", x1: 500, y1: 200, x2: 500, y2: 300, blocksVision: true, blocksMovement: true, open: false };
  async function change(path: string, data: object) {
    const read = async <T,>(from: string) => (await page.request.get(from, { headers: headers() })).json() as Promise<T>;
    const { updatedAt } = path === url ? await read<Scene>(url) : (await read<Token[]>(url + "/tokens")).find(({ id }) => path.endsWith(id))!;
    const response = await page.request.patch(path, { headers: headers(), data: { ...data, expectedUpdatedAt: updatedAt } });
    expect(response.ok(), await response.text()).toBe(true);
  }
  await change(url, { walls: [door] });
  const scout = await placeSceneToken(page.request, activeTestScene.id, { name: "Scout", x: 200, y: 250, disposition: "friendly" });
  const cues = await record(page);
  const audio = await observeInterfaceAudio(page);
  const map = await openTable(page, activeTestScene.name);
  const piece = map.locator(`button[data-token-id="${scout.id}"]`);
  await expect(piece).toBeVisible();
  // Opening a table is not news.
  await page.waitForTimeout(800);
  expect((await cues()).marks).toEqual([]);
  const settled = () => expect(map.locator(".signal-layer")).not.toHaveAttribute("data-cast", /./);
  const shot = async (name: string) => {
    if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath(name + ".png") });
    await settled();
  };

  await piece.focus();
  await expect.poll(audio).toMatchObject({ ready: true });
  const quiet = await audio();
  await piece.press("ArrowRight");
  await expect.poll(async () => (await cues()).marks).toContain("steps");
  await expect.poll(audio).toMatchObject({ samples: quiet.samples + 2 });
  await shot("steps");

  await change(url, { walls: [{ ...door, open: true }] });
  await expect.poll(async () => (await cues()).marks).toContain("open");
  await expect.poll(audio).toMatchObject({ samples: quiet.samples + 3 });
  await shot("door");

  const beforeCondition = await audio();
  await change(tableApi + "/tokens/" + scout.id, { conditions: [{ id: "poisoned", label: "Poisoned" }] });
  await expect.poll(async () => (await cues()).marks).toContain("afflict");
  await expect.poll(audio).toMatchObject({ notes: beforeCondition.notes + 2 });
  await shot("condition");

  await page.reload();
  await expect(piece).toBeVisible();
  await page.waitForTimeout(800);
  expect((await cues()).marks).toEqual([]);
});

/** Run WebKit with Chrome's iPhone identifier. Observe the engine's actual
 * output graph without replacing media playback or the Web Audio clock. */
async function iPhoneOutput(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/135.0.7049.53 Mobile/15E148 Safari/604.1",
      configurable: true,
    });
    const meter = {
      prime: 0, media: 0, peak: 0, stream: typeof AudioContext.prototype.createMediaStreamDestination === "function",
      attempts: 0, playing: 0, rejected: "", mediaPeak: 0,
    };
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      const result = play.call(this);
      if (this.srcObject) {
        meter.attempts++;
        void result.then(() => { meter.playing++; }, error => { meter.rejected = String(error?.name); });
      }
      return result;
    };
    Reflect.set(window, "iphoneEffects", meter);
    let trusted: Event | undefined;
    for (const name of ["pointerup", "touchend", "click"]) {
      window.addEventListener(name, event => { if (event.isTrusted) trusted = event; }, true);
    }
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (trusted?.eventPhase && this.buffer?.length === 1) meter.prime++;
      start.apply(this, args);
    };
    AudioNode.prototype.connect = new Proxy(AudioNode.prototype.connect, {
      apply(connect, source: AudioNode, args: unknown[]) {
        const result = Reflect.apply(connect, source, args);
        if (!(source instanceof GainNode) || !(source.context instanceof AudioContext)) return result;
        const target = args[0];
        const streamed = target !== source.context.destination;
        if (streamed) {
          if (!(target instanceof AudioNode) || !("stream" in target)) return result;
          meter.media++;
        }
        const analyser = source.context.createAnalyser();
        analyser.fftSize = 16384;
        Reflect.apply(connect, source, [analyser]);
        const samples = new Float32Array(analyser.fftSize);
        const timer = window.setInterval(() => {
          if (source.context.state === "closed") return window.clearInterval(timer);
          analyser.getFloatTimeDomainData(samples);
          for (const frame of samples) {
            meter.peak = Math.max(meter.peak, Math.abs(frame));
            if (streamed) meter.mediaPeak = Math.max(meter.mediaPeak, Math.abs(frame));
          }
        }, 30);
        return result;
      },
    });
  });
  return () => page.evaluate(() => Reflect.get(window, "iphoneEffects") as {
    prime: number; media: number; peak: number; stream: boolean; attempts: number; playing: number; mediaPeak: number;
  });
}

test.describe("touch movement sounds", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("the first touch move has footsteps and remote moves respect device mute", async ({ browserName, page, request, activeTestScene }) => {
    test.slow();
    const scout = await placeSceneToken(request, activeTestScene.id, {
      name: "Scout", x: 250, y: 250, ownerUserIds: ["usr_demo_player"],
    });
    await page.addInitScript((legacy) => {
      // Some mobile WebViews lack the User Activation API. Save Data also
      // leaves the first move entirely dependent on synthesized audio.
      if (legacy) Object.defineProperty(navigator, "userActivation", { value: undefined, configurable: true });
      Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true });
    }, browserName !== "chromium");
    const output = browserName === "webkit" ? await iPhoneOutput(page) : undefined;
    const audio = await observeInterfaceAudio(page, { trackGesture: true });
    const cues = await record(page);
    // The canvas mounts before the three lazy cue modules subscribe. Wait
    // for their requests in both Vite and fingerprinted production builds.
    await Promise.all([
      ...["map-effects-canvas", "table-cues", "cue-sounds"].map(name =>
        page.waitForEvent("requestfinished", request => new URL(request.url()).pathname.split("/").pop()?.startsWith(name) === true)),
      tableSeat(page, "player", "/#/c/camp_demo/live"),
    ]);
    await expect(page.locator('.session-pulse[data-connection-state="connected"]')).toBeVisible();
    const signals = page.locator(".signal-layer");
    await expect(signals).toBeAttached();
    const piece = page.locator(`button[data-token-id="${scout.id}"]`);
    await expect(piece).toBeVisible();
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const path = "/scenes/" + activeTestScene.id + "/tokens/move";
    const moving = page.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith(path));
    if (browserName === "chromium") {
      // A drag emits no click. Its release must unlock audio before the server responds.
      const box = (await piece.boundingBox())!;
      await dragByTouch(page, box, box.width * 2);
    } else {
      // WebKit and Firefox expose native taps through Playwright.
      await button("Find token").tap();
      await button("Plan move for Scout").tap();
      await button("Adjust destination right").tap();
      await button("Confirm move").tap();
    }
    const moved = await moving;
    expect(moved.ok(), await moved.text()).toBe(true);
    await expect.poll(async () => (await cues()).marks).toContain("steps");
    const fallback = { ready: false, notes: 2, samples: 0, locked: 0 };
    await expect.poll(audio).toEqual(fallback);
    if (output) {
      expect((await output()).prime).toBeGreaterThan(0);
      await expect.poll(async () => (await output()).peak).toBeGreaterThan(.0001);
    }

    async function remoteMove(previous: TokenMoveBatchResult) {
      await expect(signals).not.toHaveAttribute("data-cast", /./);
      const before = (await cues()).marks.length;
      const token = previous.tokens.find(token => token.id === scout.id)!;
      const result = await request.post(tableApi + path, {
        headers: { "x-user-id": "usr_demo_gm", "idempotency-key": randomUUID() },
        data: { expectedSceneUpdatedAt: previous.undo.expectedSceneUpdatedAt,
          changes: [{ tokenId: token.id, x: token.x + 50, y: token.y, expectedUpdatedAt: token.updatedAt }] },
      });
      await expect(result).toBeOK();
      await expect.poll(async () => (await cues()).marks.slice(before)).toContain("steps");
      return result.json() as Promise<TokenMoveBatchResult>;
    }
    await button("Table audio").tap();
    await button("Mute").tap();
    await expect(page.getByText("Unmute this device to hear effects.")).toBeVisible();
    await expect(button("Test footsteps")).toHaveCount(0);
    await page.getByText("Listening on this device").tap();
    await page.getByLabel("Play audio files").tap();
    const muted = await remoteMove(await moved.json());
    expect(await audio()).toEqual(fallback);
    await button("Unmute").tap();
    await expect.poll(audio).toEqual({ ...fallback, ready: true });
    await remoteMove(muted);
    await expect.poll(audio).toEqual({ ready: true, notes: 2, samples: 2, locked: 0 });

    // The local sound check must not create a roll, move, or table broadcast.
    const writes: string[] = [];
    page.on("request", request => {
      if (request.method() === "POST" && /\/(dice\/roll|tokens\/move|audio\/cue)$/.test(request.url())) writes.push(request.url());
    });
    await button("Test footsteps").tap();
    await expect.poll(audio).toEqual({ ready: true, notes: 2, samples: 4, locked: 0 });
    if (output) {
      await page.waitForTimeout(900);
      await page.evaluate(() => { Reflect.get(window, "iphoneEffects").peak = 0; });
    }
    await button("Test dice").tap();
    await expect.poll(audio).toEqual({ ready: true, notes: 2, samples: 5, locked: 0 });
    if (output) {
      await expect.poll(async () => (await output()).peak).toBeGreaterThan(.001);
      const stats = await output();
      console.log("iPhone output in WebKit", JSON.stringify(stats));
      if (stats.stream) {
        expect(stats.attempts).toBeGreaterThan(0);
        expect(stats.media).toBeGreaterThan(0);
        expect(stats.mediaPeak).toBeGreaterThan(.0001);
      }
    }
    expect(writes).toEqual([]);
  });
});

// The production service worker can satisfy a fetch before Playwright can block it.
const routedTest = test.extend({ serviceWorkers: "block" });
routedTest("a failed effects download still plays synthesized footsteps", async ({ page, activeTestScene }) => {
  let blocked = false;
  await page.route(/table-effects[^/]*\.mp3/, route => {
    if (route.request().resourceType() !== "fetch") return route.continue();
    blocked = true;
    return route.abort();
  });
  const scout = await placeSceneToken(page.request, activeTestScene.id, { name: "Scout", x: 200, y: 250, disposition: "friendly" });
  const cues = await record(page);
  const audio = await observeInterfaceAudio(page);
  const map = await openTable(page, activeTestScene.name);
  const piece = map.locator(`button[data-token-id="${scout.id}"]`);
  await expect.poll(() => blocked).toBe(true);
  await piece.focus();
  const fallback = await audio();
  await piece.press("ArrowLeft");
  await expect.poll(async () => (await cues()).marks).toContain("steps");
  await expect.poll(audio).toEqual({ ready: false, samples: 0, notes: fallback.notes + 2 });
});
