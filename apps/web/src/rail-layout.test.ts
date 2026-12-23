import { describe, expect, it } from "vitest";
import { railMaxWidth, railMinWidth, railSize } from "./rail-layout.js";

describe("railSize", () => {
  it("keeps a dragged sidebar readable", () => {
    expect(railSize(251.4)).toEqual({ slim: false, width: 251 });
    expect(railSize(900)).toEqual({ slim: false, width: railMaxWidth });
    expect(railSize(railMinWidth - 10)).toEqual({ slim: false, width: railMinWidth });
  });

  it("becomes a strip of icons when dragged out of the way", () => {
    expect(railSize(70)).toEqual({ slim: true });
    expect(railSize(0)).toEqual({ slim: true });
  });
});
