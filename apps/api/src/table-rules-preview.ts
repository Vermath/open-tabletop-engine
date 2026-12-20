import { tableSounds } from "@open-tabletop/api-contracts";
import { tokenCenter, type CampaignMember, type StoredTableRule, type StoredTableRulePrompt,
  type TableRuleDraft, type TableRulePreview, type TableRules, type Token } from "@open-tabletop/core";
import { canCampaign } from "./campaign-record-access.js";
import { foregroundContains } from "./scene-foreground.js";
import type { StateStore } from "./store.js";
import { ruleDigest } from "./table-rules-validation.js";

export function ruleManager(store: StateStore, campaignId: string, userId: string): CampaignMember | undefined {
  const { state } = store;
  const member = state.members.find((row) => row.campaignId === campaignId && row.userId === userId);
  if (!member || !["gm", "owner", "assistant_gm"].includes(member.role)) return;
  const campaign = state.campaigns.find((row) => row.id === campaignId);
  if (!campaign || !state.users.some((row) => row.id === userId && !row.disabledAt)) return;
  if (campaign.organizationId && !state.organizationMembers.some((row) =>
    row.organizationId === campaign.organizationId && row.userId === userId)) return;
  // Area previews and private activity can name GM-only foreground tiles.
  for (const permission of ["campaign.read", "campaign.update", "scene.read", "scene.update", "token.read", "token.reveal", "combat.manage"] as const) {
    if (!canCampaign(store, userId, campaignId, permission)) return;
  }
  return member;
}

export function definitionOf(rule: TableRuleDraft): TableRuleDraft {
  const { name, mode, trigger, repeat, effects } = rule;
  return { name, mode, trigger, repeat, effects };
}

export function rulePreview(store: StateStore, member: CampaignMember, rule: TableRuleDraft): TableRulePreview {
  const { state } = store;
  const { campaignId, userId } = member;
  const { effects, trigger } = rule;
  const shared: string[] = [];
  const signature: unknown[] = [campaignId, definitionOf(rule)];
  let problem: string | undefined;
  let when = "On your command";
  if ("sceneId" in trigger) {
    const scene = state.scenes.find((row) => row.id === trigger.sceneId && row.campaignId === campaignId);
    when = scene ? scene.name.slice(0, 140) + " goes live" : "Missing scene";
    if (!scene) problem = "Select an available scene.";
    else {
      signature.push(scene.name);
      if (trigger.kind === "area") {
        const area = scene.foregroundTiles?.find((item) => item.id === trigger.tileId);
        if (!area) {
          when = "Missing area on " + scene.name.slice(0, 140);
          problem = "Choose an available foreground area.";
        }
        else {
          when = "A player token enters " + area.label + " on " + scene.name.slice(0, 140);
          signature.push(area.label, area.x, area.y, area.width, area.height, area.shape);
        }
      }
      if (trigger.kind === "door") {
        const door = scene.walls.find((item) => item.id === trigger.wallId && item.kind === "door");
        if (!door) {
          when = "Missing door on " + scene.name.slice(0, 140);
          problem = "Choose an available door.";
        }
        else {
          when = "Door at " + Math.round(door.x1) + ", " + Math.round(door.y1) + " opens on " + scene.name.slice(0, 140);
          signature.push(door.x1, door.y1, door.x2, door.y2);
        }
      }
    }
  } else if (trigger.kind === "round") when = "Combat reaches round " + trigger.round;
  else if (trigger.kind === "clock") {
    const clock = state.tableClocks.find((item) => item.campaignId === campaignId && item.id === trigger.clockId);
    when = clock ? clock.label + " fills" : "Missing progress clock";
    if (!clock) problem = "Choose an available progress clock.";
    else signature.push(clock.label, clock.segments);
  }
  if (effects.narration) {
    shared.push("Post “" + effects.narration + "” in public chat");
    if (!canCampaign(store, userId, campaignId, "chat.write")) problem = "You need permission to post to chat.";
  }
  if (effects.clockId) {
    const clock = state.tableClocks.find((row) => row.campaignId === campaignId && row.id === effects.clockId);
    if (!clock) problem = "Choose an available clock to advance.";
    else {
      shared.push("Advance " + clock.label + " by one segment");
      signature.push(clock.label, clock.segments);
      if (clock.filled >= clock.segments) problem = clock.label + " is already full. Lower it before running this rule.";
    }
  }
  if (effects.sound) shared.push("Play " + tableSounds[effects.sound].name + " at half volume");
  return { when, shared, key: ruleDigest(signature), ...(problem && { problem }) };
}

export function authorizedRule(store: StateStore, campaignId: string, rule: StoredTableRule) {
  const auth = rule.authorization;
  const member = auth && ruleManager(store, campaignId, auth.userId);
  if (!member || member.id !== auth.memberId) return;
  const preview = rulePreview(store, member, rule);
  if (preview.key !== auth.previewKey) preview.problem = "The linked scene, area or clock changed. Review and arm this rule again.";
  return { member, preview };
}

export function playerToken(store: StateStore, campaignId: string, token: Token): boolean {
  if (token.hidden || (token.layer ?? "player") !== "player") return false;
  const owner = token.actorId && store.state.actors.find((row) => row.id === token.actorId && row.campaignId === campaignId)?.ownerUserId;
  return store.state.members.some((member) => member.campaignId === campaignId && member.role === "player"
    && (owner === member.userId || token.ownerUserIds?.includes(member.userId))
    && store.state.users.some((row) => row.id === member.userId && !row.disabledAt));
}

export function promptStillApplies(store: StateStore, campaignId: string, rule: StoredTableRule, prompt: StoredTableRulePrompt): boolean {
  const { trigger } = rule;
  const { state } = store;
  switch (trigger.kind) {
    case "scene": case "door": case "area": {
      const scene = state.scenes.find((row) => row.id === trigger.sceneId && row.campaignId === campaignId && row.active);
      if (!scene) return false;
      if (trigger.kind === "scene") return scene.id === prompt.sourceId;
      if (trigger.kind === "door") return scene.walls.some((wall) => wall.id === trigger.wallId && wall.kind === "door" && wall.open);
      const area = scene.foregroundTiles?.find((row) => row.id === trigger.tileId);
      const token = area && state.tokens.find((row) => row.id === prompt.sourceId && row.sceneId === scene.id);
      return Boolean(area && token && playerToken(store, campaignId, token) && foregroundContains(area, tokenCenter(token)));
    }
    case "round":
      return state.combats.some((row) => row.campaignId === campaignId && row.id === prompt.sourceId && row.active && row.round === trigger.round);
    case "clock":
      return state.tableClocks.some((row) => row.campaignId === campaignId && row.id === trigger.clockId
        && row.filled === row.segments && row.updatedAt === prompt.sourceRevision);
    case "manual": return false;
  }
}

export function tableRulesForUser(store: StateStore, campaignId: string, userId: string): TableRules | undefined {
  const member = ruleManager(store, campaignId, userId);
  if (!member) return;
  const board = store.state.tableRules.find((item) => item.campaignId === campaignId);
  const rules = (board?.rules ?? []).map((rule) => {
    const preview = rulePreview(store, member, rule);
    if (rule.authorization) {
      const access = authorizedRule(store, campaignId, rule);
      if (!access) preview.problem = "The GM who armed this rule has lost access. Disable and rearm to take over.";
      else if (access.preview.problem) preview.problem = access.preview.problem;
    }
    return { ...definitionOf(rule), id: rule.id, armed: !!rule.authorization, preview };
  });
  const pending = (board?.pending ?? []).flatMap((entry) => {
    const { id, ruleId, occurredAt, reason } = entry;
    const rule = board?.rules.find((item) => item.id === ruleId);
    if (!rule) return [];
    const problem = !promptStillApplies(store, campaignId, rule, entry) ? "The trigger no longer applies." :
      rules.find((item) => item.id === ruleId)?.preview.problem;
    return [{ id, ruleId, occurredAt, reason, ...(problem && { problem }) }];
  });
  return {
    campaignId, updatedAt: board?.updatedAt ?? null, paused: board?.paused ?? false, rules, pending,
    history: board?.history ?? [],
  };
}
