import type { ChatSpeaker, DiceRoll } from "@open-tabletop/core";
import { parseFormula } from "@open-tabletop/dice-engine";
import { useMemo } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { chatDraftLimit } from "./chat-command.js";
import { useDevicePreference } from "./device-preference.js";
import { devicePreferenceKeyForSeat, localDraftKeyForSeat } from "./table-seat.js";
import { keepSavedDraft, useDeviceDraft } from "./use-device-draft.js";

type DraftKind = "chat" | "dice" | "deck" | "table" | "macro";

export function tableControlsKey(seat?: CampaignMemberInfo) {
  if (!seat?.permissions.includes("chat.read")) return;
  const manage = seat.permissions.includes("campaign.update");
  const play = seat.permissions.includes("dice.roll") && seat.permissions.includes("chat.write");
  return devicePreferenceKeyForSeat("chat-controls", seat, manage ? "manage" : "read", play ? "play" : "watch");
}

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
  speakAs?: ChatSpeaker;
  whisperTo?: readonly string[];
  memoryOnly?: boolean;
}

// Never restore a reply without its audience, or resolve an old whisper against a new roster.
export function plainDraft(draft: ChatDraft): ChatDraft | typeof keepSavedDraft | undefined {
  if (draft.memoryOnly || draft.speakAs || draft.whisperTo !== undefined || draft.replyId !== "" || typeof draft.command !== "string" || !draft.command.trim()
    || /^\s*\//m.test(draft.command)) return;
  if (draft.command.length > chatDraftLimit) return keepSavedDraft;
  return { campaignId: draft.campaignId, currentUserId: draft.currentUserId, command: draft.command, replyId: "" };
}

export function validChatDraft(value: unknown, campaignId: string, userId: string): value is ChatDraft {
  const draft = value as ChatDraft;
  return draft?.campaignId === campaignId && draft.currentUserId === userId && Object.keys(draft).length === 4 && typeof plainDraft(draft) === "object";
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

const quickFormulas = ["1d20+5", "2d20kh1+5", "2d20kl1+5", "1d8+3", "2d6"];
const recentLimit = 12;

function reusableFormula(value: unknown): value is string {
  return typeof value === "string" && value.length <= 512 && !/\s/.test(value) && numericFormula(value);
}

export function validRecentDice(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= recentLimit && value.every(reusableFormula) &&
    new Set(value.map((item) => item.toLowerCase())).size === value.length;
}

export function useDiceFormulas(seat: CampaignMemberInfo | undefined, demo: boolean) {
  const key = seat?.permissions.includes("dice.roll") ? devicePreferenceKeyForSeat("dice-formulas", seat) : undefined;
  const [recent, setRecent] = useDevicePreference<string[]>(key, [], validRecentDice);
  const savedDiceFormulas = useMemo(() => {
    const known = new Set(recent.map((formula) => formula.toLowerCase()));
    return [...recent, ...quickFormulas.filter((formula) => !known.has(formula))];
  }, [recent]);
  function rememberFormula(raw: string) {
    const formula = raw.replace(/\s+/g, "");
    if ((!key && !demo) || !reusableFormula(formula)) return false;
    setRecent((items) => items[0] === formula ? items :
      [formula, ...items.filter((item) => item.toLowerCase() !== formula.toLowerCase())].slice(0, recentLimit));
    return true;
  }
  return { savedDiceFormulas, recentDiceCount: recent.length, rememberFormula };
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
