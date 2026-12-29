import { useRef } from "react";
import { ShieldCheck, Swords } from "lucide-react";
import { combatReviewPrompt } from "./strike-defense-access.js";
import { PendingAreaSpells } from "./area-spells/launcher.js";
import { WatchedAreas } from "./combat-zones/launcher.js";
import { PendingOpportunities } from "./opportunities/launcher.js";
import type { CampaignMemberInfo, Snapshot } from "./api.js";
import { DeferredPanel, LazyPartyRollPanel, LazyTableToolsPanel } from "./deferred-panels.js";
import type { PartyRollHandle } from "./party-roll-panel.js";
import { partyRollsForSeat } from "./party-roll-access.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import { ShopLauncher } from "./shop-launcher.js";
import { TableEffects } from "./table-effects.js";
import type { TableSignals } from "./table-signals.js";
import type { TableToolsUpdate } from "./table-tools-state.js";

export interface CatchUpNavigation {
  epoch: number;
  connected: boolean;
  concealedRollIds: ReadonlySet<string>;
  selectInspectorTab(tab: "chat" | "combat" | "journal" | "handouts"): void;
  openChatItem(kind: "chat" | "roll", id: string): void;
  selectScene(id: string, worldId?: string): boolean;
  selectJournal(id: string): void;
  selectHandout(id: string): void;
}

interface LiveTableActionsProps {
  snapshot: Pick<Snapshot, "members" | "actors" | "partyRollRequests" | "partyRest" | "areaSpells" | "opportunityAttacks" | "tableTools" | "tableRules" | "scenes"
    | "journals" | "handouts" | "combats" | "history" | "session" | "membershipScope" | "chat" | "rolls"> & Partial<Pick<Snapshot, "items">>;
  member: CampaignMemberInfo;
  catchUp?: CatchUpNavigation;
  table: TableSignals;
  sceneId?: string;
  shop?: { actorId?: string };
  showMap?: () => void;
  canManage: boolean;
  canRoll: boolean;
  onReviewCombat(): void;
  onRefresh(): Promise<void>;
  onUpdate(update: TableToolsUpdate): void;
}

export function LiveTableActions({ snapshot, member, canManage, canRoll, onReviewCombat, onRefresh, onUpdate, table, sceneId, showMap, catchUp, shop }: LiveTableActionsProps) {
  const party = useRef<PartyRollHandle>(null);
  const { campaignId, userId } = member;
  const tools = snapshot.tableTools;
  const requests = partyRollsForSeat(snapshot, member, canManage, canRoll);
  const reactions = member.permissions.includes("chat.read");
  const review = member.active && catchUp && combatReviewPrompt(
    snapshot.combats.find(row => row.active && row.campaignId === campaignId),
    snapshot.actors, member.userId, member.permissions.includes("combat.manage"));
  const shops = shop && member.active && member.permissions.includes("actor.read");
  const manageShops = member.permissions.includes("campaign.update");
  if (!shops && !review && !reactions && !canManage && !requests.length && !snapshot.areaSpells?.length && !snapshot.opportunityAttacks?.length && tools?.campaignId !== campaignId) return null;
  return <div className="live-table-actions" role="group" aria-label="Live table actions">
    {review && catchUp && <button type="button" className="primary-button spell-inbox"
      title={review.defensesOnly ? "Review defense in Combat" : "Review combat actions"} aria-live="polite"
      aria-label={(review.defensesOnly ? "Review defense · " : "Review combat actions · ") + review.count}
      onClick={onReviewCombat}>
      {review.defensesOnly ? <ShieldCheck size={15} aria-hidden="true" /> : <Swords size={15} aria-hidden="true" />}
      <span>{review.defensesOnly ? "Defense" : "Review"}</span>{review.count}
    </button>}
    <WatchedAreas />
    <PendingAreaSpells />
    <PendingOpportunities />
    {shops && <ShopLauncher key={JSON.stringify([member.id, member.role, manageShops, catchUp?.epoch])}
      campaignId={campaignId} selectedId={shop.actorId} canManage={manageShops} onRefresh={onRefresh}
      merchants={snapshot.items?.filter((item) => item.campaignId === campaignId && item.type === "dnd5e-merchant" && !item.actorId) ?? []}
      actors={snapshot.actors.filter((actor) => actor.campaignId === campaignId && actor.systemId === "dnd-5e-srd" &&
        actor.type === "character" && (manageShops || actor.ownerUserId === member.userId))} />}
    {reactions && <TableEffects table={table} canSend={member.permissions.includes("chat.write")} canDirect={member.permissions.includes("scene.update")} sceneId={sceneId} showMap={showMap} />}
    {(canManage || requests.length > 0) && <DeferredPanel label="party rolls" compact>
      <LazyPartyRollPanel key={JSON.stringify([member.id, member.role, member.createdAt, canManage, catchUp?.epoch])}
        handle={party} campaignId={campaignId} draftKey={canManage ? localDraftKeyForSeat("party-roll", member) : undefined}
        truncated={snapshot.history?.collections.partyRollRequests?.truncated} canManage={canManage} requests={requests} onRefresh={onRefresh} />
    </DeferredPanel>}
    {tools?.campaignId === campaignId && <DeferredPanel label="table tools" compact>
      <LazyTableToolsPanel key={JSON.stringify([member.id, catchUp?.epoch])} tools={tools} members={snapshot.members} currentUserId={userId} canManage={canManage} onUpdate={onUpdate}
        restContext={{ snapshot, seat: member, onRefresh }}
        catchUp={catchUp && { ...catchUp, snapshot, member, requests, showMap, openRequest: (id) => party.current?.openRequest(id) }}
        ruleContext={canManage && snapshot.tableRules?.campaignId === campaignId ? {
          board: snapshot.tableRules, scenes: snapshot.scenes.filter((scene) => scene.campaignId === campaignId), onRefresh,
          ...((["actor.read", "actor.readPrivate", "actor.update", "dice.roll"] as const).every((permission) => member.permissions.includes(permission))
            && { actors: snapshot.actors.filter((actor) => actor.campaignId === campaignId),
              items: snapshot.items?.filter((item) => item.campaignId === campaignId && item.actorId) }),
        } : undefined} />
    </DeferredPanel>}
  </div>;
}
