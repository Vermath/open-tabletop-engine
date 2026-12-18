import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import type { AudioTrack } from "../../packages/core/src/types.js";
import { tableApi, tableRoute } from "./table-seats.js";

export const endpoint = tableApi + "/campaigns/camp_demo/audio";
export const button = (page: Page | Locator, name: string) => page.getByRole("button", { name, exact: true });
const mutate = () => ({ "idempotency-key": randomUUID() });
export const matchesCue = tableRoute(endpoint + "/cue");
export const cueResponse = (page: Page) => page.waitForResponse((res) => matchesCue(res.url()) && res.request().method() === "POST");

export async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
}

// Observe successful native media starts, including generated Blob URLs. Playback stays real.
export async function observePlayback(page: Page) {
  await page.addInitScript(() => {
    const played: { audio: HTMLAudioElement; loop: boolean; local: boolean }[] = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      const result = play.call(this);
      if (this instanceof HTMLAudioElement) {
        const item = { audio: this, loop: this.loop, local: this.src.startsWith("blob:") };
        void result.then(() => played.push(item), () => undefined);
      }
      return result;
    };
    Object.defineProperty(window, "tablePlayback", { value: () => ({
      starts: played.length,
      local: played.filter((entry) => entry.local).length,
      effects: played.filter((entry) => !entry.loop).length,
      loops: played.filter(({ audio }) => !audio.paused && audio.loop && audio.duration > 0).map(({ audio }) => audio.volume)
    }) });
  });
}
export const playback = (page: Page) => page.evaluate(() => (window as unknown as {
  tablePlayback(): { starts: number; local: number; effects: number; loops: number[] };
}).tablePlayback());

export async function tracks(page: Page): Promise<AudioTrack[]> {
  const response = await page.request.get(endpoint);
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

export async function clean(page: Page, original: AudioTrack[]) {
  const previous = new Map(original.map((track) => [track.id, track]));
  for (const track of await tracks(page)) {
    const before = previous.get(track.id);
    const url = tableApi + "/audio/" + track.id;
    if (!before) {
      const deleted = await page.request.delete(url, { headers: mutate(), params: { expectedUpdatedAt: track.updatedAt } });
      expect(deleted.ok(), await deleted.text()).toBe(true);
    } else if (before.playing !== track.playing || before.volume !== track.volume) {
      const restored = await page.request.patch(url, { headers: mutate(), data: { expectedUpdatedAt: track.updatedAt, playing: before.playing, volume: before.volume } });
      expect(restored.ok(), await restored.text()).toBe(true);
    }
  }
}
