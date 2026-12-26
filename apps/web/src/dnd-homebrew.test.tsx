import type { Actor, Item } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDndCustomContent, dnd5eSrdSheet, planDndHomebrew } from "../../../packages/system-sdk/src/index.js";
import { actorActionOptions } from "./actor-sheet-data.js";
import { actorActionSupportsEffect } from "./actor-sheet-model.js";
import type { CampaignMemberInfo } from "./api.js";
import { swapCreatorScore } from "./character-score-state.js";
import { builderDraftKey } from "./dnd-builder-inputs.js";
import { prepareCustomContent, storedCustomInput, validCustomInput } from "./dnd-custom-content-draft.js";
import { DndCustomContentPanel, type DndCustomContentRecord } from "./dnd-custom-content-panel.js";
import { assemblyChoices, blankAssembly, homebrewRequest, validAssembly } from "./dnd-homebrew-assembly.js";
import { homebrewExample } from "./dnd-homebrew-examples.js";
import { DndHomebrewFields } from "./dnd-homebrew-fields.js";
import { characterWorkshopAllowed } from "./dnd-homebrew-grant.js";
import { DndHomebrewRules } from "./dnd-homebrew-rules.js";
import { writeLocalDraft } from "./local-draft-storage.js";

const seat: CampaignMemberInfo = {
  id: "member", role: "gm", campaignId: "campaign", userId: "user", active: true,
  permissions: ["campaign.read", "campaign.update", "actor.read", "actor.create", "actor.readPrivate", "actor.update"],
  createdAt: "first", updatedAt: "current", user: { id: "user", displayName: "GM", email: "gm@example.com" }
};
const hero: Actor = {
  id: "hero", campaignId: "campaign", systemId: "dnd-5e-srd", name: "Neva", type: "character", data: {}, permissions: {},
  createdAt: "first", updatedAt: "actor revision",
};
const kinds = ["class", "subclass", "species", "background", "feat", "item", "spell"] as const;

function library(): DndCustomContentRecord[] {
  return kinds.map((kind) => {
    const form = homebrewExample(kind)!;
    const saved = storedCustomInput(form);
    expect(saved, kind).toEqual(form);
    const restored = JSON.parse(JSON.stringify(saved));
    expect(validCustomInput(restored)).toBe(true);
    const { payload, issues } = prepareCustomContent(restored);
    expect(issues).toEqual([]);
    const item = { id: "itm_" + kind, campaignId: hero.campaignId, systemId: hero.systemId, type: kind, name: form.name,
      data: payload.data, createdAt: "first", updatedAt: kind + " revision" };
    const result = buildDndCustomContent({ id: "campaign-item:" + item.id, ...payload });
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    return { item, entry: result.entry, draft: payload };
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("campaign builders and character workshop", () => {
  it("turns all seven editable examples into one playable hero with matching actions and pinned descriptions", () => {
    const records = library();
    const draft = { ...blankAssembly(seat), name: "Neva", selected: records.map((row) => row.item.id),
      size: "small", classSkills: ["nature", "perception"] };
    draft.standardArrayAssignment = swapCreatorScore(draft.standardArrayAssignment, "wisdom", 15);
    expect(validAssembly(draft)).toBe(true);
    const selected = assemblyChoices(records, draft);
    expect(selected.blocked).toEqual(["survival", "animal-handling", "athletics"]);
    const request = homebrewRequest("campaign revision", draft, selected, [], [seat]);
    if (typeof request === "string") throw new Error(request);
    expect(request).toMatchObject({ expectedUpdatedAt: "campaign revision", target: { mode: "create", ownerUserId: "user" } });
    expect(request.target).not.toHaveProperty("templateId");
    const plan = planDndHomebrew(hero, [], request, selected.selected.map((row) => row.entry));
    expect(plan.data).toMatchObject({ class: "Lockkeeper", species: "Otterfolk", background: "Boater", attributes: { wisdom: 16 } });
    const actor = { ...hero, data: plan.data };
    const items: Item[] = plan.items.map((source, index) => ({
      ...source, id: "owned" + index, campaignId: hero.campaignId, actorId: hero.id, systemId: hero.systemId,
      createdAt: "first", updatedAt: "same",
    }));
    const rolls = dnd5eSrdSheet(actor, items).quickRolls;
    const options = actorActionOptions(actor, items, rolls);
    const feature = options.find((option) => option.label === "Sound the channel");
    expect(feature).toMatchObject({ description: expect.stringContaining("2d6+5"), actionKind: "action" });
    expect(actorActionSupportsEffect(feature)).toBe(false);
    expect(rolls.find((row) => row.id === feature?.rollId)).toMatchObject({ formula: "2d6+5" });
    expect(options.some((option) => option.label === "Slipstream")).toBe(false);
    for (const label of ["River stone Attack", "Reed spear Damage"]) {
      const action = options.find((row) => row.label === label);
      expect(rolls.find((row) => row.id === action?.rollId)).toMatchObject({ label });
    }
    const html = renderToStaticMarkup(<DndHomebrewRules actor={actor} items={items} />);
    expect(html).toContain("Campaign rules · 7");
    for (const { entry } of records) expect(html).toContain(entry.name);
    expect(html).toContain("Lockkeeper option at level 3");
    expect(renderToStaticMarkup(<DndHomebrewRules actor={{ ...hero, id: "other" }} items={items} />)).toBe("");
  });

  it("accepts unfinished typed feature rows but keeps hidden or unrecognized state out of device drafts", () => {
    const draft = homebrewExample("class")!;
    const feature = { level: 1, name: "Group signal", description: "", roll: { timing: "reaction", effect: "roll", formula: "2d" } };
    draft.data.features = [feature];
    expect(storedCustomInput(draft)).toEqual(draft);
    const markup = renderToStaticMarkup(<DndHomebrewFields kind="class" records={[]} data={draft.data} setData={vi.fn()} replaceData={vi.fn()} />);
    expect(markup).toContain("Group signal");
    expect(markup).toContain("Dice formula");
    expect(markup).toContain('value="2d"');
    draft.data.features = [{ ...feature, roll: { ...feature.roll, script: "not a rule" } }];
    expect(storedCustomInput(draft)).toBeUndefined();
    expect(homebrewExample("class")!.data.features).not.toEqual(draft.data.features);
  });

  it("uses fresh entry and actor revisions for grants and never serializes creator choices to a grant", () => {
    const records = library();
    const draft = { ...blankAssembly(seat), mode: "grant" as const, selected: ["itm_item"], actorId: hero.id, name: "Other work" };
    const request = () => homebrewRequest("campaign revision", draft, assemblyChoices(records, draft), [hero], []);
    expect(request()).toEqual({
      expectedUpdatedAt: hero.updatedAt, target: { mode: "grant", actorId: hero.id },
      entries: [{ itemId: "itm_item", updatedAt: "item revision" }],
    });
    records.find((row) => row.item.id === "itm_item")!.item.updatedAt = "new";
    expect(request()).toMatchObject({ entries: [{ updatedAt: "new" }] });
    draft.selected.push("removed");
    expect(request()).toMatch(/no longer available/);
    expect(validAssembly({ ...draft, selected: ["itm_item", "itm_item"] })).toBe(false);
    expect(validAssembly({ ...draft, reviewHash: "cached" })).toBe(false);
  });

  it("restores a workshop only for the active privileged seat with the same membership revision", () => {
    const map = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => map.set(key, value),
      removeItem: (key: string) => map.delete(key)
    } });
    writeLocalDraft(builderDraftKey("dnd-character-workshop", seat.campaignId, seat)!, { ...blankAssembly(seat), name: "Working title" });
    const render = (member: CampaignMemberInfo) => renderToStaticMarkup(<DndCustomContentPanel
      campaignId={seat.campaignId} campaignUpdatedAt="campaign revision" seat={member}
      workshop={{ members: [member], actors: [], refresh: vi.fn(), openActor: vi.fn() }} onMutation={vi.fn()} onStatus={vi.fn()} />);
    expect(render(seat)).toContain("Resume character workshop");
    expect(render({ ...seat, updatedAt: "new" })).not.toContain("Resume character workshop");
    expect(characterWorkshopAllowed({ ...seat, active: false })).toBe(false);
    expect(render({ ...seat, permissions: seat.permissions.filter((value) => value !== "actor.readPrivate") })).not.toContain("character workshop");
  });
});
