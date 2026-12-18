import { describe, expect, it } from "vitest";
import { renderSound } from "./soundscape.js";

describe("generated table audio", () => {
  it.each(["drums", "wind", "bell", "stream", "forge"] as const)("renders %s as an audible stereo PCM clip with a clean seam", (sound) => {
    const data = renderSound(sound);
    const view = new DataView(data);
    const tag = (at: number) => String.fromCharCode(...new Uint8Array(data, at, 4));
    expect([tag(0), tag(8), tag(12), tag(36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
    expect(view.getUint32(4, true)).toBe(data.byteLength - 8);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(22_050);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(data.byteLength - 44);
    let peak = 0;
    let different = false;
    for (let offset = 44; offset < data.byteLength; offset += 4) {
      const left = view.getInt16(offset, true);
      const right = view.getInt16(offset + 2, true);
      peak = Math.max(peak, Math.abs(left), Math.abs(right));
      if (left !== right) different = true;
    }
    expect(peak).toBeGreaterThan(5_000);
    expect(peak).toBeLessThan(30_000);
    expect(different).toBe(true);
    for (const channel of [0, 2]) {
      const head = view.getInt16(44 + channel, true);
      const tail = view.getInt16(data.byteLength - 4 + channel, true);
      expect(Math.abs(tail - head)).toBeLessThan(2_000);
    }
  });
});
