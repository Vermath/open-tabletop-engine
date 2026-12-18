import { useRef } from "react";
import type { CampaignMemberInfo, Snapshot } from "./api.js";
import { DeferredPanel, LazyPartyRollPanel, LazyTableToolsPanel } from "./deferred-panels.js";
import type { PartyRollHandle } from "./party-roll-panel.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import { TableEffects } from "./table-effects.js";
import type { TableSignals } from "./table-signals.js";
import type { TableToolsUpdate } from "./table-tools-state.js";

export interface CatchUpNavigation {
  epoch: number;
  connected: boolean;
  concealedRollIds: ReadonlySet<string>;
  selectInspectorTab(tab: "chat" | "combat" | "journal"): void;
  selectScene(id: string, worldId?: string): boolean;
  selectJournal(id: string): void;
}

interface LiveTableActionsProps {
  snapshot: Pick<Snapshot, "members" | "actors" | "partyRollRequests" | "tableTools" | "tableRules" | "scenes"
    | "journals" | "combats" | "history" | "session" | "membershipScope" | "chat" | "rolls">;
  member: CampaignMemberInfo;
  catchUp?: CatchUpNavigation;
  table: TableSignals;
  sceneId?: string;
  showMap?: () => void;
  canManage: boolean;
  canRoll: boolean;
  onRefresh(): Promise<void>;
  onUpdate(update: TableToolsUpdate): void;
}

export function LiveTableActions({ snapshot, member, canManage, canRoll, onRefresh, onUpdate, table, sceneId, showMap, catchUp }: LiveTableActionsProps) {
  const party = useRef<PartyRollHandle>(null);
  const { campaignId, userId, role } = member;
  const tools = snapshot.tableTools;
  const requests = (snapshot.partyRollRequests ?? []).filter((entry) => entry.campaignId === campaignId).flatMap((entry) => {
    if (canManage) return [entry];
    if (role !== "player" || !canRoll) return [];
    const recipients = entry.recipients.filter((row) => row.userId === userId && snapshot.actors.some((actor) =>
      actor.campaignId === campaignId && actor.id === row.actorId && actor.type === "character" && actor.ownerUserId === userId));
    return recipients.length ? [{ ...entry, recipients, challenge: entry.challenge?.audience === "recipients" ? entry.challenge : undefined }] : [];
  });
  const reactions = member.permissions.includes("chat.read");
  if (!reactions && !canManage && !requests.length && tools?.campaignId !== campaignId) return null;
  return <div className="live-table-actions" role="group" aria-label="Live table actions">
    {reactions && <TableEffects table={table} canSend={member.permissions.includes("chat.write")} canDirect={member.permissions.includes("scene.update")} sceneId={sceneId} showMap={showMap} />}
    {(canManage || requests.length > 0) && <DeferredPanel label="party rolls">
      <LazyPartyRollPanel key={JSON.stringify([member.id, member.role, member.createdAt, canManage, catchUp?.epoch])}
        handle={party} campaignId={campaignId} draftKey={canManage ? localDraftKeyForSeat("party-roll", member) : undefined}
        truncated={snapshot.history?.collections.partyRollRequests?.truncated} canManage={canManage} requests={requests} onRefresh={onRefresh} />
    </DeferredPanel>}
    {tools?.campaignId === campaignId && <DeferredPanel label="table tools">
      <LazyTableToolsPanel key={JSON.stringify([member.id, catchUp?.epoch])} tools={tools} members={snapshot.members} currentUserId={userId} canManage={canManage} onUpdate={onUpdate}
        catchUp={catchUp && { ...catchUp, snapshot, member, requests, showMap, openRequest: (id) => party.current?.openRequest(id) }}
        ruleContext={canManage && snapshot.tableRules?.campaignId === campaignId ? {
          board: snapshot.tableRules, scenes: snapshot.scenes.filter((scene) => scene.campaignId === campaignId), onRefresh,
        } : undefined} />
    </DeferredPanel>}
  </div>;
}
