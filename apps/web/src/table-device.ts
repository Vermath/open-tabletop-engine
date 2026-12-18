import type { DiceRoll } from "@open-tabletop/core";
import { parseFormula } from "@open-tabletop/dice-engine";
import type { CampaignMemberInfo } from "./api.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import { useDeviceDraft } from "./use-device-draft.js";

type DraftKind = "chat" | "dice" | "deck" | "table" | "macro";

export function tableDraftKey(kind: DraftKind, seat?: CampaignMemberInfo, ...parts: string[]) {
  if (!seat) return;
  const permissions = seat.permissions;
  if (kind === "chat" && (!permissions.includes("chat.write") || !permissions.includes("chat.read"))) return;
  if ((kind === "dice" || kind === "macro") && !permissions.includes("dice.roll")) return;
  if ((kind === "deck" || kind === "table") && !permissions.includes("campaign.update")) return;
  return localDraftKeyForSeat(kind, seat, ...parts);
}

export interface ChatDraft {
  campaignId: string;
  currentUserId: string;
  command: string;
  replyId: string;
  memoryOnly?: boolean;
}

// Never restore a reply without its audience, or resolve an old whisper against a new roster.
export function plainDraft(draft: ChatDraft) {
  if (draft.memoryOnly || draft.replyId !== "" || typeof draft.command !== "string" || !draft.command.trim()
    || draft.command.length > 4096 || /^\s*\//m.test(draft.command)) return;
  return { campaignId: draft.campaignId, currentUserId: draft.currentUserId, command: draft.command, replyId: "" };
}

export function validChatDraft(value: unknown, campaignId: string, userId: string): value is ChatDraft {
  const draft = value as ChatDraft;
  return draft?.campaignId === campaignId && draft.currentUserId === userId && Object.keys(draft).length === 4 && Boolean(plainDraft(draft));
}

interface DiceTray { formula: string; visibility: "public" | "gm_only" }

function numericFormula(text: string) {
  if (typeof text !== "string" || /[/@]/.test(text)) return false;
  try { parseFormula(text); return true; }
  catch { return false; }
}

export function validDiceTray(value: unknown): value is DiceTray {
  const draft = value as DiceTray;
  return (draft?.visibility === "public" || draft?.visibility === "gm_only") && Object.keys(draft).length === 2
    && (draft.formula === "" || numericFormula(draft.formula));
}

export function storedDiceTray({ formula, visibility }: DiceTray): DiceTray {
  return { formula: numericFormula(formula) ? formula : "", visibility };
}

export function useDiceTray(deviceSeat?: CampaignMemberInfo) {
  const [tray, update] = useDeviceDraft<DiceTray>(tableDraftKey("dice", deviceSeat),
    { formula: "1d20+5", visibility: "public" }, validDiceTray, storedDiceTray);
  return {
    diceFormula: tray.formula, diceVisibility: tray.visibility as DiceRoll["visibility"],
    setDiceFormula: (formula: string) => update((before) => ({ ...before, formula })),
    setDiceVisibility: (value: DiceRoll["visibility"]) => update((before) => ({ ...before, visibility: value === "public" ? "public" : "gm_only" })),
  };
}
