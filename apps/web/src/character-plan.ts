import {
  validCharacterPlanChoices, type CharacterPlan, type CharacterPlanChoices, type CharacterPlanCommand
} from "@open-tabletop/api-contracts/character-plans";
import type { CampaignMemberInfo } from "./api.js";
import type { CharacterCreateInput, StoredCharacterCreatorDraft } from "./character-creator-dialog.js";

export interface CharacterPlanAccess {
  gm: boolean;
  seat: CampaignMemberInfo;
  plans: CharacterPlan[];
  update(command: CharacterPlanCommand, onAccepted?: () => boolean): Promise<void>;
}

export interface PlanEditor {
  access: CharacterPlanAccess;
  original?: CharacterPlan;
  stale: boolean;
}

/** A newer plan must never become the replacement target of an open editor. */
export function planEditor(access: CharacterPlanAccess, original?: CharacterPlan): PlanEditor {
  const current = access.gm ? access.plans.find((row) => row.id === original?.id && row.status === "sent") : access.plans[0];
  return { access, original, stale: current?.id !== original?.id || current?.updatedAt !== original?.updatedAt };
}

export function planDraft({ templateId, ...fields }: CharacterPlanChoices, ownerUserId: string): StoredCharacterCreatorDraft {
  return { templateId, stepIndex: 3, input: { ...fields, creationMode: "level-one-srd", ownerUserId } };
}

export function planChoices(templateId: string, input: CharacterCreateInput): CharacterPlanChoices | undefined {
  if (input.creationMode !== "level-one-srd") return;
  const { ownerUserId: _owner, creationMode: _mode, ...fields } = input;
  const choices = JSON.parse(JSON.stringify({ ...fields, templateId, name: input.name.trim() }));
  return validCharacterPlanChoices(choices) ? choices : undefined;
}

export function sendCharacterPlan(editor: PlanEditor, choices: CharacterPlanChoices, onAccepted?: () => boolean) {
  const { access, stale, original } = editor;
  if (access.gm || stale || !access.seat.active || access.seat.role !== "player") throw new Error("Reopen your character plan before sending.");
  return access.update({
    action: "send", memberId: access.seat.id, memberUpdatedAt: access.seat.updatedAt,
    expectedUpdatedAt: original?.updatedAt ?? null, ...(original && { replaces: original.id }), choices
  }, onAccepted);
}

const format = "open-tabletop.character-plan";
export const planFileLimit = 48 * 1024;

export function portablePlan(choices: CharacterPlanChoices) {
  const { scoreRoll, ...fields } = choices;
  // A roll ID is proof for a specific seat on the sending table only.
  const local = scoreRoll ? { ...fields, abilityScoreMethod: "manual" } : fields;
  return JSON.stringify({ format, version: 1, systemId: "dnd-5e-srd", choices: local }, null, 2);
}

export function parseCharacterPlan(text: string): CharacterPlanChoices | undefined {
  if (text.length > planFileLimit) return;
  try {
    const file = JSON.parse(text);
    if (file?.format !== format || file.version !== 1 || file.systemId !== "dnd-5e-srd" || Object.keys(file).length !== 4 ||
        !validCharacterPlanChoices(file.choices) || file.choices.scoreRoll) return;
    return file.choices as CharacterPlanChoices;
  } catch { return; }
}

export function downloadPlan(choices: CharacterPlanChoices) {
  const url = URL.createObjectURL(new Blob([portablePlan(choices)], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "character-plan.json";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
