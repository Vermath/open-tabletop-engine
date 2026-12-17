import { describe, expect, it } from "vitest";
import { canvasSelection, visibleSelection, type BoardSelection } from "./use-board-selection.js";

const tokens = [
  { id: "a", actorId: "archer" },
  { id: "b", actorId: "bard" },
  { id: "c" }
];
const initial: BoardSelection = {
  selectedTokenId: "", selectedTokenIds: [], selectedActorId: "", selectedBoardAssetId: "map"
};

describe("canvas selection", () => {
  it("changes the primary token, selected IDs, sheet and asset in the same transition", () => {
    const first = canvasSelection(initial, tokens, ["a"], "replace");
    expect(first).toEqual({
      selectedTokenId: "a", selectedTokenIds: ["a"], selectedActorId: "archer", selectedBoardAssetId: ""
    });
    const pair = canvasSelection(first, tokens, ["b"], "toggle");
    expect(pair).toMatchObject({ selectedTokenId: "b", selectedTokenIds: ["a", "b"], selectedActorId: "bard" });
    expect(canvasSelection(pair, tokens, ["b"], "toggle")).toEqual(first);
    expect(canvasSelection(first, tokens, ["a"], "toggle")).toMatchObject({
      selectedTokenId: "", selectedTokenIds: [], selectedActorId: ""
    });
    expect(initial.selectedBoardAssetId).toBe("map");
  });

  it("merges a marquee without duplicates and promotes an already-selected member without reordering the group", () => {
    const first = canvasSelection(initial, tokens, ["a"], "replace");
    const group = canvasSelection(first, tokens, ["b", "a", "b", "c", ""], "extend");
    expect(group).toMatchObject({ selectedTokenIds: ["a", "b", "c"], selectedTokenId: "c", selectedActorId: "" });
    const promoted = canvasSelection(group, tokens, ["b"], "extend");
    expect(promoted).toMatchObject({ selectedTokenId: "b", selectedActorId: "bard" });
    expect(promoted.selectedTokenIds).toBe(group.selectedTokenIds);
    expect(canvasSelection(promoted, tokens, ["b"], "extend")).toBe(promoted);
    expect(canvasSelection(promoted, tokens, [], "extend")).toBe(promoted);
  });

  it("accepts the new actor ID before a fresh token appears in the snapshot", () => {
    const placed = canvasSelection(initial, tokens, ["new"], "replace", "beast");
    expect(placed).toMatchObject({ selectedTokenIds: ["new"], selectedActorId: "beast" });
    const sheetOnly = canvasSelection(placed, tokens, [], "replace", "guide");
    expect(sheetOnly).toMatchObject({ selectedTokenId: "", selectedTokenIds: [], selectedActorId: "guide" });
  });

  it("keeps stable selections through refresh, dropping unavailable tokens without closing the actor sheet", () => {
    const group = canvasSelection(initial, tokens, ["a", "b"], "replace");
    expect(visibleSelection(group, new Set(["b", "a"]))).toBe(group);
    const remaining = visibleSelection(group, new Set(["a"]));
    expect(remaining).toMatchObject({ selectedTokenId: "", selectedTokenIds: ["a"], selectedActorId: "bard" });
    const gone = visibleSelection(remaining, new Set(["c"]));
    expect(gone).toMatchObject({ selectedTokenId: "", selectedTokenIds: [], selectedActorId: "bard" });
  });

  it("selects the entering player's character ahead of a default or previously selected token", () => {
    const prior = canvasSelection(initial, tokens, ["c"], "replace");
    const available = new Set(["a", "b", "c"]);
    const entering = visibleSelection(prior, available, tokens[1], tokens[0]);
    expect(entering).toMatchObject({ selectedTokenIds: ["b"], selectedTokenId: "b", selectedActorId: "bard" });
    expect(visibleSelection(prior, available, undefined, tokens[0])).toBe(prior);
    expect(visibleSelection(initial, available, undefined, tokens[0]).selectedTokenId).toBe("a");
    expect(visibleSelection(initial, available).selectedTokenId).toBe("");
  });
});
