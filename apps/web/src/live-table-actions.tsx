import type { CampaignMemberInfo, Snapshot } from "./api.js";
import { DeferredPanel, LazyPartyRollPanel, LazyTableToolsPanel } from "./deferred-panels.js";
import { TableEffects } from "./table-effects.js";
import type { TableSignals } from "./table-signals.js";
import type { TableToolsUpdate } from "./table-tools-state.js";

interface LiveTableActionsProps {
  snapshot: Pick<Snapshot, "members" | "actors" | "partyRollRequests" | "tableTools" | "tableRules" | "scenes">;
  member: CampaignMemberInfo;
  table: TableSignals;
  sceneId?: string;
  showMap?: () => void;
  canManage: boolean;
  canRoll: boolean;
  onRefresh(): Promise<void>;
  onUpdate(update: TableToolsUpdate): void;
}

export function LiveTableActions({ snapshot, member, canManage, canRoll, onRefresh, onUpdate, table, sceneId, showMap }: LiveTableActionsProps) {
  const { campaignId, userId, role } = member;
  const tools = snapshot.tableTools;
  const requests = (snapshot.partyRollRequests ?? []).filter((entry) => entry.campaignId === campaignId).flatMap((entry) => {
    if (canManage) return [entry];
    if (role !== "player" || !canRoll) return [];
    const recipients = entry.recipients.filter((row) => row.userId === userId && snapshot.actors.some((actor) => actor.id === row.actorId && actor.ownerUserId === userId));
    return recipients.length ? [{ ...entry, recipients }] : [];
  });
  const reactions = member.permissions.includes("chat.read");
  if (!reactions && !canManage && !requests.length && tools?.campaignId !== campaignId) return null;
  return <div className="live-table-actions" role="group" aria-label="Live table actions">
    {reactions && <TableEffects table={table} canSend={member.permissions.includes("chat.write")} canDirect={member.permissions.includes("scene.update")} sceneId={sceneId} showMap={showMap} />}
    {(canManage || requests.length > 0) && <DeferredPanel label="party rolls">
      <LazyPartyRollPanel campaignId={campaignId} currentUserId={userId} canManage={canManage} requests={requests} onRefresh={onRefresh} />
    </DeferredPanel>}
    {tools?.campaignId === campaignId && <DeferredPanel label="table tools">
      <LazyTableToolsPanel tools={tools} members={snapshot.members} currentUserId={userId} canManage={canManage} onUpdate={onUpdate}
        ruleContext={canManage && snapshot.tableRules?.campaignId === campaignId ? {
          board: snapshot.tableRules, scenes: snapshot.scenes.filter((scene) => scene.campaignId === campaignId), onRefresh,
        } : undefined} />
    </DeferredPanel>}
  </div>;
}
