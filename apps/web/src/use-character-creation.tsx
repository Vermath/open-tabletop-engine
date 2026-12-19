import type { Actor, Item } from "@open-tabletop/core";
import { useState, type RefObject } from "react";
import type { CollectionCreation } from "./creation-receipt.js";
import { characterDraftKey } from "./character-draft-store.js";
import { apiGet, apiPost, type CampaignMemberInfo, type CharacterTemplateInfo, type Snapshot } from "./api.js";
import { systemEncounterThreatId } from "./system-actions.js";
import type { CharacterCreateInput, CharacterCreatorRulesPreview, CharacterOriginsInfo, CharacterPreviewInput } from "./character-creator-dialog.js";
import type { CharacterImportOutcome } from "./character-import-dialog.js";
import type { CharacterImportDraft } from "@open-tabletop/api-contracts";
import { DeferredPanel, LazyCharacterCreatorDialog, LazyCharacterImportDialog } from "./deferred-panels.js";
import { errorMessage } from "./sheet-format.js";
import type { ActorRecords } from "./use-actor-records.js";
import type { RefreshWorkspace, WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";

type ActorResult = { actor: Actor; userId: string };

interface CharacterCreationOptions {
  campaignId: string;
  currentUserId: string;
  deviceSeat?: CampaignMemberInfo;
  activeSystemId?: string;
  selectActor(actorId: string): void;
  snapshot: Pick<Snapshot, "systems" | "characterTemplates" | "members" | "actors">;
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  requests: Pick<WorkspaceRequests,
    "currentWorkspaceRequestIdentity" | "workspaceIdentityIsCurrent" | "beginAppendMutation" |
    "completeAppendMutation" | "beginWorkspaceBoundRequest" | "workspaceBoundRequestIsCurrent" |
    "finishWorkspaceBoundRequest" | "runWorkspaceBoundAction">;
  records: Pick<ActorRecords, "applyActorToSnapshot" | "applyItemToSnapshot">;
  refresh: RefreshWorkspace;
  selectInspectorTab(tab: "actors"): void;
  setStatus(message: string): void;
}

/** Preserve creator and import drafts even when the user closes the inspector. */
export function useCharacterCreation(options: CharacterCreationOptions) {
  const { campaignId, currentUserId, snapshot, realtimeSelectionRef, requests, records, refresh, selectInspectorTab, setStatus } = options;
  const {
    currentWorkspaceRequestIdentity, workspaceIdentityIsCurrent, beginAppendMutation, completeAppendMutation,
    beginWorkspaceBoundRequest, workspaceBoundRequestIsCurrent, finishWorkspaceBoundRequest
  } = requests;
  const { applyActorToSnapshot, applyItemToSnapshot } = records;
  const system = snapshot.systems.find((item) => item.id === options.activeSystemId) ?? snapshot.systems.find((item) => item.active) ?? snapshot.systems[0];
  const [characterImportOpen, setCharacterImportOpen] = useState(false);
  const [importedActor, setImportedActor] = useState<ActorResult>();
  const [createdMonster, setCreatedMonster] = useState<ActorResult>();
  const [characterCreatorOpen, setCharacterCreatorOpen] = useState(false);
  const [characterOrigins, setCharacterOrigins] = useState<CharacterOriginsInfo | undefined>(undefined);

  function currentActor(result?: ActorResult) {
    return result?.userId === currentUserId && result.actor.campaignId === campaignId ? result.actor : undefined;
  }

  async function quickCreate(systemId: string, collection: "characters" | "monsters", payload: Record<string, string>) {
    if (!workspaceIdentityIsCurrent({ campaignId, userId: currentUserId })) return;
    const monster = collection === "monsters";
    const scope = monster ? `system-monster:create:${campaignId}` : `system-character:create:${campaignId}`;
    await requests.runWorkspaceBoundAction(async (request) => {
      const attempt = beginAppendMutation(scope, payload);
      const created = await apiPost<{ actor: Actor }>(`/api/v1/campaigns/${request.campaignId}/systems/${systemId}/${collection}`, payload,
        { idempotencyKey: attempt.idempotencyKey, signal: request.controller.signal });
      completeAppendMutation(scope, attempt);
      return created.actor;
    }, async (actor, request) => {
      if (monster) setCreatedMonster({ actor, userId: request.userId });
      setStatus(monster ? `${actor.name} monster created` : `${actor.name} created`);
      await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
    });
  }

  function createCharacterFromTemplate(template: CharacterTemplateInfo) {
    return quickCreate(template.systemId, "characters", {
      templateId: template.id,
      name: template.name,
      ownerUserId: currentUserId
    });
  }

  async function openCharacterCreator() {
    // Resolve origins BEFORE opening so the step list never reshuffles under
    // the user. Systems without an origin catalog use the template flow.
    const request = currentWorkspaceRequestIdentity();
    if (system?.id === "dnd-5e-srd") {
      try {
        const origins = await apiGet<CharacterOriginsInfo>(`/api/v1/campaigns/${request.campaignId}/systems/${system.id}/character-origins`);
        if (!workspaceIdentityIsCurrent(request)) return;
        setCharacterOrigins(origins);
      } catch {
        if (workspaceIdentityIsCurrent(request)) setCharacterOrigins(undefined);
      }
    } else {
      setCharacterOrigins(undefined);
    }
    if (!workspaceIdentityIsCurrent(request)) return;
    setCharacterCreatorOpen(true);
  }

  async function createCharacterFromCreator(template: CharacterTemplateInfo, input: CharacterCreateInput,
    attempt: Pick<CollectionCreation, "idempotencyKey" | "replayOnly">) {
    const request = currentWorkspaceRequestIdentity();
    if (request.campaignId !== campaignId || request.userId !== currentUserId) throw new Error("The table changed. Reopen the creator.");
    const payload = { ...input, templateId: template.id, name: input.name.trim() || template.name };
    let replayed = false;
    const created = await apiPost<{ actor: Actor }>(`/api/v1/campaigns/${request.campaignId}/systems/${template.systemId}/characters`, payload,
      { ...attempt, signal: AbortSignal.timeout?.(30_000), onReplay: () => { replayed = true; } });
    if (!created?.actor?.id || created.actor.campaignId !== request.campaignId || created.actor.systemId !== template.systemId ||
        (attempt.replayOnly && !replayed)) {
      throw new Error("Could not confirm this character. Check the party before trying again.");
    }
    if (!workspaceIdentityIsCurrent(request)) return;
    const successStatus = `${created.actor.name} joined the party`;
    try {
      await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
      if (!workspaceIdentityIsCurrent(request)) return;
      setStatus(successStatus);
    } catch (refreshError) {
      if (!workspaceIdentityIsCurrent(request)) return;
      applyActorToSnapshot(created.actor);
      setStatus(`${successStatus}; background refresh failed: ${errorMessage(refreshError)}. Reload to reconcile the workspace.`);
    }
    setCharacterCreatorOpen(false);
    selectInspectorTab("actors");
  }

  async function previewCharacterFromCreator(template: CharacterTemplateInfo, input: CharacterPreviewInput): Promise<CharacterCreatorRulesPreview> {
    const request = currentWorkspaceRequestIdentity();
    const result = await apiPost<{ templateId: string; preview: CharacterCreatorRulesPreview }>(
      `/api/v1/campaigns/${request.campaignId}/systems/${template.systemId}/characters/preview`,
      { templateId: template.id, ...input }
    );
    if (!workspaceIdentityIsCurrent(request)) throw new Error("Campaign changed while the character preview was loading.");
    return result.preview;
  }

  async function importSystemCharacter(input: CharacterImportDraft & { ownerUserId: string; reviewHash: string }): Promise<CharacterImportOutcome> {
    const request = beginWorkspaceBoundRequest();
    try {
      if (request.campaignId !== campaignId || request.userId !== currentUserId) throw new Error("The table changed. Reopen the character import.");
      if (!system) throw new Error("Choose an active rules system before importing a character.");
      const scope = `system-character:import:${request.campaignId}`;
      const attempt = beginAppendMutation(scope, input);
      const imported = await apiPost<{ import: { warnings: string[] }; actor: Actor; items: Item[] }>(`/api/v1/campaigns/${request.campaignId}/systems/${system.id}/characters/import`, input, { signal: request.controller.signal, idempotencyKey: attempt.idempotencyKey });
      completeAppendMutation(scope, attempt);
      const warnings = imported.import.warnings ?? [];
      const outcome = { actor: imported.actor, warnings, importedItemCount: imported.items.length };
      if (!workspaceBoundRequestIsCurrent(request)) return outcome;
      applyActorToSnapshot(imported.actor);
      imported.items.forEach(applyItemToSnapshot);
      setImportedActor({ actor: imported.actor, userId: request.userId });
      const importSuccessStatus = warnings.length > 0 ? `${imported.actor.name} imported with ${warnings.length} normalization warning${warnings.length === 1 ? "" : "s"}` : `${imported.actor.name} imported`;
      setStatus(importSuccessStatus);
      try {
        await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
      } catch (refreshError) {
        if (workspaceBoundRequestIsCurrent(request)) setStatus(`${importSuccessStatus}; background refresh failed: ${errorMessage(refreshError)}. Reload to reconcile the workspace.`);
      }
      return outcome;
    } finally {
      finishWorkspaceBoundRequest(request);
    }
  }

  async function createSystemMonster() {
    if (!system) return;
    await quickCreate(system.id, "monsters", { threatId: systemEncounterThreatId(system.id) });
  }

  function renderCharacterDialogs() {
    return (
      <>
        {characterCreatorOpen && (
          <DeferredPanel label="character creator">
            <LazyCharacterCreatorDialog
              key={characterDraftKey(options.deviceSeat) ?? `character-creator:${campaignId}:${currentUserId}`}
              deviceSeat={options.deviceSeat}
              campaignId={campaignId}
              templates={snapshot.characterTemplates}
              origins={characterOrigins}
              members={snapshot.members}
              currentUserId={currentUserId}
              onClose={() => setCharacterCreatorOpen(false)}
              onCreate={createCharacterFromCreator}
              onPreview={characterOrigins ? previewCharacterFromCreator : undefined}
            />
          </DeferredPanel>
        )}
        {characterImportOpen && system && (
          <DeferredPanel label="character import">
            <LazyCharacterImportDialog
              key={`character-import:${campaignId}:${currentUserId}:${system.id}`}
              campaignId={campaignId}
              systemId={system.id}
              systemName={system.name}
              members={snapshot.members}
              actorNames={snapshot.actors.map((actor) => actor.name)}
              currentUserId={currentUserId}
              onClose={() => setCharacterImportOpen(false)}
              onImport={importSystemCharacter}
              onOpenActor={options.selectActor}
            />
          </DeferredPanel>
        )}
      </>
    );
  }

  return {
    importedActor: currentActor(importedActor), createdMonster: currentActor(createdMonster),
    setCharacterCreatorOpen, setCharacterImportOpen, openCharacterCreator,
    createCharacterFromTemplate, createSystemMonster, renderCharacterDialogs
  };
}
