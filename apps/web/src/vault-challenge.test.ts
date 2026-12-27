import { describe, expect, it } from "vitest";
import { emberVaultLayout } from "@open-tabletop/core";
import { vaultCrossing, vaultFrame, vaultObjective, vaultProgress } from "./vault-challenge.js";

describe("local Ember Key challenge", () => {
  it("reconstructs exactly the three adventure checks while ignoring unrelated and repeated rolls", () => {
    const first = vaultProgress([]).choices[0]!;
    expect(first.dc).toBe(12);
    const log = [
      { id: "gate", label: first.label, total: 12 },
      { id: "repeat", label: first.label, total: 1 },
      { id: "ordinary", label: "Mira Vale · Dexterity Check", total: 3 },
    ];
    const sentry = vaultProgress(log);
    expect(sentry.receipts).toMatchObject([{ id: "gate", total: 12 }]);
    expect(sentry.misses).toBe(0);
    expect(sentry.choices.map(choice => choice.dc)).toEqual([14, 11]);
    log.push({ id: "sentry", label: sentry.choices[1]!.label, total: 10 });
    const ward = vaultProgress(log);
    expect(ward.misses).toBe(1);
    expect(ward.choices.map(choice => choice.dc)).toEqual([12, 15]);
    log.push({ id: "ward", label: ward.choices[0]!.label, total: 12 });
    log.push({ id: "another", label: ward.choices[0]!.label, total: 12 });
    const result = vaultProgress(log);
    expect(result).toMatchObject({ misses: 1, title: "Ember key recovered", choices: [] });
    expect(result.receipts.map(receipt => receipt.id)).toEqual(["gate", "sentry", "ward"]);
  });

  it("two missed checks end the trial even with later rolls", () => {
    const gate = { id: "gate", label: vaultProgress([]).choices[1]!.label, total: 6 };
    const sentry = { id: "sentry", label: vaultProgress([gate]).choices[1]!.label, total: 13 };
    expect(vaultProgress([gate, sentry, { ...sentry, id: "repeat", total: 23 }])).toMatchObject({ misses: 2, title: "The vault sealed", choices: [] });
  });

  it("directs the next move through only the gates still ahead, then marks the result", () => {
    const north = { x: 2250, y: 250 };
    const start = { x: 1570, y: 1780 };
    expect(vaultObjective(0, false).icon).toBe("gate");
    expect(vaultObjective(1, false).icon).toBe("sentry");
    expect(vaultObjective(2, false).icon).toBe("key");
    expect(vaultObjective(2, false, start, north).route?.map(point => point.y)).toEqual([1780, 1450, 472, 300]);
    expect(vaultObjective(2, false, { x: 1300, y: 1200 }, north).route?.map(point => point.y)).toEqual([1200, 472, 300]);
    expect(vaultObjective(2, true).icon).toBe("sealed");
    expect(vaultObjective(3, false).icon).toBe("recovered");
  });

  it("centres the corridor first, then frames all turns through the gates to the ward", () => {
    const width = 2800;
    const hall = vaultFrame(vaultObjective(0, false), width);
    expect(hall.width).toBeLessThan(.5);
    const trip = vaultObjective(2, false, { x: 1350, y: 1750 }, { x: 2250, y: 250 });
    const focus = vaultFrame(trip, width);
    for (const point of trip.route!) {
      expect(point.x).toBeGreaterThan(width * focus.left);
      expect(point.x).toBeLessThan(width * (focus.left + focus.width));
    }
    const ward = vaultFrame(vaultObjective(2, false), width);
    expect(ward.left + ward.width).toBe(1);
  });

  it("keeps everyone inside one square, so a one-square move reads five feet", () => {
    const { heroes, adversaries, gridSize } = emberVaultLayout;
    for (const spot of [...heroes, ...adversaries, vaultCrossing(1, { y: 1700 })!, vaultCrossing(2, { y: 1200 })!]) {
      expect([spot.x % gridSize, spot.y % gridSize], JSON.stringify(spot)).toEqual([0, 0]);
    }
  });

  it("permits free dragging and never asks to move a hero back through a doorway they crossed", () => {
    expect(vaultCrossing(0, { y: 1730 })).toBeUndefined();
    expect(vaultCrossing(1, { y: 1730 })).toEqual({ x: 1400, y: 1200 });
    expect(vaultCrossing(1, { y: 1200 })).toBeUndefined();
    const landing = vaultCrossing(2, { y: 1200 })!;
    expect(landing).toEqual({ x: 1800, y: 200 });
    expect(vaultObjective(2, false).at.x - (landing.x + 50)).toBeGreaterThan(400);
    expect(vaultCrossing(2, { y: 200 })).toBeUndefined();
    expect(vaultCrossing(2)).toBeUndefined();
  });
});
