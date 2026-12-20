import type { ChatMessage, DiceRoll, Visibility } from "@open-tabletop/core";
import { parseFormula } from "@open-tabletop/dice-engine";
import type { SessionRecapSnapshot } from "./session-recap.js";
import { formatNumber } from "./sheet-format.js";

type RecapSources = Pick<SessionRecapSnapshot, "rolls" | "chat" | "history">;

/** Reply threads may have a private or missing parent. Never quote their text in a recap. */
function standalone(message: ChatMessage): boolean {
  return !message.replyToMessageId && !message.rollableTableId && !message.cardDeckId
    && message.type !== "whisper" && message.recipientUserIds?.length === 0
    && message.moderationStatus !== "follow_up";
}

export function recapChat(snapshot: RecapSources): ChatMessage[] {
  return snapshot.chat.filter((message) => message.visibility === "public" && standalone(message)
    && !message.rollId && ["plain", "ooc", "emote"].includes(message.type)
    && message.body.trim() && !message.body.trimStart().startsWith("/"));
}

export function recapRolls(snapshot: RecapSources, visibility: Visibility): DiceRoll[] {
  const visible = (value: string) => value === "public" || (value === "gm_only" && visibility === "gm_only");
  const linked = new Set<string>();
  const blocked = new Set<string>();
  for (const message of snapshot.chat) {
    if (!message.rollId) continue;
    linked.add(message.rollId);
    if (!visible(message.visibility) || !standalone(message)) blocked.add(message.rollId);
  }
  // Private links on imported public results can be off-page or deleted.
  // Even a GM journal can have readers without chat moderation permission.
  const eligible = new Set(snapshot.rolls.filter((roll) => !roll.requiresChatModeration && !roll.hasPrivateChatLink
    && visible(roll.visibility) && !blocked.has(roll.id)
    && (visibility === "gm_only" || !/^\/(?:gmroll|gr)\s/i.test(roll.formula.trim()))
    && (!snapshot.history?.collections.chat?.truncated || linked.has(roll.id))).map((roll) => roll.id));
  return snapshot.rolls.filter((roll) => {
    if (!eligible.has(roll.id)) return false;
    // A reroll can repeat results from another record. Don't infer visibility for a missing original.
    const link = roll.heroicInspiration;
    return link?.kind !== "reroll" || eligible.has(link.originalRollId);
  });
}

export function keptD20s(roll: DiceRoll): number[] {
  return roll.terms.flatMap((term) => term.sides === 20 && !term.success && !term.fate ? term.kept ?? term.results ?? [] : []);
}

function numericFormula(expression: string) {
  if (!/^[\d%dfkhlr!>=<≥≤+ -]+$/i.test(expression)) return false;
  try { return parseFormula(expression).every((term) => term.type !== "binding"); } catch { return false; }
}

/** The public copy omits labels, actor names, binding paths and fairness metadata. */
export function recapRollText(roll: DiceRoll, visibility: Visibility): string {
  const expression = roll.formula.replace(/^\/(?:roll|r|gmroll)\s+/i, "").replace(/\s+/g, " ").trim();
  const numericDice = numericFormula(expression) && !roll.terms.some((term) => term.type === "binding");
  const formula = visibility === "gm_only" ? roll.formula : numericDice ? expression : "Roll";
  const label = visibility === "gm_only" && roll.label ? roll.label + " " : "";
  return label + formula + " = " + formatNumber(roll.total);
}

export function partialRecapHistory(snapshot: Pick<SessionRecapSnapshot, "history">, visibility: Visibility): boolean {
  const sets = snapshot.history?.collections;
  return Boolean(sets?.chat?.truncated || sets?.rolls?.truncated
    || (visibility === "gm_only" && (sets?.combats?.truncated || sets?.["bundled.combatAudit"]?.truncated)));
}
