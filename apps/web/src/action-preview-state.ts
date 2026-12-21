import type { Actor, Combat, Item } from "@open-tabletop/core";
import { combatTurnCombatant } from "./combat-order.js";
import type { ActorActionResourceInput } from "./actor-action-resources.js";

export interface ActionPreviewFingerprintInput extends ActorActionResourceInput {
  campaignId: string;
  actorId: string;
  actorUpdatedAt: string;
  systemId: string;
  rollId: string;
  targetActorId: string;
  targetActorUpdatedAt?: string;
  applyEffect: boolean;
  consumeResources: boolean;
  saveOutcomes?: Readonly<Record<string, string>>;
  effectChoice?: string;
  continuationId?: string;
  weaponMastery?: unknown;
  actorRevisions?: ReadonlyArray<{ id: string; updatedAt: string }>;
  itemRevisions?: ReadonlyArray<{ id: string; updatedAt: string }>;
  combat?: {
    id: string;
    updatedAt: string;
    round: number;
    turnIndex: number;
    activeCombatantId?: string;
  };
}

export type ActionPreviewPhase = "idle" | "stale" | "loading" | "ready" | "error";

export interface ActionPreviewState<TPreview> {
  phase: ActionPreviewPhase;
  requestId: number;
  refreshToken: number;
  fingerprint?: string;
  preview?: TPreview;
  message: string;
}

export type ActionPreviewStateAction<TPreview> =
  | { type: "reset" }
  | { type: "invalidate"; message?: string }
  | { type: "request"; requestId: number; fingerprint: string }
  | { type: "resolve"; requestId: number; fingerprint: string; preview: TPreview }
  | { type: "reject"; requestId: number; fingerprint: string; message: string };

export interface ActionPreviewCriticalOutcome {
  targetActorId: string;
  naturalD20?: number;
  criticalMinimum: number;
  outcome: "miss" | "hit" | "critical-hit" | "unresolved";
  criticalNegated: boolean;
  finalCritical: boolean;
}

export interface ActionPreviewContinuationMetadata {
  continuationId?: string;
  criticalOutcomes: ActionPreviewCriticalOutcome[];
  criticalHitTargetActorIds: string[];
}

export interface ActionPreviewContinuationTicket extends ActionPreviewContinuationMetadata {
  continuationId: string;
  spellSlotLevel?: number;
  sourceRollId?: string;
  targetActorIds: string[];
  armedAt?: string;
}

export interface ActorActionDraftScope {
  campaignId: string;
  currentUserId?: string;
  actorId: string;
  sceneId?: string;
  combatId?: string;
}

export interface ActorActionDraftState {
  scopeKey: string;
  targetActorId: string;
  applyEffect: boolean;
  consumeResources: boolean;
}

interface TargetToken {
  id: string;
  name: string;
  actorId?: string;
  sceneId: string;
  targetedByUserIds?: readonly string[];
}

/**
 * Action controls are intentionally scoped to one source actor on one board and
 * combat. A new scope must never inherit a destructive target or effect toggle.
 */
export function actorActionDraftScopeKey(scope: ActorActionDraftScope): string {
  return JSON.stringify([scope.campaignId, scope.currentUserId, scope.actorId, scope.sceneId, scope.combatId]);
}

export function initialActorActionDraft(scopeKey: string, actorId: string): ActorActionDraftState {
  return { scopeKey, targetActorId: actorId, applyEffect: false, consumeResources: true };
}

/** Returns safe defaults synchronously, before the scope-reset effect runs. */
export function actorActionDraftForScope(state: ActorActionDraftState, scopeKey: string, actorId: string): ActorActionDraftState {
  return state.scopeKey === scopeKey ? state : initialActorActionDraft(scopeKey, actorId);
}

/**
 * Targets follow the visible scene when one is selected. Combatants are a
 * fallback only when there is no scene; without either context only the source
 * actor is valid. This prevents actors left on old maps from leaking into a new
 * encounter's target picker.
 */
export function actorActionTargets<A extends { id: string; name: string }, T extends TargetToken>(input: {
  actors: readonly A[];
  tokens: readonly T[];
  sourceActorId: string;
  sceneId?: string;
  sceneName?: string;
  sourceTokenId?: string;
  currentUserId?: string;
  combatActorIds?: ReadonlyArray<string>;
}) {
  const firstToken = new Map<string, T>();
  const marked = new Map<string, T>();
  if (input.sceneId) {
    for (const token of input.tokens) {
      if (token.sceneId !== input.sceneId || !token.actorId) continue;
      if (!firstToken.has(token.actorId)) firstToken.set(token.actorId, token);
      if (!marked.has(token.actorId) && (token.id === input.sourceTokenId ||
          (input.currentUserId && token.targetedByUserIds?.includes(input.currentUserId)))) marked.set(token.actorId, token);
    }
  }
  const inCombat = new Set(input.sceneId ? [] : input.combatActorIds);
  const actors = input.actors.filter(({ id }) => id === input.sourceActorId || firstToken.has(id) || inCombat.has(id));
  const byId = new Map(actors.map((actor) => [actor.id, actor]));
  const shortcuts: { actor: A; token: T }[] = [];
  for (const [id, token] of marked) {
    const actor = byId.get(id);
    if (actor) shortcuts.push({ actor, token });
  }

  // Count only names in this seat's eligible set. A matching actor on another map
  // must never change a label. Repeated aliases also need distinct target labels.
  const names = new Map<string, number>();
  const aliases = new Map<string, number>();
  const rows = actors.map(({ id, name }) => {
    const token = firstToken.get(id);
    const key = name.trim().toLocaleLowerCase();
    const alias = token && token.name !== name ? token.name.trim() : "";
    const aliasKey = alias.toLocaleLowerCase();
    names.set(key, (names.get(key) ?? 0) + 1);
    if (alias) aliases.set(aliasKey, (aliases.get(aliasKey) ?? 0) + 1);
    return { id, name, key, token, alias, aliasKey };
  });
  const labels = Object.fromEntries(rows.map(({ id, name, key, token, alias, aliasKey }): [string, string] => {
    if (names.get(key) === 1) return [id, name];
    const context = alias && aliases.get(aliasKey) === 1 ? alias
      : [alias || input.sceneName, token?.id ?? id].filter(Boolean).join(" / ");
    return [id, `${name} (${context})`];
  }));
  return { actors, byId, shortcuts, labels, firstToken };
}

export function actorActionPreviewRevisions(
  actors: ReadonlyArray<Actor>,
  items: ReadonlyArray<Item>,
  actorIds: ReadonlyArray<string | undefined>
): { actorRevisions: Array<{ id: string; updatedAt: string }>; itemRevisions: Array<{ id: string; updatedAt: string }> } {
  const relevantActorIds = new Set(actorIds.filter((value): value is string => Boolean(value)));
  return {
    actorRevisions: actors
      .filter((actor) => relevantActorIds.has(actor.id))
      .map((actor) => ({ id: actor.id, updatedAt: actor.updatedAt }))
      .sort((left, right) => left.id.localeCompare(right.id)),
    itemRevisions: items
      .filter((item) => item.actorId && relevantActorIds.has(item.actorId))
      .map((item) => ({ id: item.id, updatedAt: item.updatedAt }))
      .sort((left, right) => left.id.localeCompare(right.id))
  };
}

export function createActionPreviewFingerprint(input: ActionPreviewFingerprintInput): string {
  return JSON.stringify(stableValue(input));
}

// A single action can send separate updates for the target and the source.
// Invalidate immediately, but only preview the latest inputs in each frame.
export function scheduleActionPreview(start: (signal: AbortSignal) => void): () => void {
  const controller = new AbortController();
  const frame = window.requestAnimationFrame(() => {
    if (!controller.signal.aborted) start(controller.signal);
  });
  return () => {
    window.cancelAnimationFrame(frame);
    controller.abort();
  };
}

export function initialActionPreviewState<TPreview>(): ActionPreviewState<TPreview> {
  return { phase: "idle", requestId: 0, refreshToken: 0, message: "" };
}

export function reduceActionPreviewState<TPreview>(
  state: ActionPreviewState<TPreview>,
  action: ActionPreviewStateAction<TPreview>
): ActionPreviewState<TPreview> {
  switch (action.type) {
    case "reset":
      if (state.phase === "idle" && !state.fingerprint && !state.preview && !state.message) return state;
      return { phase: "idle", requestId: state.requestId, refreshToken: state.refreshToken, message: "" };
    case "invalidate":
      return {
        phase: "stale",
        requestId: state.requestId,
        refreshToken: state.refreshToken + 1,
        message: action.message ?? "Preview changed; refreshing"
      };
    case "request":
      return {
        phase: "loading",
        requestId: action.requestId,
        refreshToken: state.refreshToken,
        fingerprint: action.fingerprint,
        message: "Previewing"
      };
    case "resolve":
      if (state.phase !== "loading" || state.requestId !== action.requestId || state.fingerprint !== action.fingerprint) return state;
      return {
        phase: "ready",
        requestId: action.requestId,
        refreshToken: state.refreshToken,
        fingerprint: action.fingerprint,
        preview: action.preview,
        message: "Preview ready"
      };
    case "reject":
      if (state.phase !== "loading" || state.requestId !== action.requestId || state.fingerprint !== action.fingerprint) return state;
      return {
        phase: "error",
        requestId: action.requestId,
        refreshToken: state.refreshToken,
        fingerprint: action.fingerprint,
        message: action.message
      };
  }
}

export function actionPreviewForFingerprint<TPreview>(state: ActionPreviewState<TPreview>, fingerprint: string | undefined): TPreview | undefined {
  return state.phase === "ready" && fingerprint !== undefined && state.fingerprint === fingerprint ? state.preview : undefined;
}

export function actionPreviewIsReady<TPreview>(state: ActionPreviewState<TPreview>, fingerprint: string | undefined): boolean {
  return actionPreviewForFingerprint(state, fingerprint) !== undefined;
}

export function actionPreviewStatusMessage<TPreview>(state: ActionPreviewState<TPreview>, fingerprint: string | undefined): string {
  if (!fingerprint) return "";
  if (state.fingerprint && state.fingerprint !== fingerprint) return "Preview changed; refreshing";
  return state.message;
}

export function actionPreviewContinuationMetadata(preview: unknown): ActionPreviewContinuationMetadata {
  const root = record(preview);
  const metadata = record(record(root.action).metadata);
  const continuationId = nonEmptyString(metadata.continuationId);
  const criticalHitTargetActorIds = stringList(metadata.criticalHitTargetActorIds);
  const criticalOutcomes = Array.isArray(metadata.criticalOutcomes)
    ? metadata.criticalOutcomes.flatMap((value): ActionPreviewCriticalOutcome[] => {
        const outcome = record(value);
        const targetActorId = nonEmptyString(outcome.targetActorId);
        const criticalMinimum = finiteInteger(outcome.criticalMinimum);
        const result = outcome.outcome;
        if (!targetActorId || criticalMinimum === undefined || (result !== "miss" && result !== "hit" && result !== "critical-hit" && result !== "unresolved")) return [];
        const naturalD20 = finiteInteger(outcome.naturalD20);
        return [{
          targetActorId,
          ...(naturalD20 !== undefined ? { naturalD20 } : {}),
          criticalMinimum,
          outcome: result,
          criticalNegated: outcome.criticalNegated === true,
          finalCritical: outcome.finalCritical === true
        }];
      })
    : [];
  return {
    ...(continuationId ? { continuationId } : {}),
    criticalOutcomes,
    criticalHitTargetActorIds
  };
}

/**
 * Reads only still-armed, same-turn continuation tickets that can authorize the
 * selected follow-up. The server remains authoritative when the ticket is used;
 * this mirror exists so the player can bind a preview to one exact predecessor.
 */
export function actionPreviewContinuationTickets(
  actorData: unknown,
  actorId: string,
  combat: Combat | Pick<Combat, "id" | "round" | "turnIndex"> | undefined,
  rollId: string,
  targetActorIds: ReadonlyArray<string>
): ActionPreviewContinuationTicket[] {
  if (!combat || !actorId || !rollId) return [];
  const actionEconomy = record(record(actorData).rulesEngine).actionEconomy;
  const ledger = record(record(record(actionEconomy).continuations)[combat.id]);
  if (finiteInteger(ledger.round) !== combat.round || nonEmptyString(ledger.actorId) !== actorId) return [];
  // Initiative can reorder a roster mid-turn. When available, use the current
  // actor as the server does. A real turn start clears that actor's tickets.
  if ("combatants" in combat ? combatTurnCombatant(combat, "current")?.actorId !== actorId
    : finiteInteger(ledger.turnIndex) !== combat.turnIndex) return [];
  const requestedTargets = [...new Set(targetActorIds.filter((targetId) => Boolean(targetId.trim())))];
  if (!Array.isArray(ledger.tickets)) return [];
  return ledger.tickets.flatMap((value): ActionPreviewContinuationTicket[] => {
    const ticket = record(value);
    const continuationId = nonEmptyString(ticket.continuationId);
    const allowances = Array.isArray(ticket.allowances) ? ticket.allowances.map(record) : [];
    const storedTargets = stringList(ticket.targetActorIds);
    const targetMatches = storedTargets.length === 0
      ? requestedTargets.length === 0
      : requestedTargets.length > 0 && requestedTargets.every((targetId) => storedTargets.includes(targetId));
    const allowance = allowances.find((entry) => nonEmptyString(entry.rollId) === rollId);
    if (!continuationId || !targetMatches || !allowance) return [];
    if (allowance.singleTargetIds !== undefined &&
        (requestedTargets.length !== 1 || !stringList(allowance.singleTargetIds).includes(requestedTargets[0]!))) return [];
    const level = finiteInteger(allowance.spellSlotLevel);
    const metadata = actionPreviewContinuationMetadata({ action: { metadata: ticket } });
    const requestedTargetSet = new Set(requestedTargets);
    return [{
      continuationId,
      ...(level !== undefined && level >= 1 && level <= 9 ? { spellSlotLevel: level } : {}),
      ...(nonEmptyString(ticket.sourceRollId) ? { sourceRollId: nonEmptyString(ticket.sourceRollId) } : {}),
      targetActorIds: storedTargets,
      ...(nonEmptyString(ticket.armedAt) ? { armedAt: nonEmptyString(ticket.armedAt) } : {}),
      criticalOutcomes: metadata.criticalOutcomes.filter((outcome) => requestedTargetSet.size === 0 || requestedTargetSet.has(outcome.targetActorId)),
      criticalHitTargetActorIds: metadata.criticalHitTargetActorIds.filter((targetId) => requestedTargetSet.size === 0 || requestedTargetSet.has(targetId))
    }];
  });
}

export function actionPreviewContinuationSelection(
  tickets: ReadonlyArray<ActionPreviewContinuationTicket>,
  preferredContinuationId: string | undefined
): ActionPreviewContinuationTicket | undefined {
  return tickets.find((ticket) => ticket.continuationId === preferredContinuationId)
    ?? (tickets.length === 1 ? tickets[0] : undefined);
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, stableValue(entry)])
  );
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function finiteInteger(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value) ? value : undefined;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((entry): entry is string => typeof entry === "string" && Boolean(entry.trim())))] : [];
}
