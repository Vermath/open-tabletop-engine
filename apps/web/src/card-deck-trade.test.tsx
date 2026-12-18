import type { CardDeck, CardDeckTrade } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { playingSeats } from "./card-deck-controls.js";
import { OfferTrade, TradeReview } from "./card-deck-trade.js";
import { choice, openingDeck, tradeNeedsAnswer, validDeckChoice } from "./table-collection-preferences.js";

const deck: CardDeck = {
  name: "Oracles", visibility: "public", allowPlayerDraw: false, back: "jade", id: "deck",
  campaignId: "camp", viewerUserId: "me", kind: "custom", drawCount: 0, size: 2,
  createdAt: "0", updatedAt: "1", handCounts: [{ userId: "me", count: 1 }, { userId: "them", count: 1 }],
  hand: [{ id: "mine", face: { symbol: "eye", name: "The Witness" } }], table: [], discard: [],
};
const offer = { id: "one", role: "sender", partnerUserId: "them", yourCardId: "mine" } satisfies CardDeckTrade;
const invite = { id: "two", role: "recipient", partnerUserId: "them",
  theirFace: { name: "Lookout", symbol: "eye", text: "Read the sky" } } satisfies CardDeckTrade;
const props = { close: vi.fn(), act: vi.fn(), busy: false };
function review(...trades: CardDeckTrade[]) {
  return renderToStaticMarkup(<TradeReview {...props} name={() => "Robin"} deck={{ ...deck, trades }} />);
}

describe("private trade review", () => {
  it("identifies duplicate recipients and limits sending to a fresh preview", () => {
    const member = (id: string) => ({
      campaignId: "camp", active: true, role: "player", user: { id, displayName: "Robin" },
      permissions: ["campaign.read", "chat.read", "chat.write", "dice.roll"],
    } as CampaignMemberInfo);
    const seats = playingSeats(deck, [member("one"), member("two")]);
    expect(seats.map((row) => row.name)).toEqual(["Robin (one)", "Robin (two)"]);
    const view = (revision: string, partner?: { id: string; name: string }) => renderToStaticMarkup(
      <OfferTrade {...props} partner={partner} deck={deck} cardId="mine" revision={revision} back={vi.fn()} />,
    );
    expect(view("1", seats[1])).toContain("Offer The Witness to Robin (two)?");
    expect(view("1", seats[1])).toContain("Send offer");
    expect(view("0", seats[1])).not.toContain("Send offer");
    expect(view("1")).not.toContain("Send offer");
    expect(props.act).not.toHaveBeenCalled();
  });

  it("shows an explicit choice with no prefilled return card and reserves acceptance for the sender", () => {
    const invited = review(invite);
    expect(invited).toContain("Read the sky");
    expect(invited).toContain("Decline trade");
    expect(invited).toContain("Choose one card");
    expect(invited).toMatch(/disabled=""[^>]*>Offer return card/);
    expect(invited).not.toContain("Accept trade");
    expect(review(offer)).toContain("Waiting for Robin");
    expect(review(offer)).not.toContain("Accept trade");
    const returned = review({ ...invite, yourCardId: "mine" });
    expect(returned).toContain("Cancel trade");
    expect(returned).not.toContain("Accept trade");
    const paired = review({ ...offer, theirFace: invite.theirFace });
    expect(paired).toContain("Accept trade");
    expect(paired).toContain("Read the sky");
    expect(paired).toContain("The Witness");
    expect(review()).toContain("This trade closed");
    expect(props.act).not.toHaveBeenCalled();
  });

  it("picks an actionable offer ahead of the saved deck without storing it or sharing a card twice", () => {
    const waiting = { ...deck, id: "waiting", trades: [offer] };
    const actionable = { ...deck, trades: [invite] };
    const saved = choice(waiting);
    expect(tradeNeedsAnswer(offer)).toBe(false);
    expect(tradeNeedsAnswer({ ...offer, theirFace: invite.theirFace })).toBe(true);
    expect(tradeNeedsAnswer({ ...invite, yourCardId: "mine" })).toBe(false);
    expect(openingDeck([waiting, actionable], saved)).toEqual(choice(deck));
    expect(validDeckChoice(actionable)).toBe(false);
    expect(validDeckChoice({ ...choice(deck), trades: [invite] })).toBe(false);
    expect(review({ ...offer, partnerUserId: "third" }, invite)).toContain("All your cards are already offered");
  });
});
