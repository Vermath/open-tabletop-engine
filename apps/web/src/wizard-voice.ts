import { useEffect, useRef, useState } from "react";
import { interfaceMotionReduced } from "./interface-presence.js";

const letter = /[\p{L}\p{N}]/u;

/** How long he waits after a character: a breath at a comma, a longer one at a full stop. */
export function pauseAfter(character: string, next: string | undefined): number {
  if (next === undefined) return 0;
  if (/[.!?]/.test(character) && /\s/.test(next)) return 300;
  if (/[,;:]/.test(character) && /\s/.test(next)) return 150;
  return 30;
}

/** One old, reedy syllable. The same letter always sounds the same, and a question ends on the way up. */
export function syllablePitch(text: string, index: number): number {
  const code = text.toLocaleLowerCase().codePointAt(index) ?? 0;
  const left = text.slice(index).search(/[.!?]/);
  const lift = left >= 0 && left < 9 && text[index + left] === "?" ? (9 - left) * 7 : 0;
  return 168 + (code * 7) % 6 * 11 + lift;
}

export function createWizardVoice(createContext: () => AudioContext) {
  let context: AudioContext | undefined;
  return {
    blip(frequency: number) {
      context ??= createContext();
      const audio = context;
      void audio.resume().catch(() => undefined);
      const at = audio.currentTime + 0.005;
      const oscillator = audio.createOscillator();
      const tone = audio.createBiquadFilter();
      const gain = audio.createGain();
      oscillator.type = "square";
      oscillator.frequency.setValueAtTime(frequency, at);
      oscillator.frequency.linearRampToValueAtTime(frequency * 0.9, at + 0.05);
      tone.type = "lowpass";
      tone.frequency.value = 1500;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.05, at + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.055);
      oscillator.connect(tone).connect(gain).connect(audio.destination);
      oscillator.onended = () => { oscillator.disconnect(); tone.disconnect(); gain.disconnect(); };
      oscillator.start(at);
      oscillator.stop(at + 0.06);
    },
    close() {
      void context?.close().catch(() => undefined);
      context = undefined;
    },
  };
}

/** Says a line one letter at a time. Anyone who prefers less motion gets the whole line at once, in silence. */
export function useWizardSpeech(text: string, voiceOn: boolean) {
  const [take, setTake] = useState(0);
  const [spoken, setSpoken] = useState(() => interfaceMotionReduced() ? { text, count: text.length } : { text, count: 0 });
  const on = useRef(voiceOn);
  const voice = useRef<ReturnType<typeof createWizardVoice>>(undefined);
  useEffect(() => {
    on.current = voiceOn;
    if (!voiceOn) voice.current?.close();
  }, [voiceOn]);
  useEffect(() => () => voice.current?.close(), []);
  useEffect(() => {
    if (!text || interfaceMotionReduced()) return setSpoken({ text, count: text.length });
    let count = 0;
    let syllable = 0;
    let timer = 0;
    const next = () => {
      const character = text[count]!;
      count += 1;
      setSpoken({ text, count });
      // Browsers stay silent until the first click or key press, so his very first line may be.
      if (letter.test(character) && syllable++ % 2 === 0 && on.current && !document.hidden && navigator.userActivation?.hasBeenActive && window.AudioContext) {
        voice.current ??= createWizardVoice(() => new window.AudioContext());
        try { voice.current.blip(syllablePitch(text, count - 1)); } catch { /* No sound device. The words are still there. */ }
      }
      if (count < text.length) timer = window.setTimeout(next, pauseAfter(character, text[count]));
    };
    setSpoken({ text, count: 0 });
    timer = window.setTimeout(next, 260);
    return () => window.clearTimeout(timer);
  }, [text, take]);

  const count = spoken.text === text ? spoken.count : 0;
  const talking = count > 0 && count < text.length;
  return {
    count,
    talking,
    mouthOpen: talking && letter.test(text[count - 1]!) && count % 4 < 2,
    again: () => setTake((value) => value + 1),
  };
}
