import type { Actor, DiceRoll, Item } from "@open-tabletop/core";
import { playerCreator, type PlayerCreator } from "./player-character.js";
import type { PlayerCharacterCreation, CharacterPlanCommand } from "@open-tabletop/api-contracts/character-plans";
import { ClipboardList, Clock3, MessageSquare } from "lucide-react";
import { abilityRollFormula, validScoreRoll, type CharacterScoreRoll } from "@open-tabletop/api-contracts/character-scores";
import { useState, type RefObject } from "react";
import type { CollectionCreation } from "./creation-receipt.js";
import { characterDraftKey } from "./character-draft-store.js";
import { apiGet, apiPost, type CampaignMemberInfo, type CharacterTemplateInfo, type Snapshot } from "./api.js";
import { systemEncounterThreatId } from "./system-actions.js";
import type { CharacterCreateInput, CharacterCreatorRulesPreview, CharacterOriginsInfo, CharacterPreviewInput } from "./character-creator-dialog.js";
import type { CharacterImportOutcome } from "./character-import-dialog.js";
import type { CharacterImportDraft } from "@open-tabletop/api-contracts";
import type { CharacterArtContext } from "./character-art.js";
import { DeferredPanel, LazyCharacterArtDialog, LazyCharacterCreatorDialog, LazyCharacterImportDialog } from "./deferred-panels.js";
import { errorMessage, formatNumber } from "./sheet-format.js";
import type { ActorRecords } from "./use-actor-records.js";
import type { RefreshWorkspace, WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";
import { t } from "./i18n.js";

type ActorResult = { actor: Actor; userId: string };

interface CharacterCreationOptions {
  campaignId: string;
  currentUserId: string;
  deviceSeat?: CampaignMemberInfo;
  activeSystemId?: string;
  campaign?: import("@open-tabletop/core").Campaign;
  selectActor(actorId: string): void;
  snapshot: Pick<Snapshot, "systems" | "characterTemplates" | "members" | "actors" | "characterPlans">;
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  requests: Pick<WorkspaceRequests,
    "currentWorkspaceRequestIdentity" | "workspaceIdentityIsCurrent" | "beginAppendMutation" |
    "completeAppendMutation" | "beginWorkspaceBoundRequest" | "workspaceBoundRequestIsCurrent" |
    "finishWorkspaceBoundRequest" | "runWorkspaceBoundAction">;
  records: Pick<ActorRecords, "applyActorToSnapshot" | "applyItemToSnapshot">;
  refresh: RefreshWorkspace;
  setStatus(message: string): void;
}

/** Preserve creator and import drafts even when the user closes the inspector. */
export function useCharacterCreation(options: CharacterCreationOptions) {
  const { campaignId, currentUserId, snapshot, realtimeSelectionRef, requests, records, refresh, setStatus } = options;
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
  const [artActorId, setArtActorId] = useState<string>();
  const [plannerKey, setPlannerKey] = useState<string>();
  const [characterOrigins, setCharacterOrigins] = useState<CharacterOriginsInfo | undefined>(undefined);
  const seat = options.deviceSeat;
  const gm = !!seat && ["owner", "gm", "assistant_gm"].includes(seat.role) && seat.permissions.includes("actor.readPrivate")
    && seat.permissions.includes("actor.read") && seat.permissions.includes("actor.create");
  const planKey = seat?.campaignId === campaignId && seat.userId === currentUserId && system?.id === "dnd-5e-srd"
    ? characterDraftKey(seat, !gm) : undefined;
  const plans = (snapshot.characterPlans ?? []).filter((plan) => gm || plan.userId === currentUserId);
  const direct = playerCreator(options.campaign, currentUserId, seat, system?.id, snapshot.actors);
  const [launch, setLaunch] = useState<PlayerCreator>();
  const ownCreator = characterCreatorOpen && launch && launch.key === characterDraftKey(seat, false, true) ? launch : undefined;
  const openOwnCharacter = direct ? () => void openCharacterCreator(false, direct) : undefined;
  const planLauncher = planKey && ((!gm && !direct) || plans.length)
    ? { gm, open: () => void openCharacterCreator(true) } : undefined;
  const waiting = plans.filter((row) => row.status === "sent").length;
  const planLabel = gm ? t("Review character plans") : !plans.length ? t("Plan a character")
    : waiting ? t("Plan sent · Open your character plan") : t("Feedback · Open your character plan");
  const planDescription = gm ? t("{0} awaiting review", formatNumber(waiting)) : !plans.length ? undefined
    : waiting ? t("Waiting for GM review.") : t("Your GM requested changes.");
  const planBadge = gm ? waiting > 0 && (waiting > 9 ? "9+" : formatNumber(waiting))
    : plans.length > 0 && (waiting ? <Clock3 size={12} /> : <MessageSquare size={12} />);
  const planButton = planLauncher && <button className="ghost-button small" type="button"
    aria-label={planLabel} aria-description={planDescription}
    title={gm ? `${planLabel} · ${planDescription}` : planLabel} onClick={planLauncher.open}>
    <ClipboardList size={14} aria-hidden="true" />
    <span>{gm ? (waiting ? t("Plans · {0}", formatNumber(waiting)) : t("Plans")) : plans.length ? (waiting ? t("Plan sent") : t("Feedback")) : t("Plan")}</span>
    {planBadge && <span className="plan-badge" aria-hidden="true">{planBadge}</span>}
  </button>;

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
      setStatus(monster ? t("{0} monster created", actor.name) : t("{0} created", actor.name));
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

  async function openCharacterCreator(planning = false, own?: PlayerCreator) {
    // Resolve origins BEFORE opening so the step list never reshuffles under
    // the user. Systems without an origin catalog use the template flow.
    const request = currentWorkspaceRequestIdentity();
    if (request.campaignId !== campaignId || request.userId !== currentUserId) return;
    if (planning && !planKey) return;
    if (system?.id === "dnd-5e-srd") {
      try {
        const origins = await apiGet<CharacterOriginsInfo>(`/api/v1/campaigns/${request.campaignId}/systems/${system.id}/character-origins`);
        if (!workspaceIdentityIsCurrent(request)) return;
        setCharacterOrigins(origins);
      } catch {
        if (planning || own) {
          if (workspaceIdentityIsCurrent(request)) setStatus(t("Couldn’t load the character rules. Reopen the creator to try again."));
          return;
        }
        if (workspaceIdentityIsCurrent(request)) setCharacterOrigins(undefined);
      }
    } else {
      setCharacterOrigins(undefined);
    }
    if (!workspaceIdentityIsCurrent(request)) return;
    setLaunch(own);
    setPlannerKey(planning ? planKey : undefined);
    setCharacterCreatorOpen(true);
  }

  async function updateCharacterPlan(command: CharacterPlanCommand, onAccepted?: () => boolean) {
    if (!plannerKey || plannerKey !== planKey || !workspaceIdentityIsCurrent({ campaignId, userId: currentUserId })) {
      throw new Error("The table changed. Reopen character plans.");
    }
    const request = beginWorkspaceBoundRequest();
    try {
      const scope = "character-plan:" + planKey;
      const attempt = beginAppendMutation(scope, command);
      const reply = await apiPost<{ updated: true }>(`/api/v1/campaigns/${encodeURIComponent(campaignId)}/character-plans`, command,
        { idempotencyKey: attempt.idempotencyKey, signal: request.controller.signal });
      if (reply?.updated !== true || !workspaceBoundRequestIsCurrent(request)) throw new Error("Reopen character plans to check this change.");
      completeAppendMutation(scope, attempt);
      let message = command.action === "send" ? "Character plan sent to the GM" :
        command.action === "return" ? "Feedback sent to the player" : "Character plan withdrawn";
      // The GM can approve this plan while the next snapshot is still in flight.
      if (command.action === "send" && onAccepted?.() === false) message += ". Check your local draft before sending again";
      try {
        await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
      } catch {
        message += ". Reload for the latest plans.";
      }
      // Only close the original editor if its table is still active.
      if (!workspaceBoundRequestIsCurrent(request)) throw new Error("Reopen character plans to check this change.");
      setStatus(message);
    } finally {
      finishWorkspaceBoundRequest(request);
    }
  }

  async function createCharacterFromCreator(template: CharacterTemplateInfo, input: CharacterCreateInput,
    attempt: Pick<CollectionCreation, "idempotencyKey" | "replayOnly"> & { playerCreation?: PlayerCharacterCreation }, sourcePlanId?: string, onAccepted?: () => boolean, dress?: (actor: Actor) => void) {
    const request = currentWorkspaceRequestIdentity();
    if (request.campaignId !== campaignId || request.userId !== currentUserId) throw new Error("The table changed. Reopen the creator.");
    if (plannerKey && (!gm || !sourcePlanId || plannerKey !== planKey)) throw new Error("Reopen character plans to review this choice.");
    const { playerCreation, ...receipt } = attempt;
    if (Boolean(playerCreation) !== Boolean(ownCreator)) throw new Error("Reopen the creator to check your seat.");
    const payload = { ...input, templateId: template.id, name: input.name.trim() || template.name,
      ...(sourcePlanId && { sourcePlanId }), ...(playerCreation && { playerCreation }) };
    let replayed = false;
    const created = await apiPost<{ actor: Actor }>(`/api/v1/campaigns/${request.campaignId}/systems/${template.systemId}/characters`, payload,
      { ...receipt, signal: AbortSignal.timeout?.(30_000), onReplay: () => { replayed = true; } });
    if (!created?.actor?.id || created.actor.campaignId !== request.campaignId || created.actor.systemId !== template.systemId ||
        (attempt.replayOnly && !replayed)) {
      throw new Error("Could not confirm this character. Check the party before trying again.");
    }
    // Even when quota prevented saving the larger pending record, retire the
    // bound draft as soon as the host confirms creation, before the next read.
    const cleared = onAccepted?.();
    dress?.(created.actor);
    if (!workspaceIdentityIsCurrent(request)) return;
    const successStatus = `${created.actor.name} joined the party` +
      (ownCreator && ownCreator.startingLevel > 1 ? t(". Use Level Up to reach level {0}.", ownCreator.startingLevel) : "") +
      (cleared === false ? ". Check the party before using any remaining browser draft" : "");
    try {
      await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
      if (!workspaceIdentityIsCurrent(request)) return;
      setStatus(successStatus);
    } catch (refreshError) {
      if (!workspaceIdentityIsCurrent(request)) return;
      applyActorToSnapshot(created.actor);
      setStatus(t("{0}; background refresh failed: {1}. Reload to reconcile the workspace.", successStatus, errorMessage(refreshError)));
    }
    setCharacterCreatorOpen(false);
    options.selectActor(created.actor.id);
  }

  async function previewCharacterFromCreator(template: CharacterTemplateInfo, input: CharacterPreviewInput, signal?: AbortSignal): Promise<CharacterCreatorRulesPreview> {
    const request = currentWorkspaceRequestIdentity();
    if (request.campaignId !== campaignId || request.userId !== currentUserId) throw new Error("The table changed. Reopen the creator.");
    const result = await apiPost<{ templateId: string; preview: CharacterCreatorRulesPreview }>(
      `/api/v1/campaigns/${request.campaignId}/systems/${template.systemId}/characters/preview`,
      { templateId: template.id, ...input }, { signal }
    );
    if (!workspaceIdentityIsCurrent(request)) throw new Error("Campaign changed while the character preview was loading.");
    return result.preview;
  }

  async function rollAbilityScores(idempotencyKey: string): Promise<CharacterScoreRoll> {
    const seat = options.deviceSeat;
    if (!seat?.active || seat.campaignId !== campaignId || seat.userId !== currentUserId || !seat.permissions.includes("dice.roll") ||
        !workspaceIdentityIsCurrent({ campaignId, userId: currentUserId })) throw new Error("The seat changed. Reopen the creator.");
    const request = beginWorkspaceBoundRequest();
    const timeout = setTimeout(() => request.controller.abort(new Error("No reply yet. Retry the score roll to check for the result.")), 30_000);
    try {
      const { id, role, createdAt } = seat;
      const payload = {
        campaignId, expectedUserId: currentUserId, expectedSeat: { id, role, createdAt },
        formula: abilityRollFormula, visibility: "whisper", label: "Ability scores"
      };
      const roll = await apiPost<DiceRoll>("/api/v1/dice/roll", payload, { idempotencyKey, signal: request.controller.signal });
      if (!workspaceBoundRequestIsCurrent(request) || roll.campaignId !== campaignId || roll.userId !== currentUserId ||
          roll.formula !== abilityRollFormula || roll.visibility !== "whisper") throw new Error("Check the roll in Chat before trying again.");
      const receipt = { rollId: roll.id, dice: roll.terms.map((term) => term.results) };
      if (!validScoreRoll(receipt)) throw new Error("Check the roll in Chat before trying again.");
      return receipt;
    } finally {
      clearTimeout(timeout);
      finishWorkspaceBoundRequest(request);
    }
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
        if (workspaceBoundRequestIsCurrent(request)) setStatus(t("{0}; background refresh failed: {1}. Reload to reconcile the workspace.", importSuccessStatus, errorMessage(refreshError)));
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

  function renderCharacterDialogs(art?: CharacterArtContext) {
    const artActor = art && snapshot.actors.find((actor) => actor.id === artActorId && actor.campaignId === campaignId);
    return (
      <>
        {artActor && <DeferredPanel label={t("character picture")}>
          <LazyCharacterArtDialog key={artActor.id} context={art} actor={artActor} onClose={() => setArtActorId(undefined)} />
        </DeferredPanel>}
        {characterCreatorOpen && (!launch || ownCreator) && (!plannerKey || plannerKey === planKey) && (
          <DeferredPanel label={t("character creator")}>
            <LazyCharacterCreatorDialog
              playerCreator={ownCreator}
              offeredCharacters={ownCreator?.positions ? snapshot.actors.filter(a => a.characterClaimOffered) : undefined}
              key={plannerKey ? "plan:" + plannerKey : ownCreator?.key ?? characterDraftKey(options.deviceSeat) ?? `character-creator:${campaignId}:${currentUserId}`}
              planning={plannerKey && seat ? { gm, seat, plans, update: updateCharacterPlan } : undefined}
              deviceSeat={options.deviceSeat}
              campaignId={campaignId}
              // Opponents and ships are GM quick-creates, not characters to play.
              templates={[...snapshot.characterTemplates.filter((template) => template.actorType === "character"), ...characterOrigins?.campaignTemplates ?? []]}
              origins={characterOrigins}
              members={snapshot.members}
              currentUserId={currentUserId}
              onClose={() => setCharacterCreatorOpen(false)}
              art={art}
              onCreate={createCharacterFromCreator}
              onPreview={characterOrigins ? previewCharacterFromCreator : undefined}
              onRollScores={characterOrigins && options.deviceSeat?.permissions.includes("dice.roll") ? rollAbilityScores : undefined}
            />
          </DeferredPanel>
        )}
        {characterImportOpen && system && (
          <DeferredPanel label={t("character import")}>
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
    setCharacterCreatorOpen, setCharacterImportOpen, openCharacterCreator, openOwnCharacter, planLauncher, planButton,
    createCharacterFromTemplate, createSystemMonster, renderCharacterDialogs, openArt: (actor: Actor) => setArtActorId(actor.id)
  };
}
