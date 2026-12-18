import { afterEach, describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { builderDraftKey } from "./dnd-builder-inputs.js";
import {
  baseReference, emptyTemplate, emptyVariant, monsterChoices, validTemplateInput, validVariantInput,
  type TemplateInput, type VariantInput,
} from "./dnd-monster-draft.js";
import { reviewedOverrides } from "./dnd-monster-variant-panel.js";
import { createDeviceDraft } from "./use-device-draft.js";

const seat: CampaignMemberInfo = {
  campaignId: "table", id: "seat", userId: "author", active: true, role: "gm", updatedAt: "grant", createdAt: "join",
  permissions: ["campaign.read", "campaign.update"], user: { id: "author", displayName: "Author", email: "gm@example.test" },
};
const base = { kind: "campaign" as const, id: "wolf", version: "2", name: "Private source", data: { hitPoints: 36 } };
const template = { id: "storm", version: "1" };
const variant: VariantInput = {
  ...emptyVariant, identity: { ...emptyVariant.identity, name: "Storm hound" },
  base: baseReference(base), template, overrides: { traits: "Howl: Calls an ally\nSpark:", languages: "Common, " },
};

afterEach(() => vi.unstubAllGlobals());

describe("private monster workshop drafts", () => {
  it("recovers raw new work independently and a late save leaves later edits intact", () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    } });
    const open = (member = seat) => createDeviceDraft<VariantInput | undefined>(
      builderDraftKey("dnd-monster-variant", "table", member), undefined, validVariantInput);
    const newTemplate = createDeviceDraft<TemplateInput | undefined>(
      builderDraftKey("dnd-monster-template", "table", seat), undefined, validTemplateInput);
    const editor = open();
    expect(storage.size).toBe(0);
    editor.setValue(variant);
    newTemplate.setValue({ ...emptyTemplate, overrides: { actions: "Bite | action | 4 | " } });
    expect(storage.size).toBe(2);
    expect([...storage.values()].join("")).not.toMatch(/Private source|hitPoints|permissions|preview/);
    expect(open().snapshot()).toEqual({ value: variant, status: "restored" });
    expect(open({ ...seat, updatedAt: "new grant" }).snapshot().value).toBeUndefined();
    const reviewed = editor.snapshot();
    editor.setValue({ ...variant, overrides: { traits: "Howl: Original\nSpark: Newer" } });
    editor.reset(undefined, reviewed);
    expect(open().snapshot().value?.overrides.traits).toContain("Newer");
    editor.reset(undefined, editor.snapshot());
    expect(open().snapshot().value).toBeUndefined();
    expect(storage.size).toBe(1);
    expect(newTemplate.snapshot().value?.overrides.actions).toBe("Bite | action | 4 | ");
  });

  it("requires the same available base and template versions without silently switching choices", () => {
    const other = { ...base, kind: "bundled" as const };
    const current = { ...template, name: "Current template" };
    expect(monsterChoices(variant, [other, base], [current])).toEqual({ base, template: current, missingBase: false, missingTemplate: false });
    expect(monsterChoices(variant, [other, { ...base, version: "3" }], [{ ...current, version: "2" }]))
      .toEqual({ base: undefined, template: undefined, missingBase: true, missingTemplate: true });
    expect(monsterChoices(variant, [], []).missingTemplate).toBe(true);
    expect(monsterChoices({ ...variant, base: undefined }, [other], []).missingBase).toBe(true);
    expect(monsterChoices(undefined, [other], []).base).toBe(other);
  });

  it("rejects private source records, preview state, malformed fields and uploads on restore", () => {
    expect(validVariantInput(variant)).toBe(true);
    for (const change of [
      { base }, { base: { ...variant.base, version: "" } }, { template: { ...template, overrides: {} } },
      { preview: true }, { permissions: ["campaign.update"] }, { identity: { ...variant.identity, data: {} } },
      { identity: { ...variant.identity, license: { usage: "srd", name: "Private" } } },
    ]) expect(validVariantInput({ ...variant, ...change })).toBe(false);
    for (const overrides of [
      { unsupported: "value" }, { hitPoints: "NaN" }, { traits: [{}] }, { size: "invalid" }, { actions: "blob:source" },
      { manualAdjudication: "data:image/png;base64,AA==" }, { manualAdjudication: "A".repeat(32_769) },
    ]) {
      expect(validVariantInput({ ...variant, overrides })).toBe(false);
      expect(validTemplateInput({ ...emptyTemplate, overrides })).toBe(false);
    }
    expect(validTemplateInput({ ...emptyTemplate, id: "shared" })).toBe(false);
  });

  it("keeps unfinished lines available and reports them before converting the complete input for review", () => {
    const draft = { ...emptyTemplate, overrides: {
      speed: "walk: 30\nfly:", traits: "Howl: Once per turn\n\nClaw:", actions: "Bite | action | 4",
    } };
    expect(validTemplateInput(draft)).toBe(true);
    expect(reviewedOverrides(draft.overrides).issues).toMatchObject([
      { path: "speed", message: expect.stringContaining("line 2") },
      { path: "traits", message: expect.stringContaining("line 3") },
      { path: "actions", message: expect.stringContaining("line 1") },
    ]);
    const source = { actions: [{ name: "Claw", description: "Use 1 | 2 per day." }], alignment: "Neutral" };
    expect(reviewedOverrides({ alignment: "", speed: "walk: 30\nfly: 60", initiative: "-1", traits: "Howl: Once per turn" }, source))
      .toEqual({ issues: [], overrides: { actions: source.actions, speed: { walk: 30, fly: 60 }, initiative: -1,
        traits: [{ name: "Howl", description: "Once per turn" }] } });
    expect(source.alignment).toBe("Neutral");
  });
});
