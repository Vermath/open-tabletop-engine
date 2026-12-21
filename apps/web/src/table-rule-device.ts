import {
  tableRuleSounds, gameRuleTriggerProblem, ruleProgramProblem, type TableRuleDraft, type TableRuleTrigger,
} from "@open-tabletop/api-contracts/table-rules";
import type { CampaignMemberInfo } from "./api.js";
import { localDraftKeyForSeat } from "./table-seat.js";

export function ruleDraftKey(seat: CampaignMemberInfo | undefined, campaignId: string, userId: string, ruleId: string | undefined, starter: string) {
  if (!seat || seat.userId !== userId || seat.campaignId !== campaignId || !["owner", "gm", "assistant_gm"].includes(seat.role)) return;
  const required = ["campaign.read", "campaign.update", "scene.read", "scene.update", "token.read", "token.reveal", "combat.manage"] as const;
  if (!required.every((name) => seat.permissions.includes(name))) return;
  return ruleId ? localDraftKeyForSeat("table-rule", seat, "edit", ruleId)
    : localDraftKeyForSeat("table-rule", seat, "new", starter);
}

export interface DeviceRuleDraft extends TableRuleDraft {
  /** Compare against ruleEditVersion locally. Never send this reference back as a preview or approval. */
  sourceVersion: string | null;
}

const text = (value: unknown, max: number) => typeof value === "string" && value.length <= max;
const only = (value: object, keys: string[]) => Object.keys(value).every((key) => keys.includes(key));

function validTrigger(trigger: TableRuleTrigger): boolean {
  if (!trigger || typeof trigger !== "object") return false;
  switch (trigger.kind) {
    case "game": return !gameRuleTriggerProblem(trigger, true);
    case "manual": return only(trigger, ["kind"]);
    case "round": return only(trigger, ["kind", "round"]) && Number.isFinite(trigger.round);
    case "clock": return only(trigger, ["kind", "clockId"]) && text(trigger.clockId, 160);
    case "scene": return only(trigger, ["kind", "sceneId"]) && text(trigger.sceneId, 160);
    case "area": return only(trigger, ["kind", "sceneId", "tileId"]) && text(trigger.sceneId, 160) && text(trigger.tileId, 160);
    case "door": return only(trigger, ["kind", "sceneId", "wallId"]) && text(trigger.sceneId, 160) && text(trigger.wallId, 160);
    default: return false;
  }
}

/** Incomplete inputs can reopen locally. The current board validates all links again before submission. */
export function validDeviceRuleDraft(value: unknown): value is DeviceRuleDraft {
  if (!value || typeof value !== "object" || !only(value, ["name", "mode", "repeat", "trigger", "effects", "sourceVersion"])) return false;
  const { name, mode, repeat, trigger, effects, sourceVersion } = value as DeviceRuleDraft;
  if (!text(name, 80) || (mode !== "review" && mode !== "automatic") || typeof repeat !== "boolean"
    || !validTrigger(trigger) || (!text(sourceVersion, 2048) && sourceVersion !== null)) return false;
  return !!effects && typeof effects === "object" && !Array.isArray(effects)
    && only(effects, ["notice", "narration", "clockId", "sound", "game"])
    && (effects.game === undefined || !ruleProgramProblem(effects.game, true))
    && (effects.notice === undefined || text(effects.notice, 600))
    && (effects.narration === undefined || text(effects.narration, 600))
    && (effects.clockId === undefined || text(effects.clockId, 160))
    && (effects.sound === undefined || tableRuleSounds.includes(effects.sound));
}
