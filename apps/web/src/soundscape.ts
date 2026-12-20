import type { TableSound } from "@open-tabletop/api-contracts/audio-cue";

// A short original score and ambient loops, rendered off the UI thread.
// Pairwise different phrase lengths keep their combined texture shifting.
const rate = 22_050;
const period = 4096;
const sine = Float32Array.from({ length: period }, (_, i) => Math.sin(i * Math.PI * 2 / period));
const pitch = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

const score = [
  [50, 57, 62, 65, 69], [45, 52, 60, 64, 69], [46, 53, 62, 65, 70], [41, 48, 60, 65, 69],
  [43, 50, 58, 62, 67], [46, 53, 62, 65, 70], [48, 55, 60, 64, 67], [50, 57, 62, 65, 69]
] as const;
const lengths: Record<Exclude<TableSound, "map">, number> = {
  harp: 32, choir: 40, glass: 32, drums: 24, fire: 19, rain: 23, cave: 27, wind: 21,
  stream: 17, forge: 18, bell: 4, horn: 4, shimmer: 4, thunder: 6,
};

export function renderSound(sound: TableSound): ArrayBuffer {
  if (sound === "map") throw new Error("A map mix must be resolved for the current listener.");
  const duration = lengths[sound];
  const frames = duration * rate;
  const data = new Float32Array(frames);
  const oneShot = duration < 10;
  let seed = 49273;
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  function add(index: number, value: number) {
    if (index >= frames) {
      if (oneShot) return;
      index %= frames;
    }
    data[index] = data[index]! + value;
  }

  // Smooth attack and exponential decay. Wrap sustained tails into the loop's head.
  function tone(at: number, hz: number, gain: number, seconds: number, attack: number, fall = 0) {
    const start = Math.round(at * rate);
    const length = Math.round(seconds * rate);
    const rise = Math.max(1, Math.round(attack * rate));
    const decay = Math.exp(-6 / Math.max(length - rise, 1));
    let phase = 0;
    let level = gain;
    let bend = fall;
    for (let i = 0; i < length; i++) {
      const fade = i < rise ? i / rise : Math.min(1, (length - i) / 140);
      add(start + i, sine[phase & (period - 1)]! * level * fade);
      phase += (hz + bend) * period / rate;
      bend *= 0.998;
      if (i >= rise) level *= decay;
    }
  }

  // A low pass with a slower high pass carves rumble, air, rain or a short crackle from noise.
  function noise(at: number, seconds: number, gain: number, low: number, high: number, bed = false) {
    const start = Math.round(at * rate);
    const length = Math.round(seconds * rate);
    const decay = bed ? 1 : Math.exp(-6 / length);
    const rise = bed ? 0.09 * rate : Math.min(100, length * 0.02);
    let fast = 0;
    let slow = 0;
    let level = gain;
    for (let i = 0; i < length; i++) {
      fast += (random() * 2 - 1 - fast) * low;
      slow += (fast - slow) * high;
      const envelope = Math.min(1, i / rise, (length - i) / rise);
      add(start + i, (fast - slow) * envelope * level);
      level *= decay;
    }
  }

  if (sound === "harp" || sound === "glass" || sound === "choir" || sound === "drums") {
    const bar = duration / score.length;
    score.forEach((chord, measure) => {
      const start = measure * bar;
      if (sound === "choir") {
        for (const note of chord.slice(0, 4)) {
          const hz = pitch(note);
          const delay = random() * 0.4;
          tone(start + delay, hz, 0.5, bar * 2, bar * 0.65);
          tone(start + delay, hz * 1.003, 0.3, bar * 2, bar * 0.72);
          tone(start + delay, hz * 2, 0.1, bar * 1.8, bar * 0.7);
        }
      } else if (sound === "drums") {
        tone(start, pitch(chord[0] - 12), 0.28, bar * 1.8, 0.35);
        const beats = measure % 4 === 3 ? [0, 3, 4, 6, 7, 7.5] : [0, 3, 4, 6];
        for (const beat of beats) {
          const at = start + beat * bar / 8;
          const bass = beat % 4 === 0;
          tone(at, bass ? 61 : 112, bass ? 1 : 0.44, bass ? 0.9 : 0.45, 0.008, 55);
          noise(at, 0.21, bass ? 0.45 : 0.65, 0.52, 0.08);
        }
      } else {
        const notes = sound === "harp"
          ? (measure % 2 ? [0, 1, 3, 2, 4, 2, 3, 1] : [0, 2, 1, 3, 4, 1, 3, 2])
          : [0, 3, 2, 4];
        notes.forEach((slot, beat) => {
          if (beat >= notes.length - 2 && measure % 4 === 3) return;
          const at = start + beat * bar / notes.length + random() * 0.022;
          const hz = pitch(chord[slot]!);
          const glass = sound === "glass";
          const gain = (0.7 + 0.3 * random()) * (slot === 0 ? 1 : 0.55);
          tone(at, hz, gain, glass ? 6 : 3.5, glass ? 0.11 : 0.01);
          tone(at, hz * (glass ? 2.003 : 2), gain * 0.27, glass ? 4 : 1.65, 0.015);
          tone(at, hz * (glass ? 4.11 : 3), gain * 0.09, 1, 0.008);
        });
      }
    });
  } else if (sound === "fire" || sound === "rain" || sound === "wind" || sound === "cave") {
    const rain = sound === "rain";
    const wind = sound === "wind";
    for (let i = 0; i < 8; i++) {
      noise(i * duration / 8, duration / 4, 0.25 + random() * 0.6, rain ? 0.43 : wind ? 0.032 : 0.083, rain ? 0.13 : 0.009, true);
    }
    if (sound === "fire") {
      for (let i = 0; i < 190; i++) noise(random() * duration, 0.02 + random() * 0.14, random() ** 3 * 1.9, 0.8, 0.23);
    } else if (rain) {
      for (let i = 0; i < 1750; i++) noise(random() * duration, 0.08, random() * 0.6, 0.85, 0.45);
    } else if (sound === "cave") {
      for (let i = 0; i < 22; i++) {
        const at = random() * duration;
        const hz = 480 + random() * 620;
        const gain = 0.23 + random() * 0.22;
        for (let echo = 0; echo < 4; echo++) tone(at + echo * 0.23, hz, gain * 0.52 ** echo, 0.38, 0.004, -hz * 0.32);
      }
    } else {
      for (let i = 0; i < 7; i++) tone(random() * duration, 176 + random() * 144, 0.055, 6, 2, 3);
    }
  } else if (sound === "stream") {
    // Overlap broad swells and short, rising bubble tones in the brook.
    for (let i = 0; i < 17; i++) noise(i, 2.4, .38 + .16 * random(), .29, .017, true);
    for (let i = 0; i < 330; i++) {
      const at = random() * duration;
      const hz = 380 + 1400 * random() ** 2;
      tone(at, hz, .04 + .07 * random(), .045 + .11 * random(), .005, -hz * .55);
      noise(at, .09, .13, .47, .1);
    }
  } else if (sound === "forge") {
    // A pair of offbeat hammers over the swelling rush of a bellows.
    for (let phrase = 0; phrase < 4; phrase++) {
      const start = phrase * 4.5;
      noise(start, 3.2, 1.15, .049, .003, true);
      for (const beat of [0, .72, 1.44, 1.77, 2.86]) {
        const at = start + beat + .04 * random();
        const weight = beat === 1.77 ? .45 : .84;
        noise(at, .12, weight, .7, .12);
        tone(at, 89, .65 * weight, .33, .006, 54);
        for (const partial of [1, 1.73, 2.28, 3.9]) tone(at, (phrase % 2 ? 610 : 564) * partial,
          .23 * weight / partial, 1.6 / partial, .003);
      }
    }
  } else if (sound === "thunder") {
    for (const at of [0.02, 0.23, 0.48, 1.1, 2.1]) {
      noise(at, 3.8, 4 / (1 + at), 0.05, 0.008);
      noise(at, 0.7, 0.75 / (1 + at), 0.44, 0.01);
      tone(at, 44, 0.14, 2.2, 0.03, 70);
    }
  } else if (sound === "horn") {
    for (const [at, hz] of [[0, 146.83], [0.62, 220]] as const) {
      for (let n = 1; n <= 6; n++) tone(at, hz * n, 1 / n, at ? 3.3 : 1.3, at ? 0.62 : 0.16, -6 * n);
    }
  } else if (sound === "bell") {
    for (const ratio of [0.5, 1, 1.24, 2.01, 2.73, 4.07]) tone(0, 440 * ratio, 1 / (ratio + 0.5), 4 / Math.max(1, ratio), 0.009);
  } else {
    [62, 69, 74, 77, 81, 86].forEach((note, i) => tone(i * 0.12, pitch(note), 1 - i * 0.08, 3, 0.04));
  }

  // Quiet reflections and a bounded peak give the independently mixed layers headroom.
  const wave = new ArrayBuffer(44 + frames * 4);
  const header = new DataView(wave);
  function label(offset: number, text: string) {
    for (let i = 0; i < text.length; i++) header.setUint8(offset + i, text.charCodeAt(i));
  }
  label(0, "RIFF");
  header.setUint32(4, wave.byteLength - 8, true);
  label(8, "WAVEfmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 2, true);
  header.setUint32(24, rate, true);
  header.setUint32(28, rate * 4, true);
  header.setUint16(32, 4, true);
  header.setUint16(34, 16, true);
  label(36, "data");
  header.setUint32(40, frames * 4, true);
  let peak = 0;
  let squares = 0;
  for (const sample of data) { peak = Math.max(peak, Math.abs(sample)); squares += sample * sample; }
  const scale = 32767 * Math.min(0.70 / peak, 0.13 / Math.sqrt(squares / frames));
  const echo = (i: number) => i < 0 && oneShot ? 0 : data[(i + frames) % frames]!;
  for (let i = 0; i < frames; i++) {
    const level = oneShot ? scale * Math.min(1, (frames - i) / 2600) : scale;
    header.setInt16(44 + i * 4, (data[i]! + echo(i - 2600) * 0.16 + echo(i - 5151) * 0.06) * level, true);
    header.setInt16(46 + i * 4, (data[i]! + echo(i - 3263) * 0.16 + echo(i - 6119) * 0.06) * level, true);
  }
  return wave;
}
