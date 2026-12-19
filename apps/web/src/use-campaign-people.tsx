import type { Campaign, PermissionName, UserRole } from "@open-tabletop/core";
import { Copy, UserPlus } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { ApiError, apiPost, loadOrganizationInvites, revokeInvite, transferCampaignOwnership, type CampaignInviteInfo, type InviteCreateInfo, type Snapshot } from "./api.js";
import type { CampaignOwnershipTransferInput } from "./campaign-ownership-transfer.js";
import { reconcileInviteCreation } from "./campaign-people-state.js";
import { DeferredPanel, LazyCampaignMembersPanel, LazyCampaignOwnershipTransfer, LazyOrganizationInviteRoster } from "./deferred-panels.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import type { CampaignSetupProgress } from "./campaign-setup-state.js";
import { absoluteInviteUrl } from "./startup-state.js";
import type { ManageCategoryId, WorkspaceMode } from "./workspace-types.js";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";

interface CampaignPeopleOptions extends SnapshotUpdates {
  campaignId: string;
  currentUserId: string;
  canManageActiveOrganization: boolean;
  manageCategory: ManageCategoryId;
  workspaceMode: WorkspaceMode;
  snapshot: Pick<Snapshot, "members" | "organizationInvites" | "session">;
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  requests: Pick<WorkspaceRequests,
    "beginAppendMutation" | "completeAppendMutation" | "runWorkspaceBoundAction" |
    "workspaceBoundRequestIsCurrent" | "workspaceRequestIsCurrent">;
  refresh: RefreshWorkspace;
  setStatus(text: string): void;
  reportError(error: unknown): void;
}

interface CampaignPeoplePanelData {
  selectedCampaign?: Campaign;
  hasPermission(permission: PermissionName): boolean;
}

export function useCampaignPeople(options: CampaignPeopleOptions) {
  const {
    campaignId, currentUserId, canManageActiveOrganization, manageCategory, workspaceMode,
    snapshot, snapshotRef, setSnapshot, realtimeSelectionRef, requests, refresh, setStatus, reportError
  } = options;
  const {
    beginAppendMutation, completeAppendMutation, runWorkspaceBoundAction,
    workspaceBoundRequestIsCurrent, workspaceRequestIsCurrent
  } = requests;
  const inviteLinkRef = useRef<HTMLInputElement | null>(null);
  const focusInviteLinkAfterSetupRef = useRef(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<UserRole>("player");
  const [inviteToken, setInviteToken] = useState("");
  const [inviteAcceptUrl, setInviteAcceptUrl] = useState("");
  const organizationRoster = canManageActiveOrganization || snapshot.session?.serverAdmin === true;
  const [campaignRosterVersion, setCampaignRosterVersion] = useState(0);

  useEffect(() => {
    if (!focusInviteLinkAfterSetupRef.current || workspaceMode !== "manage" || manageCategory !== "people" || !inviteAcceptUrl) return;
    const frame = window.requestAnimationFrame(() => {
      const inviteLink = inviteLinkRef.current;
      if (!inviteLink) return;
      focusInviteLinkAfterSetupRef.current = false;
      inviteLink.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [inviteAcceptUrl, manageCategory, workspaceMode]);

  function showSetupInvite(progress: CampaignSetupProgress) {
    const setupInvite = progress.invite;
    if (!setupInvite) return;
    focusInviteLinkAfterSetupRef.current = true;
    setInviteToken(setupInvite.token);
    setInviteAcceptUrl(absoluteInviteUrl(setupInvite.acceptUrl));
    setInviteEmail(progress.inviteEmail ?? "");
    setInviteRole(progress.inviteRole ?? "player");
  }

  function clearInviteLink() {
    setInviteToken("");
    setInviteAcceptUrl("");
  }

  async function createInvite() {
    const latestCampaign = snapshotRef.current.campaigns.find((campaign) => campaign.id === campaignId);
    if (!latestCampaign) throw new Error("Reload the campaign before creating an invite.");
    const path = canManageActiveOrganization ? "/api/v1/organization/invites" : `/api/v1/campaigns/${campaignId}/invites`;
    const payload = {
      ...(canManageActiveOrganization ? { campaignId, expectedCampaignUpdatedAt: latestCampaign.updatedAt } : {}),
      email: inviteEmail.trim() || undefined,
      role: inviteRole
    };
    const scope = `campaign-invite:create:${campaignId}`;
    const attempt = beginAppendMutation(scope, { path, payload });
    const result = await apiPost<InviteCreateInfo>(path, payload, { idempotencyKey: attempt.idempotencyKey });
    completeAppendMutation(scope, attempt);
    if (!workspaceRequestIsCurrent(campaignId, currentUserId)) return;
    setInviteToken(result.token);
    setInviteAcceptUrl(absoluteInviteUrl(result.acceptUrl));
    if (organizationRoster) {
      const invites = await loadOrganizationInvites().catch(() => snapshotRef.current.organizationInvites);
      if (!workspaceRequestIsCurrent(campaignId, currentUserId)) return;
      const nextSnapshot = reconcileInviteCreation(snapshotRef.current, campaignId, result, invites);
      snapshotRef.current = nextSnapshot;
      setSnapshot(nextSnapshot);
    } else setCampaignRosterVersion(version => version + 1);
    setStatus("Invite link ready to copy");
  }

  async function transferSelectedCampaignOwnership(input: CampaignOwnershipTransferInput, idempotencyKey: string) {
    const reviewedCampaign = snapshotRef.current.campaigns.find((campaign) => campaign.id === campaignId);
    if (!reviewedCampaign) throw new Error("Campaign not found");
    if (reviewedCampaign.ownerUserId !== currentUserId) throw new Error("Only the current campaign owner can transfer ownership");
    try {
      await runWorkspaceBoundAction(
        (request) => transferCampaignOwnership(reviewedCampaign.id, input, idempotencyKey, { signal: request.controller.signal }),
        async (result, request) => {
          await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
          if (!workspaceBoundRequestIsCurrent(request)) return;
          setStatus(`Campaign ownership transferred to ${result.newOwner.user.displayName}`);
        }
      );
    } catch (error) {
      if (error instanceof ApiError && (error.status === 403 || error.status === 409) && workspaceRequestIsCurrent(reviewedCampaign.id, currentUserId)) {
        await refresh(reviewedCampaign.id, realtimeSelectionRef.current.sceneId, { syncStatus: false }).catch(() => undefined);
        if (workspaceRequestIsCurrent(reviewedCampaign.id, currentUserId)) reportError(error);
      }
      throw error;
    }
  }

  async function copyInviteLink() {
    if (!inviteAcceptUrl) return;
    if (!navigator.clipboard) throw new Error("Clipboard access is unavailable; select and copy the link instead.");
    await navigator.clipboard.writeText(inviteAcceptUrl);
    setStatus("Invite link copied");
  }

  async function revokeListedInvite(row: CampaignInviteInfo) {
    const inviteId = row.id;
    const currentInvite = organizationRoster
      ? snapshotRef.current.organizationInvites.find((item) => item.id === inviteId)
      : row.campaignId === campaignId ? row : undefined;
    if (!currentInvite || currentInvite.updatedAt !== row.updatedAt) throw new Error("Reload invites before revoking this link.");
    const invite = await revokeInvite(inviteId, currentInvite.updatedAt, {
      idempotencyKey: sharedMutationIdempotencyKey(`campaign-invite:revoke:${inviteId}`, currentInvite.updatedAt, {})
    });
    if (!workspaceRequestIsCurrent(campaignId, currentUserId)) return;
    if (organizationRoster) {
      const invites = await loadOrganizationInvites().catch(() => snapshotRef.current.organizationInvites.map((item) => item.id === invite.id ? { ...item, ...invite } : item));
      if (!workspaceRequestIsCurrent(campaignId, currentUserId)) return;
      setSnapshot((current) => ({ ...current, organizationInvites: invites }));
    } else setCampaignRosterVersion(version => version + 1);
    clearInviteLink();
    setStatus("Invite revoked");
  }

  function renderCampaignPeople({ selectedCampaign, hasPermission }: CampaignPeoplePanelData) {
    return (
      <>
        <DeferredPanel label="campaign members">
          <LazyCampaignMembersPanel
            campaignId={campaignId}
            currentUserId={currentUserId}
            members={snapshot.members}
            canManage={hasPermission("campaign.update")}
            onMemberUpdated={(member) => setSnapshot((current) => ({ ...current, members: current.members.map((candidate) => candidate.id === member.id ? member : candidate) }))}
            onMemberRemoved={(memberId) => setSnapshot((current) => ({ ...current, members: current.members.filter((candidate) => candidate.id !== memberId) }))}
            onRefresh={async () => { await refresh(campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false }); }}
            onStatus={setStatus}
          />
        </DeferredPanel>
        {(hasPermission("campaign.update") || canManageActiveOrganization) && (
          <form
            className="account-box"
            onSubmit={(event) => {
              event.preventDefault();
              createInvite().catch(reportError);
            }}
          >
            <div className="section-title">Invites</div>
            <input aria-label="Invite email" type="email" autoComplete="email" value={inviteEmail} placeholder="player@example.com" onChange={(event) => setInviteEmail(event.target.value)} />
            <select aria-label="Invite role" value={inviteRole} onChange={(event) => setInviteRole(event.target.value as UserRole)}>
              <option value="player">Player</option>
              <option value="observer">Observer</option>
              <option value="assistant_gm">Assistant GM</option>
              <option value="gm">GM</option>
            </select>
            <button className="ghost-button wide" type="submit">
              <UserPlus size={16} /> Invite
            </button>
            {inviteAcceptUrl && (
              <div className="invite-link-row">
                <input ref={inviteLinkRef} aria-label="Invite link" readOnly value={inviteAcceptUrl} onFocus={(event) => event.currentTarget.select()} />
                <button className="primary-button" type="button" onClick={() => copyInviteLink().catch(reportError)}>
                  <Copy size={16} /> Copy link
                </button>
              </div>
            )}
            {inviteToken && <input aria-label="Invite token" readOnly value={inviteToken} onFocus={(event) => event.currentTarget.select()} />}
            <DeferredPanel label="invitation list">
              <LazyOrganizationInviteRoster key={JSON.stringify([currentUserId, campaignId, organizationRoster, campaignRosterVersion])}
                campaign={organizationRoster ? undefined : selectedCampaign}
                invites={organizationRoster ? snapshot.organizationInvites : []}
                onRevoke={(invite) => { void revokeListedInvite(invite).catch(reportError); }} />
            </DeferredPanel>
          </form>
        )}
        {selectedCampaign && (
          <DeferredPanel label="ownership transfer">
            <LazyCampaignOwnershipTransfer
              campaign={selectedCampaign}
              members={snapshot.members}
              currentUserId={currentUserId}
              onTransfer={transferSelectedCampaignOwnership}
            />
          </DeferredPanel>
        )}
      </>
    );
  }

  return { inviteToken, showSetupInvite, clearInviteLink, renderCampaignPeople };
}
