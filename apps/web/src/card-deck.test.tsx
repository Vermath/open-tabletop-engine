import type { CardDeck, CustomCard } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { CardArt, cardSymbols } from "./card-deck-art.js";
import { playingSeats } from "./card-deck-controls.js";
import { CardDeckEditor } from "./card-deck-editor.js";
import { CardDeckLauncher } from "./card-deck-launcher.js";
import { exportCardPreset, maxPresetBytes, parseCardPreset, validCard } from "./card-deck-preset.js";
import { storyCards, storyPrompts } from "./card-deck-stories.js";
import { CardTable } from "./card-deck-table.js";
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
