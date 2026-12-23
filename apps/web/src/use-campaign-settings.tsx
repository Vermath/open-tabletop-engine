import { browserUuid } from "./browser-uuid.js";
import type { Campaign, PermissionName } from "@open-tabletop/core";
import { Boxes, Check, Copy, RefreshCw, UserX } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { apiDelete, apiPatch, apiPost, getSessionTransportEpoch, type CampaignMemberInfo, type Snapshot } from "./api.js";
import { campaignSettingsKey, campaignTextDraft, editCampaignSettings, validCampaignText, type CampaignSettingsDraft, type CampaignSettingsEdits } from "./campaign-settings-draft.js";
import { activeTableSeat } from "./table-seat.js";
import { useDeviceDraft } from "./use-device-draft.js";
import type { InspectorTab } from "./workspace-navigation.js";
import { DemoCopyCard } from "./demo-copy-card.js";
import { LibraryCopyControl } from "./library-copy-control.js";
import { DeferredPanel, LazyCampaignRulesProfilePanel, LazyCampaignWebhooksPanel } from "./deferred-panels.js";
import { errorMessage, formatDateTime, listCounts, titleCaseLabel } from "./sheet-format.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import type { WorkspaceMode } from "./workspace-types.js";
import type { useRetryableAction } from "./retryable-action.js";
import type { RefreshWorkspace, SelectWorkspace, SnapshotUpdates, WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";

interface CampaignSettingsOptions extends SnapshotUpdates {
  selectedCampaign?: Campaign;
  seat?: CampaignMemberInfo;
  demoAssets?: ReadonlySet<string>;
  sceneId: string;
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  runSharedMutation: WorkspaceRequests["runSharedMutation"];
  refresh: RefreshWorkspace;
  selectWorkspaceContext: SelectWorkspace;
  setWorkspaceMode(mode: WorkspaceMode): void;
  selectInspectorTab(tab: InspectorTab): void;
  openEncounter?(id: string): void;
  setStatus(text: string): void;
}

interface CampaignSettingsPanelData {
  currentUserId: string;
  snapshot: Pick<Snapshot, "systems" | "scenes" | "assets" | "actors" | "journals" | "chat" | "combats" | "members">;
  hasPermission(permission: PermissionName): boolean;
  campaignAction: Pick<ReturnType<typeof useRetryableAction>, "runAction">;
  reportError(error: unknown): void;
}

export function useCampaignSettings(options: CampaignSettingsOptions) {
  const {
    selectedCampaign, demoAssets, sceneId, snapshotRef, setSnapshot, realtimeSelectionRef, runSharedMutation,
    refresh, selectWorkspaceContext, setWorkspaceMode, selectInspectorTab, setStatus
  } = options;
  const draftKey = demoAssets ? undefined : campaignSettingsKey(selectedCampaign, options.seat);
  const [draft, setDraft, device] = useDeviceDraft<CampaignSettingsDraft | undefined>(draftKey, undefined, validCampaignText, campaignTextDraft);
  const epoch = getSessionTransportEpoch();
  const [campaignDuplicateBusy, setCampaignDuplicateBusy] = useState(false);
  const activeEditor = useRef<typeof setDraft | undefined>(setDraft);
  useLayoutEffect(() => {
    activeEditor.current = setDraft;
    setCampaignDuplicateBusy(false);
    return () => { activeEditor.current = undefined; };
  }, [setDraft]);
  useEffect(() => {
    if (!demoAssets && !draftKey && draft) device.reset(undefined);
  }, [demoAssets, draftKey, draft, device]);
  const [campaignDuplicateName, setCampaignDuplicateName] = useState("");
  const [campaignDuplicateError, setCampaignDuplicateError] = useState("");
  const [campaignDeleteConfirm, setCampaignDeleteConfirm] = useState("");

  useEffect(() => {
    if (!selectedCampaign) return;
    setCampaignDuplicateName(`${selectedCampaign.name} Copy`);
    setCampaignDuplicateError("");
    setCampaignDeleteConfirm("");
  }, [draftKey, selectedCampaign?.id, selectedCampaign?.name, selectedCampaign?.description, selectedCampaign?.defaultSystemId, selectedCampaign?.visibility]);

  function currentEditorCampaign(snapshot = snapshotRef.current) {
    if (!selectedCampaign || activeEditor.current !== setDraft || epoch !== getSessionTransportEpoch()) return;
    const target = snapshot.campaigns.find((row) => row.id === selectedCampaign.id);
    const { campaignId, userId } = realtimeSelectionRef.current;
    if (target && draftKey && target.id === campaignId &&
        campaignSettingsKey(target, activeTableSeat(snapshot, campaignId, userId)) === draftKey) return target;
  }

  // The table or its revision can change before the reply, or while React
  // queues the update behind a fresh snapshot.
  function applyCampaignRevision(updatedAt: string, update: (campaign: Campaign) => Campaign) {
    const target = currentEditorCampaign();
    if (!target || target.updatedAt > updatedAt) return false;
    if (target.updatedAt < updatedAt) setSnapshot((current) => {
      const latest = currentEditorCampaign(current);
      if (!latest || latest.updatedAt >= updatedAt) return current;
      return { ...current, campaigns: current.campaigns.map((row) => row === latest ? update(row) : row) };
    });
    return true;
  }

  async function saveCampaignSettings() {
    if (!selectedCampaign) return;
    const targetCampaign = demoAssets ? selectedCampaign : currentEditorCampaign();
    if (!targetCampaign) return;
    if (!draft) return setStatus("Campaign settings are up to date");
    if (targetCampaign.updatedAt !== draft.revision || selectedCampaign.updatedAt !== draft.revision) {
      return setStatus("Campaign settings changed. Review your draft before saving.");
    }
    const { revision, name, description, ...choices } = draft;
    if (name !== undefined && !name.trim()) return;
    if (demoAssets) {
      const updated = { ...targetCampaign, name: name?.trim() ?? targetCampaign.name, description: description?.trim() ?? targetCampaign.description, updatedAt: new Date().toISOString() };
      setSnapshot((current) => ({ ...current, campaigns: current.campaigns.map((row) => row.id === updated.id ? updated : row) }));
      device.reset(undefined);
      setStatus("Table updated in this tab");
      return;
    }
    const payload = {
      ...choices, expectedUpdatedAt: revision,
      ...(name !== undefined && { name: name.trim() }),
      ...(description !== undefined && { description: description.trim() })
    };
    const campaign = await runSharedMutation(() => apiPatch<Campaign>(`/api/v1/campaigns/${targetCampaign.id}`, payload, { idempotencyKey: sharedMutationIdempotencyKey(`campaign:update:${targetCampaign.id}`, revision, payload) }), targetCampaign.id, sceneId);
    if (!currentEditorCampaign()) return;
    device.reset(undefined);
    setStatus(`${campaign.name} updated`);
    await refresh(campaign.id, realtimeSelectionRef.current.sceneId, { syncStatus: false });
  }

  async function changeCampaignArchive(action: "archive" | "restore") {
    const targetCampaign = currentEditorCampaign();
    if (!targetCampaign || Boolean(targetCampaign.archivedAt) !== (action === "restore")) return;
    const reason = action === "archive" ? "Archived from campaign settings" : "Restored from campaign settings";
    const payload = { reason, expectedUpdatedAt: targetCampaign.updatedAt };
    const campaign = await runSharedMutation(() => apiPost<Campaign>(`/api/v1/campaigns/${targetCampaign.id}/${action}`, payload, {
      idempotencyKey: sharedMutationIdempotencyKey(`campaign:${action}:${targetCampaign.id}`, targetCampaign.updatedAt, payload)
    }), targetCampaign.id, sceneId);
    if (currentEditorCampaign()?.id !== campaign.id) return;
    setStatus(`${campaign.name} ${action === "archive" ? "archived" : "restored"}`);
    await refresh(campaign.id, realtimeSelectionRef.current.sceneId, { syncStatus: false });
  }

  // The write is complete. A failed or superseded read must never retry it.
  async function openAfterMutation(campaignId: string, confirmation: string) {
    const { userId } = realtimeSelectionRef.current;
    const stillHere = () => realtimeSelectionRef.current.campaignId === campaignId &&
      realtimeSelectionRef.current.userId === userId && epoch === getSessionTransportEpoch();
    selectWorkspaceContext(campaignId, "");
    try {
      await refresh(campaignId, "", { syncStatus: false });
    } catch {
      if (stillHere()) setStatus(`Campaign load failed. ${confirmation} Retry loading the table.`);
      return false;
    }
    const snapshot = snapshotRef.current;
    return stillHere() && (campaignId ? !!activeTableSeat(snapshot, campaignId, userId, epoch)
      : snapshot.session?.user.id === userId && snapshot.campaigns.length === 0);
  }

  async function duplicateSelectedCampaign(idempotencyKey: string): Promise<void> {
    const sourceCampaign = currentEditorCampaign();
    if (!sourceCampaign || campaignDuplicateBusy) return;
    const duplicateName = campaignDuplicateName.trim();
    if (!duplicateName) {
      setCampaignDuplicateError("Enter a name for the duplicated campaign.");
      return;
    }
    setCampaignDuplicateBusy(true);
    setCampaignDuplicateError("");
    setStatus(`Duplicating ${sourceCampaign.name}`);
    let result: { campaign: Campaign };
    try {
      result = await apiPost<{ campaign: Campaign }>(`/api/v1/campaigns/${sourceCampaign.id}/duplicate`, {
        name: duplicateName,
        expectedUpdatedAt: sourceCampaign.updatedAt
      }, { idempotencyKey });
    } catch (failure) {
      if (!currentEditorCampaign()) return;
      const message = errorMessage(failure);
      setCampaignDuplicateError(message);
      setStatus(`Campaign duplication failed: ${message}`);
      throw failure;
    } finally {
      if (activeEditor.current === setDraft) setCampaignDuplicateBusy(false);
    }
    if (!currentEditorCampaign()) return;
    if (!await openAfterMutation(result.campaign.id, `${duplicateName} was duplicated.`)) return;
    setWorkspaceMode("prep");
    selectInspectorTab("sessions");
    setStatus(`${duplicateName} duplicated and opened in Prep`);
  }

  async function deleteSelectedCampaign() {
    const targetCampaign = currentEditorCampaign();
    if (!targetCampaign || campaignDeleteConfirm !== targetCampaign.name) return;
    try {
      await runSharedMutation(() => apiDelete<Campaign>(`/api/v1/campaigns/${targetCampaign.id}?expectedUpdatedAt=${encodeURIComponent(targetCampaign.updatedAt)}`, { idempotencyKey: sharedMutationIdempotencyKey(`campaign:delete:${targetCampaign.id}`, targetCampaign.updatedAt, {}) }), targetCampaign.id, sceneId);
    } catch (failure) {
      if (currentEditorCampaign()) throw failure;
      return;
    }
    if (!currentEditorCampaign()) return;
    const nextCampaign = snapshotRef.current.campaigns.find((campaign) => campaign.id !== targetCampaign.id);
    setCampaignDeleteConfirm("");
    if (await openAfterMutation(nextCampaign?.id ?? "", `${targetCampaign.name} was deleted.`)) {
      setStatus(`${targetCampaign.name} deleted and logged`);
    }
  }

  function renderCampaignSettings({ currentUserId, snapshot, hasPermission, campaignAction, reportError }: CampaignSettingsPanelData) {
    if (!selectedCampaign || !hasPermission("campaign.update") || (draftKey && options.seat?.userId !== currentUserId)) return null;
    const editable = !!(draftKey || demoAssets);
    const pending = editable ? draft : undefined;
    const stale = !!pending && pending.revision !== selectedCampaign.updatedAt;
    const text = campaignTextDraft(pending);
    const campaignEditName = pending?.name ?? selectedCampaign.name;
    const campaignEditSystemId = pending?.defaultSystemId ?? selectedCampaign.defaultSystemId;
    const edit = (patch: CampaignSettingsEdits) => {
      if (demoAssets || currentEditorCampaign()) setDraft((previous) => editCampaignSettings(selectedCampaign, patch, previous));
    };
    const editor = (
      <>
        <label><span>Campaign name</span>
          <input aria-label="Edit campaign name" maxLength={160} disabled={!editable} value={campaignEditName} onChange={(event) => edit({ name: event.target.value })} />
        </label>
        <label><span>Description</span>
          <textarea aria-label="Edit campaign description" maxLength={20_000} disabled={!editable} value={pending?.description ?? selectedCampaign.description} placeholder="Description" onChange={(event) => edit({ description: event.target.value })} />
        </label>
        <label><span>Rules system</span>
          <select aria-label="Edit campaign rules system" value={campaignEditSystemId} disabled={!editable || !!demoAssets} onChange={(event) => edit({ defaultSystemId: event.target.value })}>
            {!snapshot.systems.some((system) => system.id === campaignEditSystemId) && (
              <option value={campaignEditSystemId}>{campaignEditSystemId === "dnd-5e-srd" ? "D&D 5.5e SRD" : titleCaseLabel(campaignEditSystemId)}</option>
            )}
            {snapshot.systems.map((system) => <option key={system.id} value={system.id}>{system.name}</option>)}
          </select>
        </label>
        {!demoAssets && <label><span>Visibility</span>
          <select aria-label="Edit campaign visibility" value={pending?.visibility ?? selectedCampaign.visibility} disabled={!editable} onChange={(event) => edit({ visibility: event.target.value as Campaign["visibility"] })}>
            <option value="private">Private</option>
            <option value="invite_only">Invite only</option>
            <option value="public">Public</option>
          </select>
        </label>}
        {draftKey && device.notice}
        {stale && <>
          <div role="alert" className="account-summary">
            Campaign settings changed. Review the latest version before saving.
            <p><strong>{selectedCampaign.name}</strong></p>
            <p>{selectedCampaign.description || "No description"}</p>
            <p>{titleCaseLabel(selectedCampaign.defaultSystemId)} · {titleCaseLabel(selectedCampaign.visibility)}</p>
            {text && <p>Keeping your text loads the latest rules and visibility. Save separately to publish.</p>}
          </div>
          {text && <button className="ghost-button small" type="button" onClick={() => setDraft(editCampaignSettings(selectedCampaign, text))}>
            Keep my text
          </button>}
        </>}
        {pending && <button className="ghost-button small" type="button" onClick={() => device.discard(undefined)}>
          {stale ? "Discard draft and load latest" : "Discard draft"}
        </button>}
        <button className="primary-button campaign-save" type="submit" disabled={!editable || stale || !campaignEditName.trim() || Boolean(demoAssets && !pending)}>
          <Check size={16} /> {demoAssets ? "Save in this tab" : "Save Campaign"}
        </button>
      </>
    );

    if (demoAssets) return <>
      <form className="account-box campaign-settings" onSubmit={(event) => {
        event.preventDefault();
        saveCampaignSettings().catch(reportError);
      }}>
        <div className="section-title">Local campaign</div>
        {editor}
      </form>
      <DemoCopyCard snapshotRef={snapshotRef} snapshot={snapshot} blobs={demoAssets} dirty={!!pending} />
    </>;

    const reportEditorError = (failure: unknown) => {
      if (currentEditorCampaign()) reportError(failure);
    };
    const panelKey = `${epoch}:${draftKey ?? selectedCampaign.id + ":" + currentUserId}`;
    const campaignDeleteImpact = {
      scenes: snapshot.scenes.length,
      assets: snapshot.assets.length,
      actors: snapshot.actors.length,
      journals: snapshot.journals.length,
      chatMessages: snapshot.chat.length,
      combats: snapshot.combats.length,
      members: snapshot.members.length
    };

    return (
      <>
        <form
          className="account-box campaign-settings"
          onSubmit={(event) => {
            event.preventDefault();
            return saveCampaignSettings().catch(reportEditorError);
          }}
        >
          <div className="section-title">Campaign Settings</div>
          {editor}
          {!selectedCampaign.archivedAt && snapshot.members.some((member) => member.userId === currentUserId &&
            member.campaignId === selectedCampaign.id && (member.role === "owner" || member.role === "gm")) &&
            <LibraryCopyControl key={selectedCampaign.id + ":" + currentUserId} campaignId={selectedCampaign.id} campaignName={selectedCampaign.name}
              openEncounter={hasPermission("combat.manage") ? options.openEncounter : undefined}
              refresh={async () => { await refresh(selectedCampaign.id, realtimeSelectionRef.current.sceneId, { syncStatus: false }); }} />}
          <p className="account-summary">
            Campaign status: {selectedCampaign.archivedAt ? `Archived ${formatDateTime(selectedCampaign.archivedAt)}` : "Active"}
          </p>
          <button className="ghost-button wide" type="button" disabled={!editable} onClick={() => changeCampaignArchive(selectedCampaign.archivedAt ? "restore" : "archive").catch(reportEditorError)}>
            <Boxes size={16} /> {selectedCampaign.archivedAt ? "Restore Campaign" : "Archive Campaign"}
          </button>
          {hasPermission("campaign.delete") && (
            <details className="danger-zone campaign-delete">
              <summary>Delete this campaign</summary>
              <p className="account-summary">
                Deleting this campaign is permanent. It removes {listCounts([
                  [campaignDeleteImpact.scenes, "scene"], [campaignDeleteImpact.assets, "asset"], [campaignDeleteImpact.actors, "actor"],
                  [campaignDeleteImpact.journals, "journal"], [campaignDeleteImpact.chatMessages, "chat message"],
                  [campaignDeleteImpact.combats, "combat"], [campaignDeleteImpact.members, "membership"]
                ])}.
              </p>
              <input aria-label="Confirm campaign delete" value={campaignDeleteConfirm} placeholder={`Type ${selectedCampaign.name} to delete`} onChange={(event) => setCampaignDeleteConfirm(event.target.value)} />
              <button className="ghost-button wide danger-button" type="button" disabled={campaignDeleteConfirm !== selectedCampaign.name} onClick={() => deleteSelectedCampaign().catch(reportError)}>
                <UserX size={16} /> Delete Campaign
              </button>
            </details>
          )}
        </form>
        <details className="account-box campaign-duplicate-card">
          <summary><Copy size={15} /> Duplicate campaign</summary>
          <form className="content-import-form" onSubmit={(event) => {
            event.preventDefault();
            const idempotencyKey = `campaign-duplicate:${selectedCampaign.id}:${browserUuid()}`;
            void campaignAction.runAction(`Duplicate ${selectedCampaign.name}`, () => duplicateSelectedCampaign(idempotencyKey));
          }}>
            <p className="account-summary">Copies playable content and settings into Prep with you as owner. You need access to all included records. Table rules travel as disabled drafts. Invitations and individual grants reset. D&D undo history, pending level-ups and character reviews stay with the source.</p>
            <label>
              <span>New campaign name</span>
              <input aria-label="Duplicate campaign name" value={campaignDuplicateName} disabled={campaignDuplicateBusy} onChange={(event) => { setCampaignDuplicateName(event.target.value); setCampaignDuplicateError(""); }} />
            </label>
            {campaignDuplicateError && <p className="creator-error" role="alert">Duplication failed: {campaignDuplicateError}</p>}
            <button className="primary-button wide" type="submit" disabled={campaignDuplicateBusy || !campaignDuplicateName.trim()}>
              {campaignDuplicateBusy ? <RefreshCw className="spin" size={15} /> : <Copy size={15} />} {campaignDuplicateBusy ? "Duplicating..." : "Duplicate and open copy"}
            </button>
          </form>
        </details>
        <DeferredPanel label="campaign rules">
          <LazyCampaignRulesProfilePanel
            key={panelKey}
            campaign={selectedCampaign}
            onSaved={(updated) => {
              if (updated.id !== selectedCampaign.id || updated.createdAt !== selectedCampaign.createdAt) return;
              if (applyCampaignRevision(updated.updatedAt, () => updated)) setStatus("Campaign rules profile saved");
            }}
            onRefresh={async () => {
              if (currentEditorCampaign()) await refresh(selectedCampaign.id, realtimeSelectionRef.current.sceneId, { syncStatus: false });
            }}
          />
        </DeferredPanel>
        <DeferredPanel label="campaign webhooks">
          <LazyCampaignWebhooksPanel
            key={panelKey}
            campaignId={selectedCampaign.id}
            campaignUpdatedAt={selectedCampaign.updatedAt}
            onCampaignUpdatedAt={(updatedAt) => applyCampaignRevision(updatedAt, (row) => ({ ...row, updatedAt }))}
            onStatus={(message) => { if (currentEditorCampaign()) setStatus(message); }}
          />
        </DeferredPanel>
      </>
    );
  }

  return { renderCampaignSettings };
}
