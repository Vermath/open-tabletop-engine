import { browserUuid } from "./browser-uuid.js";
import type { Actor, Dnd5eSrdPendingAdvancement } from "@open-tabletop/core";
import { X } from "lucide-react";
import { useState, type RefObject } from "react";
import { apiDelete, apiPost, type CampaignMemberInfo } from "./api.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import type { InspectorTab } from "./workspace-navigation.js";
import type { AdvancementChoicePayload, AdvancementPreviewEnvelope } from "./advancement-flow.js";
import { systemAdvancementOptionId } from "./system-actions.js";
import type { ActorRestOptions, RestPreviewEnvelope } from "./hit-dice-rest-card.js";
import { DeferredPanel, LazyAdvancementFlow } from "./deferred-panels.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { isAdvancementCatalogVisible, useAdvancementCatalog } from "./advancement-catalog.js";
import type { WorkspaceMode } from "./workspace-types.js";
import type { RefreshWorkspace, WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";

interface AdvancementOptions {
  campaignId: string;
  selectedActor?: Actor;
  deviceSeat?: CampaignMemberInfo;
  targetSceneId: string;
  blankCanvasDemoOpen: boolean;
  workspaceMode: WorkspaceMode;
  inspectorVisible: boolean;
  tab: InspectorTab;
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  requests: Pick<WorkspaceRequests, "beginWorkspaceBoundRequest" | "workspaceBoundRequestIsCurrent" | "finishWorkspaceBoundRequest" | "runWorkspaceBoundAction">;
  refresh: RefreshWorkspace;
  applyActorToSnapshot(actor: Actor): void;
  setStatus(message: string): void;
}

/** The actor modal and SDK tools review the same choices and commit the same server ticket. */
export function useCharacterAdvancement(options: AdvancementOptions) {
  const {
    campaignId, selectedActor, targetSceneId, blankCanvasDemoOpen, workspaceMode, inspectorVisible,
    tab, realtimeSelectionRef, requests, refresh, applyActorToSnapshot, setStatus
  } = options;
  const { beginWorkspaceBoundRequest, workspaceBoundRequestIsCurrent, finishWorkspaceBoundRequest, runWorkspaceBoundAction } = requests;
  const [advancementModalOpen, setAdvancementModalOpen] = useState<boolean | "plan">(false);
  const advancementModalRef = useModalAccessibility<HTMLDivElement>(() => setAdvancementModalOpen(false), { enabled: !!advancementModalOpen });
  const advancementCatalog = useAdvancementCatalog({ campaignId, actor: selectedActor, disabled: blankCanvasDemoOpen || !isAdvancementCatalogVisible({ advancementModalOpen: !!advancementModalOpen, workspaceMode, inspectorVisible, tab }) });
  const {
    options: advancementOptions, grantsFeat: advancementGrantsFeat, feats: advancementFeats, multiclassOptions,
    className: advancementClassName, nextClassLevel: advancementNextClassLevel, requiresSubclass: advancementRequiresSubclass,
    subclassOptions: advancementSubclassOptions, weaponMastery: advancementWeaponMastery, spellAdvancementPaths,
    pendingAdvancement, xp: xpProgress, loadState: advancementLoadState, loadError: advancementLoadError, setPendingAdvancement
  } = advancementCatalog;
  const advancementFields = {
    skillPool: advancementCatalog.skillPool,
    advancementOptions, advancementGrantsFeat, advancementFeats, multiclassOptions, advancementClassName,
    nextClassLevel: advancementNextClassLevel, requiresSubclass: advancementRequiresSubclass,
    subclassOptions: advancementSubclassOptions, weaponMastery: advancementWeaponMastery, spellAdvancementPaths,
    pendingAdvancement
  };

  async function previewSelectedActorAdvancement(optionId: string | undefined, choices: AdvancementChoicePayload, idempotencyKey: string): Promise<AdvancementPreviewEnvelope> {
    if (!selectedActor) throw new Error("Select an actor before reviewing advancement.");
    const actor = selectedActor;
    const request = beginWorkspaceBoundRequest();
    try {
      const preview = await apiPost<AdvancementPreviewEnvelope>(`/api/v1/campaigns/${request.campaignId}/systems/${actor.systemId}/actors/${actor.id}/rules-preview`, {
        operation: "advancement",
        prepare: true,
        optionId: optionId || advancementOptions[0]?.id || systemAdvancementOptionId(actor.systemId),
        ...(choices.featId ? { featId: choices.featId } : {}),
        ...(choices.abilityChoices ? { abilityChoices: choices.abilityChoices } : {}),
        ...(choices.multiclassInto ? { className: choices.multiclassInto } : {}),
        ...(choices.multiclassSkillId ? { multiclassSkillId: choices.multiclassSkillId } : {}),
        ...(choices.skillExpertiseChoices ? { skillExpertiseChoices: choices.skillExpertiseChoices } : {}),
        ...(choices.bonusSkillChoices ? { bonusSkillChoices: choices.bonusSkillChoices } : {}),
        ...(choices.fightingStyle ? { fightingStyle: choices.fightingStyle } : {}),
        ...(choices.multiclassToolId ? { multiclassToolId: choices.multiclassToolId } : {}),
        ...(choices.subclassId ? { subclassId: choices.subclassId } : {}),
        ...(choices.weaponMasteryChoices ? { weaponMasteryChoices: choices.weaponMasteryChoices } : {}),
        ...(choices.wizardSpellbookRecovery ? { wizardSpellbookRecovery: choices.wizardSpellbookRecovery } : {}),
        ...(choices.wizardSpellbookAdditions ? { wizardSpellbookAdditions: choices.wizardSpellbookAdditions } : {}),
        ...(choices.classCantripChoices ? { classCantripChoices: choices.classCantripChoices } : {}),
        ...(choices.classPreparedSpellChoices ? { classPreparedSpellChoices: choices.classPreparedSpellChoices } : {}),
        ...(choices.hitPointMode ? { hitPointMode: choices.hitPointMode } : {})
      }, { signal: request.controller.signal, idempotencyKey });
      if (!workspaceBoundRequestIsCurrent(request)) throw new Error("The selected campaign changed while advancement was being reviewed.");
      const saved = preview.preparation?.pendingAdvancement ?? preview.draft?.pendingAdvancement;
      if (saved) setPendingAdvancement(saved);
      return preview;
    } finally {
      finishWorkspaceBoundRequest(request);
    }
  }

  async function advanceSelectedActor(optionId?: string, choices: AdvancementChoicePayload = {}) {
    if (!selectedActor) return;
    const actor = selectedActor;
    const selectedOptionId = optionId || advancementOptions[0]?.id || systemAdvancementOptionId(actor.systemId);
    const { idempotencyKey, preparedPreviewKey, ...directChoices } = choices;
    if (actor.systemId === "dnd-5e-srd" && (!preparedPreviewKey || !idempotencyKey)) {
      throw new Error("Review and prepare the exact D&D advancement before committing it.");
    }
    await runWorkspaceBoundAction(
      (request) => apiPost<{ advancement: { name: string }; actor?: Actor }>(`/api/v1/campaigns/${request.campaignId}/systems/${actor.systemId}/actors/${actor.id}/advance`, {
        expectedUpdatedAt: actor.updatedAt,
        ...(preparedPreviewKey ? { preparedPreviewKey } : {
          optionId: selectedOptionId,
          ...(directChoices.featId ? { featId: directChoices.featId } : {}),
          ...(directChoices.abilityChoices ? { abilityChoices: directChoices.abilityChoices } : {}),
          ...(directChoices.multiclassInto ? { multiclassInto: directChoices.multiclassInto } : {}),
          ...(directChoices.subclassId ? { subclassId: directChoices.subclassId } : {}),
          ...(directChoices.weaponMasteryChoices ? { weaponMasteryChoices: directChoices.weaponMasteryChoices } : {}),
          ...(directChoices.hitPointMode ? { hitPointMode: directChoices.hitPointMode } : {})
        })
      }, { signal: request.controller.signal, idempotencyKey }),
      (advanced, request) => {
        if (advanced.actor) applyActorToSnapshot(advanced.actor);
        if (actor.systemId === "dnd-5e-srd") setPendingAdvancement(undefined);
        setStatus(choices.multiclassInto ? `${actor.name} gained a level of ${choices.multiclassInto}` : `${actor.name} advanced to ${advanced.advancement.name}`);
        void refresh(request.campaignId, targetSceneId, { syncStatus: false });
      }
    );
  }

  async function restSelectedActor(restType: "short" | "long", options: ActorRestOptions = {}) {
    if (!selectedActor) return;
    const actor = selectedActor;
    const { idempotencyKey, preparedPreviewKey, ...restOptions } = options;
    if (actor.systemId === "dnd-5e-srd" && (!preparedPreviewKey || !idempotencyKey)) {
      throw new Error("Review and prepare the exact D&D rest before committing it.");
    }
    await runWorkspaceBoundAction(
      (request) => apiPost<{ rest: { summary: string }; actor?: Actor }>(`/api/v1/campaigns/${request.campaignId}/systems/${actor.systemId}/actors/${actor.id}/rest`, {
        expectedUpdatedAt: actor.updatedAt,
        ...(preparedPreviewKey ? { preparedPreviewKey } : { restType, ...restOptions })
      }, { signal: request.controller.signal, idempotencyKey }),
      (rested) => {
        if (rested.actor) applyActorToSnapshot(rested.actor);
        setStatus(rested.rest.summary);
      }
    );
  }

  async function cancelSelectedActorPendingAdvancement(pending: Dnd5eSrdPendingAdvancement) {
    if (!selectedActor || selectedActor.id !== pending.actorId || selectedActor.systemId !== pending.systemId ||
      selectedActor.campaignId !== campaignId || pending.campaignId !== campaignId) {
      throw new Error("The saved advancement belongs to a different actor.");
    }
    const actor = selectedActor;
    await runWorkspaceBoundAction(
      (request) => apiDelete<{ cancelled: true; actorId: string; pendingAdvancementId: string }>(
        `/api/v1/campaigns/${campaignId}/systems/${actor.systemId}/actors/${actor.id}/advancement/pending`,
        {
          body: { pendingAdvancementId: pending.id, expectedUpdatedAt: actor.updatedAt },
          signal: request.controller.signal,
          idempotencyKey: `advancement-cancel:${browserUuid()}`
        }
      ),
      (cancelled) => {
        if (cancelled.actorId !== actor.id || cancelled.pendingAdvancementId !== pending.id) return;
        setPendingAdvancement(undefined, pending.id);
        setStatus(`${actor.name}'s saved advancement cancelled`);
      }
    );
  }

  async function previewSelectedActorRest(restType: "short" | "long", options: ActorRestOptions, idempotencyKey: string): Promise<RestPreviewEnvelope> {
    if (!selectedActor) throw new Error("Select an actor before reviewing a rest.");
    const actor = selectedActor;
    const request = beginWorkspaceBoundRequest();
    try {
      const preview = await apiPost<RestPreviewEnvelope>(`/api/v1/campaigns/${request.campaignId}/systems/${actor.systemId}/actors/${actor.id}/rules-preview`, {
        operation: "rest",
        prepare: true,
        restType,
        ...(restType === "short" && options.hitDice ? { hitDice: options.hitDice } : {}),
        ...(options.arcaneRecovery ? { arcaneRecovery: options.arcaneRecovery } : {})
      }, { signal: request.controller.signal, idempotencyKey });
      if (!workspaceBoundRequestIsCurrent(request)) throw new Error("The selected campaign changed while the rest was being reviewed.");
      return preview;
    } finally {
      finishWorkspaceBoundRequest(request);
    }
  }

  function renderAdvancementModal(canUpdateSelectedActor: boolean) {
    if (!advancementModalOpen || !selectedActor) return null;
    const planning = advancementModalOpen === "plan";
    const storageKey = planning && canUpdateSelectedActor && selectedActor.campaignId === campaignId
      && options.deviceSeat?.campaignId === campaignId && selectedActor.systemId === "dnd-5e-srd"
      ? localDraftKeyForSeat("advancement-plan", options.deviceSeat, selectedActor.id) : undefined;
    if (planning && !storageKey) return null;
    return (
      <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
        if (event.target === event.currentTarget) setAdvancementModalOpen(false);
      }}>
        <div ref={advancementModalRef} className="modal-dialog advancement-modal" role="dialog" aria-modal="true" aria-label="Level up actor" tabIndex={-1}>
          <div className="operator-heading">
            <div>
              <div className="section-title">Advancement</div>
              <h2>{selectedActor.name}</h2>
            </div>
            <button className="icon-button" type="button" aria-label="Close level up" onClick={() => setAdvancementModalOpen(false)}>
              <X size={16} />
            </button>
          </div>
          <DeferredPanel label="advancement choices">
            <LazyAdvancementFlow
              key={storageKey ?? selectedActor.id}
              planner={storageKey ? { storageKey, canUseNext: !!xpProgress?.readyToLevel && advancementLoadState === "ready" } : undefined}
              actor={selectedActor}
              {...advancementFields}
              loadState={advancementLoadState}
              loadError={advancementLoadError}
              onRetryLoad={advancementCatalog.retry}
              onRefreshActor={async () => { await refresh(campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false }); }}
              onPreviewActor={previewSelectedActorAdvancement}
              onCancelPendingAdvancement={cancelSelectedActorPendingAdvancement}
              onAdvanceActor={async (optionId, choices) => {
                await advanceSelectedActor(optionId, choices);
                setAdvancementModalOpen(false);
              }}
              canAdvanceActor={canUpdateSelectedActor}
            />
          </DeferredPanel>
        </div>
      </div>
    );
  }

  return {
    advancementFields, xpProgress, advancementReady: Boolean((xpProgress?.readyToLevel && advancementOptions.length > 0) || advancementLoadError),
    setAdvancementModalOpen, setPendingAdvancement, resetAdvancementCatalog: advancementCatalog.reset,
    previewSelectedActorAdvancement, advanceSelectedActor, cancelSelectedActorPendingAdvancement,
    restSelectedActor, previewSelectedActorRest, renderAdvancementModal
  };
}
