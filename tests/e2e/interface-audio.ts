import type { Page } from "@playwright/test";

type SoundCounts = { ready: boolean; notes: number; samples: number; locked?: number };

/** Count successful starts of synthesized notes and non-silent segments of the effects bank. */
export async function observeInterfaceAudio(page: Page, { trackGesture = false } = {}) {
  await page.addInitScript((trackGesture) => {
    const events: SoundCounts = { notes: 0, samples: 0, ready: false };
    Object.assign(window, { otteSounds: events });
    // Model a touch browser where pointerup alone leaves resume() pending.
    // A drag ends with touchend and can finish without producing a click.
    const unlocked = new WeakSet<BaseAudioContext>();
    if (trackGesture) {
      events.locked = 0;
      let gesture: Event | undefined;
      const remember = (event: Event) => { if (event.isTrusted) gesture = event; };
      for (const name of ["pointerup", "touchend", "click"]) window.addEventListener(name, remember, true);
      const accepted = () => gesture?.eventPhase && (gesture.type === "touchend" || gesture.type === "click");
      window.AudioContext = class extends AudioContext {
        constructor(options?: AudioContextOptions) {
          super(options);
          if (accepted()) unlocked.add(this);
        }
        override get state(): AudioContextState {
          return unlocked.has(this) ? super.state : "suspended";
        }
        override resume() {
          if (accepted()) unlocked.add(this);
          if (!unlocked.has(this)) return new Promise<void>(() => {});
          return super.resume();
        }
      };
    }
    function count(kind: "notes" | "samples", source: AudioScheduledSourceNode) {
      events[kind]++;
      if (events.locked !== undefined && !unlocked.has(source.context)) events.locked++;
    }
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
      if (frames.some(sample => Math.abs(sample) > .001)) count("samples", this);
    };
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when) {
      start.call(this, when);
      count("notes", this);
    };
  }, trackGesture);
  return () => page.evaluate(() => Reflect.get(window, "otteSounds") as SoundCounts);
}
