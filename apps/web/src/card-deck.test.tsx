import type { CardDeck, CustomCard } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { CardArt, cardSymbols } from "./card-deck-art.js";
import { playingSeats } from "./card-deck-controls.js";
import { CardDeckEditor } from "./card-deck-editor.js";
import { CardDeckLauncher } from "./card-deck-launcher.js";
import { exportCardPreset, maxPresetBytes, parseCardPreset } from "./card-deck-preset.js";
import { CardTable } from "./card-deck-table.js";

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
