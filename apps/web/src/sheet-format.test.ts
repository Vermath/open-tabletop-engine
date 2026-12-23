import { describe, expect, it } from "vitest";
import { formatDateTime, formatNumber, formatRollTermDetail, listCounts, rollTermTotal } from "./sheet-format.js";

it("lists only what there is, with the right plural", () => {
  expect(listCounts([[1, "scene"], [0, "chat message"], [6, "asset"], [2, "actor"]])).toBe("1 scene, 6 assets and 2 actors");
  expect(listCounts([[1, "wall"]])).toBe("1 wall");
  expect(listCounts([[0, "wall"]])).toBe("nothing else");
});

describe("roll breakdown", () => {
  it("distinguishes dropping all the dice from legacy results without a kept field", () => {
    const die = { type: "die" as const, sides: 20, count: 1, results: [20] };
    expect(rollTermTotal(die)).toBe(20);
    expect(rollTermTotal({ ...die, sign: -1 })).toBe(-20);
    expect(rollTermTotal({ ...die, kept: [] })).toBe(0);
    expect(rollTermTotal({ ...die, kept: [], sign: -1 })).toBe(0);
    expect(formatRollTermDetail({ ...die, kept: [] })).toBe("rolled 20 - kept none");
    expect(formatRollTermDetail(die)).toBe("rolled 20");
  });
});

describe("reusable locale formatters", () => {
  it.each([0, -0, 1, -42, 1_234_567, -1_234_567.89, 0.0001, 1.2345, Number.MAX_SAFE_INTEGER, NaN, Infinity, -Infinity, undefined])("preserves number formatting for %s", (value) => {
    const previous = typeof value === "number" && Number.isFinite(value) ? value.toLocaleString() : "0";
    expect(formatNumber(value)).toBe(previous);
  });

  it.each([
    "2026-09-06T12:34:56.789Z",
    "2026-09-06T00:00:00Z",
    "2026-03-08T01:59:59-05:00",
    "2026-03-08T03:00:00-04:00",
    "2026-11-01T01:30:00-04:00",
    "2026-11-01T01:30:00-05:00",
    "1970-01-01T00:00:00Z",
    "2026-09-06",
    "2026-09-06T12:34:56",
  ])("preserves date formatting in the current locale and timezone for %s", (value) => {
    const previous = new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    expect(formatDateTime(value)).toBe(previous);
  });

  it.each(["not-a-date", "2026-99-99T99:99:99Z", "+275761-01-01T00:00:00Z"])("preserves invalid date input %s", (value) => {
    expect(formatDateTime(value)).toBe(value);
  });

  it.each(["", undefined])("preserves empty date input %s", (value) => {
    expect(formatDateTime(value)).toBe("");
  });
});
