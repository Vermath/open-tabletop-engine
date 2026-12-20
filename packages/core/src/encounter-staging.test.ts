import { describe, expect, it } from "vitest";
import { campaignSurpriseEnabled } from "./encounter-staging.js";

describe("surprise initiative", () => {
  const profile = { profileId: "custom", rulesVersion: "1" };
  it("preserves the default when a custom profile only changes other rules", () => {
    expect(campaignSurpriseEnabled({})).toBe(true);
    expect(campaignSurpriseEnabled({ rulesProfile: { ...profile, toggles: { "combat.flanking": true } } })).toBe(true);
  });
  it.each([false, true])("respects the explicit setting %s", (enabled) => {
    expect(campaignSurpriseEnabled({ rulesProfile: { ...profile, toggles: { "initiative.surprise": enabled } } })).toBe(enabled);
  });
});
