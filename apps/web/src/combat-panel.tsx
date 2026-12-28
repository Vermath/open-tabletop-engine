import type { MonsterPilotStyle } from "@open-tabletop/api-contracts";
import "./combat-panel.css";
import { MonsterPilotChoice } from "./monster-pilot-choice.js";
import { usePaletteTarget } from "./palette-launch.js";
import { pendingActionReceipt } from "./action-receipt.js";
import { StrikeDefenseCard } from "./strike-defense.js";
import { defenseForSeat } from "./strike-defense-access.js";
import type { StrikeDefenseInput } from "@open-tabletop/api-contracts";
import { nextCombatTurnPosition, combatTurnCombatant } from "./combat-order.js";
import { hasCurrentCombatReview } from "./combat-conflict.js";
import { MonsterRecharge } from "./monster-recharge.js";
import type { Actor, AuditLog, Combat, CombatAction, CombatLegendaryActionPrompt, Dnd5eSrdCombatVitalsKind, DndRulesMutationUndoDescriptor, MapAsset, Token } from "@open-tabletop/core";
import { actorPortraitImage, Portrait } from "./actor-identity.js";
import { EncounterRewards, type RewardControls } from "./encounter-rewards.js";
import { actorHealth } from "./actor-rails.js";
import { Check, ChevronDown, ChevronLeft, ChevronRight, HeartPulse, Plus, ScrollText, ShieldPlus, Swords, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Dnd5eSrdLegendaryActionUse } from "@open-tabletop/core";
import type { LegendaryChoices, SpendLegendary } from "./legendary-action-client.js";
import { LegendaryChoicesEditor, LegendaryStrikeReview, legendaryAuditLabel, legendaryTargets } from "./legendary-action-review.js";
import { EnvironmentReminder } from "./combat-environment.js";
import { AdvancedCombatMechanics } from "./advanced-combat-mechanics.js";
import { errorMessage, formatDateTime, formatNumber, titleCaseLabel } from "./sheet-format.js";
import { RetryableActionNotice, useRetryableAction } from "./retryable-action.js";
import { TypedDamageCard, type TypedDamageApplyResult } from "./typed-damage-card.js";
import type { EndConcentration } from "./concentration-review.js";
import { t } from "./i18n.js";


export function CombatPanel(props: RewardControls & { campaignId: string; currentUserId: string; sceneId?: string; combat?: Combat; recentCombats: Combat[]; auditLogs: AuditLog[]; actors: Actor[]; tokens: Token[]; portraits: ReadonlyMap<string, MapAsset>; onFocusCombatant(combatant: Combat["combatants"][number]): void; onStart(): Promise<void>; onPlanEncounter(): void; onNext(combat: Combat): Promise<void>; onPrevious(combat: Combat): Promise<void>; onEnd(combat: Combat): Promise<void>; onAwardPartyXp(total: number): Promise<void>; onAwardPartyGold(totalGp: number): Promise<void>; onRecordLoot(loot: string, note?: string): Promise<void>; canAwardRewards: boolean; onUpdateCombatant(combat: Combat, combatantId: string, patch: Partial<Combat["combatants"][number]>): Promise<void>; onConfirmAction(combat: Combat, action: CombatAction): Promise<void>; onRejectAction(combat: Combat, action: CombatAction): Promise<void>; onDefendAction(combat: Combat, action: CombatAction, input: StrikeDefenseInput): Promise<void>; onCombatUpdated(combat: Combat): void; onRefresh(): Promise<void>; onStatus(message: string): void; onRulesMutationApplied?(undo: DndRulesMutationUndoDescriptor): void; onTypedDamageApplied(result: TypedDamageApplyResult): void; onEndConcentration?: EndConcentration; onAdjustVitals(actor: Actor, kind: Dnd5eSrdCombatVitalsKind, amount: number, combat: Combat): Promise<void>; onPilot?(combat: Combat, enabled: boolean, style?: MonsterPilotStyle): Promise<void>; onAddCombatant(combat: Combat, token: Token, initiative: number): Promise<void>; onRemoveCombatant(combat: Combat, combatantId: string): Promise<void>; onSpendLegendaryAction: SpendLegendary; canManage: boolean; canManageEffects: boolean; canPreviewEffects: boolean; canAdjustVitals: boolean; vitalsDisabledReason: string; canManageRoster: boolean; rosterDisabledReason: string; canManageLegendaryActions: boolean; legendaryActionsDisabledReason: string }) {
  const [expandedCombatantId, setExpandedCombatantId] = useState("");
  const [endConfirmationId, setEndConfirmationId] = useState("");
  const [pendingControls, setPendingControls] = useState<Set<string>>(() => new Set());
  const pendingControlsRef = useRef<Set<string>>(new Set());
  const action = useRetryableAction(JSON.stringify([props.campaignId, props.combat?.id, props.currentUserId, props.dndSeat?.id, props.dndSeat?.updatedAt]));
  const combatants = props.combat?.combatants ?? [];
  const activeCombatant = combatTurnCombatant(props.combat, "current");
  const readyCount = combatants.filter((combatant) => combatant.readiness === "ready").length;
  const defeatedCount = combatants.filter((combatant) => combatant.defeated).length;
  const pendingActions = props.combat?.actions?.filter((action) => action.status === "pending_gm" &&
    action.combatId === props.combat?.id && action.campaignId === props.campaignId && props.combat.campaignId === props.campaignId).reverse() ?? [];
  const reviewPanel = useRef<HTMLElement>(null);
  usePaletteTarget("combat-review", pendingActions.length > 0, () => {
    reviewPanel.current?.focus({ preventScroll: true });
    reviewPanel.current?.scrollIntoView({ block: "start" });
  });
  const turnPending = props.combat ? pendingControls.has(`turn:${props.combat.id}`) : false;
  const previousTurn = props.combat ? nextCombatTurnPosition(props.combat, -1) : undefined;
  const canGoPrevious = Boolean(props.combat && previousTurn && (previousTurn.round !== props.combat.round || previousTurn.turnIndex !== props.combat.turnIndex));
  const startPending = pendingControls.has("combat:start");
  const actorById = new Map(props.actors.map((actor) => [actor.id, actor]));
  const tokenById = new Map(props.tokens.map((token) => [token.id, token]));
  const combatantTokenIds = new Set(combatants.map((combatant) => combatant.tokenId));
  const rosterCandidates = props.tokens.filter((token) => token.layer !== "map" && !combatantTokenIds.has(token.id));
  const combatantActor = (combatant: Combat["combatants"][number]): Actor | undefined => {
    if (combatant.actorId) return actorById.get(combatant.actorId);
    const linkedActorId = combatant.tokenId ? tokenById.get(combatant.tokenId)?.actorId : undefined;
    return linkedActorId ? actorById.get(linkedActorId) : undefined;
  };

  function runPendingControl(key: string, label: string, taskAction: () => void | Promise<void>) {
    if (pendingControlsRef.current.has(key)) return;
    pendingControlsRef.current.add(key);
    setPendingControls((current) => new Set(current).add(key));
    void action.runAction(label, async () => {
      await taskAction();
    })
      .finally(() => {
        pendingControlsRef.current.delete(key);
        setPendingControls((current) => {
          if (!current.has(key)) return current;
          const next = new Set(current);
          next.delete(key);
          return next;
        });
      });
  }

  useEffect(() => {
    setEndConfirmationId("");
  }, [props.combat?.id, props.combat?.round, props.combat?.turnIndex]);

  function requestCombatEnd(combat: Combat) {
    if (endConfirmationId !== combat.id) {
      setEndConfirmationId(combat.id);
      return;
    }
    setEndConfirmationId("");
    runPendingControl(`turn:${combat.id}`, "End combat", () => props.onEnd(combat));
  }

  return (
    <div className="panel-stack combat-panel">
      <header className="panel-hero combat-hero">
        <Swords size={18} aria-hidden="true" />
        <h2>{props.combat ? t("Round {0}", formatNumber(props.combat.round)) : t("No Active Combat")}</h2>
        {activeCombatant && <p className="panel-subtitle">{t("{0} is up", activeCombatant.name)}</p>}
      </header>
      <RetryableActionNotice operation={action.operation} onRetry={action.retryAction ? () => void action.retryAction?.() : undefined} onDismiss={action.clearAction} />
      {props.combat ? (
        <>
          <p className="panel-status-line" aria-label={t("Combat summary")}>
            <span>{t(combatants.length === 1 ? "{0} combatant" : "{0} combatants", formatNumber(combatants.length))}</span>
            <span>{t("{0} defeated", formatNumber(defeatedCount))}</span>
            {readyCount > 0 && <span>{t("{0} ready", formatNumber(readyCount))}</span>}
          </p>
          {props.canManage && activeCombatant && <MonsterRecharge combat={props.combat} actor={combatantActor(activeCombatant)} />}
          {pendingActions.length > 0 && (
            <section ref={reviewPanel} tabIndex={-1} className="admin-list" aria-label={t("Pending combat actions")}>
              <div className="section-title">{t("Pending GM Confirmation")}</div>
              {props.canManage && hasCurrentCombatReview(props.combat) && (
                <p>Changing the turn{pendingActions.length > 1 ? t(" or rejecting an older review") : ""} expires the current review.</p>
              )}
              {pendingActions.map((action) => {
                const actionPending = pendingControls.has(`action:${action.id}`);
                const defense = defenseForSeat(action, props.actors, props.currentUserId, props.canManage);
                const waitingForDefense = Boolean(defense && !defense.choice);
                const staleAction = action.expectedCombatUpdatedAt !== props.combat?.updatedAt;
                const receipt = props.canManage && !staleAction ? pendingActionReceipt(action) : undefined;
                const { strike, savage, split } = receipt ?? {};
                const decideForPlayer = Boolean(defense && props.canManage &&
                  actorById.get(defense.actorId)?.ownerUserId !== props.currentUserId);
                return (
                  <article className="operator-item admin-item" key={action.id}>
                    <div className="combatant-header">
                      <div>
                        <span>{action.actorName}</span>
                        <strong>{action.actionLabel}</strong>
                      </div>
                      <span className="status-pill">{staleAction ? t("Combat changed") : waitingForDefense ? t("Defense needed") : t("pending")}</span>
                    </div>
                    {strike ? <>
                      <p>{[strike.target, strike.outcome, strike.amount, strike.hp].filter(Boolean).join(" · ")}</p>
                      {strike.concentration && <p>{strike.concentration}</p>}
                    </> : receipt?.health.length ? receipt.health.map((line, index) => <p key={index}>{line}</p>)
                      : (action.resultSummary || !defense?.summary) && <p>{action.resultSummary ?? combatActionRollSummary(action)}</p>}
                    {(strike || !!receipt?.health.length) && action.rolls.map((roll, index) =>
                      <small key={index}>{roll.label} · {roll.formula} = {roll.total}</small>)}
                    {receipt?.costs.map((cost, index) => <small key={index}>{cost}</small>)}
                    {split && <small>{split}</small>}
                    {savage && <small>{t("Savage Attacker · {0} · Adjusted damage before defenses", savage)}</small>}
                    {staleAction && !defense && <p role="status">This review has expired. {props.canManage ? t("Reject it and request a new action if needed.") : t("Ask the GM to reject it before trying again.")}</p>}
                    {defense && props.combat && <StrikeDefenseCard
                      key={JSON.stringify([props.currentUserId, props.combat.updatedAt, action.id, decideForPlayer])}
                      defense={defense} decideForPlayer={decideForPlayer} busy={actionPending} stale={staleAction}
                      reply={answer => runPendingControl(`action:${action.id}`, "Send defense", () =>
                        props.onDefendAction(props.combat!, action, {
                          ...answer, expectedUpdatedAt: props.combat!.updatedAt, expectedUserId: props.currentUserId,
                        }))} />}
                    {(!defense || props.canManage) && <>
                      <div className="admin-meta">
                        <span>{action.targetActorIds.length} target{action.targetActorIds.length === 1 ? "" : "s"}</span>
                        {action.consumeResources && !receipt?.costs.length && !defense && <span>{t("resource use requested")}</span>}
                        <span>{action.applyEffect ? t("effect previewed") : t("roll only")}</span>
                      </div>
                      <div className="admin-actions">
                        <button className="ghost-button" onClick={() => runPendingControl(`action:${action.id}`, `Reject ${action.actionLabel}`, () => props.onRejectAction(props.combat!, action))} disabled={!props.canManage || actionPending}>
                          <X size={14} /> {t("Reject")}
                        </button>
                        <button className="primary-button" onClick={() => runPendingControl(`action:${action.id}`, `Confirm ${action.actionLabel}`, () => props.onConfirmAction(props.combat!, action))} disabled={!props.canManage || actionPending || waitingForDefense || staleAction}>
                          <Check size={14} /> {t("Confirm")}
                        </button>
                      </div>
                    </>}
                  </article>
                );
              })}
            </section>
          )}
          {props.canManage && <EnvironmentReminder combat={props.combat} />}
          <LegendaryTracker panel={props} combat={props.combat}
            key={JSON.stringify([props.campaignId, props.currentUserId, props.combat.id, props.combat.round, activeCombatant?.id])} />
          <div className="combatant-list" role="list" aria-label={t("Initiative order")}>
            {combatants.map((combatant, index) => {
              const isTurn = combatant.id === activeCombatant?.id;
              const expanded = expandedCombatantId === combatant.id;
              const actor = combatantActor(combatant);
              const token = tokenById.get(combatant.tokenId);
              const portrait = actorPortraitImage(actor, token, props.portraits);
              const hp = actorHealth(actor);
              const hpRatio = hp?.ratio;
              const hpTone = hpRatio === undefined ? "" : hpRatio <= 0.25 ? "danger" : hpRatio <= 0.5 ? "warning" : "healthy";
              const stateLabel = combatant.defeated ? t("Defeated") : combatant.surprised ? (isTurn ? t("Surprised turn") : t("Surprised"))
                : isTurn ? t("Taking turn") : combatant.readiness === "ready" ? t("Ready action") : combatant.readiness === "delayed" ? t("Delayed")
                : hp ? t("{0}/{1} HP", formatNumber(hp.current), formatNumber(hp.max)) : t("Waiting");
              const readinessPending = pendingControls.has(`combatant:${combatant.id}:readiness`);
              const defeatedPending = pendingControls.has(`combatant:${combatant.id}:defeated`);
              const resourcePending = pendingControls.has(`combatant:${combatant.id}:resource`);
              return (
                <div className={`combatant-row ${isTurn ? "current" : ""} ${combatant.defeated ? "defeated" : ""}`} role="listitem" aria-current={isTurn ? "step" : undefined} key={combatant.id}>
                  <div className="combatant-row-main">
                    <span className="combatant-order" aria-hidden="true">{isTurn ? <ChevronRight size={14} /> : formatNumber(index + 1)}</span>
                    <button className="combatant-focus" type="button" title={t("Select this token on the board")} onClick={() => props.onFocusCombatant(combatant)}>
                      <Portrait compact name={combatant.name} src={portrait?.src} adversary={token?.disposition === "hostile"} />
                      <span className="combatant-name">
                        <strong>{combatant.name}</strong>
                        <small>
                          {stateLabel}
                          {combatant.conditions?.length ? ` - ${combatant.conditions.join(", ")}` : ""}
                        </small>
                        {hpRatio !== undefined && (
                          <span className={`combatant-hp ${hpTone}`} aria-hidden="true">
                            <span style={{ width: `${Math.round(hpRatio * 100)}%` }} />
                          </span>
                        )}
                      </span>
                    </button>
                    {props.canManage ? (
                      <CombatantDraftInput
                        ariaLabel={`${combatant.name} initiative`}
                        className="combatant-initiative"
                        title={t("Initiative")}
                        type="number"
                        value={String(combatant.initiative)}
                        disabled={!props.canManage}
                        onCommit={(value) => props.onUpdateCombatant(props.combat!, combatant.id, { initiative: Number(value) })}
                        onError={props.onStatus}
                      />
                    ) : (
                      <span className="combatant-initiative combatant-initiative-static" title={t("Initiative")}>{formatNumber(combatant.initiative)}</span>
                    )}
                    <button className="icon-button combatant-expand" type="button" aria-expanded={expanded} aria-label={t("{0} details", combatant.name)} onClick={() => setExpandedCombatantId(expanded ? "" : combatant.id)}>
                      <ChevronDown className={expanded ? "open" : ""} size={14} />
                    </button>
                  </div>
                  {expanded && (
                    <div className="combatant-detail">
                      <div className="combatant-controls">
                        <label>
                          <span>{t("Readiness")}</span>
                          <select aria-label={t("{0} readiness", combatant.name)} value={combatant.readiness ?? "normal"} disabled={!props.canManage || readinessPending} onChange={(event) => runPendingControl(`combatant:${combatant.id}:readiness`, `Update ${combatant.name} readiness`, () => props.onUpdateCombatant(props.combat!, combatant.id, { readiness: event.target.value as NonNullable<typeof combatant.readiness> }))}>
                            <option value="normal">{t("Normal turn")}</option>
                            <option value="ready">{t("Ready action")}</option>
                            <option value="delayed">{t("Delayed turn")}</option>
                          </select>
                        </label>
                        <label>
                          <span>{t("Conditions")}</span>
                          <CombatantDraftInput ariaLabel={`${combatant.name} combat conditions`} placeholder={t("prone, stunned")} value={formatCombatantConditions(combatant)} disabled={!props.canManage} onCommit={(value) => props.onUpdateCombatant(props.combat!, combatant.id, { conditions: parseCombatantConditions(value) })} onError={props.onStatus} />
                        </label>
                        <label>
                          <span>{t("Successes")}</span>
                          <CombatantDraftInput ariaLabel={`${combatant.name} death save successes`} type="number" min={0} max={3} value={String(combatant.deathSaveSuccesses ?? 0)} disabled={!props.canManage} onCommit={(value) => props.onUpdateCombatant(props.combat!, combatant.id, { deathSaveSuccesses: boundedCombatCounter(value) })} onError={props.onStatus} />
                        </label>
                        <label>
                          <span>{t("Failures")}</span>
                          <CombatantDraftInput ariaLabel={`${combatant.name} death save failures`} type="number" min={0} max={3} value={String(combatant.deathSaveFailures ?? 0)} disabled={!props.canManage} onCommit={(value) => props.onUpdateCombatant(props.combat!, combatant.id, { deathSaveFailures: boundedCombatCounter(value) })} onError={props.onStatus} />
                        </label>
                      </div>
                      <div className="combatant-flags">
                        <label className="inline-check">
                          <input type="checkbox" checked={combatant.defeated} disabled={!props.canManage || defeatedPending} onChange={(event) => runPendingControl(`combatant:${combatant.id}:defeated`, `Update ${combatant.name} defeated state`, () => props.onUpdateCombatant(props.combat!, combatant.id, { defeated: event.target.checked }))} />
                          <span>{t("Defeated")}</span>
                        </label>
                        <label className="inline-check">
                          <input type="checkbox" checked={combatant.resourceUsed ?? false} disabled={!props.canManage || resourcePending} onChange={(event) => runPendingControl(`combatant:${combatant.id}:resource`, `Update ${combatant.name} resource use`, () => props.onUpdateCombatant(props.combat!, combatant.id, { resourceUsed: event.target.checked }))} />
                          <span>{combatant.resourceLabel ? t("{0} used", combatant.resourceLabel) : t("Resource used")}</span>
                        </label>
                      </div>
                      <p className="panel-status-line" aria-label={t("{0} combat state", combatant.name)}>
                        {combatant.surprised && <span>{t("Surprised at combat start")}</span>}
                        <span>{t("Death saves {0}/3 - {1}/3", combatant.deathSaveSuccesses ?? 0, combatant.deathSaveFailures ?? 0)}</span>
                        {combatant.deathSaveOutcome && <span>{titleCaseLabel(combatant.deathSaveOutcome)}</span>}
                        {combatant.resourceSpent && <span>{combatant.resourceLabel ?? t("Resource")} depleted</span>}
                        {combatantConditionTimingLabels(combatant).map((label) => (
                          <span key={`${combatant.id}-${label}`}>{label}</span>
                        ))}
                      </p>
                      {actor?.systemId === "dnd-5e-srd" && (
                        <section className="combatant-vitals-tools" aria-label={t("{0} hit point tools", combatant.name)}>
                          <CombatVitalsControls
                            actor={actor}
                            combat={props.combat!}
                            canAdjust={props.canAdjustVitals}
                            disabledReason={props.vitalsDisabledReason}
                            onAdjust={props.onAdjustVitals}
                          />
                          <div title={props.canAdjustVitals ? undefined : props.vitalsDisabledReason}>
                            <TypedDamageCard campaignId={props.campaignId} actor={actor} actors={props.actors}
                              scope={{ viewerId: props.currentUserId, sceneId: props.sceneId, tokens: props.tokens, manageAll: props.canAdjustVitals }}
                              canApply={props.canAdjustVitals} onApplied={props.onTypedDamageApplied} onEndConcentration={props.onEndConcentration} />
                          </div>
                        </section>
                      )}
                      <button
                        className="ghost-button small combatant-remove"
                        type="button"
                        disabled={!props.canManageRoster || pendingControls.has(`combatant:${combatant.id}:remove`)}
                        title={props.canManageRoster ? t("Remove {0} from combat", combatant.name) : props.rosterDisabledReason}
                        onClick={() => runPendingControl(`combatant:${combatant.id}:remove`, `Remove ${combatant.name} from combat`, () => props.onRemoveCombatant(props.combat!, combatant.id))}
                      >
                        <Trash2 size={14} /> {t("Remove from combat")}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {props.canManage && (
            <div className="combat-turn-controls" role="group" aria-label={t("Turn controls")}>
              <button className="ghost-button" type="button" onClick={() => runPendingControl(`turn:${props.combat!.id}`, "Move to the previous turn", () => props.onPrevious(props.combat!))} disabled={!canGoPrevious || turnPending}>
                <ChevronLeft size={14} /> {t("Prev")}
              </button>
              <button className="primary-button combat-next-turn" type="button" onClick={() => runPendingControl(`turn:${props.combat!.id}`, "Move to the next turn", () => props.onNext(props.combat!))} disabled={combatants.length === 0 || turnPending}>
                {t("Next turn")} <ChevronRight size={14} />
              </button>
              <button
                className={endConfirmationId === props.combat.id ? "danger-button" : "ghost-button"}
                type="button"
                aria-label={endConfirmationId === props.combat.id ? t("Confirm end combat") : t("End combat")}
                onClick={() => requestCombatEnd(props.combat!)}
                disabled={turnPending}
              >
                <X size={14} /> {endConfirmationId === props.combat.id ? t("Confirm end") : t("End")}
              </button>
            </div>
          )}
          <CombatRosterControls
            combat={props.combat}
            tokens={rosterCandidates}
            canManage={props.canManageRoster}
            disabledReason={props.rosterDisabledReason}
            onAdd={props.onAddCombatant}
          />
          {props.onPilot && props.canManageEffects && props.dndSeat && <MonsterPilotChoice value={props.combat.monsterPilot?.style} disabled={pendingControls.has("pilot")}
            onChange={(style) => runPendingControl("pilot", "Change who plays the monsters", () => props.onPilot!(props.combat!, Boolean(style), style))} />}
          {props.canAwardRewards && (
            <div className="combat-reward-controls" aria-label={t("Combat rewards")}>
              <EncounterRewards key={props.combat.id} combat={props.combat} controls={props} />
              <form className="xp-award" onSubmit={(event) => { event.preventDefault(); const input = event.currentTarget.elements.namedItem("party-xp-award") as HTMLInputElement; const amount = Number(input.value); if (Number.isFinite(amount) && amount > 0) runPendingControl("reward:xp", "Award party XP", async () => { await props.onAwardPartyXp(amount); input.value = ""; }); }}>
                <input name="party-xp-award" aria-label={t("Party XP award")} type="number" placeholder={t("XP")} />
                <button className="ghost-button small" type="submit" disabled={pendingControls.has("reward:xp")}>{t("Split XP")}</button>
              </form>
              <form className="xp-award" aria-label={t("Party gold award")} onSubmit={(event) => { event.preventDefault(); const input = event.currentTarget.elements.namedItem("party-gp-award") as HTMLInputElement; const amount = Number(input.value); if (Number.isFinite(amount) && amount > 0) runPendingControl("reward:gp", "Award party gold", async () => { await props.onAwardPartyGold(amount); input.value = ""; }); }}>
                <input name="party-gp-award" aria-label={t("Party gold award")} type="number" placeholder={t("GP")} />
                <button className="ghost-button small" type="submit" disabled={pendingControls.has("reward:gp")}>{t("Split GP")}</button>
              </form>
              <form className="xp-award combat-loot-award" aria-label={t("Combat loot award")} onSubmit={(event) => { event.preventDefault(); const lootInput = event.currentTarget.elements.namedItem("combat-loot-award") as HTMLInputElement; const noteInput = event.currentTarget.elements.namedItem("combat-loot-note") as HTMLInputElement; if (lootInput.value.trim()) runPendingControl("reward:loot", "Record combat loot", async () => { await props.onRecordLoot(lootInput.value, noteInput.value); lootInput.value = ""; noteInput.value = ""; }); }}>
                <input name="combat-loot-award" aria-label={t("Combat loot items")} type="text" placeholder={t("Loot (comma separated)")} />
                <input name="combat-loot-note" aria-label={t("Combat loot note")} type="text" placeholder={t("Source or note")} />
                <button className="ghost-button small" type="submit" disabled={pendingControls.has("reward:loot")}>{t("Record loot")}</button>
              </form>
            </div>
          )}
          {(props.combat.rewards?.length ?? 0) > 0 && (
            <section className="admin-list combat-reward-history" aria-label={t("Combat reward history")}>
              <div className="section-title">{t("Rewards & loot history")}</div>
              {[...(props.combat.rewards ?? [])].reverse().map((reward) => (
                <article className="operator-item admin-item" key={reward.id}>
                  <div className="combatant-header">
                    <strong>{combatRewardSummary(reward)}</strong>
                    <span className="status-pill">{t("recorded")}</span>
                  </div>
                  {reward.loot.length > 0 && <p>{reward.loot.join(", ")}</p>}
                  {reward.note && <p>{reward.note}</p>}
                  <div className="admin-meta">
                    <span>{t(reward.recipientActorIds.length === 1 ? "{0} recipient" : "{0} recipients", formatNumber(reward.recipientActorIds.length))}</span>
                    <span>{formatDateTime(reward.createdAt)}</span>
                    {(reward.unallocatedXp > 0 || reward.unallocatedGp > 0) && <span>{combatRewardRemainderLabel(reward)}</span>}
                  </div>
                </article>
              ))}
            </section>
          )}
          <AdvancedCombatMechanics
            key={JSON.stringify([props.combat.id, props.currentUserId, props.dndSeat?.id, props.dndSeat?.updatedAt, props.canManage])}
            dndSeat={props.dndSeat}
            environmentDamage={props.canManage && props.canAdjustVitals && props.dndSeat ? {
              scope: { viewerId: props.currentUserId, sceneId: props.sceneId, tokens: props.tokens, manageAll: true },
              onApplied: props.onTypedDamageApplied, onEndConcentration: props.onEndConcentration,
            } : undefined}
            campaignId={props.campaignId}
            combat={props.combat}
            actors={props.actors}
            canManage={props.canManage}
            canManageEffects={props.canManageEffects}
            canPreviewEffects={props.canPreviewEffects}
            onCombatUpdated={props.onCombatUpdated}
            onRefresh={props.onRefresh}
            onStatus={props.onStatus}
            onRulesMutationApplied={props.onRulesMutationApplied}
          />
          <details className="create-drawer diagnostics-drawer" aria-label={t("Combat audit")}>
            <summary><ScrollText size={15} /> {t("Combat audit")} <strong>{formatNumber(props.auditLogs.length)}</strong></summary>
            {props.auditLogs.length === 0 ? (
              <div className="empty-state compact">{t("No combat audit entries loaded.")}</div>
            ) : (
              props.auditLogs.slice(0, 5).map((entry) => (
                <article className="operator-item admin-item" key={entry.id}>
                  <strong>{entry.action}</strong>
                  <span>{formatDateTime(entry.createdAt)}</span>
                  <p>{combatAuditLabel(entry, props.actors)}</p>
                </article>
              ))
            )}
          </details>
        </>
      ) : (
        <>
          <section className="combat-empty-state" aria-label={t("Review scene combatants")}>
            <div>
              <Swords size={18} />
              <div>
                <strong>{t("Review combatants first")}</strong>
                <p>{t("Confirm participants and initiative before round 1.")}</p>
              </div>
            </div>
            {props.canManage && (
              <div className="button-row">
                <button className="primary-button" onClick={() => runPendingControl("combat:start", "Start combat", props.onStart)} disabled={startPending}>
                  <Swords size={15} /> {startPending ? t("Opening...") : t("Review combatants")}
                </button>
                <button className="ghost-button" type="button" onClick={props.onPlanEncounter}>
                  <Swords size={15} /> {t("Plan encounter")}
                </button>
              </div>
            )}
          </section>
          {props.recentCombats.length > 0 && (
            <details className="create-drawer diagnostics-drawer" aria-label={t("Ended combat recap")}>
              <summary><ScrollText size={15} /> {t("Recent combats")} <strong>{formatNumber(props.recentCombats.length)}</strong></summary>
              {props.recentCombats.map((combat) => (
                <article className="operator-item admin-item" key={combat.id}>
                  <strong>{t("Round {0}", combat.round)}</strong>
                  <span>{formatDateTime(combat.updatedAt)}</span>
                  <p>{combat.combatants.length} combatants, {combat.combatants.filter((combatant) => combatant.defeated).length} defeated, {(combat.olderConfirmedActions ?? 0) + (combat.actions?.filter((action) => action.status === "confirmed").length ?? 0)} confirmed actions, {combat.rewards?.length ?? 0} reward records</p>
                  {props.canAwardRewards && <EncounterRewards combat={combat} controls={props} />}
                  {(combat.rewards?.length ?? 0) > 0 && <p>{combat.rewards!.map(combatRewardSummary).join("; ")}</p>}
                </article>
              ))}
            </details>
          )}
        </>
      )}
    </div>
  );
}

function LegendaryTracker({ panel, combat }: { panel: Parameters<typeof CombatPanel>[0]; combat: Combat }) {
  const [receipts, setReceipts] = useState<Dnd5eSrdLegendaryActionUse[]>([]);
  const prompts = combat.legendaryActionPrompts ?? [];
  const closing = combat.turnPresentation?.legendaryAction;
  if (!prompts.length && !closing && !receipts.length) return null;
  const card = (prompt: CombatLegendaryActionPrompt) => <LegendaryActionPromptCard
    key={JSON.stringify([prompt.id, prompt.maximumUses, prompt.inLairUses, prompt.options, prompt.strikes])}
    combat={combat} prompt={prompt} actors={panel.actors}
    canSpend={panel.canManageLegendaryActions} disabledReason={panel.legendaryActionsDisabledReason}
    onSpend={panel.onSpendLegendaryAction}
    onStrike={(use) => setReceipts((current) => [...current.filter((row) => row.id !== use.id), use])}
  />;
  return <section className="admin-list legendary-action-prompts" aria-label={t("Legendary action opportunities")}>
    <div className="section-title">{t("Between-turn legendary actions")}</div>
    {prompts.map(card)}
    {panel.canManageLegendaryActions && receipts.map((use) => <LegendaryStrikeReview key={use.id} use={use}
      actors={panel.actors} viewerId={panel.currentUserId} sceneId={panel.sceneId} tokens={panel.tokens}
      canApply={panel.canAdjustVitals} onApplied={panel.onTypedDamageApplied} onEndConcentration={panel.onEndConcentration}
      close={() => setReceipts((current) => current.filter((row) => row.id !== use.id))} />)}
    {closing && <details className="create-drawer" key={closing.id}>
      <summary>{t("{0} · Last chance before recharge", closing.actorName)}</summary>
      <p>{t("Use only as {0} finishes. Advancing to {1} refreshes the pool.", combat.combatants[combat.turnIndex]?.name, closing.actorName)}</p>
      {card(closing)}
    </details>}
  </section>;
}

export function LegendaryActionPromptCard(props: {
  combat: Combat;
  prompt: CombatLegendaryActionPrompt;
  canSpend: boolean;
  disabledReason: string;
  onSpend: SpendLegendary;
  actors?: Actor[];
  onStrike?(use: Dnd5eSrdLegendaryActionUse): void;
}) {
  const [optionName, setOptionName] = useState(props.prompt.options[0] ?? "");
  const [choices, setChoices] = useState<LegendaryChoices>({});
  const targets = legendaryTargets(props.combat, props.prompt.actorId, props.actors ?? []);
  const strike = choices.strike;
  const invalidTarget = strike && !targets.some((row) => row.id === strike.targetActorId && row.updatedAt === strike.expectedTargetUpdatedAt);
  const [cost, setCost] = useState("1");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const selectedOption = props.prompt.options.includes(optionName) ? optionName : props.prompt.options[0] ?? "";

  const spend = async () => {
    const parsedCost = strike ? 1 : Number(cost);
    if (!props.canSpend || pending || invalidTarget) return;
    if (!selectedOption) {
      setError("Choose a legendary action option.");
      return;
    }
    if (!Number.isInteger(parsedCost) || parsedCost < 1 || parsedCost > props.prompt.remainingUses) {
      setError(`Cost must be a whole number from 1 to ${formatNumber(props.prompt.remainingUses)}.`);
      return;
    }
    setPending(true);
    setError("");
    try {
      const use = strike || choices.inLair
        ? await props.onSpend(props.combat, props.prompt, selectedOption, parsedCost, choices)
        : await props.onSpend(props.combat, props.prompt, selectedOption, parsedCost);
      if (use?.strike) props.onStrike?.(use);
      setCost("1");
      setChoices({});
    } catch (caught) {
      // Keep the option and cost so the GM can resolve a stale revision and retry.
      setError(errorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  if (props.prompt.spentOption) return <p role="status">
    {t("{0} used {1}. {2} uses left for later turns.", props.prompt.actorName, props.prompt.spentOption, props.prompt.remainingUses)}
  </p>;
  const previous = props.combat.combatants[props.prompt.afterTurnIndex];
  return (
    <article className="operator-item admin-item legendary-action-prompt" aria-label={t("{0} legendary action prompt", props.prompt.actorName)}>
      <div className="combatant-header">
        <strong>{props.prompt.actorName}</strong>
        <span className="status-pill">{t("Legendary action available ({0}/{1})", formatNumber(props.prompt.remainingUses), formatNumber(props.prompt.maximumUses))}</span>
      </div>
      {!props.prompt.atTurnEnd && previous && <small>{t("After {0} · one option for this turn", previous.name)}</small>}
      <form className="rest-choice-grid" onSubmit={(event) => { event.preventDefault(); void spend(); }}>
        <label>
          <span>{t("Reviewed option")}</span>
          <select aria-label={t("{0} legendary action option", props.prompt.actorName)} value={selectedOption} disabled={!props.canSpend || pending || props.prompt.options.length === 0} onChange={(event) => { setOptionName(event.target.value); setChoices({ inLair: choices.inLair }); setError(""); }}>
            {props.prompt.options.length === 0
              ? <option value="">{t("No structured options")}</option>
              : props.prompt.options.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
        <LegendaryChoicesEditor prompt={props.prompt} option={selectedOption} targets={targets} choices={choices}
          disabled={!props.canSpend || pending} change={(next) => { setChoices(next); setError(""); }} />
        <label>
          <span>{t("Uses spent")}</span>
          <input aria-label={t("{0} legendary action cost", props.prompt.actorName)} type="number" inputMode="numeric" min={1} max={props.prompt.remainingUses} step={1} value={strike ? "1" : cost} disabled={!props.canSpend || pending || !!strike} onChange={(event) => { setCost(event.target.value); setError(""); }} />
        </label>
        <button className="ghost-button" type="submit" disabled={!props.canSpend || pending || !selectedOption || !!invalidTarget} title={props.canSpend ? t("Record this reviewed legendary-action use") : props.disabledReason}>
          <Swords size={14} /> {pending ? t("Recording…") : strike ? "Spend 1 and roll " + strike.name : t("Record use")}
        </button>
      </form>
      {!strike && <small>{t("Reviewed/manual: choose targets and resolve the option at the table. Record one use unless the table rules otherwise.")}</small>}
      {!props.canSpend && <p className="account-summary">{props.disabledReason}</p>}
      {error && <p className="creator-error" role="alert">{t("Legendary action failed: {0}", error)}</p>}
    </article>
  );
}

export function CombatVitalsControls(props: {
  actor: Actor;
  combat: Combat;
  canAdjust: boolean;
  disabledReason: string;
  onAdjust(actor: Actor, kind: Dnd5eSrdCombatVitalsKind, amount: number, combat: Combat): Promise<void>;
}) {
  const [healing, setHealing] = useState("1");
  const [temporaryHitPoints, setTemporaryHitPoints] = useState("1");
  const [pending, setPending] = useState<Dnd5eSrdCombatVitalsKind | "">("");
  const [error, setError] = useState("");

  const submit = async (kind: Dnd5eSrdCombatVitalsKind, value: string) => {
    if (!props.canAdjust || pending) return;
    const amount = Number(value);
    if (!Number.isInteger(amount) || amount < 1) {
      setError("Enter a positive whole-number amount.");
      return;
    }
    setPending(kind);
    setError("");
    try {
      await props.onAdjust(props.actor, kind, amount, props.combat);
      if (kind === "healing") setHealing("1");
      else setTemporaryHitPoints("1");
    } catch (caught) {
      // Preserve both drafts so correcting a conflict or retrying never loses input.
      setError(errorMessage(caught));
    } finally {
      setPending("");
    }
  };

  return (
    <div className="combat-vitals-controls" aria-label={t("{0} healing and temporary hit points", props.actor.name)}>
      <form onSubmit={(event) => { event.preventDefault(); void submit("healing", healing); }}>
        <label><span>{t("Healing")}</span><input aria-label={t("{0} healing amount", props.actor.name)} type="number" min={1} step={1} value={healing} disabled={!props.canAdjust || Boolean(pending)} onChange={(event) => setHealing(event.target.value)} /></label>
        <button className="ghost-button small" type="submit" disabled={!props.canAdjust || Boolean(pending)} title={props.canAdjust ? t("Apply server-authoritative healing") : props.disabledReason}><HeartPulse size={14} /> {pending === "healing" ? t("Healing…") : t("Heal")}</button>
      </form>
      <form onSubmit={(event) => { event.preventDefault(); void submit("temporaryHitPoints", temporaryHitPoints); }}>
        <label><span>{t("Temporary HP")}</span><input aria-label={t("{0} temporary hit points", props.actor.name)} type="number" min={1} step={1} value={temporaryHitPoints} disabled={!props.canAdjust || Boolean(pending)} onChange={(event) => setTemporaryHitPoints(event.target.value)} /></label>
        <button className="ghost-button small" type="submit" disabled={!props.canAdjust || Boolean(pending)} title={props.canAdjust ? t("Set temporary HP using the higher-value rule") : props.disabledReason}><ShieldPlus size={14} /> {pending === "temporaryHitPoints" ? t("Applying…") : t("Set temp HP")}</button>
      </form>
      {error && <p className="creator-error" role="alert">{t("Vitals update failed: {0}", error)}</p>}
    </div>
  );
}

export function CombatRosterControls(props: {
  combat: Combat;
  tokens: Token[];
  canManage: boolean;
  disabledReason: string;
  onAdd(combat: Combat, token: Token, initiative: number): Promise<void>;
}) {
  const [selectedTokenId, setSelectedTokenId] = useState("");
  const [initiative, setInitiative] = useState("0");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const selectedToken = props.tokens.find((token) => token.id === selectedTokenId) ?? props.tokens[0];

  const add = async () => {
    const parsedInitiative = Number(initiative);
    if (!props.canManage || !selectedToken || pending) return;
    if (!initiative.trim() || !Number.isFinite(parsedInitiative)) {
      setError("Initiative must be a number.");
      return;
    }
    setPending(true);
    setError("");
    try {
      await props.onAdd(props.combat, selectedToken, parsedInitiative);
      setSelectedTokenId("");
      setInitiative("0");
    } catch (caught) {
      // Keep the selected token and initiative available for explicit retry.
      setError(errorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <details className="create-drawer combat-roster-controls" aria-label={t("Combat roster controls")}>
      <summary><Plus size={14} /> {t("Add combatant")} <strong>{t("{0} available", formatNumber(props.tokens.length))}</strong></summary>
      <form className="rest-choice-grid" onSubmit={(event) => { event.preventDefault(); void add(); }}>
        <label><span>{t("Scene token")}</span><select aria-label={t("Token to add to combat")} value={selectedToken?.id ?? ""} disabled={!props.canManage || pending || props.tokens.length === 0} onChange={(event) => setSelectedTokenId(event.target.value)}>{props.tokens.length === 0 ? <option value="">{t("No eligible scene tokens")}</option> : props.tokens.map((token) => <option key={token.id} value={token.id}>{token.name}</option>)}</select></label>
        <label><span>{t("Initiative")}</span><input aria-label={t("New combatant initiative")} type="number" required value={initiative} disabled={!props.canManage || pending || !selectedToken} onChange={(event) => setInitiative(event.target.value)} /></label>
        <button className="ghost-button" type="submit" disabled={!props.canManage || pending || !selectedToken || !initiative.trim()} title={props.canManage ? t("Add this token without changing the active turn") : props.disabledReason}><Plus size={14} /> {pending ? t("Adding…") : t("Add to combat")}</button>
      </form>
      {!props.canManage && <p className="account-summary">{props.disabledReason}</p>}
      {error && <p className="creator-error" role="alert">{t("Roster update failed: {0}", error)}</p>}
    </details>
  );
}

export { combatRosterPatch, nextCombatTurnPosition, combatTurnCombatant } from "./combat-order.js";

function CombatantDraftInput(props: {
  ariaLabel: string;
  value: string;
  onCommit(value: string): Promise<void>;
  className?: string;
  title?: string;
  type?: "text" | "number";
  min?: number;
  max?: number;
  placeholder?: string;
  disabled?: boolean;
  onError?(message: string): void;
}) {
  const [draft, setDraft] = useState(props.value);
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const skipBlurCommitRef = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (document.activeElement !== inputRef.current) setDraft(props.value);
  }, [props.value]);

  const commit = async () => {
    if (pendingRef.current || draft === props.value) return;
    if (props.type === "number" && (!draft.trim() || !Number.isFinite(Number(draft)))) {
      setDraft(props.value);
      return;
    }
    pendingRef.current = true;
    setPending(true);
    try {
      await props.onCommit(draft);
    } catch (error) {
      setDraft(props.value);
      props.onError?.(`${props.ariaLabel} failed: ${errorMessage(error)}. Edit the field again to retry.`);
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  return (
    <input
      ref={inputRef}
      className={props.className}
      aria-label={props.ariaLabel}
      title={props.title}
      type={props.type}
      min={props.min}
      max={props.max}
      placeholder={props.placeholder}
      value={draft}
      disabled={props.disabled || pending}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (skipBlurCommitRef.current) {
          skipBlurCommitRef.current = false;
          return;
        }
        void commit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          skipBlurCommitRef.current = true;
          setDraft(props.value);
          event.currentTarget.blur();
        }
      }}
    />
  );
}


export function combatActionRollSummary(action: CombatAction): string {
  if (action.rolls.length === 0) return "Roll details unavailable";
  return action.rolls.map((roll) => `${roll.label}: ${roll.total}`).join(", ");
}


export function formatCombatantConditions(combatant: Combat["combatants"][number]): string {
  return combatant.conditions?.join(", ") ?? "";
}


export function parseCombatantConditions(value: string): string[] {
  return value.split(",").map((condition) => condition.trim()).filter(Boolean);
}


export function combatantConditionTimingLabels(combatant: Combat["combatants"][number]): string[] {
  return (combatant.conditions ?? []).flatMap((condition) => {
    const match = condition.match(/^(.+):(\d+)$/);
    if (!match) return [];
    const name = match[1]!.trim();
    const rounds = Number(match[2]);
    if (!name || !Number.isFinite(rounds)) return [];
    return [`${name} expires in ${rounds} ${rounds === 1 ? "round" : "rounds"}`];
  });
}

type CombatRewardRecord = NonNullable<Combat["rewards"]>[number];

export function combatRewardSummary(reward: CombatRewardRecord): string {
  const parts = [
    reward.totalXp > 0 ? `${formatNumber(reward.totalXp)} XP (${formatNumber(reward.xpPerActor)} each)` : "",
    reward.totalGp > 0 ? `${formatNumber(reward.totalGp)} gp (${formatNumber(reward.gpPerActor)} each)` : "",
    reward.loot.length > 0 ? `${formatNumber(reward.loot.length)} loot ${reward.loot.length === 1 ? "item" : "items"}` : ""
  ].filter(Boolean);
  return parts.join(" + ") || "Reward record";
}

export function combatRewardRemainderLabel(reward: CombatRewardRecord): string {
  return [
    reward.unallocatedXp > 0 ? `${formatNumber(reward.unallocatedXp)} XP` : "",
    reward.unallocatedGp > 0 ? `${formatNumber(reward.unallocatedGp)} gp` : ""
  ].filter(Boolean).join(" + ") + " unallocated";
}


export function boundedCombatCounter(value: string): number {
  const parsed = Math.floor(Number(value));
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(3, parsed));
}


export function combatAuditLabel(entry: AuditLog, actors: Actor[] = []): string {
  const after = entry.after && typeof entry.after === "object" ? (entry.after as Record<string, unknown>) : {};
  if (entry.action === "combat.legendaryActionSpent") return legendaryAuditLabel(after, actors);
  const round = typeof after.round === "number" ? after.round : undefined;
  const combatants = typeof after.combatantCount === "number" ? after.combatantCount : undefined;
  const defeated = typeof after.defeatedCount === "number" ? after.defeatedCount : undefined;
  return [`round ${round ?? "?"}`, `${combatants ?? 0} combatants`, `${defeated ?? 0} defeated`].join(" - ");
}
