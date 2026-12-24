import type { MonsterPilotStyle } from "@open-tabletop/api-contracts";
import type { Actor, Token } from "@open-tabletop/core";
import { canReadActorSheet } from "./actor-rails.js";
import type { CampaignMemberInfo } from "./api.js";
import { t } from "./i18n.js";

export interface CombatSetupSelection {
  tokenIds: string[];
  manualInitiatives: Record<string, number>;
  /** Pin each opt-in roll to the reviewed character and audience. */
  characterRolls?: Record<string, { actorId: string; hidden: boolean }>;
  surprisedTokenIds: string[];
  surpriseEnabled: boolean;
  rollNpcInitiative: boolean;
  manualTurnOrder: boolean;
}

export interface CombatSetupSubmission extends CombatSetupSelection {
  /** Have the AI play every creature no person plays, this hard. */
  monsterPilot?: MonsterPilotStyle;
  idempotencyKey: string;
}

export interface CombatSetupValidation {
  submission?: CombatSetupSelection;
  error?: string;
}

export function isNpcInitiativeActor(actor: Actor | undefined): boolean {
  return actor?.type === "npc" || actor?.type === "monster";
}

export function canRollCharacterInitiative(actor: Actor | undefined, seat?: CampaignMemberInfo): actor is Actor & { type: "character"; systemId: "dnd-5e-srd" } {
  return actor?.type === "character" && actor.systemId === "dnd-5e-srd" && !!seat?.active &&
    actor.campaignId === seat.campaignId && ["owner", "gm", "assistant_gm"].includes(seat.role) &&
    seat.permissions.includes("combat.manage") && seat.permissions.includes("dice.roll") &&
    canReadActorSheet(actor, seat.userId, seat.permissions);
}

export function hiddenInitiative(token: Token): boolean {
  return token.hidden || token.layer === "gm";
}

/**
 * A group picked on the board fights on its own. One picked token is usually
 * whatever the GM looked at last, so everyone players can see joins as well.
 */
export function initialCombatSetupTokenIds(tokens: Token[], selectedTokenIds: string[]): string[] {
  const selected = new Set(selectedTokenIds);
  const group = tokens.filter((token) => selected.has(token.id));
  const starting = group.length > 1 ? group : tokens.filter((token) => selected.has(token.id) || (token.actorId && !hiddenInitiative(token)));
  return starting.map((token) => token.id);
}

export function validateCombatSetup(input: {
  tokens: Token[];
  actors: Actor[];
  selectedTokenIds: string[];
  initiativeDrafts: Record<string, string>;
  surprisedTokenIds?: string[];
  surpriseEnabled?: boolean;
  rollNpcInitiative: boolean;
  rollCharacterInitiative?: boolean;
  seat?: CampaignMemberInfo;
  manualTurnOrder?: boolean;
}): CombatSetupValidation {
  const selected = new Set(input.selectedTokenIds);
  const tokensById = new Map(input.tokens.map((token) => [token.id, token]));
  const participants = input.selectedTokenIds.flatMap((tokenId) => {
    const token = tokensById.get(tokenId);
    return token && selected.has(token.id) ? [token] : [];
  });
  if (participants.length === 0) return { error: t("Choose at least one scene token.") };

  const actors = new Map(input.actors.map((actor) => [actor.id, actor]));
  const manualInitiatives: Record<string, number> = {};
  const characterRolls: NonNullable<CombatSetupSelection["characterRolls"]> = {};
  for (const token of participants) {
    const actor = token.actorId ? actors.get(token.actorId) : undefined;
    if (input.rollNpcInitiative && isNpcInitiativeActor(actor)) continue;
    const draft = input.initiativeDrafts[token.id]?.trim() ?? "";
    if (!draft && input.rollCharacterInitiative && canRollCharacterInitiative(actor, input.seat)) {
      characterRolls[token.id] = { actorId: actor.id, hidden: hiddenInitiative(token) };
      continue;
    }
    const initiative = Number(draft);
    if (!draft || !Number.isFinite(initiative)) {
      return { error: t("Enter initiative for {0}.", token.name) };
    }
    manualInitiatives[token.id] = initiative;
  }

  return {
    submission: {
      tokenIds: participants.map((token) => token.id),
      manualInitiatives,
      ...(Object.keys(characterRolls).length ? { characterRolls } : {}),
      surprisedTokenIds: input.surpriseEnabled === false ? [] : (input.surprisedTokenIds ?? []).filter((tokenId) => selected.has(tokenId) && tokensById.has(tokenId)),
      surpriseEnabled: input.surpriseEnabled !== false,
      rollNpcInitiative: input.rollNpcInitiative,
      manualTurnOrder: input.manualTurnOrder === true
    }
  };
}

export function moveCombatSetupToken(tokenIds: string[], tokenId: string, direction: -1 | 1): string[] {
  const index = tokenIds.indexOf(tokenId);
  const destination = index + direction;
  if (index < 0 || destination < 0 || destination >= tokenIds.length) return tokenIds;
  const next = [...tokenIds];
  [next[index], next[destination]] = [next[destination]!, next[index]!];
  return next;
}
