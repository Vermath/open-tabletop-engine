import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CampaignMemberInfo, CharacterTemplateInfo } from "./api.js";
import {
  CharacterCreatorDialog,
  characterCreatorSteps,
  characterPreviewInput,
  draftStep,
  legacyStepIndex,
  recoverableCharacterCreatorDraft,
  storedCharacterCreatorDraft,
  type StoredCharacterCreatorDraft
} from "./character-creator-dialog.js";
import { characterDraftKey, characterDraftStore } from "./character-draft-store.js";
import { planChoices, portablePlan } from "./character-plan.js";
import { initialScoreChoices, manualScore, selectedScores, swapCreatorScore } from "./character-score-state.js";
import { newCreationKey, validCreationKey } from "./creation-receipt.js";
import { localDraftKey, readLocalDraft } from "./local-draft-storage.js";

const member: CampaignMemberInfo = {
  id: "seat-1", userId: "user-1", campaignId: "campaign-1", active: true, role: "player",
  user: { id: "user-1", displayName: "Player", email: "player@example.test" },
  permissions: ["campaign.read", "actor.create"],
  createdAt: "2026-06-01T00:00:00Z", updatedAt: "2026-06-02T00:00:00Z"
};

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); }
  };
}

const fighterTemplate = {
  id: "fighter",
  systemId: "dnd-5e-srd",
  name: "Fighter",
  summary: "A martial class",
  actorType: "character",
  items: []
} satisfies CharacterTemplateInfo;

const validDraft = {
  templateId: "fighter",
  stepIndex: 2,
  input: {
    creationMode: "level-one-srd",
    name: "Nyra",
    ownerUserId: "user-1",
    abilityScoreIncreases: { strength: 2, constitution: 1 },
    classSkillProficiencies: ["athletics"],
    classEquipmentChoices: { weapon: "longsword" }
  }
} satisfies StoredCharacterCreatorDraft;

describe("character creator draft recovery", () => {
  it("deeply accepts a safe character draft", () => {
    expect(storedCharacterCreatorDraft(validDraft)).toEqual(validDraft);
  });

  it("reopens the saved step and keeps drafts from the four-page creator", () => {
    expect(storedCharacterCreatorDraft({ ...validDraft, step: "Spells" })?.step).toBe("Spells");
    expect(storedCharacterCreatorDraft({ ...validDraft, step: "Origin" })).toBeUndefined();
    expect([0, 1, 2, 3].map((stepIndex) => draftStep({ ...validDraft, stepIndex }, true))).toEqual(["Class", "Species", "Background", "Finish"]);
    expect(draftStep({ ...validDraft, stepIndex: 1 }, false)).toBe("Finish");
    for (const step of characterCreatorSteps) {
      // An earlier version must still accept a draft saved here.
      expect(legacyStepIndex(step, true)).toBeLessThanOrEqual(3);
      expect(draftStep({ ...validDraft, step, stepIndex: legacyStepIndex(step, true) }, true)).toBe(step);
    }
  });

  it("recovers unfinished manual and rolled choices only as editable drafts", () => {
    const scoreChoices = initialScoreChoices();
    scoreChoices.manual.wisdom = "16";
    scoreChoices.manual.charisma = "1";
    for (const abilityScoreMethod of ["manual", "rolled"] as const) {
      const draft = { ...validDraft, input: { ...validDraft.input, abilityScoreMethod }, scoreChoices };
      const restored = storedCharacterCreatorDraft(JSON.parse(JSON.stringify(draft)))!;
      expect(initialScoreChoices(restored.input, restored.scoreChoices)).toEqual(scoreChoices);
      expect(selectedScores(abilityScoreMethod, scoreChoices)).toBeUndefined();
      expect(storedCharacterCreatorDraft({ ...draft, pending: {
        systemId: fighterTemplate.systemId, idempotencyKey: "create:dfb7a503-96ad-4b82-9c76-a8cf6d5e8d5c"
      } })).toBeUndefined();
    }
    for (const bad of ["-3", "", "2", "19", "4.2", "1e1", "5x"]) expect(manualScore(bad)).toBeUndefined();
    expect(manualScore("18")).toBe(18);
  });

  it("keeps a tied roll when assigning twice and rejects corrupt inactive choices", () => {
    const dice = [[5, 5, 5, 2], [5, 5, 5, 5], [5, 5, 3, 2], [4, 4, 4, 4], [3, 4, 3, 2], [2, 4, 2, 1]];
    const rolled = { strength: 15, dexterity: 15, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 };
    const swapped = swapCreatorScore(swapCreatorScore(rolled, "wisdom", 15), "charisma", 15);
    expect(swapped).toMatchObject({ wisdom: 15, charisma: 15, strength: 10, dexterity: 8 });
    const scoreChoices = initialScoreChoices({ abilityScoreMethod: "rolled", abilityScores: swapped, scoreRoll: { rollId: "roll", dice } });
    const draft = { ...validDraft, scoreChoices };
    expect(storedCharacterCreatorDraft(draft)).toMatchObject({ scoreChoices });
    dice[1]![0] = 6;
    expect(storedCharacterCreatorDraft(draft)).toBeUndefined();
  });

  it.each(["first roll", "reroll"])("recovers the pending %s key only in this seat's local score choices", (attempt) => {
    const storage = memoryStorage();
    const pendingRollKey = newCreationKey();
    expect(validCreationKey(pendingRollKey)).toBe(true);
    const previous = attempt === "reroll" ? {
      scoreRoll: { rollId: "roll-before-retry", dice: [[6,5,4,2], [5,5,4,1], [5,4,4,3], [4,4,4,3], [4,3,3,2], [3,3,2,1]] },
      abilityScores: { strength: 14, dexterity: 15, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 },
    } : undefined;
    const input = { ...validDraft.input, abilityScoreMethod: "rolled" as const, ...previous };
    const scoreChoices = { ...initialScoreChoices(input), pendingRollKey };
    expect(characterDraftStore(member, storage).change({ ...validDraft, input, scoreChoices })).toBe("saved");
    const stored = readLocalDraft(characterDraftKey(member)!, storage);
    const restored = storedCharacterCreatorDraft(stored)!;
    expect(restored.input).toEqual(input);
    const choices = initialScoreChoices(restored.input, restored.scoreChoices);
    expect(choices.pendingRollKey).toBe(pendingRollKey);
    expect(choices.rolled).toEqual(previous);
    expect(selectedScores("rolled", choices)).toEqual(previous?.abilityScores);
    expect(characterPreviewInput(fighterTemplate, restored.input)).not.toHaveProperty("pendingRollKey");
    const shared = planChoices(restored.templateId, restored.input);
    if (previous) {
      expect(shared).toMatchObject(previous);
      expect(JSON.stringify(shared)).not.toContain(pendingRollKey);
      expect(portablePlan(shared!)).not.toContain(pendingRollKey);
    } else expect(shared).toBeUndefined();
  });

  it("rejects malformed local roll keys and keys misplaced in character input", () => {
    const scoreChoices = initialScoreChoices();
    for (const pendingRollKey of [{}, null, "", "create:invalid", 5]) {
      expect(storedCharacterCreatorDraft({ ...validDraft, scoreChoices: { ...scoreChoices, pendingRollKey } })).toBeUndefined();
    }
    const input = { ...validDraft.input, pendingRollKey: newCreationKey() };
    expect(storedCharacterCreatorDraft({ ...validDraft, input })).toBeUndefined();
  });

  it.each([
    { ...validDraft, stepIndex: 99 },
    { ...validDraft, planSendUnconfirmed: "yes" },
    { ...validDraft, planSendUnconfirmed: true, pending: { systemId: "dnd-5e-srd", idempotencyKey: "create:dfb7a503-96ad-4b82-9c76-a8cf6d5e8d5c" } },
    { ...validDraft, input: { ...validDraft.input, name: 4 } },
    { ...validDraft, input: { ...validDraft.input, classSkillProficiencies: ["athletics", 4] } },
    { ...validDraft, input: { ...validDraft.input, classEquipmentChoices: { weapon: 4 } } },
    { ...validDraft, input: { ...validDraft.input, abilityScoreIncreases: { strength: Number.POSITIVE_INFINITY } } },
    { ...validDraft, input: { ...validDraft.input, creationMode: "unsupported" } }
  ])("rejects malformed nested data instead of hydrating it", (value) => {
    expect(storedCharacterCreatorDraft(value)).toBeUndefined();
  });

  it("only recovers a pending submission with a valid key for its original system", () => {
    const pending = { systemId: fighterTemplate.systemId, idempotencyKey: "create:dfb7a503-96ad-4b82-9c76-a8cf6d5e8d5c" };
    const submitted = { ...validDraft, pending };
    expect(storedCharacterCreatorDraft(submitted)).toEqual(submitted);
    expect(recoverableCharacterCreatorDraft(submitted, [fighterTemplate])).toBe(submitted);
    expect(recoverableCharacterCreatorDraft(submitted, [{ ...fighterTemplate, systemId: "other" }])).toBeUndefined();
    for (const marker of [null, {}, { ...pending, idempotencyKey: "unknown" }, { ...pending, systemId: "" }, { ...pending, replayOnly: false }]) {
      expect(storedCharacterCreatorDraft({ ...submitted, pending: marker })).toBeUndefined();
    }
  });

  it("only resumes drafts whose class template is still available", () => {
    expect(recoverableCharacterCreatorDraft(validDraft, [fighterTemplate])).toBe(validDraft);
    expect(recoverableCharacterCreatorDraft(validDraft, [{ ...fighterTemplate, id: "wizard" }])).toBeUndefined();
  });

  it("offers explicit recovery and close decisions and reports save failures truthfully", () => {
    const source = readFileSync(resolve(__dirname, "character-creator-dialog.tsx"), "utf8");
    expect(source).toContain("Resume saved draft");
    expect(source).toContain("Discard draft");
    expect(source).toContain("Keep this character draft?");
    expect(source).toContain("Keep draft and close");
    expect(source).toContain("Discard and close");
    expect(source).toContain("Draft could not be saved in this browser.");
    expect(source).toContain("It remains stored unchanged until you explicitly discard it.");
    expect(source).toContain("Check original submission");
    expect(source).toContain("Another tab changed the draft.");
  });

  it("binds recovery to an active seat with character creation rights", () => {
    const storage = memoryStorage();
    const editor = characterDraftStore(member, storage);
    expect(editor.change(validDraft)).toBe("saved");
    expect(characterDraftStore(member, storage).initial).toMatchObject({ status: "ready", value: validDraft });
    for (const transfer of [{ active: false }, { permissions: ["campaign.read"] }, { permissions: ["actor.create"] },
      { role: "gm" }, { userId: "other" }, { id: "seat-2" }, { createdAt: "2026-06-07T10:20:30Z" }] as const) {
      const next = { ...member, ...transfer, permissions: transfer.permissions ? [...transfer.permissions] : member.permissions };
      expect(characterDraftStore(next, storage).initial.status).toBe("missing");
    }
  });

  it("offers an earlier version only after the current seat began and moves it on explicit resume", () => {
    const storage = memoryStorage();
    const old = localDraftKey("character-creator", member.campaignId, member.userId);
    const current = characterDraftKey(member)!;
    const raw = JSON.stringify({ version: 1, savedAt: "2026-07-17T00:00:00Z", value: validDraft });
    storage.setItem(old, raw);
    expect(characterDraftStore({ ...member, updatedAt: "2026-07-18T00:00:00Z" }, storage).initial.status).toBe("missing");
    const move = characterDraftStore(member, storage);
    expect(move.legacy).toBe(true);
    expect(storage.getItem(old)).toBe(raw);
    expect(storage.getItem(current)).toBeNull();
    expect(move.resume(validDraft)).toBe(true);
    expect(readLocalDraft(current, storage)).toEqual(validDraft);
    expect(storage.getItem(old)).toBeNull();
    expect(move.clearSubmitted()).toBe(true);
    expect(characterDraftStore(member, storage).initial.status).toBe("missing");
  });

  it("preserves both editors if the original or destination changes during recovery", () => {
    const storage = memoryStorage();
    const old = localDraftKey("character-creator", member.campaignId, member.userId);
    const current = characterDraftKey(member)!;
    const raw = JSON.stringify({ version: 1, savedAt: "2026-07-17T00:00:00Z", value: validDraft });
    storage.setItem(old, raw);
    const first = characterDraftStore(member, storage);
    storage.setItem(old, raw + " ");
    expect(first.resume(validDraft)).toBe(false);
    expect(first.discard()).toBe(false);
    expect(storage.getItem(old)).toBe(raw + " ");
    const second = characterDraftStore(member, storage);
    storage.setItem(current, "another copy");
    expect(second.resume(validDraft)).toBe(false);
    expect(storage.getItem(current)).toBe("another copy");
    expect(storage.getItem(old)).toBe(raw + " ");
    storage.removeItem(current);
    const racing = characterDraftStore(member, {
      ...storage,
      setItem: (key, value) => { storage.setItem(key, value); storage.setItem(old, "newer"); }
    });
    expect(racing.resume(validDraft)).toBe(false);
    expect(storage.getItem(current)).toBeNull();
    expect(storage.getItem(old)).toBe("newer");
  });

  function recoveryWithoutOrigins(value: unknown) {
    const storage = memoryStorage();
    const key = characterDraftKey(member)!;
    const rawValue = JSON.stringify({ version: 1, savedAt: "2026-07-17T00:00:00.000Z", value });
    storage.setItem(key, rawValue);
    const priorWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: storage } });
    try {
      const html = renderToStaticMarkup(createElement(CharacterCreatorDialog, {
        campaignId: "campaign-1",
        templates: [fighterTemplate],
        members: [member],
        deviceSeat: member,
        currentUserId: "user-1",
        onClose: () => undefined,
        onCreate: async () => undefined
      }));
      expect(storage.getItem(key)).toBe(rawValue);
      return html;
    } finally {
      if (priorWindow) Object.defineProperty(globalThis, "window", priorWindow);
      else Reflect.deleteProperty(globalThis, "window");
    }
  }

  it("keeps detailed choices out of the template-only editor when origin options fail to load", () => {
    const { name, ownerUserId } = validDraft.input;
    const basic = { ...validDraft, input: { name, ownerUserId }, stepIndex: 1 };
    for (const draft of [validDraft, { ...basic, input: { name, ownerUserId, classSkillProficiencies: ["athletics"] } }]) {
      const html = recoveryWithoutOrigins(draft);
      expect(html).toContain("Character origin options could not load");
      expect(html).toContain("Keep and close");
      expect(html).not.toContain("Resume saved draft");
    }
    expect(recoveryWithoutOrigins(basic)).toContain("Resume saved draft");
    const pending = { systemId: fighterTemplate.systemId, idempotencyKey: "create:dfb7a503-96ad-4b82-9c76-a8cf6d5e8d5c" };
    const check = recoveryWithoutOrigins({ ...validDraft, pending });
    expect(check).toContain("Resume to check the original submission");
    expect(check).toContain("Resume saved draft");
  });

  it("renders a safe-discard decision without deleting a schema-invalid saved draft", () => {
    const html = recoveryWithoutOrigins({ ...validDraft, input: { ...validDraft.input, name: 4 } });
    expect(html).toContain("did not pass safety validation");
    expect(html).toContain("remains stored unchanged");
    expect(html).toContain("Discard draft");
    expect(html).not.toContain("Resume saved draft");
  });
});
