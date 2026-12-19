import type { CardDeck } from "@open-tabletop/core";
import { Children, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import type { CardAction } from "./card-deck-controls.js";
import { roundPromptKey, RoundSetup } from "./card-deck-round.js";
import { readLocalDraft, writeLocalDraft } from "./local-draft-storage.js";
import { tableDraftKey } from "./table-device.js";

const seat: CampaignMemberInfo = {
  id: "seat", campaignId: "camp", active: true, role: "gm", userId: "gm",
  user: { id: "gm", displayName: "Game master" }, permissions: ["campaign.read", "campaign.update"],
  createdAt: "0", updatedAt: "1",
};
const deck: CardDeck = {
  name: "Oracles", visibility: "gm_only", allowPlayerDraw: false, back: "jade", id: "deck",
  campaignId: "camp", viewerUserId: "gm", kind: "custom", drawCount: 1, size: 2,
  createdAt: "0", updatedAt: "1", handCounts: [{ userId: "gm", count: 1 }],
  hand: [{ id: "private", face: { symbol: "eye", name: "The Witness" } }], table: [], discard: [],
};
const scope = tableDraftKey("deck", seat);
const key = roundPromptKey(deck, [seat], scope)!;
const act = vi.fn<CardAction>(async () => false);
const close = vi.fn();
const storage = new Map<string, string>();
let blocked = false;
beforeEach(() => {
  vi.clearAllMocks();
  storage.clear();
  blocked = false;
  vi.stubGlobal("window", { localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem(key: string) {
      if (blocked) throw new Error("Storage blocked");
      storage.delete(key);
    },
  } });
});
afterEach(() => { vi.unstubAllGlobals(); });

// Each render opens a separate copy, just like reopening the tray or using a second tab.
function open() {
  let tree!: ReactNode;
  function Probe() {
    tree = RoundSetup({ deck, busy: false, act, close, promptKey: key });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  type Control = {
    children?: ReactNode; "aria-label"?: string; value?: string;
    onClick?(): void; onChange?(event: { target: { value: string } }): void;
  };
  const buttons = new Map<string, Control>();
  let prompt!: Control;
  function visit(node: ReactNode) {
    Children.forEach(node, (item) => {
      if (!isValidElement<Control>(item)) return;
      if (item.type === "input") prompt = item.props;
      else if (item.type === "button") buttons.set(item.props["aria-label"] ?? String(item.props.children), item.props);
      else visit(item.props.children);
    });
  }
  visit(tree);
  return {
    prompt: prompt.value,
    edit: (value: string) => prompt.onChange!({ target: { value } }),
    click: (label: string) => buttons.get(label)!.onClick!(),
  };
}

it("keeps only prompt text on close and scopes recovery to a live manager, deck and audience", () => {
  open().edit("  What did you overhear?  ");
  open().click("Close round setup");
  expect(open().prompt).toBe("  What did you overhear?  ");
  expect([...storage.keys()]).toEqual([key]);
  expect(readLocalDraft(key)).toBe("  What did you overhear?  ");
  expect(act).not.toHaveBeenCalled();
  expect(roundPromptKey({ ...deck, visibility: "public" }, [seat], scope)).not.toBe(key);
  expect(roundPromptKey({ ...deck, id: "other" }, [seat], scope)).not.toBe(key);
  expect(roundPromptKey({ ...deck, viewerUserId: "other" }, [seat], scope)).toBeUndefined();
  expect(roundPromptKey(deck, [{ ...seat, createdAt: "2" }], scope)).toBeUndefined();
  expect(roundPromptKey(deck, [{ ...seat, permissions: ["campaign.read"] }], scope)).toBeUndefined();
  expect(roundPromptKey(deck, [seat])).toBeUndefined();
});

it("keeps a blocked discard open and only closes after removing the reviewed prompt", () => {
  open().edit("A secret?");
  blocked = true;
  open().click("Discard prompt");
  expect(close).not.toHaveBeenCalled();
  expect(open().prompt).toBe("A secret?");
  blocked = false;
  open().click("Discard prompt");
  expect(close).toHaveBeenCalledOnce();
  expect(storage.size).toBe(0);
  expect(act).not.toHaveBeenCalled();
});

it("waits for confirmation before removing the submitted prompt and protects newer writing", () => {
  open().edit("  A secret? ");
  open().click("Start blind round");
  expect(act).toHaveBeenCalledWith({ type: "round.start", prompt: "A secret?" }, deck.updatedAt, expect.any(Function));
  expect(open().prompt).toBe("  A secret? ");
  const confirm = act.mock.calls[0]![2]!;
  open().edit("New question");
  expect(confirm()).toBe(false);
  expect(open().prompt).toBe("New question");
  open().click("Start blind round");
  expect(act.mock.calls[1]![2]!()).toBe(true);
  expect(storage.size).toBe(0);
});

it("refuses a stale start or discard and never interprets stored play data as a prompt", () => {
  open().edit("Old question");
  const old = open();
  open().edit("Changed elsewhere");
  old.click("Start blind round");
  old.click("Discard prompt");
  expect(open().prompt).toBe("Changed elsewhere");
  expect(close).not.toHaveBeenCalled();
  writeLocalDraft(key, { hand: deck.hand });
  const invalid = open();
  expect(invalid.prompt).not.toContain("The Witness");
  invalid.click("Start blind round");
  expect(act).not.toHaveBeenCalled();
});
