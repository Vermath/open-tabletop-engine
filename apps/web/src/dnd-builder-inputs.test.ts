import { describe, expect, it } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { builderDraftKey, formatList, formatNamed, parseList, parseNamedFeatures, unparsedLines } from "./dnd-builder-inputs.js";

describe("D&D builder inputs", () => {
  it("isolates new work by editor, table and active grant with both required permissions", () => {
    const seat: CampaignMemberInfo = {
      id: "seat", campaignId: "campaign", userId: "editor", role: "gm", active: true,
      createdAt: "created", updatedAt: "updated", permissions: ["campaign.read", "campaign.update"],
      user: { id: "editor", displayName: "GM", email: "gm@example.com" }
    };
    const key = (member?: CampaignMemberInfo) => builderDraftKey("dnd-custom-content", "campaign", member);
    expect(key(seat)).toContain("otte:draft:dnd-custom-content:v1:");
    expect(key()).toBeUndefined();
    expect(key({ ...seat, active: false })).toBeUndefined();
    expect(key({ ...seat, campaignId: "other" })).toBeUndefined();
    expect(key({ ...seat, userId: "other" })).toBeUndefined();
    expect(key({ ...seat, updatedAt: "" })).toBeUndefined();
    expect(key({ ...seat, permissions: ["campaign.read"] })).toBeUndefined();
    expect(key({ ...seat, permissions: ["campaign.update"] })).toBeUndefined();
    expect(key({ ...seat, role: "assistant_gm" })).not.toBe(key(seat));
    expect(key({ ...seat, updatedAt: "reassigned" })).not.toBe(key(seat));
    expect(builderDraftKey("dnd-monster-template", seat.campaignId, seat)).not.toBe(key(seat));
  });

  it("retains separators and unfinished lines and pinpoints incomplete rows during review", () => {
    const raw = "Dash: Double speed: once.\r\n\r\nGuard:\r\nFirst wor";
    expect(formatNamed(raw)).toBe(raw);
    expect(unparsedLines(raw, parseNamedFeatures)).toEqual([3, 4]);
    expect(formatNamed(parseNamedFeatures(raw))).toBe("Dash: Double speed: once.");
    expect(formatList("Common, ")).toBe("Common, ");
    expect(formatList(parseList("Common, \nElvish, Common"))).toBe("Common, Elvish");
  });
});
