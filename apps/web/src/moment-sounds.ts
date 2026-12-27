import { momentImpactMs, type MapCast, type MapEffect, type MapMoment, type MomentLook } from "@open-tabletop/core";
import { recording, type Effect, type SoundLayer, type SynthLayer } from "./effect-samples.js";
import { castFlight, castMs, fallDelayMs, strikeDelay } from "./moment-timing.js";

const layer = (wave: SynthLayer["wave"], from: number, to: number, at: number, lasts: number, level = 1): SynthLayer => ({ wave, from, to, at, lasts, level });

/** What each kind of damage sounds like when it lands. */
const landings: Record<MomentLook, SynthLayer[]> = {
  fire: [layer("noise", 900, 160, 0, .55, 2.4), layer("triangle", 130, 45, 0, .3, 1.2)],
  frost: [layer("noise", 5200, 2400, 0, .3, 1), layer("sine", 1760, 1175, .02, .34, .7), layer("sine", 2349, 1568, .07, .28, .5)],
  lightning: [layer("noise", 3800, 500, 0, .16, 3), layer("sawtooth", 210, 52, 0, .22, .7), layer("noise", 1400, 120, .1, .45, 1.6)],
  thunder: [layer("noise", 260, 55, 0, .75, 3.6), layer("triangle", 82, 36, 0, .5, 1.9)],
  acid: [layer("noise", 4600, 1500, 0, .5, 1.1), layer("sine", 320, 140, 0, .14, .7)],
  poison: [layer("noise", 1100, 420, 0, .45, 1.1), layer("sine", 210, 110, .03, .28, .8)],
  radiant: [layer("sine", 784, 1047, 0, .5, .9), layer("sine", 1175, 1568, .03, .55, .6), layer("noise", 6500, 3000, 0, .25, .5)],
  necrotic: [layer("sine", 196, 82, 0, .6, 1.4), layer("sine", 207, 87, 0, .6, 1), layer("noise", 480, 160, 0, .5, 1)],
  psychic: [layer("sine", 620, 930, 0, .22, .8), layer("sine", 930, 480, .12, .36, .8)],
  force: [layer("triangle", 392, 147, 0, .24, 1.3), layer("noise", 1900, 500, 0, .16, 1.1)],
  life: [layer("sine", 523, 659, 0, .3, .8), layer("sine", 784, 1047, .1, .45, .7)],
  arcane: [layer("sine", 494, 740, 0, .3, .8), layer("sine", 740, 1109, .09, .36, .5)],
  steel: [layer("noise", 3400, 1300, 0, .1, 1.7), layer("triangle", 170, 70, 0, .14, 1.4), layer("square", 1480, 980, 0, .09, .16)],
};
const whoosh = [layer("noise", 700, 2100, 0, .2, 1.1)];
const loose = [layer("triangle", 260, 120, 0, .08, 1), layer("noise", 2600, 1200, .02, .26, .7)];
const cast = [layer("noise", 800, 1900, 0, .4, .7), layer("sine", 330, 495, 0, .34, .5)];
const fall = [layer("sine", 147, 49, 0, .75, 1.7), layer("noise", 340, 90, .04, .6, 1)];

const lullaby = [layer("noise", 700, 420, 0, 1.6, .5), layer("sine", 330, 330, 0, .7, .6), layer("sine", 392, 392, .3, .7, .55), layer("sine", 494, 494, .6, .8, .5), layer("sine", 659, 659, .95, 1.1, .4)];

const samples: Partial<Record<MomentLook, Effect>> = {
  fire: "fire", frost: "frost", lightning: "lightning", thunder: "thunder", steel: "steel",
  life: "heal", radiant: "critical", necrotic: "void", arcane: "arcane",
};

function impact(look: MomentLook, at: number, level = 1): SoundLayer[] {
  const sample = samples[look];
  if (sample) return [recording(sample, landings[look], at, level)];
  return landings[look].map((row) => ({ ...row, at: row.at + at, level: row.level * level }));
}

const manualEffects: Record<MapEffect, MomentLook> = {
  fire: "fire", frost: "frost", lightning: "lightning", bloom: "life", void: "necrotic",
};

export function castSound(spell: MapCast): SoundLayer[] {
  const flight = castFlight(spell);
  const layers = impact(manualEffects[spell.effect], flight * castMs / 1000);
  if (flight && spell.effect !== "lightning") layers.unshift(recording("cast", cast));
  return layers;
}

/** The whole sound of one moment, timed to what the map draws. A swarm of hits stays a handful of sounds. */
export function momentSound(moment: MapMoment): SoundLayer[] {
  const { kind, look, marks, from } = moment;
  const lands = momentImpactMs(moment) / 1000;
  const landing = (index: number) => lands + (kind === "bolt" ? strikeDelay(index) / 1000 : 0);
  const layers: SoundLayer[] = [];
  if (kind === "swing") layers.push(recording("swing", whoosh));
  if (kind === "shot" && from) layers.push(recording("shot", loose));
  if ((kind === "bolt" && from && look !== "lightning") || kind === "burst") layers.push(recording("cast", cast));
  if (kind === "burst") layers.push(...impact(look, lands));
  else if (kind === "fizzle") layers.push(layer("sine", 440, 110, 0, .35, 1), layer("noise", 1500, 300, 0, .3, .7));
  else if (kind === "rest") layers.push(...lullaby);
  else if (kind === "step" || kind === "arrive") {
    layers.push(...impact("arcane", 0, .7), ...impact("arcane", kind === "step" ? lands : .28, .7));
  } else {
    const struck = marks.flatMap(({ result }, index) => result === "hit" || result === "critical" ? [landing(index)] : []);
    const hits = [...new Set(struck)].slice(0, 4);
    for (const time of hits) layers.push(...impact(look, time, 1 / Math.sqrt(hits.length)));
    if (!hits.length && marks.some(({ result }) => result === "heal" || result === "touch")) layers.push(...impact(look, 0));
    const critical = marks.findIndex(({ result }) => result === "critical");
    if (critical >= 0) layers.push(...impact("thunder", landing(critical), .6));
  }
  const down = marks.findIndex(({ down }) => down);
  if (down >= 0) layers.push(recording("fall", fall, landing(down) + fallDelayMs / 1000, .8));
  return layers;
}
