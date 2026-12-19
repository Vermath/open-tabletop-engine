import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { loadCampaignInvites, type CampaignInviteInfo, type OrganizationInviteInfo } from "./api.js";

export function filterOrganizationInvites(invites: OrganizationInviteInfo[], search: string): OrganizationInviteInfo[] {
  const normalizedSearch = search.trim().toLocaleLowerCase();
  if (!normalizedSearch) return invites;
  return invites.filter((invite) => [
    invite.email ?? "open invite",
    invite.role,
    invite.status,
    invite.campaign.name,
  ].some((value) => value.toLocaleLowerCase().includes(normalizedSearch)));
}

export function OrganizationInviteRoster({
  invites: organization,
  campaign,
  defaultSearch = "",
  onRevoke,
}: {
  invites: OrganizationInviteInfo[];
  campaign?: OrganizationInviteInfo["campaign"];
  defaultSearch?: string;
  onRevoke(invite: OrganizationInviteInfo): void;
}) {
  const [search, setSearch] = useState(defaultSearch);
  // A campaign GM may manage just this table. Keep its list out of the workspace snapshot.
  const [rows, setRows] = useState<CampaignInviteInfo[] | "failed">();
  const [retry, setRetry] = useState(0);
  const campaignId = campaign?.id;
  useEffect(() => {
    if (!campaignId) return;
    const controller = new AbortController();
    void loadCampaignInvites(campaignId, controller.signal).then(
      result => { if (!controller.signal.aborted) setRows(result.filter(row => row.campaignId === campaignId)); },
      () => { if (!controller.signal.aborted) setRows("failed"); }
    );
    return () => controller.abort();
  }, [campaignId, retry]);
  if (campaign && !rows) return <p role="status">Loading campaign invites…</p>;
  if (rows === "failed") return <p role="alert">Couldn’t load campaign invites.{" "}
    <button type="button" className="ghost-button" onClick={() => { setRows(undefined); setRetry(n => n + 1); }}>Retry</button>
  </p>;
  const invites = campaign && rows ? rows.map(row => ({ ...row, campaign })) : organization;
  const visibleInvites = filterOrganizationInvites(invites, search);
  return (
    <section className="asset-pressure-list" aria-label={campaign ? "Campaign invite roster" : "Organization invite roster"}>
      <div className="operator-row">
        <strong>{visibleInvites.length === invites.length ? `${invites.length} invites` : `${visibleInvites.length} of ${invites.length} invites`}</strong>
      </div>
      <label>
        <span>Search invites</span>
        <input aria-label={campaign ? "Search campaign invites" : "Search organization invites"} value={search} placeholder="Email, campaign, role, or status" onChange={(event) => setSearch(event.target.value)} />
      </label>
      {invites.length === 0 ? (
        <p className="account-summary">{campaign ? "No campaign invites." : "No organization invites."}</p>
      ) : visibleInvites.length === 0 ? (
        <p className="account-summary">{campaign ? "No campaign invites match this search." : "No organization invites match this search."}</p>
      ) : (
        visibleInvites.map((invite) => (
          <div className="operator-row tool-call-row" key={invite.id}>
            <span>{invite.email ?? "Open invite"} - {invite.role} - {invite.campaign.name}</span>
            <strong>{invite.status}</strong>
            <button className="icon-button" type="button" title="Revoke invite" aria-label="Revoke invite" disabled={invite.status !== "pending"} onClick={() => onRevoke(invite)}>
              <X size={14} />
            </button>
          </div>
        ))
      )}
    </section>
  );
}
