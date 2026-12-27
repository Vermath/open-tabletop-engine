import effectsUrl from "./table-effects.mp3?url";

/** Start and duration in seconds. The gaps keep decoder padding away from neighbouring cues. */
export const effects = {
  step: [0.09, 0.27], place: [0.45, 0.27], coins: [0.81, 0.69], handout: [1.59, 0.33],
  lock: [2.01, 0.39], open: [2.49, 0.68], close: [3.26, 0.59], fall: [3.94, 0.66],
  dice: [4.69, 0.48], critical: [5.26, 1.13], cast: [6.48, 0.43], swing: [7, 0.2],
  shot: [7.29, 0.32], steel: [7.7, 0.63], fire: [8.42, 1.27], frost: [9.78, 0.94],
  lightning: [10.81, 0.47], thunder: [11.37, 1.55], heal: [13.01, 1.08],
  void: [14.18, 1.48], arcane: [15.75, 0.86],
} as const;
export type Effect = keyof typeof effects;

export interface SynthLayer { wave: OscillatorType | "noise"; from: number; to: number; at: number; lasts: number; level: number }
export interface RecordedLayer {
  effect: Effect;
  at: number;
  lasts: number;
  level: number;
  rate: number;
  fallback: readonly SynthLayer[];
}
export type SoundLayer = SynthLayer | RecordedLayer;

export function recording(effect: Effect, fallback: readonly SynthLayer[], at = 0, level = 1, rate = 1): RecordedLayer {
  return { effect, fallback, at, level, rate, lasts: effects[effect][1] / rate };
}

/** Decode once, independently of the live output device. A cue never waits for a download. */
export async function loadEffects(signal: AbortSignal): Promise<AudioBuffer | undefined> {
  if (!window.OfflineAudioContext) return;
  const response = await fetch(effectsUrl, { signal, mode: "same-origin" });
  if (!response.ok) return;
  const bytes = await response.arrayBuffer();
  if (signal.aborted) return;
  const audio = await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(bytes);
  if (!signal.aborted && audio.duration >= effects.arcane[0] + effects.arcane[1]) return audio;
}

/** Play one segment of the decoded buffer. Changing pitch also changes the time it rings out. */
export function playRecording(audio: AudioContext, buffer: AudioBuffer, row: RecordedLayer, start: number, volume: number, output: AudioNode = audio.destination) {
  const [offset, duration] = effects[row.effect];
  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = row.rate;
  const gain = audio.createGain();
  gain.gain.value = volume * .65 * row.level;
  source.connect(gain).connect(output);
  source.onended = () => { source.disconnect(); gain.disconnect(); };
  source.start(start + row.at, offset, duration);
}
