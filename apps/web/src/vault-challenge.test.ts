import { describe, expect, it } from "vitest";
import { vaultCrossing, vaultProgress } from "./vault-challenge.js";

describe("local Ember Key challenge", () => {
  it("reconstructs exactly the three adventure checks while ignoring unrelated and repeated rolls", () => {
    const first = vaultProgress([]).choices[0]!;
    expect(first.dc).toBe(12);
    const log = [
      { label: first.label, total: 12 },
      { label: first.label, total: 1 },
      { label: "Mira Vale · Dexterity Check", total: 3 },
    ];
    const sentry = vaultProgress(log);
    expect(sentry.receipts).toHaveLength(1);
    expect(sentry.misses).toBe(0);
    expect(sentry.choices.map(choice => choice.dc)).toEqual([14, 11]);
    log.push({ label: sentry.choices[1]!.label, total: 10 });
    const ward = vaultProgress(log);
    expect(ward.misses).toBe(1);
    expect(ward.choices.map(choice => choice.dc)).toEqual([12, 15]);
    log.push({ label: ward.choices[0]!.label, total: 12 });
    expect(vaultProgress(log)).toMatchObject({ misses: 1, title: "Ember key recovered", choices: [] });
  });

  it("two missed checks end the trial even with later rolls", () => {
    const gate = { label: vaultProgress([]).choices[1]!.label, total: 6 };
    const sentry = { label: vaultProgress([gate]).choices[1]!.label, total: 13 };
    expect(vaultProgress([gate, sentry, { ...sentry, total: 23 }])).toMatchObject({ misses: 2, title: "The vault sealed", choices: [] });
  });

  it("permits free dragging and never asks to move a hero back through a doorway they crossed", () => {
    expect(vaultCrossing(0, { y: 1730 })).toBeUndefined();
    expect(vaultCrossing(1, { y: 1730 })).toEqual({ x: 1450, y: 1250 });
    expect(vaultCrossing(1, { y: 1200 })).toBeUndefined();
    expect(vaultCrossing(2, { y: 1200 })).toEqual({ x: 2250, y: 250 });
    expect(vaultCrossing(2, { y: 250 })).toBeUndefined();
    expect(vaultCrossing(2)).toBeUndefined();
  });
});
