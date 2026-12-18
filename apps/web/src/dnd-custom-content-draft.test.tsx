import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { builderDraftKey } from "./dnd-builder-inputs.js";
import {
  blankCustomInput, defaultDndCustomContentDraft, dndCustomContentKinds, prepareCustomContent,
  storedCustomInput, validCustomInput
} from "./dnd-custom-content-draft.js";
import { DndCustomContentPanel } from "./dnd-custom-content-panel.js";
import { readLocalDraft, writeLocalDraft } from "./local-draft-storage.js";
import { createDeviceDraft } from "./use-device-draft.js";

const seat: CampaignMemberInfo = {
  id: "member", role: "gm", campaignId: "campaign", userId: "user", active: true,
  permissions: ["campaign.read", "campaign.update"], createdAt: "first", updatedAt: "current",
  user: { id: "user", displayName: "GM", email: "gm@example.com" }
};
const key = builderDraftKey("dnd-custom-content", seat.campaignId, seat)!;
const storage = new Map<string, string>();
beforeEach(() => {
  storage.clear();
  vi.stubGlobal("window", { localStorage: {
    getItem: (id: string) => storage.get(id) ?? null,
    setItem: (id: string, value: string) => { storage.set(id, value); },
    removeItem: (id: string) => { storage.delete(id); }
  } });
});
afterEach(() => vi.unstubAllGlobals());

function render(member?: CampaignMemberInfo) {
  return renderToStaticMarkup(<DndCustomContentPanel campaignId={seat.campaignId} seat={member} campaignUpdatedAt="campaign-revision"
    onMutation={() => undefined} onStatus={() => undefined} />);
}

describe("custom content draft recovery", () => {
  it("retains the same structured preview payload for every builder's defaults", () => {
    for (const kind of dndCustomContentKinds) {
      const form = blankCustomInput(kind);
      expect(validCustomInput(form)).toBe(true);
      expect(prepareCustomContent(form)).toEqual({ payload: defaultDndCustomContentDraft(kind), issues: [] });
    }
  });

  it("restores only the same editor's new draft, without caching a preview or license link", () => {
    const draft = blankCustomInput("spell");
    draft.name = "A private working title";
    draft.data.description = "Ashes settle. ".repeat(520);
    draft.license.url = "https://example.com/license?private=1";
    draft.license.attribution = "The GM";
    const saved = storedCustomInput(draft)!;
    expect(saved.license).toMatchObject({ attribution: "The GM" });
    expect(saved.license).not.toHaveProperty("url");
    expect(prepareCustomContent(saved).issues).toMatchObject([{ path: "license.url" }]);
    expect(prepareCustomContent(draft).payload.license.url).toBe(draft.license.url);
    writeLocalDraft(key, saved);
    const previous = storage.get(key);
    const markup = render(seat);
    expect(markup).toContain("Draft restored from this device.");
    expect(markup).toContain("Continue without a URL");
    expect(markup).toContain(draft.data.description);
    expect(markup).not.toContain("Custom content preview");
    expect(markup).not.toContain("example.com/license");
    expect(render()).not.toContain(draft.name);
    expect(render({ ...seat, permissions: ["campaign.read"] })).not.toContain(draft.name);
    expect(render({ ...seat, updatedAt: "replacement" })).not.toContain(draft.name);
    expect(storage.get(key)).toBe(previous);
  });

  it("rejects unrecognized fields, invalid nested controls, links and oversized recovery data", () => {
    const spell = blankCustomInput("spell");
    for (const extra of [
      { preview: true }, { kind: "class" }, { itemId: "secret" }, { name: "file:///tmp/private" },
      { license: { name: "Private", usage: "srd" } }, { license: { ...spell.license, url: "other" } },
      { data: { ...spell.data, monsterVariant: {} } }, { data: { ...spell.data, level: Infinity } },
      { data: { ...spell.data, classes: ["wizard"] } }, { data: { ...spell.data, description: "x".repeat(32_769) } },
      { data: { ...spell.data, school: "invalid" } }, { data: { ...spell.data, components: { verbal: true, somatic: "yes" } } }
    ]) expect(validCustomInput({ ...spell, ...extra })).toBe(false);
    const monster = blankCustomInput("monster");
    for (const extra of [{ actions: "x".repeat(420_001) }, { speed: { walk: 30, fly: 60 } }, { abilities: {} }]) {
      expect(validCustomInput({ ...monster, data: { ...monster.data, ...extra } })).toBe(false);
    }
    writeLocalDraft(key, { ...spell, name: "Do not reveal", preview: true });
    expect(render(seat)).not.toContain("Do not reveal");
    expect(readLocalDraft(key)).toMatchObject({ name: "Do not reveal" });
  });

  it("preserves unfinished lines, requires a correction and parses lists only when reviewed", () => {
    const draft = blankCustomInput("monster");
    draft.data.actions = "Claw: Slash\n\nSwoop:";
    draft.data.languages = "Common, Giant, ";
    writeLocalDraft(key, storedCustomInput(draft));
    const markup = render(seat);
    expect(markup).toContain("Claw: Slash\n\nSwoop:");
    expect(markup).toContain("Common, Giant, ");
    expect(prepareCustomContent(draft).issues[0]).toMatchObject({ path: "data.actions", message: expect.stringContaining("line 3") });
    draft.data.actions += " Dive";
    const review = prepareCustomContent(draft);
    expect(review.issues).toEqual([]);
    expect(review.payload.data).toMatchObject({
      actions: [{ name: "Claw", description: "Slash" }, { name: "Swoop", description: "Dive" }],
      languages: ["Common", "Giant"]
    });
    expect(draft.data.languages).toBe("Common, Giant, ");
    const subclass = blankCustomInput("subclass");
    subclass.data.features = "3 | Dawn | Rise\n7 | ";
    expect(prepareCustomContent(subclass).issues[0]?.path).toBe("data.features");
    const existing = defaultDndCustomContentDraft("monster");
    existing.data.actions = [{ name: "Claw", description: "Slash", attackBonus: 5 }];
    expect(prepareCustomContent(existing).payload.data.actions).toEqual(existing.data.actions);
    expect(storedCustomInput(existing)).toBeUndefined();
  });

  it("does not consume newer writing or another tab's work on a late creation response", () => {
    const blank = blankCustomInput("monster");
    const open = () => createDeviceDraft(key, blank, validCustomInput, storedCustomInput);
    const editor = open();
    editor.setValue({ ...blank, name: "First version" });
    const submitted = editor.snapshot();
    editor.setValue({ ...submitted.value, name: "Second version" });
    editor.reset(blank, submitted);
    expect(open().snapshot().value.name).toBe("Second version");
    const other = open();
    other.setValue({ ...blank, name: "Third version" });
    editor.reset(blank, editor.snapshot());
    expect(editor.snapshot().status).toBe("conflict");
    expect(open().snapshot().value.name).toBe("Third version");
    other.reset(blank, other.snapshot());
    expect(storage.has(key)).toBe(false);
  });
});
