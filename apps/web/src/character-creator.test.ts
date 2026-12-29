import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readUiSource } from "./source-text.js";

const appSource = readUiSource(resolve(__dirname, "App.tsx"), "utf8");
const rosterSource = readUiSource(resolve(__dirname, "table-roster.tsx"), "utf8");
const characterCreationSource = readUiSource(resolve(__dirname, "use-character-creation.tsx"), "utf8");
const creatorSource = readUiSource(resolve(__dirname, "character-creator-dialog.tsx"), "utf8");
const stylesSource = readUiSource(resolve(__dirname, "styles.css"), "utf8");

describe("character creator", () => {
  it("exposes a guided creator wizard driving the origins endpoint", () => {
    expect(creatorSource).toContain("function CharacterCreatorDialog");
    expect(characterCreationSource).toContain("character-origins");
    expect(appSource).toContain("openCharacterCreator");
    expect(characterCreationSource).toContain("createCharacterFromCreator");
    expect(stylesSource).toContain(".modal-dialog.character-creator");
    expect(stylesSource).toContain(".creator-card.selected");
  });

  it("collects the SRD origin choices the API validates", () => {
    expect(creatorSource).toContain("abilityScoreIncreases");
    expect(creatorSource).toContain("classSkillProficiencies");
    expect(creatorSource).toContain("classSkillChoices");
    expect(creatorSource).toContain("originLanguageChoices");
    expect(creatorSource).toContain("classLanguageChoices");
    expect(creatorSource).toContain("draconicAncestry");
    expect(creatorSource).toContain("giantAncestry");
    expect(creatorSource).toContain("classEquipmentPackageId");
    expect(creatorSource).toContain("backgroundEquipmentPackageId");
    expect(creatorSource).toContain("classToolProficiencyChoices");
    expect(creatorSource).toContain("backgroundToolProficiencyChoice");
    expect(creatorSource).toContain("weaponMasteryChoices");
    expect(creatorSource).toContain("elfLineage");
    expect(creatorSource).toContain("gnomeLineage");
    expect(creatorSource).toContain("tieflingLegacy");
    expect(creatorSource).toContain("speciesSpellcastingAbility");
    expect(creatorSource).toContain('creationMode = "level-one-srd"');
    expect(creatorSource).toContain("validateCharacterCreatorInput");
    expect(creatorSource).toContain("validationIssues.length > 0");
    expect(creatorSource).toContain('aria-label="Human skill proficiency"');
    expect(creatorSource).toContain('label="Draconic ancestry"');
    expect(creatorSource).toContain('label="Giant ancestry"');
    expect(creatorSource).toContain('name="class-starting-equipment"');
    expect(creatorSource).toContain('name="background-starting-equipment"');
    expect(creatorSource).toContain("You do not need to start with or equip the weapon");
    expect(creatorSource).toContain('aria-label="Plus two ability"');
    expect(creatorSource).toContain("Origin language ${language.label}");
    expect(creatorSource).toContain("class language ${language.label}");
    expect(creatorSource).toContain("Common is included automatically");
    expect(creatorSource).toContain("Standard or Rare tables");
    expect(creatorSource).toContain('type="checkbox"');
    expect(creatorSource).toContain("capacity={classSkillChoice.count}");
  });

  it("is reachable from the party rail and the SDK panel", () => {
    expect(rosterSource).toContain('aria-label="Open character creator"');
    expect(rosterSource).toContain("onClick={onCreate}");
    expect(appSource).toContain('onCreate={openOwnCharacter ?? (hasPermission("actor.create") ? () => void openCharacterCreator() : undefined)}');
    expect(appSource).toContain("onOpenCharacterCreator");
  });

  it("gives the close confirmation exclusive modal ownership", () => {
    expect(creatorSource).toContain('aria-modal={closePromptOpen ? undefined : "true"}');
    expect(creatorSource).toContain('aria-hidden={closePromptOpen ? "true" : undefined}');
    expect(creatorSource).toContain("inert={closePromptOpen ? true : undefined}");
    expect(creatorSource).toContain('<CharacterDraftClosePrompt');
    expect(creatorSource).toContain('className="modal-dialog confirm-dialog"\n        role="dialog"\n        aria-modal="true"');
  });
});
