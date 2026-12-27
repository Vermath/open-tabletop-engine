import type { Campaign, PermissionName, UserRole } from "@open-tabletop/core";
import { Copy, Share2, UserPlus } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { ApiError, apiPost, loadCampaignInvites, loadOrganizationInvites, revokeInvite, transferCampaignOwnership, type CampaignInviteInfo, type InviteCreateInfo, type Snapshot } from "./api.js";
import type { CampaignOwnershipTransferInput } from "./campaign-ownership-transfer.js";
import { reconcileInviteCreation } from "./campaign-people-state.js";
import { DeferredPanel, LazyCampaignMembersPanel, LazyCampaignOwnershipTransfer, LazyOrganizationInviteRoster } from "./deferred-panels.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import type { CampaignSetupProgress } from "./campaign-setup-state.js";
import { absoluteInviteUrl } from "./startup-state.js";
import { recordShareUrl } from "./table-path.js";
import type { ManageCategoryId, WorkspaceMode } from "./workspace-types.js";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";

const localLink = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);

// Invitations are issued locally, including when sharing has already started.
// Keep the People link and the desktop Copy button on the same public address.
function useDesktopInvite(local: string, token: string, visible: boolean) {
  const [published, setPublished] = useState("");
  useEffect(() => {
    const desktop = window.otteDesktop;
    if (!desktop || !visible || !token) {
      setPublished("");
      return;
    }
    let active = true;
    const read = async () => {
      const relay = await desktop.getDesktopStatus().then(status => status.relay).catch(() => undefined);
      if (active) setPublished(recordShareUrl("", "", relay));
    };
    void read();
    const timer = window.setInterval(read, 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, [visible, token]);
  return published && token && visible ? published + "/join?invite=" + encodeURIComponent(token) : local;
}

interface CampaignPeopleOptions extends SnapshotUpdates {
  seat?: Snapshot["members"][number];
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

// Only the GM of this campaign needs its invitations. Use one list for the
// checklist and People, without copying these rows into the organization.
function useTableInvites(seat?: CampaignPeopleOptions["seat"]) {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ key: string; rows: CampaignInviteInfo[] | "failed" }>();
  const campaignId = seat?.campaignId;
  const key = seat ? JSON.stringify([campaignId, seat.userId, seat.id, seat.updatedAt, version]) : undefined;
  useEffect(() => {
    if (!campaignId || !key) {
      setResult(undefined);
      return;
    }
    const controller = new AbortController();
    void loadCampaignInvites(campaignId, controller.signal).then(
      rows => { if (!controller.signal.aborted) setResult({ key, rows: rows.filter(row => row.campaignId === campaignId) }); },
      () => { if (!controller.signal.aborted) setResult({ key, rows: "failed" }); }
    );
    return () => controller.abort();
  }, [campaignId, key]);
  return { rows: result?.key === key ? result?.rows : undefined, reload: () => setVersion(n => n + 1) };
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
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<UserRole>("player");
  const [issuedInvite, setIssuedInvite] = useState<InviteCreateInfo>();
  const activeInvite = issuedInvite?.invite.campaignId === campaignId && issuedInvite.invite.invitedByUserId === currentUserId
    && snapshot.session?.user.id === currentUserId && (canManageActiveOrganization || options.seat?.permissions.includes("campaign.update"))
    ? issuedInvite : undefined;
  const inviteToken = activeInvite?.token ?? "";
  const localAcceptUrl = activeInvite ? absoluteInviteUrl(activeInvite.acceptUrl) : "";
  const inviteAcceptUrl = useDesktopInvite(localAcceptUrl, inviteToken, workspaceMode === "manage");
  const issuingInvite = useRef(false);
  const [inviteBusy, setInviteBusy] = useState(false);
  const organizationRoster = canManageActiveOrganization || snapshot.session?.serverAdmin === true;
  const needsCampaignInvites = !organizationRoster && options.seat?.permissions.includes("campaign.update") &&
    workspaceMode === "manage" && (manageCategory === "people" || (manageCategory === "campaign" && snapshot.members.length < 2));
  const tableInvites = useTableInvites(needsCampaignInvites ? options.seat : undefined);
  const invitations = organizationRoster ? snapshot.organizationInvites : Array.isArray(tableInvites.rows) ? tableInvites.rows : [];
  const pendingInviteCount = invitations.filter(row => row.campaignId === campaignId && row.status === "pending").length;

  function showSetupInvite(progress: CampaignSetupProgress) {
    const setupInvite = progress.invite;
    if (!setupInvite) return;
    setIssuedInvite(setupInvite);
    setInviteEmail(progress.inviteEmail ?? "");
    setInviteRole(progress.inviteRole ?? "player");
    return inviteLinkRef;
  }

  function clearInviteLink() {
    setIssuedInvite(undefined);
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
    // A one-time invitation cannot safely be replayed. Block a second submit
    // even if both events arrive before React disables the form button.
    if (issuingInvite.current) return;
    const scope = `campaign-invite:create:${campaignId}`;
    const attempt = beginAppendMutation(scope, { path, payload });
    issuingInvite.current = true;
    setInviteBusy(true);
    try {
      await runWorkspaceBoundAction(
        request => apiPost<InviteCreateInfo>(path, payload, { idempotencyKey: attempt.idempotencyKey, signal: request.controller.signal }),
        async (result, request) => {
          completeAppendMutation(scope, attempt);
          setIssuedInvite(result);
          if (organizationRoster) {
            const invites = await loadOrganizationInvites().catch(() => snapshotRef.current.organizationInvites);
            if (!workspaceBoundRequestIsCurrent(request)) return;
            const nextSnapshot = reconcileInviteCreation(snapshotRef.current, campaignId, result, invites);
            snapshotRef.current = nextSnapshot;
            setSnapshot(nextSnapshot);
          } else tableInvites.reload();
        }
      );
    } finally {
      issuingInvite.current = false;
      setInviteBusy(false);
    }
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

  async function shareInviteLink() {
    try {
      await navigator.share({ title: "Join my table", url: inviteAcceptUrl });
    } catch (error) {
      // Closing the share sheet is not a failure.
      if (!(error instanceof DOMException && error.name === "AbortError")) throw error;
    }
  }

  async function revokeListedInvite(row: CampaignInviteInfo) {
    const inviteId = row.id;
    const list = organizationRoster ? snapshotRef.current.organizationInvites : invitations;
    const currentInvite = list.find(item => item.id === inviteId && item.campaignId === row.campaignId);
    if (!currentInvite || currentInvite.updatedAt !== row.updatedAt) throw new Error("Reload invites before revoking this link.");
    const invite = await revokeInvite(inviteId, currentInvite.updatedAt, {
      idempotencyKey: sharedMutationIdempotencyKey(`campaign-invite:revoke:${inviteId}`, currentInvite.updatedAt, {})
    });
    if (!workspaceRequestIsCurrent(campaignId, currentUserId)) return;
    if (organizationRoster) {
      const invites = await loadOrganizationInvites().catch(() => snapshotRef.current.organizationInvites.map((item) => item.id === invite.id ? { ...item, ...invite } : item));
      if (!workspaceRequestIsCurrent(campaignId, currentUserId)) return;
      setSnapshot((current) => ({ ...current, organizationInvites: invites }));
    } else tableInvites.reload();
    setIssuedInvite(current => current?.invite.id === inviteId ? undefined : current);
    setStatus("Invite revoked");
  }

  function renderCampaignPeople({ selectedCampaign, hasPermission }: CampaignPeoplePanelData) {
    return (
      <>
        {(hasPermission("campaign.update") || canManageActiveOrganization) && (
          <form
            className="account-box"
            onSubmit={(event) => {
              event.preventDefault();
              createInvite().catch(reportError);
            }}
          >
            <div className="section-title">Invite someone</div>
            <p className="invite-how">Make a link, then send it yourself in a text or chat. OpenTabletop doesn’t email it.</p>
            <label className="invite-field"><span>They join as</span>
              <select aria-label="Invite role" value={inviteRole} onChange={(event) => setInviteRole(event.target.value as UserRole)}>
                <option value="player">Player</option>
                <option value="observer">Observer</option>
                <option value="assistant_gm">Assistant GM</option>
                <option value="gm">GM</option>
              </select>
            </label>
            <label className="invite-field"><span>Only for this email <small>Optional</small></span>
              <input aria-label="Invite email" type="email" autoComplete="off" value={inviteEmail} placeholder="Anyone with the link" onChange={(event) => setInviteEmail(event.target.value)} />
            </label>
            <button className="primary-button wide" type="submit" disabled={inviteBusy}>
              <UserPlus size={16} /> Create invite link
            </button>
            {activeInvite && <p className="invite-how" role="status">{activeInvite.invite.email
              ? <>Send this to {activeInvite.invite.email}. Only that email can use it.</> : "Send this to one person. It works once."}{" "}
              It expires {new Date(activeInvite.invite.expiresAt).toLocaleDateString(undefined, { month: "long", day: "numeric" })}.</p>}
            {activeInvite && localLink(inviteAcceptUrl) && <p className="invite-how">This link only opens on this computer. Share the table online first, or use its public address.</p>}
            {inviteAcceptUrl && (
              <div className="invite-link-row">
                <input ref={inviteLinkRef} aria-label="Invite link" readOnly value={inviteAcceptUrl} onFocus={(event) => event.currentTarget.select()} />
                <button className="primary-button" type="button" onClick={() => copyInviteLink().catch(reportError)}>
                  <Copy size={16} /> Copy link
                </button>
                {typeof navigator !== "undefined" && "share" in navigator && <button className="ghost-button" type="button" onClick={() => shareInviteLink().catch(reportError)}>
                  <Share2 size={16} /> Share
                </button>}
              </div>
            )}
            {inviteToken && <label className="invite-field"><span>Or give them this code to type in</span>
              <input aria-label="Invite token" readOnly value={inviteToken} onFocus={(event) => event.currentTarget.select()} />
            </label>}
            {!organizationRoster && tableInvites.rows === "failed" ? <p role="alert">Couldn’t load campaign invites.{" "}
              <button type="button" className="ghost-button" onClick={tableInvites.reload}>Retry</button>
            </p> : !organizationRoster && !tableInvites.rows ? <p role="status">Loading campaign invites…</p> : (
              <DeferredPanel label="invitation list">
                <LazyOrganizationInviteRoster key={JSON.stringify([currentUserId, campaignId, organizationRoster])}
                  campaignOnly={!organizationRoster}
                  invites={organizationRoster ? snapshot.organizationInvites : selectedCampaign
                    ? invitations.map(row => ({ ...row, campaign: selectedCampaign })) : []}
                  onRevoke={(invite) => { void revokeListedInvite(invite).catch(reportError); }} />
              </DeferredPanel>
            )}
          </form>
        )}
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

  return { inviteToken, showSetupInvite, clearInviteLink, renderCampaignPeople, pendingInviteCount };
}
