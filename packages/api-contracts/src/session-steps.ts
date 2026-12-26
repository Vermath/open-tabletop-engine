import type { CampaignSessionStep } from "./domain-types.js";

export const runStepLimits = {
  count: 50, title: 160, note: 1200, recapNote: 400, instruction: 180, recipients: 100, id: 200,
} as const;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function reference(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= runStepLimits.id && value.trim() === value;
}

function validRecipients(value: unknown): boolean {
  if (!Array.isArray(value) || value.length > runStepLimits.recipients) return false;
  const ids = new Set<string>();
  for (const row of value) {
    if (!record(row) || Object.keys(row).length !== 2 || !reference(row.actorId) || ids.has(row.actorId)
      || typeof row.recipientVersion !== "string" || !/^[a-f0-9]{64}$/.test(row.recipientVersion)) return false;
    ids.add(row.actorId);
  }
  return true;
}

/** Used by session writes and archive imports. Drafts may have unfinished titles or DCs. */
export function validRunSteps(value: unknown, options: { draft?: boolean } = {}): value is CampaignSessionStep[] {
  if (!Array.isArray(value) || value.length > runStepLimits.count) return false;
  const ids = new Set<string>();
  for (const step of value) {
    if (!record(step) || !reference(step.id) || ids.has(step.id) || typeof step.title !== "string"
      || step.title.length > runStepLimits.title || (!options.draft && !step.title.trim())) return false;
    ids.add(step.id);
    for (const key of ["note", "recapNote"] as const) {
      const text = step[key];
      if (text !== undefined && (typeof text !== "string" || text.length > runStepLimits[key])) return false;
    }
    const fields = ["id", "kind", "title", "note", "recapNote"];
    switch (step.kind) {
      case "note":
      case "rewards":
      case "recap":
        break;
      case "scene":
      case "encounter":
      case "handout":
        fields.push("targetId");
        if (step.targetId !== undefined && !reference(step.targetId)) return false;
        break;
      case "roll":
        fields.push("rollId", "instruction", "dc", "recipients");
        if (!reference(step.rollId)) return false;
        if (step.instruction !== undefined && (typeof step.instruction !== "string" || step.instruction.length > runStepLimits.instruction)) return false;
        if (step.dc !== undefined && (typeof step.dc !== "number" || !Number.isFinite(step.dc)
          || (!options.draft && (!Number.isInteger(step.dc) || step.dc < 1 || step.dc > 100)))) return false;
        if (step.recipients !== undefined && !validRecipients(step.recipients)) return false;
        break;
      default:
        return false;
    }
    if (Object.keys(step).some((key) => !fields.includes(key))) return false;
  }
  return true;
}
