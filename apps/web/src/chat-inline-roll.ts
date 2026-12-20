import { matchesInlineRoll, type ChatMessage, type DiceRoll } from "@open-tabletop/core";
import { parseInlineRoll } from "@open-tabletop/dice-engine";
import type { ChatAudience } from "./chat-recipient.js";

export type InlinePreview = { formula: string; audience: Exclude<ChatAudience, { error: string }> } | { error: string };

export function inlineRollPreview(body: string, audience: ChatAudience): InlinePreview {
  if ("error" in audience) return audience;
  try {
    return { formula: parseInlineRoll(body).formula, audience };
  } catch (cause) {
    return { error: cause instanceof Error ? cause.message.slice(0, 140) : "Check the dice expression." };
  }
}

/** Only emphasize a recorded result at its server-provided position.
 * History is always text, even when it happens to contain brackets. */
export function inlineRollParts(message: ChatMessage, roll: DiceRoll) {
  if (!matchesInlineRoll(message, roll)) return;
  const at = message.inlineRollAt;
  const total = String(roll.total);
  return { before: message.body.slice(0, at), total, after: message.body.slice(at + total.length) };
}
