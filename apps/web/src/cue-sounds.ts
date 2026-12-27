import { recording, type Effect, type SoundLayer, type SynthLayer } from "./effect-samples.js";
import type { CueKind, TableCue } from "./table-cues.js";

type Note = readonly [wave: SynthLayer["wave"], from: number, to: number, at: number, lasts: number, level: number];
const make = (...notes: Note[]): SynthLayer[] => notes.map(([wave, from, to, at, lasts, level]) => ({ wave, from, to, at, lasts, level }));

/** One short sound for each thing that can happen at the table. A rolled number is silent, since the dice were just heard. */
const sounds: Record<Exclude<CueKind, "steps" | "roll">, SynthLayer[]> = {
  fly: make(["noise", 500, 1500, 0, .3, .9], ["noise", 1300, 500, .22, .32, .8]),
  rise: make(["noise", 500, 1900, 0, .4, .9], ["sine", 294, 440, 0, .35, .5]),
  descend: make(["noise", 1700, 400, 0, .4, .9], ["sine", 440, 262, 0, .35, .5]),
  place: make(["triangle", 150, 62, 0, .14, 1.7], ["noise", 900, 240, 0, .09, 1.4]),
  leave: make(["noise", 1600, 420, 0, .28, .8]),
  fall: make(["sine", 147, 49, 0, .75, 1.7], ["noise", 340, 90, .04, .6, 1]),
  open: make(["noise", 1700, 800, 0, .05, 1.4], ["sawtooth", 96, 148, .05, .34, .32], ["noise", 460, 900, .06, .34, .7]),
  close: make(["sawtooth", 140, 92, 0, .22, .3], ["triangle", 110, 48, .22, .2, 2], ["noise", 700, 150, .22, .14, 1.8]),
  lock: make(["noise", 3000, 1800, 0, .04, 1.4], ["square", 620, 400, .09, .05, .4], ["triangle", 170, 90, .09, .1, 1.3]),
  unlock: make(["square", 420, 700, 0, .05, .4], ["noise", 2200, 3400, .08, .05, 1.4], ["triangle", 210, 260, .08, .1, 1]),
  light: make(["noise", 700, 2600, 0, .22, 1.3], ["noise", 1200, 500, .16, .4, .7]),
  douse: make(["noise", 5200, 1200, 0, .42, .9]),
  afflict: make(["sine", 330, 185, 0, .4, .9], ["sine", 349, 196, 0, .4, .6]),
  recover: make(["sine", 440, 587, 0, .24, .7], ["sine", 659, 880, .1, .34, .6]),
  steady: make(["sine", 82, 60, 0, .13, 1.7], ["sine", 82, 60, .2, .13, 1.4], ["sine", 523, 659, .38, .34, .6]),
  slip: make(["sine", 82, 52, 0, .15, 1.9], ["sine", 78, 46, .24, .2, 1.6], ["sine", 233, 175, .42, .4, .7]),
  level: make(["triangle", 392, 392, 0, .18, .8], ["triangle", 523, 523, .13, .18, .8], ["triangle", 659, 659, .26, .18, .8], ["triangle", 784, 784, .39, .7, 1], ["sine", 1568, 1568, .42, .7, .4]),
  pickup: make(["triangle", 392, 523, 0, .1, .8], ["triangle", 587, 784, .08, .16, .7]),
  use: make(["sine", 280, 480, 0, .09, .9], ["sine", 330, 560, .1, .09, .8], ["noise", 1500, 700, .02, .24, .5]),
  equip: make(["noise", 2600, 4600, 0, .16, .9], ["triangle", 740, 760, .09, .24, .45]),
  coins: make(["sine", 2093, 2050, 0, .14, .5], ["sine", 2637, 2600, .06, .16, .5], ["sine", 2349, 2300, .13, .22, .4]),
  power: make(["sine", 262, 523, 0, .36, .8], ["triangle", 392, 784, .06, .36, .5]),
  handout: make(["noise", 3600, 1900, 0, .16, 1], ["noise", 2400, 4200, .13, .2, .8]),
  scene: make(["noise", 300, 1300, 0, .8, .9], ["sine", 196, 294, .1, .8, .7], ["sine", 294, 392, .25, .8, .5]),
  fight: make(["triangle", 98, 49, 0, .3, 2.2], ["triangle", 98, 49, .24, .3, 2.2], ["sawtooth", 147, 147, .48, .6, .5], ["sawtooth", 220, 220, .48, .6, .4], ["triangle", 82, 40, .48, .5, 2.4]),
  round: make(["triangle", 104, 52, 0, .26, 2], ["triangle", 104, 52, .2, .32, 2]),
  turn: make(["triangle", 330, 330, 0, .12, .7]),
  peace: make(["sine", 392, 392, 0, .4, .7], ["sine", 494, 494, .14, .4, .7], ["sine", 587, 587, .28, .8, .8]),
};

const recordings: Partial<Record<CueKind, Effect>> = {
  place: "place", fall: "fall", open: "open", close: "close", lock: "lock", unlock: "lock",
  coins: "coins", handout: "handout", equip: "steel", recover: "heal", level: "critical",
};

function steps(squares: number): SoundLayer[] {
  const count = Math.max(2, Math.min(6, Math.round(squares)));
  return Array.from({ length: count }, (_, i) => recording("step",
    make(["triangle", i % 2 ? 112 : 128, 58, 0, .07, 1], ["noise", i % 2 ? 620 : 760, 260, 0, .06, .8]),
    i * .15, .48, i % 2 ? .95 : 1.04));
}

/** A whole party can move at once. Each kind is heard once, and never more than four kinds together. */
export function cueSound(cues: readonly TableCue[]): SoundLayer[] {
  const layers: SoundLayer[] = [];
  const heard = new Set<CueKind>();
  for (const { kind, quiet } of cues) {
    if (quiet || kind === "roll" || heard.has(kind) || heard.size >= 4) continue;
    heard.add(kind);
    if (kind === "steps") {
      layers.push(...steps(Math.max(...cues.map((row) => row.kind === "steps" && !row.quiet ? row.squares ?? 0 : 0))));
      continue;
    }
    const effect = recordings[kind];
    if (effect) layers.push(recording(effect, sounds[kind], 0, .8, kind === "unlock" ? 1.25 : 1));
    else layers.push(...sounds[kind]);
  }
  return layers;
}
