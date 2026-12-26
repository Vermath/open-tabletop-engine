import type { PermissionName } from "@open-tabletop/core";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { useCampaignPeople } from "./use-campaign-people.js";
import { useCampaignSettings } from "./use-campaign-settings.js";
import { focusCampaignSetupDestination, useCampaignSetup } from "./use-campaign-setup.js";
import { useWorkspaceRequests } from "./use-workspace-requests.js";

interface Seat {
  permissions: PermissionName[];
  organizationAdmin?: boolean;
  empty?: boolean;
}

function CampaignPanels({ permissions, organizationAdmin = false, empty = false }: Seat) {
  const snapshot = createBlankCanvasDemoSnapshot();
  const selectedCampaign = empty ? undefined : snapshot.campaigns[0];
  const campaignId = selectedCampaign?.id ?? "";
  const currentUserId = snapshot.session!.user.id;
  const sceneId = snapshot.scenes[0]!.id;
  const snapshotRef = { current: snapshot };
  const realtimeSelectionRef = { current: { campaignId, userId: currentUserId, sceneId } };
  const hasPermission = (permission: PermissionName) => permissions.includes(permission);
  const refresh = async () => snapshot;
  const requests = useWorkspaceRequests(realtimeSelectionRef, snapshotRef, refresh);
  const setSnapshot = vi.fn();
  const setStatus = vi.fn();
  const reportError = vi.fn();
  const selectWorkspaceContext = vi.fn();
  const people = useCampaignPeople({
    campaignId, currentUserId, canManageActiveOrganization: organizationAdmin, manageCategory: "people",
    workspaceMode: "manage", snapshot, snapshotRef, setSnapshot, realtimeSelectionRef, requests, refresh, setStatus, reportError
  });
  const setup = useCampaignSetup({
    canManageCampaignSettings: organizationAdmin || hasPermission("campaign.update") || hasPermission("campaign.delete"),
    campaignId, currentUserId, activeOrganizationId: snapshot.organizations[0]!.id, snapshotReady: true, snapshot,
    setStatus, refresh, invalidateInFlightRefreshes: vi.fn(), selectWorkspaceContext, resetWorkspaceNavigation: vi.fn(),
    setManageCategory: vi.fn(), setWorkspaceMode: vi.fn(), showSetupInvite: people.showSetupInvite,
    workspaceButton: vi.fn(), selectStarterScene: vi.fn()
  });
  const settings = useCampaignSettings({
    selectedCampaign, sceneId, snapshotRef, setSnapshot, realtimeSelectionRef, runSharedMutation: requests.runSharedMutation,
    refresh, selectWorkspaceContext, setWorkspaceMode: vi.fn(), selectInspectorTab: vi.fn(), setStatus
  });

  return (
    <>
      {setup.renderCampaignSetup(selectedCampaign, reportError)}
      {settings.renderCampaignSettings({ currentUserId, snapshot, hasPermission, campaignAction: { runAction: vi.fn() }, reportError })}
      {people.renderCampaignPeople({ selectedCampaign, hasPermission })}
    </>
  );
}

describe("campaign setup keyboard handoff", () => {
  const seat = { campaignId: "new-table", currentUserId: "gm" };

  function workspace() {
    const body = {};
    const ownerDocument = { body, activeElement: body };
    const button = {
      ownerDocument, focus: vi.fn(), closest: vi.fn((): object | null => null),
      getAttribute: vi.fn(() => "true")
    };
    const workspaceButton = vi.fn(() => button as unknown as HTMLButtonElement);
    return { button, current: { ...seat, snapshotReady: true, workspaceButton } };
  }

  it.each(["prep", "live", "manage"] as const)("waits for the selected %s button and an interactive shell", (mode) => {
    const request = { ...seat, mode };
    const { current, button } = workspace();
    expect(focusCampaignSetupDestination(request, { ...current, snapshotReady: false })).toBe(request);
    expect(focusCampaignSetupDestination(request, { ...current, workspaceButton: () => null })).toBe(request);
    button.closest.mockReturnValueOnce({});
    expect(focusCampaignSetupDestination(request, current)).toBe(request);
    expect(button.closest).toHaveBeenCalledWith("[inert]");
    expect(button.focus).not.toHaveBeenCalled();
    expect(focusCampaignSetupDestination(request, current)).toBeUndefined();
    expect(current.workspaceButton).toHaveBeenCalledWith(mode);
    expect(button.focus).toHaveBeenCalledTimes(1);
  });

  it("focuses a setup invitation once People is interactive, instead of its workspace button", () => {
    const { current, button } = workspace();
    const link = { focus: vi.fn() };
    const inviteLink = { current: null as HTMLInputElement | null };
    const request = { ...seat, mode: "manage" as const, inviteLink };
    button.closest.mockReturnValueOnce({});
    expect(focusCampaignSetupDestination(request, current)).toBe(request);
    inviteLink.current = link as unknown as HTMLInputElement;
    expect(focusCampaignSetupDestination(request, current)).toBeUndefined();
    expect(link.focus).toHaveBeenCalledTimes(1);
    expect(button.focus).not.toHaveBeenCalled();
  });

  it("drops a stale request or one overtaken by the user's own navigation", () => {
    const request = { ...seat, mode: "prep" as const };
    const { current, button } = workspace();
    expect(focusCampaignSetupDestination(request, { ...current, campaignId: "elsewhere" })).toBeUndefined();
    expect(focusCampaignSetupDestination(request, { ...current, currentUserId: "another" })).toBeUndefined();
    button.getAttribute.mockReturnValueOnce("false");
    expect(focusCampaignSetupDestination(request, current)).toBeUndefined();
    button.ownerDocument.activeElement = {};
    expect(focusCampaignSetupDestination(request, current)).toBeUndefined();
    expect(button.focus).not.toHaveBeenCalled();
  });
});

describe("campaign management hooks", () => {
  it("starts a fresh organization on the first setup step and hides controls for missing campaigns", async () => {
    const stream = await renderToReadableStream(<CampaignPanels empty permissions={["campaign.update", "campaign.delete"]} />);
    await stream.allReady;
    const html = await new Response(stream).text();
    expect(html).toMatch(/<details[^>]+campaign-create[^>]+open=""/);
    expect(html).toContain("Name the campaign");
    expect(html).not.toContain('aria-label="Edit campaign name"');
    expect(html).not.toContain('aria-label="Confirm campaign delete"');
  });

  it("keeps organization invitations separate from campaign settings", () => {
    const html = renderToStaticMarkup(<CampaignPanels organizationAdmin permissions={[]} />);
    expect(html).toContain('aria-label="Invite email"');
    expect(html).not.toContain('aria-label="Edit campaign name"');
    expect(html).not.toContain('aria-label="Duplicate campaign name"');
    expect(html).not.toContain('aria-label="Confirm campaign delete"');
  });

  it("requires explicit delete authority in addition to access to settings", () => {
    const editor = renderToStaticMarkup(<CampaignPanels permissions={["campaign.update"]} />);
    expect(editor).toContain('aria-label="Edit campaign name"');
    expect(editor).toContain('aria-label="Duplicate campaign name"');
    expect(editor).not.toContain('aria-label="Confirm campaign delete"');

    const owner = renderToStaticMarkup(<CampaignPanels permissions={["campaign.update", "campaign.delete"]} />);
    expect(owner).toContain('aria-label="Confirm campaign delete"');
    expect(owner).toContain("Deleting this campaign is permanent");
  });
});
