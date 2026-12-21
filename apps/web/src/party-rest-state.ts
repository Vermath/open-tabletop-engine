import type { PartyRest, PartyRestKind, PartyRestParticipant, PartyRestTarget } from "@open-tabletop/api-contracts";
import type { Actor } from "@open-tabletop/core";
import type { CampaignMemberInfo, Snapshot } from "./api.js";
import { canReadActorSheet } from "./actor-rails.js";
import type { TableToolsStatus } from "./table-tools-state.js";

export const firstRest = new Date(0).toISOString();
export interface RestTable {
  seat: CampaignMemberInfo;
  manager: boolean;
  actors: Actor[];
  plan?: PartyRest;
  onRefresh(): Promise<void>;
}

export function partyRestTable(snapshot: Pick<Snapshot, "actors" | "partyRest" | "membershipScope">,
  seat: CampaignMemberInfo, onRefresh: RestTable["onRefresh"]): RestTable | undefined {
  const { campaignId, userId, permissions, role } = seat;
  const scope = snapshot.membershipScope;
  if (!seat.active || userId !== seat.user.id || !permissions.includes("campaign.read") ||
      (scope && (scope.campaignId !== campaignId || scope.userId !== userId))) return;
  const manager = ["owner", "gm", "assistant_gm"].includes(role) && permissions.includes("combat.manage") &&
    permissions.includes("actor.readPrivate") && permissions.includes("actor.update") && permissions.includes("actor.read");
  const plan = snapshot.partyRest;
  if (!manager && (role !== "player" || !permissions.includes("actor.updateOwned") || plan?.phase !== "inviting")) return;
  const actors = snapshot.actors.filter(actor => actor.campaignId === campaignId && actor.systemId === "dnd-5e-srd" &&
    actor.type === "character" && canReadActorSheet(actor, userId, permissions) && (manager || actor.ownerUserId === userId));
  if (manager) {
    if (!actors.length && plan?.phase !== "inviting" && plan?.phase !== "review") return;
    return { seat, manager, actors, plan, onRefresh };
  }
  const participants = plan?.participants.filter(row => row.canChoose && !row.stale &&
    actors.some(actor => actor.id === row.actorId && actor.updatedAt === row.expectedActorUpdatedAt));
  if (!plan || !participants?.length) return;
  return { seat, manager, actors, plan: { ...plan, participants }, onRefresh };
}

export function partyRestStatus(table?: RestTable): TableToolsStatus | undefined {
  const plan = table?.plan;
  if (!plan) return;
  if (table.manager && plan.phase === "review") {
    return { tab: "rest", tone: "prompt", text: "Review rest", description: "Review the party’s recovery." };
  }
  if (plan.phase !== "inviting") return;
  if (table.manager) return { tab: "rest", text: "Rest", description: "Review the party’s Hit Dice choices." };
  if (plan.participants.some(row => !row.choice)) {
    return { tab: "rest", tone: "prompt", text: "Rest?", description: "Choose Hit Dice for a short rest." };
  }
}

export function restTarget(actor: Actor): PartyRestTarget {
  return { actorId: actor.id, expectedActorUpdatedAt: actor.updatedAt };
}

export function restUnavailable(actor: Actor) {
  const { lifeState, conditions, hp } = actor.data;
  if (["dead", "defeated"].includes(String(lifeState).toLowerCase().trim()) ||
      (Array.isArray(conditions) && conditions.some(row => (row?.id ?? row) === "dead"))) return "Dead or defeated";
  if (!hp || typeof hp !== "object" || !("current" in hp) || typeof hp.current !== "number") return "Check HP on the sheet";
  if (hp.current <= 0) return "Needs at least 1 HP";
}

export function restParticipants(table: RestTable) {
  const byId = new Map(table.actors.map(actor => [actor.id, actor]));
  return (table.plan?.participants ?? []).map(row => {
    const actor = byId.get(row.actorId);
    const stale = !!row.stale || actor?.updatedAt !== row.expectedActorUpdatedAt;
    return { row, actor, stale, blocked: !actor ? "No longer on the roster" : restUnavailable(actor) };
  });
}

export interface RestDraft {
  revision: string;
  restType: PartyRestKind;
  targets: PartyRestTarget[];
}

export function validRestDraft(input: unknown): input is RestDraft {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const { revision, restType, targets } = input as RestDraft;
  return Object.keys(input).length === 3 && typeof revision === "string" && revision.length <= 64 &&
    (restType === "short" || restType === "long") && Array.isArray(targets) && targets.length <= 24 &&
    targets.every(row => row && typeof row === "object" && Object.keys(row).length === 2 &&
      typeof row.actorId === "string" && !!row.actorId && row.actorId.length <= 1024 &&
      typeof row.expectedActorUpdatedAt === "string" && row.expectedActorUpdatedAt.length <= 64) &&
    new Set(targets.map(row => row.actorId)).size === targets.length;
}

export function choiceLabel(row: PartyRestParticipant) {
  if (!row.choice) return row.awaitingOwner ? "Awaiting owner" : "No choices";
  const count = row.choice.hitDice.length;
  return (count === 1 ? "1 Hit Die" : count + " Hit Dice") + (row.choice.sorcerousRestoration ? " · Sorcerous Restoration" : "");
}
