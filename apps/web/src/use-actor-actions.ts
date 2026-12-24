import { browserUuid } from "./browser-uuid.js";
import type { Actor, DiceRoll, DndControlledCreatureActionHandoff, DndRulesMutationUndoDescriptor, DndRulesMutationUndoResult } from "@open-tabletop/core";
import type { Dnd5eSrdConcentrationEndInput, Dnd5eSrdConcentrationEndResult } from "@open-tabletop/api-contracts";
import { useRef, useState, type RefObject } from "react";
import { apiPost } from "./api.js";
import { mergeActorChanges } from "./realtime-snapshot-delta.js";
import { checkPreparedConsumable } from "./consumable-review.js";
import type { WorkspaceBoundRequest } from "./workspace-bound-action.js";
import { systemRollId } from "./system-actions.js";
import type { TypedDamageApplyResult } from "./typed-damage-card.js";
import { deathSaveStatusText } from "./actor-sheet-data.js";
import { errorMessage, formatNumber } from "./sheet-format.js";
import { actorActionConsequenceReview, actorActionRequest, committedActionStatus, preparedActionIsRoutine, typedDamageConsequenceReview, unspentRollRequiresPreparation, type ActorActionResolutionPreview, type CommittedActorActionResponse, type PreparedActorActionResponse, type PreparedTypedDamageResponse } from "./actor-action-review.js";
import { useConsequenceReview } from "./consequence-review.js";
import { concentrationEndReview, type EndConcentration } from "./concentration-review.js";
import { assertTemplateCurrent, reviewTemplateConcentration, templateHitCurrent, type TemplateHit } from "./templates/damage.js";
import type { DamagePlan } from "./typed-damage-plan.js";
import type { useStatusToasts } from "./status-toasts.js";
import type { ActorActionCommitOptions } from "./workspace-types.js";
import type { ActorRecords } from "./use-actor-records.js";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";

interface ActorActionOptions extends SnapshotUpdates {
  canManageCombat: boolean;
  campaignId: string;
  currentUserId: string;
  selectedActor?: Actor;
  diceVisibility: DiceRoll["visibility"];
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  requests: Pick<WorkspaceRequests,
    "workspaceRequestIsCurrent" | "workspaceBoundRequestIsCurrent" | "runWorkspaceBoundAction" |
    "beginAppendMutation" | "completeAppendMutation">;
  records: Pick<ActorRecords, "applyActorToSnapshot" | "applyCombatToSnapshot" | "reconcileStaleWriteConflict">;
  notifications: Pick<ReturnType<typeof useStatusToasts>, "setQuietStatus" | "pushToast" | "dismissToastAction" | "reportError">;
  refresh: RefreshWorkspace;
  selectInspectorTab(tab: "compendium"): void;
  setStatus(message: string): void;
}

/** The actor sheet, hotbar, combat and templates share a single review and undo history. */
export function useActorActions(options: ActorActionOptions) {
  const {
    campaignId, currentUserId, selectedActor, diceVisibility, snapshotRef, setSnapshot, realtimeSelectionRef,
    requests, records, notifications, refresh, selectInspectorTab, setStatus
  } = options;
  const {
    workspaceRequestIsCurrent, workspaceBoundRequestIsCurrent, runWorkspaceBoundAction,
    beginAppendMutation, completeAppendMutation
  } = requests;
  const { applyActorToSnapshot, applyCombatToSnapshot, reconcileStaleWriteConflict } = records;
  const { setQuietStatus, pushToast, dismissToastAction, reportError } = notifications;
  const consequenceReview = useConsequenceReview(JSON.stringify([campaignId, currentUserId, realtimeSelectionRef.current.sceneId]));
  const endingConcentration = useRef(false);
  const [controlledCreatureHandoff, setControlledCreatureHandoff] = useState<DndControlledCreatureActionHandoff>();
  const [lastMutation, setLastDndRulesUndo] = useState<DndRulesMutationUndoDescriptor>();
  const lastDndRulesUndo = availableUndo(lastMutation);

  function availableUndo(undo?: DndRulesMutationUndoDescriptor) {
    // Reverting a combat root requires combat.manage even on one's own turn.
    return undo?.expectedCombatUpdatedAt && !options.canManageCombat ? undefined : undo;
  }

  function announceChange(message: string, descriptor?: DndRulesMutationUndoDescriptor) {
    const undo = availableUndo(descriptor);
    setQuietStatus(message);
    pushToast(message, "info", 12000, undo ? { id: undo.mutationId, label: "Undo", run: () => void undoLastDndRulesMutation(undo) } : undefined);
  }

  async function rollSystemCheck() {
    if (!selectedActor) return;
    const actor = selectedActor;
    await runWorkspaceBoundAction(
      (request) => {
        const payload = { rollId: systemRollId(actor.systemId) };
        const scope = `system-roll:${request.campaignId}:${actor.id}`;
        const attempt = beginAppendMutation(scope, payload);
        return apiPost(`/api/v1/campaigns/${request.campaignId}/systems/${actor.systemId}/actors/${actor.id}/roll`, payload, {
          signal: request.controller.signal,
          idempotencyKey: attempt.idempotencyKey
        }).then((result) => {
          completeAppendMutation(scope, attempt);
          return result;
        });
      },
      async (_result, request) => {
        setStatus("System roll posted");
        await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
      }
    );
  }

  /** Runs a sheet action and says what came of it, unless the person called it off. */
  async function runActorAction(rollId: string, options: ActorActionCommitOptions = {}, actor = selectedActor): Promise<CommittedActorActionResponse | undefined> {
    if (!actor) return;
    let done: CommittedActorActionResponse | undefined;
    const consumeResources = options.consumeResources ?? true;
    const initiallyConsequentialDndAction = actor.systemId === "dnd-5e-srd" && Boolean(consumeResources || options.strike || options.applyEffect || options.weaponMastery?.use || options.continuationId);
    const actionRequest = {
      ...actorActionRequest(rollId, actor.updatedAt, { ...options, consumeResources }, diceVisibility),
      ...(options.reviewFamiliar ? { controlledCreature: {} } : {}),
    };
    let committedWithoutReview = false;
    try {
      await runWorkspaceBoundAction(
        async (request): Promise<CommittedActorActionResponse | { cancelled: true } | { handoff: DndControlledCreatureActionHandoff }> => {
          const path = `/api/v1/campaigns/${request.campaignId}/systems/${actor.systemId}/actors/${actor.id}/roll`;
          let consequentialDndAction = initiallyConsequentialDndAction;
          if (actor.systemId === "dnd-5e-srd" && !consequentialDndAction) {
            const preview = await apiPost<{ resolution?: ActorActionResolutionPreview; controlledCreatureHandoff?: unknown }>(path, { ...actionRequest, commit: false }, { signal: request.controller.signal });
            const activeCombat = snapshotRef.current.combats.some((combat) => combat.campaignId === request.campaignId && combat.active);
            consequentialDndAction = unspentRollRequiresPreparation(preview, activeCombat);
          }
          if (!consequentialDndAction) {
            return apiPost<CommittedActorActionResponse>(path, actionRequest, { signal: request.controller.signal });
          }
          const prepared = await apiPost<PreparedActorActionResponse>(path, {
            ...actionRequest,
            prepare: true,
            commit: false
          }, {
            signal: request.controller.signal,
            idempotencyKey: `dnd-action-preview:${browserUuid()}`
          });
          if (prepared.controlledCreatureHandoff) return { handoff: prepared.controlledCreatureHandoff };
          const review = actorActionConsequenceReview(actor.name, prepared, {
            actorNames: new Map(snapshotRef.current.actors.map((candidate) => [candidate.id, options.reviewActorNames?.[candidate.id] ?? candidate.name])),
            applyEffect: Boolean(options.applyEffect || options.strike || options.weaponMastery?.use)
          });
          const quickUse = !options.consumable || checkPreparedConsumable(prepared, options.consumable);
          committedWithoutReview = Boolean(options.oneStep) && quickUse && preparedActionIsRoutine(prepared, review);
          if (!committedWithoutReview) {
            if (!await consequenceReview.review(review)) return { cancelled: true };
          }
          return apiPost<CommittedActorActionResponse>(path, {
            preparedPreviewKey: prepared.preparation.preparedPreviewKey,
            expectedUpdatedAt: actor.updatedAt
          }, {
            signal: request.controller.signal,
            idempotencyKey: `dnd-action-commit:${browserUuid()}`
          });
        },
        async (used, request) => {
          if ("handoff" in used) {
            setControlledCreatureHandoff(used.handoff);
            selectInspectorTab("compendium");
            setStatus(`${actor.name} action ready for controlled-creature review; nothing spent yet`);
            return;
          }
          if ("cancelled" in used) {
            setStatus(`${actor.name} action cancelled after review`);
            return;
          }
          done = used;
          if (used.combatAction?.status === "pending_gm") {
            if (used.undo) setLastDndRulesUndo(used.undo);
            // The AI settles attacks by itself, so nobody is kept waiting.
            const pilot = snapshotRef.current.combats.find((combat) => combat.id === used.combatAction?.combatId)?.monsterPilot;
            setStatus(pilot && !pilot.problem ? committedActionStatus(actor.name, used, deathSaveStatusText) : `${actor.name} action pending GM confirmation`);
            await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
            return;
          }
          const updatedActors = used.updatedActors && used.updatedActors.length > 0 ? used.updatedActors : used.actor ? [used.actor] : [];
          const updatedItems = used.resolution?.itemUpdates;
          if (updatedActors.length > 0 || updatedItems?.length) {
            setSnapshot((current) => mergeActorChanges(current, { actors: updatedActors, items: updatedItems }));
          }
          const undo = used.undo;
          if (undo) setLastDndRulesUndo(undo);
          const committedStatus = committedActionStatus(actor.name, used, deathSaveStatusText);
          if (committedWithoutReview && undo) announceChange(committedStatus, undo);
          else setStatus(committedStatus);
        }
      );
    } catch (error) {
      if (!reconcileStaleWriteConflict(error)) reportError(error);
    }
    return done;
  }

  async function commitActorAction(rollId: string, options?: ActorActionCommitOptions, actor?: Actor) {
    await runActorAction(rollId, options, actor);
  }

  async function undoLastDndRulesMutation(undo = lastDndRulesUndo) {
    if (!undo || !workspaceRequestIsCurrent(campaignId, currentUserId)) return;
    try {
      const result = await apiPost<DndRulesMutationUndoResult>(`/api/v1/campaigns/${campaignId}/dnd/rules-mutations/${undo.mutationId}/undo`, {
        expectedActorUpdatedAt: undo.expectedActorUpdatedAt,
        expectedItemUpdatedAt: undo.expectedItemUpdatedAt,
        ...(undo.expectedCombatUpdatedAt ? { expectedCombatUpdatedAt: undo.expectedCombatUpdatedAt } : {})
      }, { idempotencyKey: `dnd-rules-undo:${undo.mutationId}` });
      if (!workspaceRequestIsCurrent(campaignId, currentUserId)) return;
      dismissToastAction(undo.mutationId);
      setSnapshot((current) => mergeActorChanges(current, result));
      setLastDndRulesUndo((current) => current?.mutationId === undo.mutationId ? undefined : current);
      setStatus("Last D&D rules change undone");
    } catch (error) {
      if (workspaceRequestIsCurrent(campaignId, currentUserId) && !reconcileStaleWriteConflict(error)) setStatus(`Undo blocked: ${errorMessage(error)}`);
    }
  }

  const endConcentration: EndConcentration = async (actor, reason = "voluntary", isCurrent = () => true) => {
    if (endingConcentration.current || actor.campaignId !== campaignId || actor.systemId !== "dnd-5e-srd" ||
        !workspaceRequestIsCurrent(campaignId, currentUserId) || !isCurrent()) return false;
    endingConcentration.current = true;
    let applied = false;
    try {
      await runWorkspaceBoundAction(async (request) => {
        const path = "/api/v1/actors/" + encodeURIComponent(actor.id) + "/concentration/end";
        const post = (payload: Dnd5eSrdConcentrationEndInput) => apiPost<Dnd5eSrdConcentrationEndResult>(path, payload, {
          signal: request.controller.signal,
          idempotencyKey: "concentration-end:" + browserUuid()
        });
        const prepared = await post({ prepare: true, reason });
        if (!workspaceBoundRequestIsCurrent(request) || !isCurrent()) return;
        const { preparation, review } = prepared;
        if (prepared.status !== "ready" || !preparation || !review || preparation.actorId !== actor.id ||
            prepared.actor.updatedAt !== actor.updatedAt || preparation.revisions.actorUpdatedAt[actor.id] !== actor.updatedAt ||
            preparation.request.reason !== reason || !review.changes.some((change) => change.actorId === actor.id && change.reason === "ended")) {
          throw new Error("Concentration changed. Check the character and review again.");
        }
        const approved = await consequenceReview.review({ ...concentrationEndReview(actor, review, snapshotRef.current.actors), isCurrent });
        if (!approved || !workspaceBoundRequestIsCurrent(request) || !isCurrent()) return;
        return post({
          preparedPreviewKey: preparation.preparedPreviewKey, reason,
          expectedActorUpdatedAt: preparation.revisions.actorUpdatedAt,
          expectedCombatUpdatedAt: preparation.revisions.combatUpdatedAt
        });
      }, (result) => {
        if (!result) return;
        for (const updated of result.updatedActors ?? [result.actor]) applyActorToSnapshot(updated);
        for (const combat of result.updatedCombats ?? []) applyCombatToSnapshot(combat);
        setLastDndRulesUndo(result.undo);
        announceChange(actor.name + " ended concentration", result.undo);
        applied = true;
      });
    } catch (error) {
      if (!reconcileStaleWriteConflict(error)) reportError(error);
    } finally {
      endingConcentration.current = false;
    }
    return applied;
  };

  function applyTypedDamageResult(result: TypedDamageApplyResult, announce = true) {
    if (!workspaceRequestIsCurrent(campaignId, currentUserId)) return;
    for (const actor of result.actors) applyActorToSnapshot(actor);
    if (result.combat) applyCombatToSnapshot(result.combat);
    setLastDndRulesUndo(result.undo);
    if (announce) {
      const message = result.actors.length === 1 ? "Damage applied to " + result.actor.name
        : "Damage applied to " + formatNumber(result.actors.length) + " characters";
      announceChange(message, result.undo);
    }
  }

  async function prepareAndApplyDndTypedDamage(hit: TemplateHit, request: WorkspaceBoundRequest): Promise<TypedDamageApplyResult | undefined> {
    const uniqueTargets = [...new Map(hit.targets.map((actor) => [actor.id, actor])).values()];
    const primary = uniqueTargets[0];
    if (!primary) return undefined;
    const path = `/api/v1/campaigns/${request.campaignId}/systems/dnd-5e-srd/actors/${primary.id}`;
    const amount = hit.roll.total;
    const damageType = hit.annotation.templateDamageType?.trim() || "untyped";
    const isCurrent = () => workspaceBoundRequestIsCurrent(request) &&
      templateHitCurrent(hit, realtimeSelectionRef.current.sceneId, snapshotRef.current);
    const targetDamages = hit.saves ? uniqueTargets.map(({ id }) => ({ actorId: id, amount: hit.saves?.get(id)?.damage ?? amount })) : undefined;
    const initial: DamagePlan = {
      actorId: primary.id, skipped: [],
      request: { operation: "typed-damage", prepare: true, amount, damageType, targetDamages,
        targetActorIds: uniqueTargets.slice(1).map((actor) => actor.id) }
    };
    const { prepared, preparation, plan } = await reviewTemplateConcentration(hit, initial, {
      isCurrent, endConcentration, choose: consequenceReview.choose,
      currentActor: (id) => snapshotRef.current.actors.find((actor) => actor.id === id),
      prepare: (body) => apiPost<PreparedTypedDamageResponse>(path + "/rules-preview", body, {
        signal: request.controller.signal, idempotencyKey: "template-damage-preview:" + browserUuid()
      })
    });
    const review = typedDamageConsequenceReview({
      label: hit.label, amount, damageType, prepared, roll: hit.roll, saves: hit.saves, separate: hit.separate, ended: plan.ended
    });
    const approved = await consequenceReview.review({ ...review, isCurrent });
    assertTemplateCurrent(isCurrent);
    if (!approved) throw new Error("Template damage cancelled after review.");
    const applied = await apiPost<TypedDamageApplyResult>(`${path}/typed-damage/apply`, {
      preparedPreviewKey: preparation.preparedPreviewKey,
      expectedActorUpdatedAt: preparation.actorUpdatedAt,
      expectedItemUpdatedAt: preparation.itemUpdatedAt,
      ...(preparation.combatUpdatedAt ? { expectedCombatUpdatedAt: preparation.combatUpdatedAt } : {})
    }, {
      signal: request.controller.signal,
      idempotencyKey: `template-damage-commit:${browserUuid()}`
    });
    if (workspaceBoundRequestIsCurrent(request)) applyTypedDamageResult(applied, false);
    return applied;
  }

  return {
    reviewDialog: consequenceReview.dialog,
    controlledCreatureHandoff, setControlledCreatureHandoff, lastDndRulesUndo, setLastDndRulesUndo,
    rollSystemCheck, commitActorAction, runActorAction, undoLastDndRulesMutation, endConcentration, applyTypedDamageResult, prepareAndApplyDndTypedDamage
  };
}
