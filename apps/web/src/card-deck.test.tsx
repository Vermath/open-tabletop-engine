import type { CardDeck, CustomCard } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { CardArt, cardSymbols } from "./card-deck-art.js";
import { playingSeats } from "./card-deck-controls.js";
import { CardDeckEditor, initialDeck, validDeckDraft } from "./card-deck-editor.js";
import { CardDeckLauncher } from "./card-deck-launcher.js";
import { exportCardPreset, maxPresetBytes, parseCardPreset, validCard } from "./card-deck-preset.js";
import { storyCards, storyPrompts } from "./card-deck-stories.js";
import { CardTable } from "./card-deck-table.js";
import { createCollectionDraft } from "./collection-create-draft.js";
import { choice, matchingChoice, openingDeck, validDeckChoice } from "./table-collection-preferences.js";

const deck: CardDeck = {
  name: "Oracles", visibility: "public", allowPlayerDraw: false, back: "jade", id: "deck",
  campaignId: "camp", viewerUserId: "me", kind: "custom", drawCount: 1, size: 4,
  createdAt: "0", updatedAt: "1", handCounts: [{ userId: "me", count: 1 }, { userId: "them", count: 1 }],
  hand: [{ id: "private", face: { symbol: "eye", name: "The Witness" } }],
  table: [{ id: "blind", userId: "them" }], discard: [],
};
const player = {
  campaignId: "camp", active: true, role: "player", user: { id: "me", displayName: "Player" },
  permissions: ["campaign.read", "chat.read", "chat.write", "dice.roll"],
} as CampaignMemberInfo;

describe("card art, seats and editor", () => {
  it("remembers only the chosen deck reference, prefers live blind rounds and requires reselecting a reclassified deck", () => {
    const alternative = { ...deck, id: "next", hand: [] };
    const saved = choice(alternative);
    expect(saved).toEqual({ id: "next", visibility: "public" });
    expect(validDeckChoice(saved)).toBe(true);
    expect(validDeckChoice(alternative)).toBe(false);
    expect(validDeckChoice({ ...saved, hand: [] })).toBe(false);
    expect(validDeckChoice({ ...saved, id: "A card name" })).toBe(false);
    expect(openingDeck([alternative, deck], null)).toEqual(choice(deck));
    expect(openingDeck([deck, alternative], saved)).toEqual(saved);
    const active = { ...deck, round: { phase: "choosing" as const, prompt: "Where?", answerCount: 0 } };
    expect(openingDeck([alternative, active], saved)).toEqual(choice(deck));
    expect(matchingChoice([deck], saved)).toBeUndefined();
    expect(matchingChoice([{ ...alternative, visibility: "gm_only" }], saved)).toBeUndefined();
    expect(matchingChoice([deck, alternative], saved)).toBe(alternative);
  });

  it("renders only eligible blind round controls, private choices and the one named favorite", () => {
    const render = (round: CardDeck["round"], canManage = false, canPlay = true) => renderToStaticMarkup(
      <CardTable deck={{ ...deck, round }} members={[player]} busy={false} canManage={canManage} canPlay={canPlay} status="" act={vi.fn()} />
    );
    const choosing = { phase: "choosing", prompt: "<What changed?>", answerCount: 1, selectedCardId: "private", choiceUpdatedAt: "1" } as const;
    const mine = render(choosing);
    expect(mine).toContain("&lt;What changed?&gt;");
    expect(mine).toContain("Your answer · The Witness");
    expect(mine).toContain("Withdraw answer");
    expect(mine).not.toMatch(/Reveal answers|Choose favorite|Cancel round|Play face up/);
    expect(render(choosing, false, false)).not.toMatch(/The Witness|Withdraw answer|Your answer choices/);
    expect(render(choosing, true)).toContain("Reveal answers");
    const shown: CardDeck["round"] = { phase: "revealed", prompt: "A rumor?", answers: [
      { id: "answer", face: { name: "New name", text: "Read aloud", symbol: "crown" } },
    ] };
    const table = render(shown);
    expect(table).toContain("Read aloud");
    expect(table).not.toMatch(/The Witness|answer choices|Choose favorite|story point/);
    expect(render(shown, true)).toContain("Choose favorite 1 · New name");
    const awarded = render({ ...shown, winner: { answerId: "answer", userId: "me" } }, true);
    expect(awarded).toContain("You earned one story point");
    expect(awarded).not.toContain("Choose favorite");
  });

  it("supplies 24 distinct portable story seeds and valid opt-in prompts", () => {
    expect(storyCards.every(validCard)).toBe(true);
    expect(new Set(storyCards.map((card) => card.name)).size).toBe(24);
    expect(storyPrompts.every((prompt) => prompt.length && prompt.length <= 180)).toBe(true);
    expect(parseCardPreset(exportCardPreset(storyCards, "csv"), "csv")).toEqual(storyCards);
  });

  it("renders all face styles and avoids showing a hidden seat's card details in the board or launcher", () => {
    for (const symbol of cardSymbols) {
      const custom = renderToStaticMarkup(<CardArt face={{ symbol, name: "<card>" }} back="slate" />);
      expect(custom).toContain("&lt;card&gt;");
      expect(custom).toContain("lucide-");
    }
    expect(renderToStaticMarkup(<CardArt face={{ suit: "hearts", rank: "Q", name: "Queen" }} back="jade" />)).toContain("var(--card-garnet)");
    const props = { deck, canManage: false, canPlay: false, members: [player], busy: false, act: vi.fn(), status: "" };
    const watcher = renderToStaticMarkup(<CardTable {...props} />);
    expect(watcher).toContain("Face-down card");
    expect(watcher).not.toContain("The Witness");
    expect(watcher).not.toContain("Your hand");
    expect(renderToStaticMarkup(<CardDeckLauncher {...props} decks={[]} mutate={vi.fn()} />)).toBe("");
    const seat = renderToStaticMarkup(<CardTable {...props} canPlay />);
    expect(seat).toContain("The Witness");
    expect(seat).toContain("GM deals");
    expect(seat).not.toContain(">Draw<");
  });

  it("requires a playable seat, enforces visibility and keeps changed drafts from being submitted", () => {
    const members: CampaignMemberInfo[] = [player, { ...player, active: false }, { ...player, campaignId: "another" },
      { ...player, permissions: ["campaign.read", "chat.read"] }, { ...player, permissions: [...player.permissions, "campaign.update"], user: { ...player.user, id: "manager" } }];
    expect(playingSeats(deck, members).map((seat) => seat.id)).toEqual(["me", "manager"]);
    expect(playingSeats({ ...deck, visibility: "gm_only" }, members).map((seat) => seat.id)).toEqual(["manager"]);
    const stale = renderToStaticMarkup(<CardDeckEditor source={deck} latest={{ ...deck, updatedAt: "2" }} busy={false} submit={vi.fn()} cancel={vi.fn()} />);
    expect(stale).toContain("Recall all cards");
    expect(stale).toContain("This deck changed");
    expect(stale).toMatch(/type="submit"[^>]*disabled/);
  });

  it("projects only editable design fields, even when cards carry extra runtime identifiers", () => {
    const cards = [{ name: "Omen", symbol: "eye" as const, copies: 4, text: "Look ahead", id: "secret-card" }];
    const contents = { kind: "custom" as const, cards, order: [3, 2, 1, 0] };
    const design = initialDeck({ ...deck, contents, scores: [{ userId: "them", points: 3 }] });
    expect(design).toEqual({
      name: "Oracles", back: "jade", visibility: "public", allowPlayerDraw: false,
      contents: { kind: "custom", cards: [{ name: "Omen", symbol: "eye", copies: 4, text: "Look ahead" }] },
    });
    expect(validDeckDraft(design)).toBe(true);
    expect(validDeckDraft({ ...design, handCounts: deck.handCounts })).toBe(false);
    expect(validDeckDraft({ ...design, contents: { kind: "custom", cards } })).toBe(false);
    expect(validDeckDraft({ ...design, contents: { ...design.contents, order: [] } })).toBe(false);
    const standard = { kind: "standard" as const, jokers: false, drawn: ["hidden"] };
    expect(initialDeck({ ...deck, kind: "standard", contents: standard }).contents).toEqual({ kind: "standard", jokers: false });
  });

  it("allows an in-memory rename on the original revision when storage is full", () => {
    const source: CardDeck = { ...deck, updatedAt: "2026-12-05T12:00:00Z",
      contents: { kind: "custom", cards: [{ name: "Omen", symbol: "eye", copies: 4 }] } };
    vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem: () => { throw new Error("No space"); } } });
    try {
      const edit = createCollectionDraft("scope", () => initialDeck(source), validDeckDraft, source);
      const input = { ...initialDeck(source), name: "New name" };
      edit.update(edit.editor.snapshot().value, input);
      const active = edit.editor.snapshot();
      expect(active).toEqual({ status: "failed", value: { expectedUpdatedAt: source.updatedAt, input } });
      expect(edit.prepareEdit(active.value)).toBe(true);
    } finally { vi.unstubAllGlobals(); }
  });

  it("reserves space for every unfinished card before enabling another design", () => {
    const cards: CustomCard[] = Array.from({ length: 200 }, (_, i) => ({ name: "Card " + i, symbol: "eye", copies: i === 199 ? 0 : 1 }));
    const source: CardDeck = { ...deck, drawCount: 200, size: 200, contents: { kind: "custom", cards } };
    const editor = renderToStaticMarkup(<CardDeckEditor source={source} latest={source} busy={false} submit={vi.fn()} cancel={vi.fn()} />);
    expect(editor).toContain("200 / 200 cards");
    expect(editor).toMatch(/<button class="ghost-button" type="button" disabled[^>]*><svg[^>]*lucide-plus/);
    expect(validDeckDraft(initialDeck(source))).toBe(true);
  });

  it("keeps an unfinished private edit readable but blocks save and deletion after a public revision", () => {
    const live: CardDeck = { ...deck, contents: { kind: "standard", jokers: false }, kind: "standard", updatedAt: "2026-12-05T12:00:00Z" };
    const input = { ...initialDeck(live), name: "GM notes", visibility: "gm_only",
      contents: { kind: "custom", cards: [{ name: "", text: "Unfinished secret", symbol: "moon", copies: 0 }] } };
    const value = { expectedUpdatedAt: "2026-12-05T11:00:00Z", input };
    const getItem = (key: string) => key === "scope:edit:deck" ? JSON.stringify({ version: 1, value }) : null;
    vi.stubGlobal("window", { localStorage: { getItem } });
    try {
      const render = (draftKey: string) => renderToStaticMarkup(
        <CardDeckEditor source={live} latest={live} draftKey={draftKey} busy={false} submit={vi.fn()} cancel={vi.fn()} />
      );
      const restored = render("scope");
      expect(restored).toContain("The live deck is public.");
      expect(restored).toContain("Unfinished secret");
      expect(restored).toContain("Download draft JSON");
      expect(restored).toContain("Discard draft");
      expect(restored).toMatch(/type="submit"[^>]*disabled/);
      expect(restored).toMatch(/class="ghost-button danger" disabled[^>]*>.*Delete deck/);
      expect(render("other")).not.toMatch(/Unfinished secret|GM notes|Download draft JSON|This deck changed/);
    } finally { vi.unstubAllGlobals(); }
  });
});

describe("custom card presets", () => {
  it("accepts text, a BOM, reordered headers, commas, double quotes and multiline card effects", () => {
    expect(parseCardPreset("Sunrise | Reveal a clue.\r\n\nMoon")).toEqual([
      { name: "Sunrise", text: "Reveal a clue.", symbol: "star", copies: 1 }, { name: "Moon", symbol: "moon", copies: 1 },
    ]);
    expect(parseCardPreset('\uFEFFcopies,symbol,name,text\r\n2,Eye,"Key, Gold","See ""all""\r\nthen choose."')).toEqual([
      { name: "Key, Gold", symbol: "eye", text: 'See "all"\nthen choose.', copies: 2 },
    ]);
  });

  it("round-trips both export formats without giving spreadsheet operators a leading position", () => {
    const cards: CustomCard[] = ["=SUM(2,3)", "'=literal", "+2", "@name", "-2", "＝1", "普通"].map((name) => ({
      name, symbol: "moon", text: 'A "night"\nwith stars\tand gold', copies: 2,
    }));
    for (const format of ["csv", "tsv"] as const) {
      const source = exportCardPreset(cards, format);
      expect(source).toContain('"\'=SUM(2,3)"');
      expect(source).not.toContain('"@name"');
      expect(parseCardPreset(source)).toEqual(cards);
    }
  });

  it("rejects partial imports, duplicate columns, broken quotes and excess counts or file sizes", () => {
    for (const input of [
      "text,copies\nX,2", "name,symbol\nSun,missing", "name,name\na,b", "name,text\nSun,night,sky",
      'name,text\na,"open', 'name,text\na,"ok"extra', 'name,text\na,bad"quote', "name,copies\na,1.5",
      "name,copies\na,200\nb,1", "name,text\n", "name,text\n,blank", "x".repeat(maxPresetBytes + 1),
    ]) expect(() => parseCardPreset(input, "csv")).toThrow();
  });
});
