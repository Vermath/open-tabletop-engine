import { describe, expect, it, vi } from "vitest";
import { createWizardVoice, pauseAfter, syllablePitch } from "./wizard-voice.js";

describe("the wizard's voice", () => {
  it("breathes at commas and sentence ends, but not inside a number or after the last word", () => {
    expect(pauseAfter(".", " ")).toBeGreaterThan(pauseAfter(",", " "));
    expect(pauseAfter(",", " ")).toBeGreaterThan(pauseAfter("a", "b"));
    expect(pauseAfter(".", "5")).toBe(pauseAfter("a", "b"));
    expect(pauseAfter("!", undefined)).toBe(0);
  });

  it("gives a letter one pitch, stays low and lifts the end of a question", () => {
    expect(syllablePitch("Aha.", 0)).toBe(syllablePitch("Aha.", 2));
    expect(syllablePitch("call you?", 7)).toBeGreaterThan(syllablePitch("call you.", 7));
    for (const letter of "abcdefghijklmnopqrstuvwxyzñé") {
      expect(syllablePitch(letter, 0)).toBeGreaterThanOrEqual(150);
      expect(syllablePitch(letter, 0)).toBeLessThanOrEqual(260);
    }
  });

  it("shares one audio context between syllables and closes it", () => {
    const node = () => ({ connect: vi.fn((next: unknown) => next), disconnect: vi.fn() });
    const param = () => ({ value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() });
    const start = vi.fn();
    const close = vi.fn(async () => undefined);
    const context = { currentTime: 0, destination: {}, resume: vi.fn(async () => undefined), close,
      createOscillator: () => ({ ...node(), frequency: param(), start, stop: vi.fn() }),
      createBiquadFilter: () => ({ ...node(), frequency: param() }), createGain: () => ({ ...node(), gain: param() }) };
    const create = vi.fn(() => context as unknown as AudioContext);
    const voice = createWizardVoice(create);
    voice.close();
    expect(create).not.toHaveBeenCalled();
    voice.blip(180);
    voice.blip(200);
    expect(create).toHaveBeenCalledOnce();
    expect(start).toHaveBeenCalledTimes(2);
    voice.close();
    expect(close).toHaveBeenCalledOnce();
  });
});
