import { expect, it } from "vitest";
import { composingKey, searchKey } from "./player-text.js";

it("does not turn IME confirmation and cancellation into form keyboard shortcuts", () => {
  expect(composingKey({ isComposing: true, keyCode: 13 })).toBe(true);
  expect(composingKey({ isComposing: false, keyCode: 229 })).toBe(true);
  for (const keyCode of [13, 27]) expect(composingKey({ isComposing: false, keyCode })).toBe(false);
});

it("normalizes only canonical differences and case, without collapsing unrelated text", () => {
  expect(searchKey("가")).toBe(searchKey("가"));
  expect(searchKey("Noël")).toBe(searchKey("NOE\u0308L"));
  expect(searchKey("côte")).not.toBe(searchKey("cote"));
  expect(searchKey("①")).not.toBe(searchKey("1"));
});
