import type { Page } from "@playwright/test";

/** Count successful starts of synthesized notes and non-silent segments of the effects bank. */
export async function observeInterfaceAudio(page: Page) {
  await page.addInitScript(() => {
    const events = { notes: 0, samples: 0, ready: false };
    Object.assign(window, { otteSounds: events });
    const bank = new WeakSet<AudioBuffer>();
    const decode = OfflineAudioContext.prototype.decodeAudioData;
    OfflineAudioContext.prototype.decodeAudioData = async function (...args) {
      const result = await decode.apply(this, args);
      if (result.duration > 16 && result.duration < 17) {
        bank.add(result);
        events.ready = true;
      }
      return result;
    };
    const play = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      play.apply(this, args);
      const audio = this.buffer;
      const [, offset, duration] = args;
      if (!audio || !bank.has(audio) || offset === undefined || !duration) return;
      const frames = audio.getChannelData(0).subarray(offset * audio.sampleRate, (offset + duration) * audio.sampleRate);
      if (frames.some(sample => Math.abs(sample) > .001)) events.samples++;
    };
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when) {
      start.call(this, when);
      events.notes++;
    };
  });
  return () => page.evaluate(() => Reflect.get(window, "otteSounds") as { ready: boolean; notes: number; samples: number });
}
