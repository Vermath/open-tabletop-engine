import { describe, expect, it } from "vitest";
import { countText } from "./dnd-mechanics-text.js";
import { changeText } from "./dnd-rulebooks.js";

describe("the Books panel", () => {
  it("counts what a book holds in plain words", () => {
    expect(countText({ class: 2, spell: 1, species: 3, monster: 40 })).toBe("2 classes, 1 spell, 3 species, 40 monsters");
    expect(countText({})).toBe("Empty");
  });

  it("says what an update did", () => {
    expect(changeText({ added: 2, changed: 0, removed: 1 })).toBe("2 added, 1 removed");
    expect(changeText({ added: 0, changed: 0, removed: 0 })).toBe("nothing to change");
  });
});
