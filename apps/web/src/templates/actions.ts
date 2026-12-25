import type { Actor, DiceRoll, PermissionName, SceneAnnotation, Token } from "@open-tabletop/core";
import type { RefObject } from "react";
import { apiPatch, apiPost } from "../api.js";
import { actorActionRequest } from "../actor-action-review.js";
import { actorHitPoints, type ActorSheetQuickRoll } from "../actor-sheet-data.js";
import { actorSaveFormula, adjustedTemplateDamage, appendActorCondition } from "./conditions.js";
import { sharedMutationIdempotencyKey } from "../shared-mutation.js";
import { slugId, titleCaseLabel } from "../sheet-format.js";
import type { useActorActions } from "../use-actor-actions.js";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests, WorkspaceSelection } from "../use-workspace-requests.js";
import type { WorkspaceBoundRequest } from "../workspace-bound-action.js";
import { hasUnmodeledMixedDamageType, templateSaveAbilities } from "./aim.js";
import { assertTemplateCurrent, templateHitCurrent, type TemplateSave } from "./damage.js";
import type { TemplateActions } from "./review.js";

export interface TemplateActionOptions extends Pick<SnapshotUpdates, "snapshotRef"> {
  campaignId: string;
  sceneId: string;
  currentUserId: string;
  diceVisibility: DiceRoll["visibility"];
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  requests: Pick<WorkspaceRequests, "workspaceBoundRequestIsCurrent" | "runWorkspaceBoundAction" | "beginAppendMutation" | "completeAppendMutation">;
  refresh: RefreshWorkspace;
  hasPermission(permission: PermissionName): boolean;
  applyActorToSnapshot(actor: Actor): void;
  applyTokensToSnapshot(tokens: Token[]): void;
  prepareAndApplyDndTypedDamage: ReturnType<typeof useActorActions>["prepareAndApplyDndTypedDamage"];
  setRollStatusAfterDiceReveal(roll: DiceRoll, message: string): void;
  setStatus(message: string): void;
}

interface SheetSave {
  quickRoll?: ActorSheetQuickRoll;
  roll?: DiceRoll;
}

function templateLabel(area: SceneAnnotation, saves: boolean) {
  const detail = saves ? " save" : area.templateSaveDc ? " DC " + area.templateSaveDc : "";
  return titleCaseLabel(area.templateShape ?? "circle") + " template" + detail;
}

export function templateActions(options: TemplateActionOptions): Omit<TemplateActions, "setTokenTargets"> {
  const { campaignId, sceneId, currentUserId, diceVisibility, snapshotRef, realtimeSelectionRef, requests,
    refresh, hasPermission, setStatus, setRollStatusAfterDiceReveal, prepareAndApplyDndTypedDamage } = options;
  const current = (request: WorkspaceBoundRequest) => request.campaignId === campaignId && request.userId === currentUserId &&
    requests.workspaceBoundRequestIsCurrent(request) && realtimeSelectionRef.current.sceneId === sceneId;

  // Bind retries to the same seat, placement and damage roll. A fresh hit must never inherit an earlier save.
  async function postRoll<T>(request: WorkspaceBoundRequest, area: SceneAnnotation, path: string, body: object, forHit?: string) {
    const scope = forHit ? "template:save" : "template:damage";
    const intent = { campaignId, currentUserId, areaId: area.id, revision: area.updatedAt, forHit, path, body };
    const attempt = requests.beginAppendMutation(scope, intent);
    const result = await apiPost<T>(path, body, { signal: request.controller.signal, idempotencyKey: attempt.idempotencyKey });
    requests.completeAppendMutation(scope, attempt);
    assertTemplateCurrent(() => current(request));
    return result;
  }

  function damageRoll(request: WorkspaceBoundRequest, area: SceneAnnotation, saves: boolean) {
    if (!area.templateDamageFormula || area.sceneId !== sceneId || !current(request)) throw new Error("Check the template and its damage formula.");
    return postRoll<DiceRoll>(request, area, "/api/v1/dice/roll", {
      campaignId, expectedUserId: currentUserId, formula: area.templateDamageFormula,
      visibility: area.visibility === "gm" ? "gm_only" : diceVisibility,
      label: templateLabel(area, saves) + " damage"
    });
  }

  async function rollTemplateDamage(area: SceneAnnotation) {
    await requests.runWorkspaceBoundAction((request) => damageRoll(request, area, false), async (roll) => {
      setRollStatusAfterDiceReveal(roll, "Template damage " + roll.total);
      await refresh(campaignId, sceneId, { syncStatus: false });
    });
  }

  // The actor endpoint owns proficiencies, monster bonuses, gear, conditions and overrides.
  // Keep the named roll private even when the area itself is public.
  async function save(request: WorkspaceBoundRequest, area: SceneAnnotation, hit: DiceRoll, token: Token, actor: Actor | undefined, ability: string, dc: number): Promise<TemplateSave> {
    let roll: DiceRoll;
    let detail = "";
    let automatic = false;
    if (actor?.systemId === "dnd-5e-srd") {
      const path = "/api/v1/campaigns/" + encodeURIComponent(campaignId) + "/systems/dnd-5e-srd/actors/" + encodeURIComponent(actor.id) + "/roll";
      const rollId = "save-" + ability;
      const body = actorActionRequest(rollId, actor.updatedAt, { consumeResources: false, applyEffect: false }, "gm_only");
      const result = await postRoll<SheetSave>(request, area, path, body, hit.id);
      if (result.quickRoll?.id !== rollId || result.roll?.actorId !== actor.id || result.roll.visibility !== "gm_only" ||
          result.roll.userId !== currentUserId || result.roll.campaignId !== campaignId || !Number.isSafeInteger(result.roll.total)) {
        throw new Error("The sheet save could not be verified. Check the character before applying damage.");
      }
      roll = result.roll;
      automatic = result.quickRoll.metadata?.automaticFailure === true;
      detail = automatic ? " · Automatic failure" : " · " + roll.formula;
    } else {
      roll = await postRoll<DiceRoll>(request, area, "/api/v1/dice/roll", {
        campaignId, expectedUserId: currentUserId, formula: actorSaveFormula(actor, ability), visibility: "gm_only",
        label: token.name + " " + titleCaseLabel(ability) + " save"
      }, hit.id);
    }
    const success = !automatic && roll.total >= dc;
    return {
      damage: success ? Math.floor(hit.total / 2) : hit.total,
      outcomeLabel: (success ? "Saved " : "Failed ") + titleCaseLabel(ability) + " " + roll.total + " vs DC " + dc + detail
    };
  }

  async function applyGenericDamage(request: WorkspaceBoundRequest, token: Token, actors: Map<string, Actor>, amount: number, damageType?: string, outcome?: string) {
    const actor = token.actorId ? actors.get(token.actorId) : undefined;
    if (actor?.systemId === "dnd-5e-srd") throw new Error("D&D actor damage must use the reviewed typed-damage flow.");
    const adjusted = adjustedTemplateDamage(actor, token, amount, damageType);
    const hp = actorHitPoints(actor);
    const signal = request.controller.signal;
    if (actor && hp && hasPermission("actor.update")) {
      const concentration = adjusted.notes.find((note) => note.startsWith("concentration DC "));
      const payload = {
        data: {
          ...actor.data, hp: { ...hp, current: Math.max(0, hp.current - adjusted.amount) },
          ...(concentration ? { conditions: appendActorCondition(actor, concentration) } : {})
        },
        expectedUpdatedAt: actor.updatedAt
      };
      const updated = await apiPatch<Actor>("/api/v1/actors/" + encodeURIComponent(actor.id), payload, {
        signal, idempotencyKey: sharedMutationIdempotencyKey("actor:template-damage:" + actor.id, actor.updatedAt, payload)
      });
      actors.set(actor.id, updated);
      if (current(request)) options.applyActorToSnapshot(updated);
      return;
    }
    if (!hasPermission("token.update")) throw new Error("Updating a figure without HP requires token editing permission.");
    const notes = adjusted.notes.length ? " (" + adjusted.notes.join("; ") + ")" : "";
    const name = (outcome ? outcome + " - " : "") + "Damaged " + adjusted.amount + (damageType ? " " + damageType : "") + notes;
    const id = slugId(name);
    const conditions = [...(token.conditions ?? []).filter((condition) => condition.id !== id), { id, name }];
    const payload = { conditions, expectedUpdatedAt: token.updatedAt };
    const updated = await apiPatch<Token>("/api/v1/tokens/" + encodeURIComponent(token.id), payload, {
      signal, idempotencyKey: sharedMutationIdempotencyKey("token:template-damage:" + token.id, token.updatedAt, payload)
    });
    if (current(request)) options.applyTokensToSnapshot([updated]);
  }

  async function resolve(area: SceneAnnotation, withSaves: boolean) {
    if (!area.templateDamageFormula) return setStatus("No template damage formula");
    if (hasUnmodeledMixedDamageType(area.templateDamageType)) return setStatus("Mixed damage needs a manual ruling.");
    const ability = withSaves ? area.templateSaveAbility : undefined;
    const dc = Number(area.templateSaveDc);
    if (withSaves && (!ability || !templateSaveAbilities.includes(ability) || !Number.isInteger(dc) || dc < 1)) {
      return setStatus("No template save configured");
    }
    const selected = new Set(area.affectedTokenIds);
    const tokens = snapshotRef.current.tokens.filter((token) => token.sceneId === sceneId && selected.has(token.id));
    if (!tokens.length) return setStatus("No affected tokens to " + (withSaves ? "save" : "damage"));
    const actors = new Map(snapshotRef.current.actors.map((actor) => [actor.id, actor]));
    const linked = new Map<string, Actor>();
    for (const token of tokens) {
      const actor = token.actorId ? actors.get(token.actorId) : undefined;
      if (token.actorId && (!actor || actor.campaignId !== campaignId || ("redacted" in actor && actor.redacted === true))) {
        throw new Error("A linked sheet is unavailable. Ask the GM to resolve the template or exclude that figure.");
      }
      if (actor?.systemId === "dnd-5e-srd") {
        if (!hasPermission("actor.update")) throw new Error("Ask a GM with character editing permission to resolve D&D damage.");
        linked.set(actor.id, actor);
      } else if (!hasPermission("token.update") && !(hasPermission("actor.update") && actorHitPoints(actor))) {
        throw new Error("Updating a figure without HP requires token editing permission.");
      }
    }
    const selection = { annotation: area, tokens, targets: [...linked.values()] };
    await requests.runWorkspaceBoundAction(async (request) => {
      const valid = () => current(request) && templateHitCurrent(selection, sceneId, snapshotRef.current);
      assertTemplateCurrent(valid);
      const roll = await damageRoll(request, area, withSaves);
      const sheets = new Map<string, TemplateSave>();
      const generic = new Map<string, TemplateSave>();
      if (ability) {
        for (const token of tokens) {
          if (token.actorId && sheets.has(token.actorId)) continue;
          assertTemplateCurrent(valid);
          const actor = token.actorId ? actors.get(token.actorId) : undefined;
          const outcome = await save(request, area, roll, token, actor, ability, dc);
          if (actor && linked.has(actor.id)) sheets.set(actor.id, outcome);
          else generic.set(token.id, outcome);
        }
      }
      assertTemplateCurrent(valid);
      if (linked.size) {
        const separate = tokens.filter((token) => !token.actorId || !linked.has(token.actorId)).map((token) => {
          const outcome = generic.get(token.id);
          return { name: token.name, amount: outcome?.damage ?? roll.total, outcomeLabel: outcome?.outcomeLabel };
        });
        const applied = await prepareAndApplyDndTypedDamage({
          ...selection, roll, separate, label: ability ? titleCaseLabel(ability) + " save damage" : templateLabel(area, false),
          ...(ability ? { saves: sheets } : {})
        }, request);
        if (!applied) throw new Error("Template damage cancelled.");
      }
      for (const token of tokens) {
        if (token.actorId && linked.has(token.actorId)) continue;
        assertTemplateCurrent(() => current(request) && snapshotRef.current.tokens.some((live) =>
          live.id === token.id && live.sceneId === sceneId && live.updatedAt === token.updatedAt));
        const outcome = generic.get(token.id);
        await applyGenericDamage(request, token, actors, outcome?.damage ?? roll.total, area.templateDamageType, outcome?.outcomeLabel);
      }
    }, async (_, request) => {
      if (!current(request)) return;
      setStatus((withSaves ? "Resolved saves for " : "Applied template damage to ") + tokens.length + " token" + (tokens.length === 1 ? "" : "s"));
      await refresh(campaignId, sceneId, { syncStatus: false });
    });
  }

  return { rollTemplateDamage, applyTemplateDamage: (area) => resolve(area, false), resolveTemplateSaves: (area) => resolve(area, true) };
}
