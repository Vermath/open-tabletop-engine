import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CharacterPlan, CharacterPlanChoices } from "@open-tabletop/api-contracts";
import { dnd5eSrdCharacterOrigins, dnd5eSrdCharacterTemplates, dnd5eSrdValidateLevelOneCharacterCreation } from "../../../packages/system-sdk/src/index.js";
import type { CampaignMemberInfo } from "./api.js";
import { characterDraftKey, characterDraftStore } from "./character-draft-store.js";
import { playerCreator } from "./player-character.js";
import type { Campaign } from "@open-tabletop/core";
import { CharacterCreatorDialog, validateCharacterCreatorInput } from "./character-creator-dialog.js";
import { suggestCharacter } from "./character-recommendations.js";
import { parseCharacterPlan, planChoices, planDraft, planEditor, portablePlan, sendCharacterPlan } from "./character-plan.js";
import { localDraftKey, writeLocalDraft } from "./local-draft-storage.js";

const templates = dnd5eSrdCharacterTemplates();
const origins = dnd5eSrdCharacterOrigins();
const seat: CampaignMemberInfo = {
  id: "seat", active: true, campaignId: "campaign", userId: "player", user: { id: "player", displayName: "River", email: "river@example.test" },
  role: "player", permissions: ["campaign.read", "actor.read", "actor.updateOwned"],
  createdAt: "2026-05-10T00:00:00Z", updatedAt: "2026-05-11T00:00:00Z",
};
const identity = { ownerUserId: seat.userId, name: "Juniper" };
const build = suggestCharacter("wizard", origins, identity)!;
const choices = planChoices("wizard", build)!;
const original: CharacterPlan = { id: "plan", userId: seat.userId, choices, status: "sent", updatedAt: seat.updatedAt };

describe("character plans", () => {
  it("offers direct creation only for the current eligible player and isolates the new draft from plans", () => {
    const campaign: Campaign = {
      id: seat.campaignId, ownerUserId: "gm", name: "Harbor", description: "", defaultSystemId: "dnd-5e-srd",
      visibility: "private", createdAt: seat.createdAt, updatedAt: seat.updatedAt,
    };
    const available = (member = seat) => playerCreator(campaign, seat.userId, member, campaign.defaultSystemId, []);
    expect(available()).toBeUndefined();
    campaign.characterReviewPolicy = { mode: "optional", updatedAt: seat.updatedAt, updatedByUserId: "gm",
      playerCreation: { startingLevel: 3, useOfferedPositions: false } };
    const direct = available()!;
    expect(direct).toMatchObject({ startingLevel: 3, positions: false, binding: {
      memberId: seat.id, memberUpdatedAt: seat.updatedAt, policyUpdatedAt: seat.updatedAt,
    } });
    expect(direct.key).not.toBe(characterDraftKey(seat, true));
    expect(available({ ...seat, role: "observer" })).toBeUndefined();
    expect(available({ ...seat, active: false })).toBeUndefined();
    expect(available({ ...seat, permissions: ["campaign.read", "actor.read"] })).toBeUndefined();
    expect(playerCreator(campaign, "other", seat, campaign.defaultSystemId, [])).toBeUndefined();
    expect(playerCreator(campaign, seat.userId, seat, "other-system", [])).toBeUndefined();
    campaign.characterReviewPolicy.playerCreation!.useOfferedPositions = true;
    expect(available()).toBeUndefined();
    const boardSeat = { ...seat, permissions: [...seat.permissions, "scene.read", "token.read"] } satisfies CampaignMemberInfo;
    expect(available(boardSeat)?.positions).toBe(true);
    campaign.characterReviewPolicy.mode = "required";
    expect(available(boardSeat)).toBeUndefined();
  });

  it("keeps drafts separate across seat and account changes without migrating a previous creator draft", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
    };
    expect(characterDraftKey(seat)).toBeUndefined();
    const draft = planDraft(choices, seat.userId);
    writeLocalDraft(localDraftKey("character-creator", seat.campaignId, seat.userId), draft, storage);
    const editor = characterDraftStore(seat, storage, true);
    expect(editor.initial.status).toBe("missing");
    expect(editor.change(draft)).toBe("saved");
    expect(characterDraftStore(seat, storage, true).initial).toMatchObject({ status: "ready", value: draft });
    for (const change of [{ role: "observer" }, { active: false }, { userId: "peer", user: { ...seat.user, id: "peer" } },
      { id: "new" }, { campaignId: "other" }, { permissions: ["actor.read", "campaign.read"] }] satisfies Partial<CampaignMemberInfo>[]) {
      expect(characterDraftStore({ ...seat, ...change }, storage, true).initial.status).toBe("missing");
    }
  });

  it.each(templates)("opens the published $id starter with valid rules and a local owner", (template) => {
    const file = new URL(`../../../docs/demo/characters/${template.id}.json`, import.meta.url);
    const plan = parseCharacterPlan(readFileSync(file, "utf8"))!;
    expect(plan).toMatchObject({ templateId: template.id, abilityScoreMethod: "standard-array" });
    expect(plan).not.toHaveProperty("ownerUserId");
    const { input } = planDraft(plan, seat.userId);
    expect(input.ownerUserId).toBe(seat.userId);
    expect(validateCharacterCreatorInput({ template, origins, value: input })).toEqual([]);
    expect(dnd5eSrdValidateLevelOneCharacterCreation(template, input).issues).toEqual([]);
  });

  it("round-trips each class through choices with a new local owner and no hidden identity fields", () => {
    for (const template of templates) {
      const input = suggestCharacter(template.id, origins, identity)!;
      const choice = planChoices(template.id, input)!;
      expect(choice, template.id).toBeDefined();
      const plan = parseCharacterPlan(portablePlan(choice))!;
      expect(plan).toEqual(choice);
      expect(plan).not.toHaveProperty("ownerUserId");
      const next = planDraft(plan, "owner-here");
      expect(next.input.ownerUserId).toBe("owner-here");
      expect(validateCharacterCreatorInput({ template, origins, value: next.input })).toEqual([]);
    }
  });

  it("exports rolled scores as manual and rejects receipts, embedded sheets, account binding and malformed file inputs", () => {
    const { standardArrayAssignment: _standard, ...fields } = choices;
    const rolled: CharacterPlanChoices = { ...fields, abilityScoreMethod: "rolled",
      abilityScores: { strength: 12, dexterity: 12, constitution: 12, intelligence: 12, wisdom: 12, charisma: 12 },
      scoreRoll: { rollId: "private", dice: Array.from({ length: 6 }, () => [1, 4, 4, 4]) } };
    const file = portablePlan(rolled);
    expect(file).not.toContain("private");
    expect(parseCharacterPlan(file)).toMatchObject({ abilityScoreMethod: "manual", abilityScores: rolled.abilityScores });
    for (const patch of [rolled, { ...choices, actor: {} }, { ...choices, ownerUserId: "peer" }, { ...choices, classEquipmentChoices: { arbitrary: null } },
      { ...choices, speciesId: [] }, { ...choices, scoreRoll: "private" }, { ...choices, classSkillProficiencies: [42] }]) {
      expect(parseCharacterPlan(JSON.stringify({ ...JSON.parse(file), choices: patch }))).toBeUndefined();
    }
    expect(parseCharacterPlan("x")).toBeUndefined();
    expect(parseCharacterPlan(file.padEnd(50_000))).toBeUndefined();
  });

  it("binds replacement to the reviewed proposal and never silently switches to another revision", async () => {
    const access = { seat, gm: false, plans: [original], update: vi.fn().mockResolvedValue(undefined) };
    const accepted = vi.fn(() => true);
    await sendCharacterPlan(planEditor(access, original), choices, accepted);
    expect(access.update).toHaveBeenCalledWith({ action: "send", memberId: seat.id, memberUpdatedAt: seat.updatedAt,
      expectedUpdatedAt: original.updatedAt, replaces: original.id, choices }, accepted);
    expect(() => sendCharacterPlan(planEditor(access), choices)).toThrow("Reopen");
    for (const plans of [[], [{ ...original, updatedAt: "new" }], [{ ...original, id: "new" }]]) {
      expect(() => sendCharacterPlan(planEditor({ ...access, plans }, original), choices)).toThrow("Reopen");
    }
    expect(access.update).toHaveBeenCalledTimes(1);
  });

  it("opens private planning, the GM review list and returned feedback without sending or creating anything", () => {
    const update = vi.fn();
    const props = { campaignId: seat.campaignId, currentUserId: seat.userId, deviceSeat: seat, members: [seat],
      templates, origins, onPreview: vi.fn(), onCreate: vi.fn(), onClose: vi.fn() };
    const render = (gm: boolean, plans: CharacterPlan[]) => renderToStaticMarkup(
      <CharacterCreatorDialog {...props} planning={{ seat, gm, plans, update }} />);
    expect(render(false, [])).toContain("Plan a character");
    expect(render(true, [original])).toContain("Review Juniper");
    expect(render(false, [original])).toContain("Withdraw plan");
    const response = render(false, [{ ...original, status: "returned", feedback: "Check the languages." }]);
    expect(response).toContain("Edit plan");
    expect(response).toContain("Check the languages.");
    expect(response).not.toContain(seat.user.email);
    expect(update).not.toHaveBeenCalled();
    expect(props.onCreate).not.toHaveBeenCalled();
  });
});
