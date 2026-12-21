import type { DndHomebrewInput } from "@open-tabletop/api-contracts";
import type { Dnd5eStandardArrayAssignment } from "@open-tabletop/api-contracts/domain-types";
import type { Actor } from "@open-tabletop/core";
import type { CampaignMemberInfo } from "./api.js";
import { initialScoreChoices, validStandardAssignment } from "./character-score-state.js";
import { builderText, only } from "./dnd-builder-inputs.js";
import type { DndCustomContentRecord } from "./dnd-custom-content-panel.js";
import { text } from "./dnd-homebrew-controls.js";
import { optionList, skillId, skillOptions, type HomebrewOrigins } from "./dnd-homebrew-options.js";

// Persist the GM's own selections. Resolve rules, display names and revisions
// from the current campaign every time and never cache a reviewed submission.
export type Assembly = {
  mode: "create" | "grant";
  actorId: string;
  name: string;
  ownerUserId: string;
  templateId: string;
  standardArrayAssignment: Dnd5eStandardArrayAssignment;
  classSkills: string[];
  selected: string[];
  size: string;
  featsForAdvancement: boolean;
};

export function blankAssembly(seat: CampaignMemberInfo): Assembly {
  return {
    mode: seat.permissions.includes("actor.create") ? "create" : "grant",
    actorId: "", name: "", ownerUserId: seat.userId, templateId: "",
    standardArrayAssignment: initialScoreChoices()["standard-array"], classSkills: [],
    selected: [], size: "", featsForAdvancement: false,
  };
}

export function validAssembly(value: unknown): value is Assembly {
  const short = (field: unknown) => builderText(field) && field.length <= 200;
  const ids = (array: unknown, limit: number) => Array.isArray(array) && array.length <= limit &&
    new Set(array).size === array.length && array.every((id) => short(id) && !!id);
  return only(value, ["mode", "actorId", "name", "ownerUserId", "templateId", "standardArrayAssignment", "classSkills",
    "selected", "size", "featsForAdvancement"]) && (value.mode === "grant" || value.mode === "create") &&
    short(value.name) && short(value.ownerUserId) && short(value.actorId) && short(value.templateId) &&
    validStandardAssignment(value.standardArrayAssignment) && ids(value.classSkills, 30) && ids(value.selected, 24) &&
    short(value.size) && typeof value.featsForAdvancement === "boolean";
}

export const assemblyKinds = ["class", "subclass", "species", "background", "feat", "spell", "item"];

export type Workshop = {
  actors: Actor[];
  members: CampaignMemberInfo[];
  refresh(): void;
  openActor(id: string): void;
};

export function assemblyChoices(records: DndCustomContentRecord[], draft: Assembly, origin?: HomebrewOrigins) {
  const choices = records.filter((row) => assemblyKinds.includes(row.entry.type));
  const selected = draft.selected.map((id) => choices.find((row) => row.item.id === id))
    .filter((row): row is DndCustomContentRecord => !!row);
  const find = (kind: string) => selected.find(({ entry }) => entry.type === kind)?.entry;
  const custom = find("class");
  const bundled = !custom && origin?.classSkillChoices.find((choice) => choice.templateId === draft.templateId);
  const skills = skillOptions(origin);
  const offered = custom ? optionList(custom.data.skillProficiencies).map(skillId) : bundled ? bundled.skillIds : [];
  const count = custom ? Number(custom.data.skillChoiceCount) : bundled ? bundled.count : 0;
  const background = find("background");
  const blocked = [
    ...optionList(background?.data.skillProficiencies).map(skillId),
    ...selected.filter(({ entry }) => entry.type === "feat").map(({ entry }) => skillId(text(entry.data.grantedSkill))).filter(Boolean),
  ];
  const general = selected.some(({ entry }) => entry.type === "feat" && entry.data.category === "general");
  const sizes = optionList(find("species")?.data.sizeOptions);
  const eligible = offered.map((id) => skills.find((option) => option.value === id) ?? { label: id, value: id });
  return {
    choices, selected, custom, sizes, eligible, blocked, general, count,
    className: custom?.name ?? (bundled ? bundled.className : undefined),
  };
}

export function homebrewRequest(
  campaignUpdatedAt: string, draft: Assembly, selected: ReturnType<typeof assemblyChoices>,
  actors: Actor[], members: CampaignMemberInfo[],
): DndHomebrewInput | string {
  const { custom, sizes, eligible, blocked, count, className, general } = selected;
  if (!draft.selected.length) return "Choose at least one campaign entry.";
  if (selected.selected.length !== draft.selected.length) return "A selected entry is no longer available. Remove it before previewing.";
  if (sizes.length > 1 && !sizes.includes(draft.size)) return "Choose the character’s size.";
  const choices = {
    entries: selected.selected.map(({ item }) => ({ itemId: item.id, updatedAt: item.updatedAt })),
    ...(sizes.length > 1 ? { size: draft.size } : {}),
    ...(general && draft.featsForAdvancement ? { featsForAdvancement: true } : {}),
  };
  if (draft.mode === "grant") {
    const actor = actors.find((row) => row.id === draft.actorId);
    if (!actor) return "Select a current D&D character.";
    return { ...choices, target: { mode: "grant", actorId: actor.id }, expectedUpdatedAt: actor.updatedAt };
  }
  const name = draft.name.trim();
  if (!name) return "Name your character.";
  if (!members.some((row) => row.userId === draft.ownerUserId)) return "Choose an active player or GM.";
  if (!className) return "Select a campaign class or a starter class.";
  if (draft.classSkills.length !== count ||
      !draft.classSkills.every((id) => eligible.some((row) => row.value === id) && !blocked.includes(id))) {
    return "Choose " + count + " different class skills not already granted by your selections.";
  }
  return {
    ...choices, expectedUpdatedAt: campaignUpdatedAt,
    target: {
      mode: "create", name, ownerUserId: draft.ownerUserId,
      ...(custom ? {} : { templateId: draft.templateId }),
      standardArrayAssignment: draft.standardArrayAssignment, classSkills: draft.classSkills,
    },
  };
}
