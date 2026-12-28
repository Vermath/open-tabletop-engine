import { weaponStrikeOption } from "./weapon-strike.js";
import { dnd5eAbilities, type Dnd5eSrdSpellClass } from "@open-tabletop/api-contracts/domain-types";
import { useFocusAfterRender } from "./use-focus-after-render.js";
import { SpellbookLauncher } from "./spellbook/launcher.js";
import { ActionMapTarget, type ActionMapPick } from "./action-map-target.js";
import { browserUuid } from "./browser-uuid.js";
import type { Actor, Combat, DeclarativeActorSheet as DeclarativeSheet, Item, MapAsset, Scene, Token, TokenLayer } from "@open-tabletop/core";
import type { Dnd5eSrdSpellPreparationMutationResult } from "@open-tabletop/core";
import { Boxes, Check, ChevronRight, ChevronUp, Crosshair, Dices, Eraser, Eye, FileText, Grip, Hand, LockKeyhole, MapPin, PencilLine, Pentagon, Shield, Swords, Timer, Upload, Users, WandSparkles, X, Zap } from "lucide-react";
import { useContext, useEffect, useId, useMemo, useReducer, useRef, useState, type ComponentProps } from "react";
import { PaletteLaunch, usePaletteTarget } from "./palette-launch.js";
import { apiGet, apiPost, type Snapshot } from "./api.js";
import { isAdversaryActor } from "./actor-rails.js";
import { ActorPortrait, actorIdentityLabel } from "./actor-identity.js";
import { ActorEditInput } from "./actor-edit-input.js";
import { isVaultDemoActor, vaultDemoChecks } from "./ember-vault-actors.js";
import { WorkspaceLinkButton } from "./workspace-link.js";
import { memoWithEventProps } from "./memo-with-event-props.js";
import { useStructurallyStable } from "./board-render-stability.js";
import { ActorEntry, PrivateSheetNotice, type ActorEntryActions } from "./actor-entry.js";
import { CharacterTools, type CharacterChangeActions } from "./character-tools.js";
import { DetectionTools } from "./detection-tools.js";
import { MonsterDefenseReview } from "./monster-defense-review.js";
import { ActivePotions } from "./active-potions.js";
import { DndHomebrewRules } from "./dnd-homebrew-rules.js";
import { CharacterExportControl } from "./character-export-control.js";
import { OfflineSheetControl } from "./offline-sheet-control.js";
import { HpBar, resolveHitPointEdit } from "./hp-bar.js";
import type { HpReduction } from "./damage-prefill.js";
import { HitDiceRestCard, type ActorRestOptions, type RestPreviewEnvelope } from "./hit-dice-rest-card.js";
import { TypedDamageCard, type TypedDamageApplyResult } from "./typed-damage-card.js";
import type { EndConcentration } from "./concentration-review.js";
import { ActorCompendiumPanel } from "./actor-compendium-panel.js";
import { ActorLoadoutPanel, type ActorAttunementChangeOptions } from "./actor-loadout-panel.js";
import { sheetViews, useActorSheetPreferences } from "./actor-sheet-preferences.js";
import { coverLevelLabel, sceneCoverOverrideBetween } from "./tactical-map-aids.js";
import { CalculationExplanationPanel } from "./calculation-explanation-panel.js";
import { TabButton, tokenLayer, tokenLayerLabel, tokenLayers } from "./scene-canvas.js";
import { actorActionDiceFormula, actorActionOptions, actorArmorClass, actorConcentrationLabel, actorRageStatus, itemDisplayLabel, type ActorActionOption, type ActorSheetQuickRoll, type RulesCompendiumEntry } from "./actor-sheet-data.js";
import { actorActionSupportsEffect, actorCombatStateLabels, actorCoreStatistics, actorResourceControls, actorResourceLabels, actorResourceUpdate, actorSheetItems, isPointInsidePoints, passiveSkillIds, tokenPermissionPresetLabel, tokenPlayerOwnerIds, type ActorCoreStatistics } from "./actor-sheet-model.js";
import { actorConditionLabels, formatActorConditions, parseActorConditions } from "./actor-conditions.js";
import { formatNumber, recordValue, stringValue, titleCaseLabel } from "./sheet-format.js";
import { TokenSightEditor } from "./token-sight-editor.js";
import type { TokenVisionPatch } from "./token-sight.js";
import { RetryableActionNotice, useRetryableAction } from "./retryable-action.js";
import { clampFloatingPanel, useMovablePanel } from "./movable-panel.js";
import { InterfaceSurface } from "./interface-surfaces.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { HeroicInspirationCard } from "./heroic-inspiration-card.js";
import { RulesSupportBoundaryNotice, rulesBoundaryFromAction } from "./rules-support-boundary.js";
import { WeaponMasteryControls, emptyWeaponMasteryDraft, weaponMasterySelectionForAction, weaponMasteryUseForSelection } from "./weapon-mastery-controls.js";
import { ActorTurnActions } from "./actor-turn-actions.js";
import { ActorMultiattack } from "./actor-multiattack.js";
import { actorActionPreviewRequiresInput, additionalActionWarnings, turnAllowance, type ActorActionResolutionPreview } from "./actor-action-review.js";
import { HitFeatures, savageAttackerChoice, useSavageAttacker, weaponFeatureScopes, useSneakAttack, useLightAttack } from "./actor-hit-features.js";
import { useTableRecharge } from "./actor-recharge.js";
import { useWeaponPath } from "./actor-weapon-map.js";
import { actorActionResourcePlan, type ActorResourceDraft } from "./actor-action-resources.js";
import { ActorActionCost } from "./actor-action-cost.js";
import { AreaSpellLauncher, mapSpellRollId } from "./area-spells/launcher.js";
import { actionRollDisplay, ActionRollPreview, StatisticRollButton, StatisticRollReason } from "./actor-roll-mode.js";
import { actionPreviewContinuationMetadata, actionPreviewContinuationSelection, actionPreviewContinuationTickets, actorActionDraftForScope, actorActionDraftScopeKey, actorActionTargets, actorActionPreviewRevisions, actionPreviewForFingerprint, actionPreviewIsReady, actionPreviewStatusMessage, createActionPreviewFingerprint, initialActorActionDraft, initialActionPreviewState, reduceActionPreviewState, scheduleActionPreview, type ActionPreviewContinuationTicket } from "./action-preview-state.js";
import { ActionPreviewCommitButton, ActionPreviewUseButton } from "./action-preview-binding.js";
import { TokenInspectorField, tokenMeasurements, tokenSizePatch } from "./token-inspector-field.js";
import type { UpdateInspector } from "./token-inspector-state.js";
import { TokenNotesEditor, type TokenNoteDrafts } from "./token-notes-editor.js";
import { TokenStatusEditor } from "./token-status-editor.js";
import { lampAccess, type TokenLampProps } from "./token-lamp-access.js";
import { TokenFaces, type TokenFacesProps } from "./token-faces.js";
import { ActorConditionPicker } from "./actor-condition-picker.js";
import { ActorPlacementTray } from "./actor-placement-tray.js";
import { combatTurnCombatant } from "./combat-panel.js";
import { DeclarativeActorSheet } from "./declarative-actor-sheet.js";
import type { ActorActionCommitOptions } from "./workspace-types.js";
import { t } from "./i18n.js";

type ActorSheetResponse = DeclarativeSheet | { kind?: undefined; actorUpdatedAt?: string; quickRolls?: ActorSheetQuickRoll[]; spells?: Item[]; spellClasses?: Dnd5eSrdSpellClass[]; data?: Record<string, unknown> };
const bundledActorSheetSystems = new Set(["dnd-5e-srd", "generic-fantasy", "stellar-frontiers", "mystic-noir"]);

type RulesSaveOutcome = "success" | "failure";

type XpProgressInfo = {
  xp: number;
  level: number;
  levelForXp: number;
  nextLevelXp?: number;
  previousLevelXp: number;
  readyToLevel: boolean;
};

function isUsableImageAsset(asset: MapAsset): boolean {
  return asset.mimeType.startsWith("image/") && asset.lifecycle?.status !== "deleted";
}

function floatingPanelInspectorAllowance(): number {
  return window.innerWidth >= 1180 ? 392 : 0;
}

function initialActorSheetPanelSize() {
  return {
    width: Math.min(620, Math.max(380, window.innerWidth - 48)),
    height: Math.min(660, Math.max(400, window.innerHeight - 96))
  };
}

function initialActorSheetPanelPosition() {
  const { width } = initialActorSheetPanelSize();
  return {
    x: clampFloatingPanel(window.innerWidth - floatingPanelInspectorAllowance() - width - 24, window.innerWidth - 48),
    y: clampFloatingPanel(64, window.innerHeight - 48)
  };
}

function AbilityName({ label, score, pending }: { label: string; score?: number; pending?: boolean }) {
  return (
    <span className="ability-name">
      {(pending || score !== undefined) && <strong className="ability-score">{score !== undefined && formatNumber(score)}</strong>}
      <span>{label}</span>
    </span>
  );
}

/** Keep later controls in place without inventing scores or enabling stale rolls. */
function PendingDndStatistics() {
  return (
    <div className="actor-core-statistics actor-statistics-pending" role="status">
      <div className="actor-sheet-subheading">{t("Loading core statistics...")}</div>
      <div aria-hidden="true">
        <div className="metric-row initiative-row"><span>{t("Initiative")}</span><span className="pending-roll" /></div>
        {dnd5eAbilities.map((name) => (
          <div className="metric-row ability-row" key={name}>
            <AbilityName label={titleCaseLabel(name)} pending />
            <span className="pending-roll" />
          </div>
        ))}
        {passiveSkillIds.map(({ id, label }) => (
          <div className="metric-row passive-row" key={id}><span>{label}</span><span>…</span></div>
        ))}
        <div className="metric-row pending-skills">{t("Skill checks")}</div>
      </div>
    </div>
  );
}

export function CoreStatisticsSection(props: { stats: ActorCoreStatistics; canRoll: boolean; onRoll(rollId: string): void }) {
  const { stats } = props;
  if (stats.abilities.length === 0) return null;
  return (
    <div className="actor-core-statistics" role="group" aria-label={t("Core statistics and rolls")}>
      <div className="actor-sheet-subheading">
        <span>{stats.abilities.some((ability) => ability.save) ? t("Abilities & saves") : t("Checks")}</span>
        {stats.speed !== undefined && <strong title={t("Speed")}>{t("Speed {0} ft", formatNumber(stats.speed))}</strong>}
      </div>
      {stats.deathSave && (
        <div className="metric-row actor-death-save-row">
          <span aria-label={t("Death saves {0} of 3 successes, {1} of 3 failures", stats.deathSave.successes, stats.deathSave.failures)}>
            {t("Death saves {0}/3 - {1}/3", formatNumber(stats.deathSave.successes), formatNumber(stats.deathSave.failures))}
          </span>
          {stats.deathSave.state ? (
            <strong>{stats.deathSave.state === "stable" ? t("Stable") : t("Dead")}</strong>
          ) : (
            <button
              className="ghost-button small"
              type="button"
              title={t("Roll Death Saving Throw: {0}", stats.deathSave.formula)}
              aria-label={t("Roll Death Saving Throw {0}", stats.deathSave.formula)}
              disabled={!props.canRoll}
              onClick={() => props.onRoll(stats.deathSave!.rollId)}
            >
              <Dices size={14} /> {t("Death Saving Throw")}
            </button>
          )}
        </div>
      )}
      {stats.initiative && (
        <div className="metric-row initiative-row">
          <span>{t("Initiative")}</span>
          <StatisticRollButton roll={stats.initiative} label={t("initiative")} canRoll={props.canRoll} onRoll={props.onRoll} />
          <StatisticRollReason rolls={[stats.initiative]} />
        </div>
      )}
      {stats.abilities.map((ability) => (
        <div className="metric-row ability-row" key={`core-ability-${ability.key}`}>
          <AbilityName label={t(ability.label)} score={ability.score} />
          <span className="ability-roll-actions" role="group" aria-label={t("{0} rolls", t(ability.label))}>
            {ability.check && <StatisticRollButton roll={ability.check} short={t("Check")} label={t("{0} check", t(ability.label))}
              canRoll={props.canRoll} onRoll={props.onRoll} />}
            {ability.save && <StatisticRollButton roll={ability.save} short={t("Save##roll")} label={t("{0} saving throw", t(ability.label))}
              canRoll={props.canRoll} onRoll={props.onRoll} />}
          </span>
          <StatisticRollReason rolls={[ability.check, ability.save]} />
        </div>
      ))}
      {stats.passives.map((passive) => (
        <div className="metric-row passive-row" key={`core-${passive.id}`}>
          <span>{t(passive.label)}</span>
          <strong>{formatNumber(passive.value)}</strong>
        </div>
      ))}
      {stats.skills.length > 0 && (
        <details className="actor-rules-trace-disclosure">
          <summary>{t("Skill checks ({0})", formatNumber(stats.skills.length))}</summary>
          {stats.skills.map((skill) => (
            <div className="metric-row" key={`core-${skill.rollId}`}>
              <span>{t(skill.label)}</span>
              <StatisticRollButton roll={skill} label={skill.label + " check"} canRoll={props.canRoll} onRoll={props.onRoll} />
              <StatisticRollReason rolls={[skill]} />
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

export function ActionContinuationTicketPicker(props: {
  tickets: ActionPreviewContinuationTicket[];
  selectedContinuationId?: string;
  disabled: boolean;
  actorName(actorId: string): string;
  onSelect(continuationId: string): void;
}) {
  if (props.tickets.length === 0) return null;
  const ticketLabel = (ticket: ActionPreviewContinuationTicket, index: number): string => {
    const lineage = ticket.criticalOutcomes.map((outcome) => `${props.actorName(outcome.targetActorId)} ${outcome.finalCritical ? "critical hit" : outcome.criticalNegated ? "critical negated" : outcome.outcome} (d20 ${outcome.naturalD20 ?? "?"}, threshold ${outcome.criticalMinimum})`).join(", ");
    const level = ticket.spellSlotLevel ? " · Level " + ticket.spellSlotLevel : "";
    return `Committed attack ${index + 1}${level}${lineage ? ` - ${lineage}` : ticket.sourceRollId ? ` - ${ticket.sourceRollId}` : ""}`;
  };
  return (
    <label className="sheet-row">
      <span>{t("Committed attack")}</span>
      <select aria-label={t("Attack continuation ticket")} value={props.selectedContinuationId ?? ""} disabled={props.disabled} onChange={(event) => props.onSelect(event.target.value)}>
        {!props.selectedContinuationId && <option value="">{t("Choose the exact committed attack")}</option>}
        {props.tickets.map((ticket, index) => (
          <option key={ticket.continuationId} value={ticket.continuationId} title={ticket.continuationId}>
            {ticketLabel(ticket, index)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ActorPanel(inputProps: TokenLampProps & TokenFacesProps & CharacterChangeActions & ActorEntryActions & { sheetAccess: "readable" | "private" | "choose"; setActionPick?(pick?: ActionMapPick): void; tokenNoteDrafts?: TokenNoteDrafts; deviceSeat?: Snapshot["members"][number]; onDemoCheck?(formula: string, label: string): Promise<void>; campaignId: string; actor?: Actor; token?: Token; systemLabel?: string; scene?: Scene; currentUserId: string; actors: Actor[]; tokens: Token[]; combat?: Combat; members: Snapshot["members"]; assets: MapAsset[]; items: Item[]; focusItemId?: string; initialPlacementSearch?: string; compendiumEntries: RulesCompendiumEntry[]; compendiumSearch: string; setCompendiumSearch(value: string): void; compendiumStatus: string; updateActorHp(actor: Actor, current: number): void; adjustActorHp(actor: Actor, delta: number): void; awardActorXp(actor: Actor, amount: number): Promise<void>; xpProgress?: XpProgressInfo; advancementReady: boolean; onLevelUp(intent?: "plan"): void; onPreviewRestActor(restType: "short" | "long", options: ActorRestOptions, idempotencyKey: string): Promise<RestPreviewEnvelope>; onRestActor(restType: "short" | "long", options?: ActorRestOptions): void | Promise<void>; onTypedDamageApplied(result: TypedDamageApplyResult): void; onEndConcentration?: EndConcentration; updateActorData(actor: Actor, patch: Record<string, unknown>): void; onActorUpdated?(actor: Actor): void; onEditArt?(actor: Actor): void; toggleActorCondition(actor: Actor, conditionId: string, options?: { overrideReason?: string }): void; updateItemData(item: Item, patch: Record<string, unknown>): Promise<void>; changeActorAttunement(actor: Actor, item: Item, attuned: boolean, options?: ActorAttunementChangeOptions): Promise<void>; assignItemToActor(item: Item, actor: Actor): Promise<void>; onSpellPreparationApplied(result: Dnd5eSrdSpellPreparationMutationResult): void; updateToken: UpdateInspector; onUploadTokenImage(file: File, input?: HTMLInputElement): Promise<void>; targetToken(tokenId: string, targeted: boolean): void; targetTokens(tokenIds: string[], targeted: boolean): void; deleteToken(): void; deleteActor(actor: Actor): Promise<void>; updateTokenVision(patch: TokenVisionPatch): Promise<boolean>; useActorAction(rollId: string, options?: ActorActionCommitOptions): void; onImportCompendiumEntry(entry: RulesCompendiumEntry): Promise<void>; onPurchaseCompendiumEntry(entry: RulesCompendiumEntry, quantity: number): Promise<void>; onPlaceActor(actor: Actor, placementAttemptId: string): Promise<void>; canCreateToken: boolean; canUpdateActor: boolean; canManageActorRules?: boolean; canAwardActorXp: boolean; canRestActor: boolean; canUpdateToken: boolean; canDeleteToken: boolean; canDeleteActor: boolean; canUseAction: boolean }) {
  const props = inputProps.token && inputProps.token.actorId !== inputProps.actor?.id
    ? { ...inputProps, actor: undefined }
    : inputProps;
  const viewer = props.members.find((member) => member.userId === props.currentUserId);
  const canManageActorRules = props.canManageActorRules ?? Boolean(viewer?.permissions.includes("actor.update"));
  const tokenAction = useRetryableAction(`${props.campaignId}:${props.actor?.id ?? "none"}:${props.token?.id ?? "none"}`);
  const deviceSeat = props.deviceSeat?.userId === props.currentUserId && props.deviceSeat.campaignId === props.campaignId
    ? props.deviceSeat : undefined;
  const readableActor = props.sheetAccess === "readable" ? props.actor : undefined;
  const { sheetView, setSheetView, loadoutFilter, setLoadoutFilter } = useActorSheetPreferences(deviceSeat, readableActor);
  const sheetPanelId = useId();
  const launch = useContext(PaletteLaunch);
  useEffect(() => {
    // Let the export disclosure consume the request after its tab mounts.
    if (launch?.target === "sheet-export") setSheetView("stats");
  }, [launch]);
  usePaletteTarget("sheet-actions", Boolean(props.actor), () => {
    setSheetView("actions");
    document.getElementById(sheetPanelId + "-actions")?.focus();
  });
  const [loadoutSearch, setLoadoutSearch] = useState("");
  const [placementSearch, setPlacementSearch] = useState(props.initialPlacementSearch ?? "");
  const [conditionOverrideReason, setConditionOverrideReason] = useState("");
  const [damageReviewOpen, setDamageReviewOpen] = useState(false);
  const [hpReduction, setHpReduction] = useState<HpReduction>();
  const [damagePending, setDamagePending] = useState(false);
  useEffect(() => { setHpReduction(undefined); }, [props.currentUserId, props.campaignId, props.scene?.id, props.actor?.id]);
  const demoActor = props.onDemoCheck && isVaultDemoActor(readableActor) ? readableActor : undefined;
  const demoChecks = demoActor && vaultDemoChecks(demoActor);
  function rollStatistic(rollId: string) {
    if (!demoActor) return props.useActorAction(rollId, { consumeResources: false });
    const check = demoChecks?.find((item) => item.id === rollId);
    if (check) void tokenAction.runAction(check.label, () => props.onDemoCheck!(check.formula, demoActor.name + " · " + check.label));
  }
  const [coreStatisticsLoading, setCoreStatisticsLoading] = useState(false);
  const [runtimeSheet, setRuntimeSheet] = useState<{
    scope: string; sheet: ActorSheetResponse; statistics?: { actorId: string; stats: ActorCoreStatistics };
  }>();
  const [sheetError, setSheetError] = useState("");
  const [sheetRefresh, setSheetRefresh] = useState(0);
  const actorSheetScope = JSON.stringify([props.campaignId, props.currentUserId, readableActor?.id, readableActor?.systemId]);
  const actorSheetScopeRef = useRef(actorSheetScope);
  actorSheetScopeRef.current = actorSheetScope;
  const boundSheet = readableActor && runtimeSheet?.scope === actorSheetScope &&
    (runtimeSheet.sheet.kind === "declarative-v1" || !runtimeSheet.sheet.actorUpdatedAt || runtimeSheet.sheet.actorUpdatedAt === props.actor?.updatedAt)
    ? runtimeSheet : undefined;
  const currentSheet = boundSheet?.sheet;
  const coreStatistics = demoActor
    ? { actorId: demoActor.id, stats: actorCoreStatistics({ data: demoActor.data, quickRolls: demoChecks }, { actorType: demoActor.type }) }
    : boundSheet?.statistics;
  const standardSheet = Boolean(readableActor && bundledActorSheetSystems.has(readableActor.systemId) && currentSheet?.kind !== "declarative-v1");
  const [actorDetailsOpen, setActorDetailsOpen] = useState(false);
  const [fullSheetOpen, setFullSheetOpen] = useState(false);
  const showActionControls = standardSheet && (sheetView === "actions" || actorDetailsOpen);
  const showActionList = showActionControls || (standardSheet && fullSheetOpen);
  const actionDraftScopeKey = actorActionDraftScopeKey({ campaignId: props.campaignId, currentUserId: props.currentUserId, actorId: props.actor?.id ?? "", sceneId: props.scene?.id, combatId: props.combat?.id });
  const [storedActionDraft, setStoredActionDraft] = useState(() => initialActorActionDraft(actionDraftScopeKey, props.actor?.id ?? ""));
  const actionDraft = actorActionDraftForScope(storedActionDraft, actionDraftScopeKey, props.actor?.id ?? "");
  const [strikeScope, setStrikeScope] = useState<string>();
  const [spellOnlyScope, setSpellOnlyScope] = useState<string>();
  const actionConsumeResources = actionDraft.consumeResources;
  const canUseDose = sheetView === "loadout" && standardSheet && props.canUseAction && !props.onDemoCheck && props.actor?.systemId === "dnd-5e-srd";
  const needTargets = showActionList || canUseDose;
  const targets = useMemo(() => actorActionTargets({
    actors: needTargets ? props.actors : [], tokens: needTargets ? props.tokens : [],
    sourceActorId: props.actor?.id ?? "", sourceTokenId: props.token?.id, currentUserId: props.currentUserId,
    sceneId: props.scene?.id, sceneName: props.scene?.name,
    combatActorIds: !props.scene && needTargets
      ? props.combat?.combatants.flatMap(({ actorId }) => actorId ? [actorId] : []) : undefined
  }), [needTargets, props.actors, props.tokens, props.actor?.id, props.token?.id, props.currentUserId, props.scene?.id, props.scene?.name, props.combat?.combatants]);
  const { actors: actionTargetActors, labels: actionTargetNameOverrides, shortcuts: tokenActionTargetOptions } = targets;
  const actionTargetDisplayLabel = (actor: Actor): string => actionTargetNameOverrides[actor.id] ?? actor.name;
  const actionTargetActorId = !showActionList || targets.byId.has(actionDraft.targetActorId)
    ? actionDraft.targetActorId
    : props.actor?.id ?? "";
  const [actionPreviewRollId, setActionPreviewRollId] = useState("");
  const [resourceDraft, setResourceDraft] = useState<ActorResourceDraft>();
  const actionSetupRef = useRef<HTMLSelectElement>(null);
  const actionRegion = useRef<HTMLElement>(null);
  const focusAction = useFocusAfterRender();
  const [preparationTrigger, setPreparationTrigger] = useState<HTMLButtonElement>();
  const [actionSaveOutcomes, setActionSaveOutcomes] = useState<Record<string, RulesSaveOutcome>>({});
  const [ordinaryEffectChoice, setActionEffectChoice] = useState("");
  const [confirmedCharge, setConfirmedCharge] = useState("");
  const [preferredActionContinuationId, setPreferredActionContinuationId] = useState("");
  const [weaponMasteryDraft, setWeaponMasteryDraft] = useState(emptyWeaponMasteryDraft);
  const [actionPreviewState, dispatchActionPreview] = useReducer(
    reduceActionPreviewState<ActorActionResolutionPreview>,
    initialActionPreviewState<ActorActionResolutionPreview>()
  );
  const [targetAreaX, setTargetAreaX] = useState("0");
  const [targetAreaY, setTargetAreaY] = useState("0");
  const [targetAreaWidth, setTargetAreaWidth] = useState("1200");
  const [targetAreaHeight, setTargetAreaHeight] = useState("800");
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [actorDeleteDialogOpen, setActorDeleteDialogOpen] = useState(false);
  const [rulesTraceOpen, setRulesTraceOpen] = useState(false);
  const deleteConfirmRef = useRef<HTMLButtonElement | null>(null);
  const actorDeleteConfirmRef = useRef<HTMLButtonElement | null>(null);
  const tokenImageInputRef = useRef<HTMLInputElement | null>(null);
  const actionPreviewRequestRef = useRef(0);
  const sheetPanel = useMovablePanel(initialActorSheetPanelPosition, initialActorSheetPanelSize, { minWidth: 380, minHeight: 360 });
  const deleteDialogRef = useModalAccessibility<HTMLDivElement>(() => setDeleteDialogOpen(false), { enabled: deleteDialogOpen, initialFocusRef: deleteConfirmRef });
  const actorDeleteDialogRef = useModalAccessibility<HTMLDivElement>(() => setActorDeleteDialogOpen(false), { enabled: actorDeleteDialogOpen, initialFocusRef: actorDeleteConfirmRef });
  const sheetSpells = currentSheet?.kind === undefined ? currentSheet?.spells : undefined;
  const spellClasses = currentSheet?.kind === undefined ? currentSheet?.spellClasses : undefined;
  const sheetItems = useMemo(() => actorSheetItems(props.actor, props.items, sheetSpells), [props.actor, props.items, sheetSpells]);
  const previewActorItems = useMemo(() => props.actor ? sheetItems.filter((item) => item.actorId === props.actor?.id) : [], [sheetItems, props.actor?.id]);
  const actorQuickRolls = currentSheet?.kind === undefined ? currentSheet?.quickRolls : undefined;
  const previewActionOptions = useMemo(() => props.actor && showActionList
    ? actorActionOptions(props.actor, previewActorItems, actorQuickRolls) : [], [props.actor, showActionList, previewActorItems, actorQuickRolls]);
  const selectedPreviewAction = previewActionOptions.find((action) => action.rollId === actionPreviewRollId) ?? previewActionOptions[0];
  const selectedPreviewTargetId = actionTargetActorId;
  const selectedPreviewTarget = targets.byId.get(selectedPreviewTargetId);
  const selectedPreviewWeaponMasteryUse = props.actor && selectedPreviewAction
    ? weaponMasteryUseForSelection(weaponMasterySelectionForAction(props.actor, previewActorItems, selectedPreviewAction.rollId), weaponMasteryDraft)
    : undefined;
  const secondaryPreviewTargetId = selectedPreviewWeaponMasteryUse?.secondaryTargetActorId;
  const { actorRevisions: previewActorRevisions, itemRevisions: previewItemRevisions } = useMemo(() => showActionControls ? actorActionPreviewRevisions(
    props.actors,
    props.items,
    [props.actor?.id, selectedPreviewTargetId, secondaryPreviewTargetId]
  ) : { actorRevisions: [], itemRevisions: [] }, [showActionControls, props.actors, props.items, props.actor?.id, selectedPreviewTargetId, secondaryPreviewTargetId]);
  const availableActionContinuations = props.actor && selectedPreviewAction
    ? actionPreviewContinuationTickets(props.actor.data, props.actor.id, props.combat, selectedPreviewAction.rollId, [selectedPreviewTargetId])
    : [];
  const selectedActionContinuation = actionPreviewContinuationSelection(availableActionContinuations, preferredActionContinuationId);
  const selectedActionContinuationId = selectedActionContinuation?.continuationId;
  const actionContinuationSelectionRequired = availableActionContinuations.length > 1 && !selectedActionContinuation;
  const costScope = (rollId?: string, continuationId?: string) => JSON.stringify([props.currentUserId, actionDraftScopeKey, rollId, continuationId]);
  const resourceScope = costScope(selectedPreviewAction?.rollId, selectedActionContinuationId);
  const selectedQuickRoll = actorQuickRolls?.find((roll) => roll.id === selectedPreviewAction?.rollId);
  const canCharge = selectedQuickRoll?.id === "monster-ram-damage" && !!recordValue(selectedQuickRoll.metadata?.onHit).charge;
  const chargeScope = canCharge && props.canUseAction && !actionContinuationSelectionRequired &&
    selectedPreviewTarget && selectedPreviewTarget.id !== props.actor?.id && !secondaryPreviewTargetId
    ? JSON.stringify([resourceScope, props.actor?.updatedAt, selectedPreviewTarget.id, selectedPreviewTarget.updatedAt,
        props.combat?.id, props.combat?.updatedAt, props.combat?.round, props.combat?.turnIndex]) : "";
  useEffect(() => { setConfirmedCharge(""); }, [chargeScope]);
  const actionEffectChoice = canCharge ? (chargeScope && confirmedCharge === chargeScope ? "charge" : "") : ordinaryEffectChoice;
  const strike = showActionControls && props.canUseAction && !secondaryPreviewTargetId ?
    weaponStrikeOption(props.actor, selectedPreviewTarget, props.combat, selectedQuickRoll, previewActorItems, actorQuickRolls) : undefined;
  const strikeKey = strike && JSON.stringify([actionDraftScopeKey, strike.scope]);
  const strikeActive = Boolean(strikeKey && strikeKey === strikeScope);
  const strikeInput = strikeActive ? { strike: true } : {};
  const actionApplyEffect = !strike && actionDraft.applyEffect;
  useEffect(() => { setStrikeScope(undefined); }, [strikeKey]);
  const resourcePlan = actorActionResourcePlan(props.actor, previewActorItems, selectedPreviewAction?.rollId, actionConsumeResources,
    resourceDraft?.scope === resourceScope ? resourceDraft.value : undefined, selectedActionContinuation, selectedQuickRoll);
  const weaponPath = useWeaponPath({
    seat: showActionControls && props.canUseAction && !props.onDemoCheck ? deviceSeat : undefined,
    actor: readableActor, target: selectedPreviewTarget, scene: props.scene, selected: props.token,
    tokens: props.tokens, items: previewActorItems, rollId: selectedPreviewAction?.rollId, quickRoll: selectedQuickRoll,
    scope: resourceScope, turn: props.combat?.updatedAt,
  });
  const hit = showActionControls && props.canUseAction
    ? weaponFeatureScopes(resourceScope, props.combat, props.actor, selectedPreviewTarget, selectedQuickRoll, previewActorItems)
    : {};
  const sneak = useSneakAttack(hit.sneak);
  const light = useLightAttack(selectedPreviewWeaponMasteryUse?.nickExtraAttack !== undefined ? undefined : hit.light);
  const savage = useSavageAttacker(showActionControls && props.canUseAction && !secondaryPreviewTargetId &&
      (strikeActive || (actionApplyEffect && selectedActionContinuation))
    ? savageAttackerChoice(
        JSON.stringify([resourceScope, actionConsumeResources, light.input, selectedPreviewWeaponMasteryUse, weaponPath.input]),
        props.combat, props.actor, selectedPreviewTarget, strikeActive ? strike?.damage : selectedQuickRoll,
        previewActorItems, strikeActive ? "strike" : selectedActionContinuation)
    : {});
  const recharge = useTableRecharge(
    showActionControls && props.canUseAction && canManageActorRules && viewer?.permissions.includes("combat.manage") ? readableActor : undefined,
    props.combat, selectedQuickRoll, resourceScope,
  );
  const actionPreviewFingerprint = showActionControls && props.actor && selectedPreviewAction && !actionContinuationSelectionRequired && !resourcePlan.problem && !weaponPath.problem
    ? createActionPreviewFingerprint({
        campaignId: props.campaignId,
        actorId: props.actor.id,
        actorUpdatedAt: props.actor.updatedAt,
        systemId: props.actor.systemId,
        rollId: selectedPreviewAction.rollId,
        targetActorId: selectedPreviewTargetId,
        targetActorUpdatedAt: selectedPreviewTarget?.updatedAt,
        applyEffect: actionApplyEffect,
        consumeResources: actionConsumeResources,
        ...resourcePlan.input,
        ...weaponPath.input,
        ...sneak.input,
        ...light.input,
        ...savage.input,
        ...recharge.input,
        ...strikeInput,
        saveOutcomes: Object.keys(actionSaveOutcomes).length > 0 ? actionSaveOutcomes : undefined,
        effectChoice: actionEffectChoice || undefined,
        continuationId: selectedActionContinuationId,
        weaponMastery: selectedPreviewWeaponMasteryUse,
        actorRevisions: previewActorRevisions,
        itemRevisions: previewItemRevisions,
        combat: props.combat ? {
          id: props.combat.id,
          updatedAt: props.combat.updatedAt,
          round: props.combat.round,
          turnIndex: props.combat.turnIndex,
          activeCombatantId: props.combat.combatants[props.combat.turnIndex]?.id
        } : undefined
      })
    : undefined;
  const invalidateActionPreview = (): void => {
    actionPreviewRequestRef.current += 1;
    dispatchActionPreview({ type: "invalidate" });
  };
  const selectActionPreview = (rollId: string, fromList = true): void => {
    invalidateActionPreview();
    if (rollId !== selectedPreviewAction?.rollId) setResourceDraft(undefined);
    setActionPreviewRollId(rollId);
    if (fromList) window.requestAnimationFrame(() => {
      actionSetupRef.current?.focus({ preventScroll: true });
      actionSetupRef.current?.scrollIntoView({ block: "nearest" });
    });
  };
  const selectActionResource = (value: string): void => {
    invalidateActionPreview();
    setResourceDraft({ scope: resourceScope, value });
    setActionSaveOutcomes({});
  };
  const openSpellAction = (rollId: string, value?: string) => {
    selectActionPreview(rollId, false);
    setResourceDraft(value ? { scope: costScope(rollId), value } : undefined);
    setPreferredActionContinuationId("");
    setActionSaveOutcomes({});
    setActionEffectChoice("");
    setSheetView("actions");
    focusAction(() => actionSetupRef.current ?? actionRegion.current);
  };
  const selectActionTarget = (actorId: string): void => {
    if (actorId === actionTargetActorId || !targets.byId.has(actorId)) return;
    invalidateActionPreview();
    setStoredActionDraft({ ...actionDraft, targetActorId: actorId });
  };
  const selectActionApplyEffect = (applyEffect: boolean): void => {
    if (applyEffect === actionApplyEffect) return;
    invalidateActionPreview();
    setStoredActionDraft({ ...actionDraft, applyEffect });
  };
  const selectActionConsumeResources = (consumeResources: boolean): void => {
    if (consumeResources === actionConsumeResources) return;
    invalidateActionPreview();
    setStoredActionDraft({ ...actionDraft, consumeResources });
  };
  const selectActionEffectChoice = (effectChoice: string): void => {
    if (effectChoice === actionEffectChoice) return;
    invalidateActionPreview();
    setActionEffectChoice(effectChoice);
  };
  const selectActionContinuation = (continuationId: string): void => {
    if (continuationId === selectedActionContinuationId) return;
    invalidateActionPreview();
    setPreferredActionContinuationId(continuationId);
  };
  const selectWeaponMasteryDraft = (draft: ReturnType<typeof emptyWeaponMasteryDraft>): void => {
    invalidateActionPreview();
    setWeaponMasteryDraft(draft);
  };
  useEffect(() => {
    setStoredActionDraft((current) => actorActionDraftForScope(current, actionDraftScopeKey, props.actor?.id ?? ""));
    setActionPreviewRollId("");
    setPreparationTrigger(undefined);
    setResourceDraft(undefined);
    setActionSaveOutcomes({});
    setActionEffectChoice("");
    setPreferredActionContinuationId("");
    setWeaponMasteryDraft(emptyWeaponMasteryDraft());
    actionPreviewRequestRef.current += 1;
    dispatchActionPreview({ type: "reset" });
  }, [actionDraftScopeKey]);
  useEffect(() => {
    setFullSheetOpen(false);
    setDeleteDialogOpen(false);
  }, [props.token?.id]);
  useEffect(() => {
    setActorDeleteDialogOpen(false);
  }, [props.actor?.id]);
  useEffect(() => {
    const focusedItem = props.items.find((item) => item.id === props.focusItemId);
    if (focusedItem && props.actor && (!focusedItem.actorId || focusedItem.actorId === props.actor.id)) setSheetView("loadout");
  }, [props.actor?.id, props.focusItemId, props.items]);
  useEffect(() => {
    if (!fullSheetOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFullSheetOpen(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [fullSheetOpen]);
  useEffect(() => {
    if (!props.actor || props.actor.systemId !== "dnd-5e-srd" || !props.canUseAction || !selectedPreviewAction || !actionPreviewFingerprint) {
      actionPreviewRequestRef.current += 1;
      dispatchActionPreview({ type: "reset" });
      return;
    }
    const requestId = ++actionPreviewRequestRef.current;
    dispatchActionPreview({ type: "request", requestId, fingerprint: actionPreviewFingerprint });
    const path = `/api/v1/campaigns/${props.campaignId}/systems/${props.actor.systemId}/actors/${props.actor.id}/roll`;
    const input = {
      rollId: selectedPreviewAction.rollId,
      expectedUpdatedAt: props.actor.updatedAt,
      targetActorId: selectedPreviewTargetId,
      applyEffect: actionApplyEffect,
      consumeResources: actionConsumeResources,
      ...resourcePlan.input,
      ...weaponPath.input,
      ...sneak.input,
      ...light.input,
      ...savage.input,
      ...recharge.input,
      ...strikeInput,
      saveOutcomes: Object.keys(actionSaveOutcomes).length > 0 ? actionSaveOutcomes : undefined,
      effectChoice: actionEffectChoice || undefined,
      continuationId: selectedActionContinuationId,
      weaponMastery: selectedPreviewWeaponMasteryUse,
      commit: false
    };
    return scheduleActionPreview(async (signal) => {
      try {
        const result = await apiPost<{ resolution?: ActorActionResolutionPreview }>(path, input, { signal });
        if (signal.aborted) return;
        if (!result.resolution) {
          dispatchActionPreview({ type: "reject", requestId, fingerprint: actionPreviewFingerprint, message: "Preview unavailable; retry the current action." });
          return;
        }
        if (selectedActionContinuationId && actionPreviewContinuationMetadata(result.resolution).continuationId !== selectedActionContinuationId) {
          dispatchActionPreview({ type: "reject", requestId, fingerprint: actionPreviewFingerprint, message: "Preview did not bind to the selected committed attack; choose the ticket again." });
          return;
        }
        dispatchActionPreview({ type: "resolve", requestId, fingerprint: actionPreviewFingerprint, preview: result.resolution });
      } catch (error) {
        if (signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
        const message = error instanceof Error ? error.message : String(error);
        const stale = /changed|conflict|revision|stale/i.test(message);
        dispatchActionPreview({
          type: "reject",
          requestId,
          fingerprint: actionPreviewFingerprint,
          message: stale ? `Preview stale: ${message}. Retry after the current state is refreshed.` : message
        });
      }
    });
  }, [actionPreviewFingerprint, actionPreviewState.refreshToken, props.canUseAction]);
  useEffect(() => {
    setActionSaveOutcomes({});
    setActionEffectChoice("");
    setWeaponMasteryDraft(emptyWeaponMasteryDraft());
  }, [props.actor?.id, actionTargetActorId, actionPreviewRollId]);
  const coreStatisticsActorId = readableActor?.id;
  const coreStatisticsActorRevision = readableActor?.updatedAt;
  const coreStatisticsSystemId = readableActor?.systemId;
  const coreStatisticsActorType = readableActor?.type;
  const coreStatisticsItemRevision = previewActorItems
    .map((item) => `${item.id}:${item.updatedAt}`)
    .sort()
    .join("|");
  useEffect(() => {
    if (demoActor || !coreStatisticsActorId || !coreStatisticsSystemId) {
      setRuntimeSheet(undefined);
      setSheetError("");
      setCoreStatisticsLoading(false);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    setCoreStatisticsLoading(true);
    setSheetError("");
    apiGet<ActorSheetResponse>(
      `/api/v1/campaigns/${encodeURIComponent(props.campaignId)}/systems/${encodeURIComponent(coreStatisticsSystemId)}/actors/${encodeURIComponent(coreStatisticsActorId)}/sheet`,
      { signal: controller.signal }
    )
      .then(async (sheet) => {
        // A condition or an Undo may have landed between the realtime event and this read.
        // Pair quick rolls with the actor revision the server actually used.
        if (sheet.actorUpdatedAt && sheet.actorUpdatedAt !== coreStatisticsActorRevision) {
          const actor = await apiGet<Actor>(`/api/v1/actors/${encodeURIComponent(coreStatisticsActorId)}`, { signal: controller.signal });
          if (cancelled || actorSheetScopeRef.current !== actorSheetScope) return;
          props.onActorUpdated?.(actor);
        }
        if (cancelled || actorSheetScopeRef.current !== actorSheetScope) return;
        const statistics = sheet.kind === "declarative-v1" || !bundledActorSheetSystems.has(coreStatisticsSystemId)
          ? undefined : { actorId: coreStatisticsActorId, stats: actorCoreStatistics(sheet, { actorType: coreStatisticsActorType }) };
        setRuntimeSheet({ scope: actorSheetScope, sheet, statistics });
        setCoreStatisticsLoading(false);
      })
      .catch((error) => {
        if (cancelled || actorSheetScopeRef.current !== actorSheetScope) return;
        setSheetError(error instanceof Error ? error.message : String(error));
        setRuntimeSheet((state) => state?.sheet.kind === "declarative-v1" ? state : undefined);
        setCoreStatisticsLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [actorSheetScope, coreStatisticsActorId, coreStatisticsSystemId, coreStatisticsActorRevision, coreStatisticsActorType, coreStatisticsItemRevision, sheetRefresh, demoActor]);
  const tokenOwnerIds = props.token?.ownerUserIds ?? [];
  const playerOwnerIds = tokenPlayerOwnerIds(props.members);
  const setTokenOwner = (userId: string, checked: boolean) => {
    const nextOwners = new Set(tokenOwnerIds);
    if (checked) nextOwners.add(userId);
    else nextOwners.delete(userId);
    props.updateToken({ ownerUserIds: [...nextOwners].sort() });
  };
  const tokenImageAssets = props.assets.filter(isUsableImageAsset);
  const tokenGridSize = Math.max(1, props.scene?.gridSize ?? 50);
  const tokenFootprintWidth = props.token ? Math.max(1, Math.round(props.token.width / tokenGridSize)) : 1;
  const tokenFootprintHeight = props.token ? Math.max(1, Math.round(props.token.height / tokenGridSize)) : 1;
  const tokenFootprintLabel = `${tokenFootprintWidth}x${tokenFootprintHeight}`;

  function setTokenFootprint(cells: number) {
    const size = Math.max(1, Math.round(tokenGridSize * cells));
    if (!props.token || (props.token.width === size && props.token.height === size)) return;
    void props.updateToken(tokenSizePatch(props.token, props.scene, size, size));
  }
  const sceneTargetTokens = props.scene
    ? props.tokens.filter((token) => token.sceneId === props.scene?.id)
    : props.token
      ? props.tokens.filter((token) => token.sceneId === props.token?.sceneId)
      : [];
  const targetedSceneTokens = sceneTargetTokens.filter((token) => token.targetedByUserIds?.includes(props.currentUserId));
  const hostileSceneTokens = sceneTargetTokens.filter((token) => token.disposition === "hostile");
  const targetableSceneTokens = sceneTargetTokens;
  const currentCombatant = combatTurnCombatant(props.combat, "current");
  const nextCombatant = combatTurnCombatant(props.combat, "next");
  const currentTurnTokenIds = currentCombatant?.tokenId ? [currentCombatant.tokenId] : [];
  const nextTurnTokenIds = nextCombatant?.tokenId ? [nextCombatant.tokenId] : [];
  const areaX = Number(targetAreaX);
  const areaY = Number(targetAreaY);
  const areaWidth = Number(targetAreaWidth);
  const areaHeight = Number(targetAreaHeight);
  const hasTargetArea = [areaX, areaY, areaWidth, areaHeight].every(Number.isFinite) && areaWidth > 0 && areaHeight > 0;
  const areaTargetTokens = hasTargetArea
    ? sceneTargetTokens.filter((token) => {
        const centerX = token.x + token.width / 2;
        const centerY = token.y + token.height / 2;
        return centerX >= areaX && centerX <= areaX + areaWidth && centerY >= areaY && centerY <= areaY + areaHeight;
      })
    : [];
  const areaTargetTokenIds = areaTargetTokens.map((token) => token.id);
  const latestLasso = props.scene?.annotations?.filter((annotation) => annotation.kind === "drawing" && annotation.points.length >= 3).at(-1);
  const lassoTargetTokens = latestLasso
    ? sceneTargetTokens.filter((token) => isPointInsidePoints({ x: token.x + token.width / 2, y: token.y + token.height / 2 }, latestLasso.points))
    : [];
  const lassoTargetTokenIds = lassoTargetTokens.map((token) => token.id);
  const tokenEditor = (
    <details key={props.token?.id ?? "none"} className="operator-section actor-detail-disclosure actor-token-editor" open={!props.actor}>
        <summary>{t("Token settings")}</summary>
      <div className="actor-detail-body actor-token-editor-body">
      <div className="metric-row">
        <span>{t("Token")}</span>
        <strong>{props.token?.name ?? t("Unlinked")}</strong>
      </div>
      {props.token && (
        <>
          {props.canUpdateToken && props.tokenFaceSets && props.onFaceChange &&
            <TokenFaces key={"faces:" + props.token.id} campaignId={props.campaignId} token={props.token} assets={props.assets}
              sets={props.tokenFaceSets} change={props.onFaceChange} />}
          <TokenSightEditor key={props.token.id + ":" + props.currentUserId} scene={props.scene} token={props.token} actor={props.actor}
            tokens={sceneTargetTokens} assets={props.assets} viewer={viewer}
            canEdit={props.canUpdateToken} save={props.updateTokenVision} />
          <div className="metric-row">
            <span>{t("Token State")}</span>
            <strong>{[tokenLayerLabel(tokenLayer(props.token)), ...(props.token.conditions?.map((condition) => condition.name) ?? []), ...(props.token.auras?.map((aura) => `${aura.name} ${aura.radius}`) ?? []), ...(props.token.ownerUserIds?.length ? [`Owners ${props.token.ownerUserIds.length}`] : []), ...(props.token.targetedByUserIds?.length ? [`Targeted ${props.token.targetedByUserIds.length}`] : [])].join(", ") || t("Ready")}</strong>
          </div>
          <TokenStatusEditor key={props.token.id} scene={props.scene} token={props.token} tokens={sceneTargetTokens}
            currentUserId={props.currentUserId} canEdit={props.canUpdateToken} update={props.updateToken} target={props.targetTokens} />
          <div className="inspector-grid" key={`${props.currentUserId}:${props.canUpdateToken}`}>
            <TokenInspectorField field="name" token={props.token} canEdit={props.canUpdateToken} update={props.updateToken} />
            <label>
              <span>{t("Actor")}</span>
              <select aria-label={t("Token inspector actor")} value={props.token.actorId ?? ""} disabled={!props.canUpdateToken} onChange={(event) => props.updateToken({ actorId: event.target.value || null })}>
                <option value="">{t("Unlinked")}</option>
                {props.actors.map((actor) => (
                  <option key={actor.id} value={actor.id}>
                    {actor.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="sheet-row">
              <span>{t("Owners")}</span>
              <div className="inline-options" aria-label={t("Token owners")}>
                {props.members.map((member) => (
                  <label className="inline-check" key={member.userId}>
                    <input type="checkbox" checked={tokenOwnerIds.includes(member.userId)} disabled={!props.canUpdateToken} onChange={(event) => setTokenOwner(member.userId, event.target.checked)} />
                    <span>{member.user.displayName || member.user.email || member.role}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="sheet-row token-permission-presets" aria-label={t("Token permission presets")}>
              <span>{t("Permission Presets")}</span>
              <strong>{tokenPermissionPresetLabel(props.token, playerOwnerIds)}</strong>
              <div className="button-row">
                <button className="ghost-button" type="button" disabled={!props.canUpdateToken} onClick={() => props.updateToken({ ownerUserIds: [], locked: true, hidden: false })}>
                  <LockKeyhole size={14} /> {t("GM locked")}
                </button>
                <button className="ghost-button" type="button" disabled={!props.canUpdateToken || playerOwnerIds.length === 0} onClick={() => props.updateToken({ ownerUserIds: playerOwnerIds, locked: false, hidden: false })}>
                  <Users size={14} /> {t("Party controlled")}
                </button>
                <button className="ghost-button" type="button" disabled={!props.canUpdateToken} onClick={() => props.updateToken({ ownerUserIds: [], locked: false, hidden: false })}>
                  <Eye size={14} /> {t("Target only")}
                </button>
                <button className="ghost-button" type="button" disabled={!props.canUpdateToken} onClick={() => props.updateToken({ ownerUserIds: [], locked: true, hidden: true })}>
                  <Shield size={14} /> {t("Hidden hold")}
                </button>
              </div>
            </div>
            <label>
              <span>{t("Disposition")}</span>
              <select aria-label={t("Token inspector disposition")} value={props.token.disposition} disabled={!props.canUpdateToken} onChange={(event) => props.updateToken({ disposition: event.target.value as Token["disposition"] })}>
                <option value="friendly">{t("Friendly")}</option>
                <option value="neutral">{t("Neutral")}</option>
                <option value="hostile">{t("Hostile")}</option>
              </select>
            </label>
            <label>
              <span>{t("Image")}</span>
              <select aria-label={t("Token image asset")} value={props.token.imageAssetId ?? ""} disabled={!props.canUpdateToken} onChange={(event) => props.updateToken({ imageAssetId: event.target.value || null })}>
                <option value="">{t("Default marker")}</option>
                {tokenImageAssets.map((asset) => (
                  <option key={asset.id} value={asset.id}>
                    {asset.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{t("Layer")}</span>
              <select aria-label={t("Token layer")} value={tokenLayer(props.token)} disabled={!props.canUpdateToken} onChange={(event) => props.updateToken({ layer: event.target.value as TokenLayer })}>
                {tokenLayers.map((layer) => (
                  <option key={layer.id} value={layer.id}>
                    {t(layer.label)}
                  </option>
                ))}
              </select>
            </label>
            <div className="token-image-actions">
              <button className="ghost-button" type="button" disabled={!props.canUpdateToken} onClick={() => tokenImageInputRef.current?.click()}>
                <Upload size={14} /> {t("Upload image")}
              </button>
              <input
                ref={tokenImageInputRef}
                aria-label={t("Upload token image")}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                hidden
                onChange={(event) => {
                  const input = event.currentTarget;
                  const file = input.files?.[0];
                  if (file) void tokenAction.runAction(`Upload ${file.name} as token art`, () => props.onUploadTokenImage(file, input));
                }}
              />
            </div>
            <div className="sheet-row token-size-presets" aria-label={t("Token footprint presets")}>
              <span>{t("Footprint")}</span>
              <strong>{t("{0} grid", tokenFootprintLabel)}</strong>
              <div className="button-row">
                {[1, 2, 3, 4].map((cells) => (
                  <button className="ghost-button" type="button" key={cells} disabled={!props.canUpdateToken || !props.scene} onClick={() => setTokenFootprint(cells)}>
                    {cells}x{cells}
                  </button>
                ))}
              </div>
            </div>
            {tokenMeasurements.map(field => <TokenInspectorField key={field} field={field} token={props.token!}
              scene={props.scene} canEdit={props.canUpdateToken} update={props.updateToken} />)}
            <label className="inline-check">
              <input type="checkbox" checked={props.token.hidden} disabled={!props.canUpdateToken} onChange={(event) => props.updateToken({ hidden: event.target.checked })} />
              <span>{t("Hidden")}</span>
            </label>
            <label className="inline-check">
              <input type="checkbox" checked={props.token.locked} disabled={!props.canUpdateToken} onChange={(event) => props.updateToken({ locked: event.target.checked })} />
              <span>{t("Locked")}</span>
            </label>
            <label className="inline-check">
              <input type="checkbox" checked={props.token.targetedByUserIds?.includes(props.currentUserId) ?? false} onChange={(event) => props.targetToken(props.token!.id, event.target.checked)} />
              <span>{t("Targeted")}</span>
            </label>
          </div>
          <section className="operator-section" aria-label={t("Canvas target manager")}>
            <div className="operator-heading">
              <div>
                <div className="section-title">{t("Canvas Targets")}</div>
                <p>{t("My targets {0} / {1}", formatNumber(targetedSceneTokens.length), formatNumber(sceneTargetTokens.length))}</p>
                {currentCombatant && <p>Initiative: {currentCombatant.name}{nextCombatant ? ` -> ${nextCombatant.name}` : ""}</p>}
              </div>
            </div>
            <div className="button-row">
              <button className="ghost-button" type="button" disabled={sceneTargetTokens.length === 0} onClick={() => props.targetTokens(sceneTargetTokens.map((token) => token.id), true)}>
                <Crosshair size={14} /> {t("Target visible")}
              </button>
              <button className="ghost-button" type="button" disabled={hostileSceneTokens.length === 0} onClick={() => props.targetTokens(hostileSceneTokens.map((token) => token.id), true)}>
                <Swords size={14} /> {t("Target hostiles")}
              </button>
              <button className="ghost-button" type="button" disabled={targetedSceneTokens.length === 0} onClick={() => props.targetTokens(targetedSceneTokens.map((token) => token.id), false)}>
                <X size={14} /> {t("Clear my targets")}
              </button>
              <button className="ghost-button" type="button" disabled={currentTurnTokenIds.length === 0} onClick={() => props.targetTokens(currentTurnTokenIds, true)}>
                <Timer size={14} /> {t("Target current turn")}
              </button>
              <button className="ghost-button" type="button" disabled={nextTurnTokenIds.length === 0} onClick={() => props.targetTokens(nextTurnTokenIds, true)}>
                <ChevronRight size={14} /> {t("Target next turn")}
              </button>
            </div>
            <div className="admin-form-grid" role="group" aria-label={t("Canvas target area")}>
              <label>
                <span>X</span>
                <input aria-label={t("Target area x")} type="number" value={targetAreaX} onChange={(event) => setTargetAreaX(event.target.value)} />
              </label>
              <label>
                <span>Y</span>
                <input aria-label={t("Target area y")} type="number" value={targetAreaY} onChange={(event) => setTargetAreaY(event.target.value)} />
              </label>
              <label>
                <span>{t("Width")}</span>
                <input aria-label={t("Target area width")} type="number" min={1} value={targetAreaWidth} onChange={(event) => setTargetAreaWidth(event.target.value)} />
              </label>
              <label>
                <span>{t("Height")}</span>
                <input aria-label={t("Target area height")} type="number" min={1} value={targetAreaHeight} onChange={(event) => setTargetAreaHeight(event.target.value)} />
              </label>
              <div className="admin-meta target-preview" role="status" aria-live="polite" aria-label={t("Target area preview")}>
                <span>{t("{0} tokens in area", formatNumber(areaTargetTokens.length))}</span>
                {areaTargetTokens.slice(0, 6).map((token) => (
                  <span key={`area-preview-${token.id}`}>{token.name}</span>
                ))}
                {areaTargetTokens.length > 6 && <span>{t("+{0} more", formatNumber(areaTargetTokens.length - 6))}</span>}
              </div>
              <button className="ghost-button" type="button" disabled={areaTargetTokenIds.length === 0} onClick={() => props.targetTokens(areaTargetTokenIds, true)}>
                <Pentagon size={14} /> {t("Target area")}
              </button>
              <button className="ghost-button" type="button" disabled={areaTargetTokenIds.length === 0} onClick={() => props.targetTokens(areaTargetTokenIds, false)}>
                <Eraser size={14} /> {t("Clear area targets")}
              </button>
            </div>
            <div className="admin-meta target-preview" role="status" aria-live="polite" aria-label={t("Latest drawing lasso preview")}>
              <span>{latestLasso ? t("{0} tokens in lasso", formatNumber(lassoTargetTokens.length)) : t("Draw a lasso on the canvas")}</span>
              {lassoTargetTokens.slice(0, 6).map((token) => (
                <span key={`lasso-preview-${token.id}`}>{token.name}</span>
              ))}
              {lassoTargetTokens.length > 6 && <span>{t("+{0} more", formatNumber(lassoTargetTokens.length - 6))}</span>}
            </div>
            <div className="button-row">
              <button className="ghost-button" type="button" disabled={lassoTargetTokenIds.length === 0} onClick={() => props.targetTokens(lassoTargetTokenIds, true)}>
                <PencilLine size={14} /> {t("Target lasso")}
              </button>
              <button className="ghost-button" type="button" disabled={lassoTargetTokenIds.length === 0} onClick={() => props.targetTokens(lassoTargetTokenIds, false)}>
                <Eraser size={14} /> {t("Clear lasso targets")}
              </button>
            </div>
            <div className="placement-list">
              {targetableSceneTokens.map((token) => {
                const actor = token.actorId ? props.actors.find((item) => item.id === token.actorId) : undefined;
                const targeted = token.targetedByUserIds?.includes(props.currentUserId) ?? false;
                return (
                  <button className={targeted ? "placement-chip active" : "placement-chip"} key={`target-${token.id}`} type="button" onClick={() => props.targetToken(token.id, !targeted)}>
                    <Crosshair size={14} />
                    <span>{token.name}{actor && actor.name !== token.name ? ` / ${actor.name}` : ""}</span>
                    {targeted ? <strong>{t("marked")}</strong> : null}
                  </button>
                );
              })}
            </div>
          </section>
          <TokenNotesEditor key={props.currentUserId} token={props.token} canEdit={props.canUpdateToken}
            seat={deviceSeat} drafts={props.tokenNoteDrafts} demo={!!props.onDemoCheck} update={props.updateToken} />
          {lampAccess(props, props.token, props.currentUserId, props.actors) && <div className="sheet-row">
            <span>{t("Carried light")}</span>
            <button className="ghost-button" aria-haspopup="dialog" type="button" onClick={() => props.onOpenLamp?.(props.token!)}>
              {props.token.lamp ? props.token.lamp.lit ? t("On · Adjust") : t("Off · Adjust") : t("Attach light")}
            </button>
          </div>}
          <button className="ghost-button wide" onClick={() => setDeleteDialogOpen(true)} disabled={!props.canDeleteToken}>
            <X size={16} /> {t("Delete Token")}
          </button>
          {deleteDialogOpen && props.token && (
            <div className="modal-backdrop" role="presentation">
              <div ref={deleteDialogRef} className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="token-delete-dialog-title" aria-describedby="token-delete-dialog-description" tabIndex={-1}>
                <div className="section-title" id="token-delete-dialog-title">{t("Confirm token deletion")}</div>
                <p id="token-delete-dialog-description">Delete {props.token.name} from {props.scene?.name ?? t("the current scene")}. This removes the token from the scene{props.token.actorId ? t(" and keeps the actor sheet") : ""}.</p>
                <div className="admin-actions">
                  <button className="ghost-button danger-button" type="button" ref={deleteConfirmRef} onClick={() => {
                    setDeleteDialogOpen(false);
                    props.deleteToken();
                  }}>
                    <X size={16} /> {t("Confirm Delete Token")}
                  </button>
                  <button className="ghost-button" type="button" onClick={() => setDeleteDialogOpen(false)}>
                    {t("Cancel")}
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
        </div>
      </details>
  );
  if (!props.actor) {
    if (!props.token) return <ActorEntry {...props} />;
    return (
      <div className="panel-stack actor-sidebar-summary actor-token-summary">
        <ActorEntry {...props} />
        <header className={`panel-hero actor-hero actor-identity actor-tone-${props.token.disposition}`}>
          <div className="actor-identity-copy">
            <div className="section-title">{t("Token")}</div>
            <h2>{props.token.name}</h2>
            <p>{props.token.actorId ? t("Linked actor unavailable.") : t("No actor linked.")}</p>
          </div>
        </header>
        <RetryableActionNotice
          operation={tokenAction.operation}
          onRetry={tokenAction.retryAction ? () => void tokenAction.retryAction?.() : undefined}
          onDismiss={tokenAction.clearAction}
        />
        {tokenEditor}
      </div>
    );
  }
  const hp = props.actor.data.hp as { current?: number; max?: number } | undefined;
  const damageRequiresReview = props.actor.systemId === "dnd-5e-srd";
  const editScope = JSON.stringify([props.campaignId, props.currentUserId, props.actor.id, props.canUpdateActor]);
  const typedDamageSectionId = `actor-typed-damage-${props.actor.id}`;
  const openReviewedDamage = () => {
    setDamageReviewOpen(true);
    setFullSheetOpen(false);
    setSheetView("stats");
    window.setTimeout(() => document.getElementById(typedDamageSectionId)?.focus(), 0);
  };
  const commitHitPointInput = (input: HTMLInputElement) => {
    const authoritativeCurrent = hp?.current ?? 0;
    const authoritativeMax = hp?.max ?? Number.MAX_SAFE_INTEGER;
    const decision = resolveHitPointEdit(authoritativeCurrent, authoritativeMax, input.valueAsNumber, damageRequiresReview);
    input.value = String(decision.value);
    if (decision.kind === "review-damage") {
      setHpReduction((previous) => ({
        kind: "hp", viewerId: props.currentUserId, from: decision.value,
        amount: decision.amount, revision: (previous?.revision ?? 0) + 1
      }));
      openReviewedDamage();
      return;
    }
    if (decision.kind === "commit") {
      props.updateActorHp(props.actor!, decision.value);
    }
  };
  const conditions = actorConditionLabels(props.actor);
  const concentration = actorConcentrationLabel(props.actor);
  const rage = actorRageStatus(props.actor);
  const combatState = actorCombatStateLabels(props.actor);
  const actorItems = previewActorItems;
  const inventory = actorItems.filter((item) => item.type !== "spell" && item.type !== "talent" && item.type !== "clue" && item.type !== "ritual");
  const spells = actorItems.filter((item) => item.type === "spell");
  const talents = actorItems.filter((item) => item.type === "talent");
  const clues = actorItems.filter((item) => item.type === "clue");
  const rituals = actorItems.filter((item) => item.type === "ritual");
  const resources = actorResourceLabels(props.actor);
  const resourceControls = actorResourceControls(props.actor);
  const actionPreview = actionPreviewForFingerprint(actionPreviewState, actionPreviewFingerprint);
  const sheetRolls = new Map((!coreStatisticsLoading && !sheetError ? actorQuickRolls ?? [] : []).map((roll) => [roll.id, roll]));
  const actionOptions = previewActionOptions.map((option) => actionRollDisplay(option, sheetRolls.get(option.rollId), actionPreview?.rolls?.[0]));
  const actionLabels = actionOptions.map((option) => option.description);
  const firstAction = actionOptions[0];
  const previewAction = actionOptions.find((action) => action.rollId === selectedPreviewAction?.rollId);
  const previewWeaponMasterySelection = previewAction ? weaponMasterySelectionForAction(props.actor, actorItems, previewAction.rollId) : undefined;
  const previewWeaponMasteryUse = selectedPreviewWeaponMasteryUse;
  const lightDamage = light.input.lightExtraAttack || previewWeaponMasteryUse?.nickExtraAttack;
  const strikeLabel = lightDamage && !sheetRolls.get(previewAction?.rollId.replace(/-attack$/, "-damage") ?? "")?.metadata?.calculationOverride
    ? stringValue(actionPreview?.action?.metadata?.lightDamage) ?? "Light weapon damage" : strike?.label;
  const actionPreviewStatus = actionPreviewStatusMessage(actionPreviewState, actionPreviewFingerprint);
  const previewActionSupportsEffect = strikeActive || actorActionSupportsEffect(previewAction);
  const requiredPendingSaves = actionPreview?.pendingSaves?.filter((save) => save.requiredForCommit === true) ?? [];
  const missingRequiredSaveOutcomes = requiredPendingSaves.some((save) => !actionSaveOutcomes[save.actorId]);
  const actionPreviewRequiresInput = actorActionPreviewRequiresInput(actionPreview, {
    applyEffect: actionApplyEffect,
    missingRequiredSaveOutcomes,
    effectChoice: actionEffectChoice,
  });
  const actionPreviewReady = actionPreviewIsReady(actionPreviewState, actionPreviewFingerprint);
  const canCommitPreview = props.canUseAction && Boolean(previewAction) && !actionPreview?.blocked &&
    !actionPreviewRequiresInput && !(actionApplyEffect && !previewActionSupportsEffect);
  const previewRoll = actionPreview?.rolls?.[0];
  const previewContinuation = actionPreviewContinuationMetadata(actionPreview);
  const previewRulesBoundary = rulesBoundaryFromAction(actionPreview, previewActionSupportsEffect, actionApplyEffect || strikeActive);
  const selectedActionTarget = selectedPreviewTarget ?? props.actor;
  const actionSaveOutcomePayload = Object.keys(actionSaveOutcomes).length > 0 ? actionSaveOutcomes : undefined;
  const actionEffectChoicePayload = actionEffectChoice || undefined;
  const familiar = previewActorItems.some((item) => item.type === "spell" && item.data.oneFamiliarOnly === true &&
    item.data.familiarCannotAttack === true && previewAction?.rollId === "spell-" + item.id + "-effect");
  const previewActionCommitOptions: ActorActionCommitOptions = {
    ...(familiar && spellOnlyScope !== resourceScope ? { reviewFamiliar: true } : {}),
    targetActorId: actionTargetActorId, applyEffect: actionApplyEffect, consumeResources: actionConsumeResources,
    saveOutcomes: actionSaveOutcomePayload, effectChoice: actionEffectChoicePayload, weaponMastery: previewWeaponMasteryUse,
    continuationId: previewContinuation.continuationId, reviewActorNames: actionTargetNameOverrides, ...resourcePlan.input,
    ...weaponPath.input,
    ...sneak.input,
    ...light.input,
    ...savage.input,
    ...recharge.input,
    ...strikeInput,
  };
  const submitActionPreview = (oneStep: boolean): void => {
    if (!actionPreviewReady || !actionPreview || !previewAction) return;
    if (previewContinuation.continuationId) setPreferredActionContinuationId(previewContinuation.continuationId);
    props.useActorAction(previewAction.rollId, oneStep ? { ...previewActionCommitOptions, oneStep } : previewActionCommitOptions);
    savage.clear();
    setConfirmedCharge("");
  };
  const commitCurrentActionPreview = () => submitActionPreview(false);
  // A one-step request still opens review if the action needs a ruling.
  const useCurrentActionPreviewNow = () => submitActionPreview(true);
  const actionSaveActorName = (actorId: string): string => props.actors.find((actor) => actor.id === actorId)?.name ?? actorId;
  const updateActionSaveOutcome = (actorId: string, outcome: RulesSaveOutcome): void => {
    invalidateActionPreview();
    setActionSaveOutcomes((current) => ({ ...current, [actorId]: outcome }));
  };
  const selectedActionTargetToken = tokenActionTargetOptions.find((option) => option.actor.id === actionTargetActorId)?.token
    ?? targets.firstToken.get(actionTargetActorId);
  const mappedAttack = weaponPath.input.weaponTargeting;
  const selectedActionCover = sceneCoverOverrideBetween(props.scene,
    mappedAttack?.sourceTokenId ?? props.token?.id, mappedAttack?.targetTokenId ?? selectedActionTargetToken?.id);
  const selectedActionCoverLabel = selectedActionCover ? `${coverLevelLabel(selectedActionCover.level)} (manual ruling)` : "No manual cover override";
  const actionControls = showActionControls && (
    <div className="actor-action-controls">
      <label className="actor-target-field">
        <span>{t("Target actor")}</span>
        <select aria-label={t("Action target actor")} value={actionTargetActorId} disabled={!props.canUseAction} onChange={(event) => selectActionTarget(event.target.value)}>
          {actionTargetActors.map((actor) => (
            <option key={actor.id} value={actor.id}>
              {actionTargetDisplayLabel(actor)}
            </option>
          ))}
        </select>
      </label>
      {props.setActionPick && props.canUseAction && previewAction && props.actor?.systemId === "dnd-5e-srd" && props.scene && (
        <ActionMapTarget key={JSON.stringify([actionDraftScopeKey, props.token?.id, previewAction.rollId])}
          sceneId={props.scene.id} tokens={props.tokens} actors={targets.byId} label={previewAction.label}
          select={selectActionTarget} publish={props.setActionPick} />
      )}
      {selectedActionCover && <div className="sheet-row" aria-label={t("Manual cover action review")}>
        <span>{t("Cover Ruling")}</span>
        <strong title={selectedActionCover?.note}>{selectedActionCoverLabel}</strong>
      </div>}
      {tokenActionTargetOptions.length > 0 && (sheetView !== "actions" || targetedSceneTokens.length > 0) && (
        <div className="sheet-row" aria-label={t("Token action target shortcuts")}>
          <span>{t("Token Targets")}</span>
          <div className="button-row">
            {tokenActionTargetOptions.map(({ token, actor }) => (
              <button className={actionTargetActorId === actor.id ? "ghost-button active" : "ghost-button"} key={actor.id} type="button" disabled={!props.canUseAction} onClick={() => selectActionTarget(actor.id)}>
                <MapPin size={14} /> Target {actionTargetDisplayLabel(actor)}
                {token.targetedByUserIds?.includes(props.currentUserId) ? t(" (marked)") : ""}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="actor-action-toggles">
        {strike ? <label className="inline-check">
          <input aria-label={t("Roll damage on a hit")} type="checkbox" checked={strikeActive} onChange={(event) => {
            invalidateActionPreview();
            setStrikeScope(event.target.checked ? strikeKey : undefined);
          }} />
          <span><strong>{t("On-hit damage")}</strong><small>{strikeLabel}</small></span>
        </label> : <label className="inline-check">
          <input aria-label={t("Apply action effect")} type="checkbox" checked={actionApplyEffect} disabled={!props.canUseAction} onChange={(event) => selectActionApplyEffect(event.target.checked)} />
          <span><strong>{t("Effect mode")}</strong><small>{t("Apply to target")}</small></span>
        </label>}
        <label className="inline-check">
          <input aria-label={t("Consume action resources")} type="checkbox" checked={actionConsumeResources} disabled={!props.canUseAction} onChange={(event) => selectActionConsumeResources(event.target.checked)} />
          <span><strong>{t("Resources")}</strong><small>{t("Spend on use")}</small></span>
        </label>
      </div>
      {weaponPath.control}
      {sneak.control}
      {light.control}
      <ActionContinuationTicketPicker
        tickets={availableActionContinuations}
        selectedContinuationId={selectedActionContinuationId}
        disabled={!props.canUseAction}
        actorName={actionSaveActorName}
        onSelect={selectActionContinuation}
      />
      {actionContinuationSelectionRequired && <p className="admin-status">{t("Choose the exact committed attack before previewing this follow-up.")}</p>}
      {chargeScope && <label className="inline-check">
        <input type="checkbox" checked={actionEffectChoice === "charge"} onChange={(event) => {
          invalidateActionPreview();
          setConfirmedCharge(event.target.checked ? chargeScope : "");
        }} />
        {t("Charge (+2d4 and Prone) · The goat moved at least 20 feet straight toward this Large or smaller target immediately before the hit.")}
      </label>}
      {savage.control}
      {recharge.control}
      {props.canUseAction && previewAction && <HitFeatures actor={props.actor} combat={props.combat}
        actions={actionOptions} targetId={actionTargetActorId} selected={previewAction.rollId} select={selectActionPreview} />}
      <small className="actor-effect-mode">{strikeActive ? t("Roll damage only on a hit. Other owners’ sheets require GM approval.") :
        strike ? t("Attack only. Turn on damage to resolve both together.") : "Effect support · " + (previewActionSupportsEffect ? "Damage, healing or effects" : "Roll only")}</small>
      {familiar && <label className="inline-check">
        <input type="checkbox" checked={spellOnlyScope !== resourceScope} onChange={(event) => setSpellOnlyScope(event.target.checked ? undefined : resourceScope)} />
        {t("Review familiar placement · uncheck to cast the spell alone")}
      </label>}
      {!actionContinuationSelectionRequired && <ActorActionCost plan={resourcePlan}
        consume={actionConsumeResources} disabled={!props.canUseAction} onChange={selectActionResource} />}
      {props.canUseAction && previewAction && !availableActionContinuations.length && <AreaSpellLauncher
        item={actorItems.find((item) => item.type === "spell" && previewAction.rollId === mapSpellRollId(item))}
        slot={resourcePlan.control?.kind === "cast" ? resourcePlan.control.selected.value : undefined}
        quickRoll={selectedQuickRoll} />}
    </div>
  );
  const armorClass = (coreStatistics?.actorId === props.actor.id ? coreStatistics.stats.armorClass : undefined) ?? actorArmorClass(props.actor, actorItems);
  const armorName = t(armorClass?.name ?? "Armor class");
  const adversary = isAdversaryActor(props.actor, props.tokens);
  const characterTools = deviceSeat && readableActor && !adversary && !demoActor && <CharacterTools
    key={`tools:${actorSheetScope}`} actor={readableActor} seat={deviceSeat} systemLabel={props.systemLabel} items={actorItems}
    sheet={coreStatisticsLoading ? undefined : currentSheet} stats={coreStatistics?.actorId === readableActor.id ? coreStatistics.stats : undefined}
    onCharacterChange={props.onCharacterChange} onShowCharacter={props.onShowCharacter} />;
  const sheetTone = props.token?.disposition ?? (adversary ? "hostile" : "friendly");
  const rollActions = actionOptions.filter((action) => actorActionDiceFormula(action));
  const featureActions = actionOptions.filter((action) => !actorActionDiceFormula(action));
  const activeConditionIds = parseActorConditions(formatActorConditions(props.actor));
  const toggleCondition = (conditionId: string) => {
    const applying = !activeConditionIds.includes(conditionId);
    props.toggleActorCondition(props.actor!, conditionId, applying && conditionOverrideReason.trim()
      ? { overrideReason: conditionOverrideReason.trim() }
      : undefined);
  };
  const renderSheetAction = (action: ActorActionOption) => {
    const formula = actorActionDiceFormula(action);
    return (
      <div className="actor-action-row" key={`full-sheet-action-${action.rollId}`}>
        <div className="actor-action-info">
          <strong>{action.label}</strong>
          <span>{action.description}</span>
          {action.resolutionNote && <span className="admin-status">{action.resolutionNote}</span>}
        </div>
        <button className="ghost-button small" type="button" disabled={!props.canUseAction} onClick={() => { selectActionPreview(action.rollId); setFullSheetOpen(false); setSheetView("actions"); }}>
          {formula ? <Dices size={14} /> : <WandSparkles size={14} />} {formula ? t("Review {0}", formula) : t("Review")}
        </button>
      </div>
    );
  };
  const sheetActor = props.actor;
  // A sheet can be open without a board selection, for example just after import.
  // Use an unambiguous portrait without selecting a piece for actions or edits.
  const linkedTokens = props.token ? [] : sceneTargetTokens.filter(token => token.actorId === sheetActor.id);
  const portraitToken = props.token ?? (linkedTokens.length === 1 ? linkedTokens[0] : undefined);
  const statisticRows = coreStatistics?.actorId === sheetActor.id
    ? <CoreStatisticsSection stats={coreStatistics.stats} canRoll={props.canUseAction} onRoll={rollStatistic} />
    : sheetError ? null
    : sheetActor.systemId === "dnd-5e-srd" ? <PendingDndStatistics />
    : <div className="empty-state compact" role="status">{t("Loading core statistics...")}</div>;
  return (
    <div className="panel-stack actor-sidebar-summary">
      <ActorEntry {...props} />
      <header className={`panel-hero actor-hero actor-identity actor-tone-${sheetTone}`}>
        <ActorPortrait actor={sheetActor} token={portraitToken} assets={props.assets} onEdit={props.canUpdateActor ? props.onEditArt : undefined} />
        <div className="actor-identity-copy">
          <h2 tabIndex={-1} data-character-name={sheetActor.id}>{props.actor.name}</h2>
          <div className="section-title">{actorIdentityLabel(sheetActor, adversary)}</div>
          <div className="admin-meta">
            <span title={t("Rules system")}>{props.systemLabel ?? props.actor.systemId}</span>
            {props.token && props.token.name !== props.actor.name && <span title={t("Linked token")}>{props.token.name}</span>}
            {!props.token && props.scene && <span>{linkedTokens.length === 0 ? t("No token on this map")
              : linkedTokens.length === 1 ? t("1 token on this map") : t("{0} tokens on this map", linkedTokens.length)}</span>}
          </div>
        </div>
        <div className="actor-quick-tools">
          {standardSheet && <button className="ghost-button actor-sheet-open" type="button" onClick={() => setFullSheetOpen(true)}>
            <FileText size={16} /> {t("Sheet")}
          </button>}
          <WorkspaceLinkButton campaignId={props.actor.campaignId} kind="actor" id={props.actor.id} label={adversary ? t("Copy NPC link") : t("Copy character link")} />
        </div>
      </header>
      <RetryableActionNotice
        operation={tokenAction.operation}
        onRetry={tokenAction.retryAction ? () => void tokenAction.retryAction?.() : undefined}
        onDismiss={tokenAction.clearAction}
      />
      {!readableActor && <PrivateSheetNotice sheetAccess={props.sheetAccess} />}
      {!standardSheet && currentSheet?.kind === "declarative-v1" && characterTools}
      {!standardSheet && currentSheet?.kind === "declarative-v1" && <DeclarativeActorSheet key={actorSheetScope} campaignId={props.campaignId} currentUserId={props.currentUserId} actor={props.actor} sheet={currentSheet} canEdit={props.canUpdateActor} canRoll={props.canUseAction} onUpdated={(actor, sheet) => { props.onActorUpdated?.(actor); if (sheet) setRuntimeSheet({ scope: actorSheetScope, sheet }); setSheetRefresh((value) => value + 1); }} onRefresh={() => setSheetRefresh((value) => value + 1)} />}
      {readableActor && !standardSheet && (currentSheet?.kind !== "declarative-v1" || sheetError) && <section className="operator-section" aria-label={t("Character sheet status")}><p role={sheetError ? "alert" : "status"}>{sheetError || (currentSheet ? t("This system did not return a supported character sheet.") : t("Loading character sheet..."))}</p>{sheetError && <button className="ghost-button" type="button" onClick={() => setSheetRefresh((value) => value + 1)}>{t("Retry sheet")}</button>}</section>}
      {standardSheet && <section className="operator-section actor-at-a-glance" aria-label={t("Actor at a glance")}>
        <HpBar current={hp?.current} max={hp?.max} canEdit={props.canUpdateActor} damageRequiresReview={damageRequiresReview} onAdjust={(delta) => props.adjustActorHp(props.actor!, delta)} onReviewDamage={openReviewedDamage} />
        <div className="actor-vitals-row">
          <span className="actor-vital actor-armor" title={[armorName, armorClass?.label].filter(Boolean).join(" - ")}>
            <Shield size={13} aria-hidden="true" /> {t(armorClass?.name ?? "AC")} {armorClass ? armorClass.value : "?"}
          </span>
          {resources.map((resource) => (
            <span className="actor-vital" key={resource}>{resource}</span>
          ))}
          {conditions.map((condition) => (
            <span className="actor-vital actor-vital-condition" key={condition}>{condition}</span>
          ))}
          {concentration && <span className="actor-concentration">
            <span className="actor-vital actor-vital-condition" aria-label={t("Active concentration")}>{t("Concentrating: {0}", concentration)}</span>
            {props.canUpdateActor && props.onEndConcentration && <button type="button" className="ghost-button"
              aria-label={t("Review ending concentration")} onClick={() => void props.onEndConcentration?.(sheetActor)}>{t("End…")}</button>}
          </span>}
          {rage && <span className="actor-vital actor-vital-condition" aria-label={t("Active Rage")}>{rage.label}</span>}
          {combatState.map((state) => (
            <span className="actor-vital actor-vital-muted" key={state}>{state}</span>
          ))}
          {deviceSeat && readableActor && props.token && props.scene && <DetectionTools
            seat={deviceSeat} actor={readableActor} token={props.token} scene={props.scene} actors={props.actors} tokens={props.tokens}
            combat={props.combat} items={props.items} updateToken={props.canUpdateToken ? props.updateToken : undefined}
            onCharacterChange={props.onCharacterChange} />}
          {readableActor?.systemId === "dnd-5e-srd" && !demoActor && !adversary &&
            (spells.length > 0 || spellClasses?.some((entry) => entry.canChooseClassSpells)) &&
            <SpellbookLauncher key={actorSheetScope} actor={readableActor}
              spells={spells} classes={spellClasses} catalog={props.compendiumEntries}
              quickRolls={coreStatisticsLoading ? undefined : actorQuickRolls} error={sheetError} onRetry={() => setSheetRefresh((value) => value + 1)}
              combat={props.combat} targetActorId={actionTargetActorId} consume={actionConsumeResources}
              onAction={props.canUseAction ? openSpellAction : undefined}
              onPrepare={props.canUpdateActor ? (opener) => { setPreparationTrigger(opener); setSheetView("loadout"); } : undefined} />}
        </div>
      </section>}
      {standardSheet && readableActor && <DndHomebrewRules key={actorSheetScope} actor={readableActor} items={actorItems} />}
      {standardSheet && <InterfaceSurface key={sheetActor.id} open={fullSheetOpen} render={(closing) => (
        <aside className={`actor-sheet-popout movable-panel actor-tone-${sheetTone}`} data-interface-exit={closing || undefined} inert={closing} role="dialog" aria-labelledby={`actor-full-sheet-title-${sheetActor.id}`} style={sheetPanel.style} {...sheetPanel.panelProps}>
          <header className="actor-sheet-header floating-panel-header" title={t("Drag panel")} {...sheetPanel.dragHandleProps}>
            <Hand className="floating-panel-drag-icon" size={14} aria-hidden="true" />
            <ActorPortrait actor={sheetActor} token={portraitToken} assets={props.assets} onEdit={props.canUpdateActor ? props.onEditArt : undefined} />
            <div className="actor-sheet-title">
              <div className="section-title">{actorIdentityLabel(sheetActor, adversary)}</div>
              <h2 id={`actor-full-sheet-title-${sheetActor.id}`}>{sheetActor.name}</h2>
            </div>
            <span className="actor-sheet-ac" title={[armorName, armorClass?.label].filter(Boolean).join(" - ")}>
              <Shield size={13} aria-hidden="true" /> {armorClass ? armorClass.value : "?"}
            </span>
            <button className="icon-button" type="button" aria-label={t("Close full character sheet")} onClick={() => setFullSheetOpen(false)}>
              <X size={15} />
            </button>
          </header>
          <div className="actor-sheet-body">
            <section className="actor-sheet-section" aria-label={t("Full sheet stats")}>
              <HpBar current={hp?.current} max={hp?.max} canEdit={props.canUpdateActor} damageRequiresReview={damageRequiresReview} onAdjust={(delta) => props.adjustActorHp(props.actor!, delta)} onReviewDamage={openReviewedDamage} />
              {statisticRows}
              {fullSheetOpen && characterTools}
              {(conditions.length > 0 || resources.length > 0 || combatState.length > 0 || Boolean(rage) || Boolean(concentration)) && (
                <div className="actor-vitals-row">
                  {resources.map((resource) => (
                    <span className="actor-vital" key={`sheet-resource-${resource}`}>{resource}</span>
                  ))}
                  {conditions.map((condition) => (
                    <span className="actor-vital actor-vital-condition" key={`sheet-condition-${condition}`}>{condition}</span>
                  ))}
                  {concentration && <span className="actor-vital actor-vital-condition" aria-label={t("Active concentration")}>{t("Concentrating: {0}", concentration)}</span>}
                  {rage && <span className="actor-vital actor-vital-condition" aria-label={t("Active Rage")}>{rage.label}</span>}
                  {combatState.map((state) => (
                    <span className="actor-vital actor-vital-muted" key={`sheet-state-${state}`}>{state}</span>
                  ))}
                </div>
              )}
            </section>
            {actorItems.length > 0 && (
              <section className="actor-sheet-section" aria-label={t("Full sheet loadout")}>
                <div className="actor-sheet-subheading">
                  <span>{t("Loadout")}</span>
                  <strong>{formatNumber(actorItems.length)}</strong>
                </div>
                <div className="placement-list">
                  {actorItems.map((item) => (
                    <span className="placement-chip" key={`full-sheet-item-${item.id}`}>
                      <Boxes size={14} />
                      <span>{itemDisplayLabel(item)}</span>
                    </span>
                  ))}
                </div>
              </section>
            )}
            <section className="actor-sheet-section" aria-label={t("Full sheet actions")}>
              {readableActor && <ActorTurnActions actor={readableActor} combat={props.combat} />}
              {actionOptions.length === 0 && <div className="empty-state compact">{t("No actions available.")}</div>}
              {rollActions.length > 0 && (
                <>
                  <div className="actor-sheet-subheading">
                    <span>{t("Rolls")}</span>
                    <strong>{formatNumber(rollActions.length)}</strong>
                  </div>
                  {rollActions.map(renderSheetAction)}
                </>
              )}
              {featureActions.length > 0 && (
                <>
                  <div className="actor-sheet-subheading">
                    <span>{t("Features")}</span>
                    <strong>{formatNumber(featureActions.length)}</strong>
                  </div>
                  {featureActions.map(renderSheetAction)}
                </>
              )}
            </section>
            <section className="actor-sheet-section" aria-label={t("Full sheet targeting")}>
              <div className="actor-sheet-subheading">
                <span>{t("Targeting")}</span>
                <strong>{t("{0} marked", formatNumber(targetedSceneTokens.length))}</strong>
              </div>
              <div className="metric-row">
                <span>{t("Action target")}</span>
                <strong>{actionTargetDisplayLabel(selectedActionTarget)}</strong>
              </div>
              <div className="metric-row">
                <span>{t("Cover ruling")}</span>
                <strong title={selectedActionCover?.note}>{selectedActionCoverLabel}</strong>
              </div>
              {tokenActionTargetOptions.length > 0 && (
                <div className="button-row">
                  {tokenActionTargetOptions.map(({ token, actor }) => (
                    <button className={actionTargetActorId === actor.id ? "ghost-button small active" : "ghost-button small"} key={`full-sheet-target-${actor.id}`} type="button" disabled={!props.canUseAction} onClick={() => selectActionTarget(actor.id)}>
                      <MapPin size={14} /> {actionTargetDisplayLabel(actor)}
                      {token.targetedByUserIds?.includes(props.currentUserId) ? t(" (marked)") : ""}
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
          <button className="floating-panel-resize-handle" type="button" aria-label={t("Resize character sheet")} title={t("Resize panel")} {...sheetPanel.resizeHandleProps}>
            <Grip size={13} aria-hidden="true" />
          </button>
        </aside>
      )} />}
      {props.canCreateToken && (
      <ActorPlacementTray
        actors={props.actors}
        search={placementSearch}
        canCreateToken={props.canCreateToken}
        onSearchChange={setPlacementSearch}
        onPlaceActor={(actor) => {
          const placementAttemptId = browserUuid();
          void tokenAction.runAction(`Place ${actor.name} on scene`, () => props.onPlaceActor(actor, placementAttemptId));
        }}
      />
      )}
      {standardSheet && <div className="tabs" role="tablist" aria-label={t("Actor sheet views")}>
        {sheetViews.map((view) => (
          <TabButton key={view} icon={null} tabId={sheetPanelId + "-" + view} panelId={sheetPanelId}
            active={sheetView === view} label={t(titleCaseLabel(view))} onClick={() => setSheetView(view)} />
        ))}
      </div>}
      {standardSheet && <div id={sheetPanelId} role="tabpanel" aria-labelledby={sheetPanelId + "-" + sheetView} className="actor-sheet-content">
        {sheetView === "stats" && (
          <section className="operator-section" aria-label={t("Actor stats sheet")}>
            {sheetError && <div className="admin-status" role="alert">{sheetError} <button className="ghost-button small" type="button" onClick={() => setSheetRefresh((value) => value + 1)}>{t("Retry sheet")}</button></div>}
            {statisticRows}
            {!fullSheetOpen && characterTools}
            {!demoActor && !adversary && <CharacterExportControl key={`export:${actorSheetScope}`} actor={props.actor} userId={props.currentUserId} members={props.members} />}
            {!demoActor && !adversary && coreStatistics?.actorId === props.actor.id && props.actor.ownerUserId === props.currentUserId
              && viewer?.active && viewer.campaignId === props.campaignId && (
              <OfflineSheetControl key={actorSheetScope} actor={props.actor} userId={props.currentUserId} seat={viewer} stats={coreStatistics.stats}
                hp={hp} armor={armorClass?.value} resources={resources} conditions={conditions} />
            )}
            {props.actor.systemId === "dnd-5e-srd" && (
              <HeroicInspirationCard campaignId={props.campaignId} actor={props.actor} actors={props.actors} canManage={canManageActorRules} canReroll={props.canUseAction} />
            )}
            <div className="sheet-row">
              <label htmlFor="actor-hp-tab">{damageRequiresReview ? t("Target HP") : t("Set HP")}</label>
              <ActorEditInput key={editScope} id="actor-hp-tab" aria-label={damageRequiresReview ? t("Actor sheet target HP") : t("Actor sheet current HP")} aria-describedby={damageRequiresReview ? "actor-hp-tab-guidance" : undefined} type="number" min={0} max={hp?.max} value={hp?.current ?? 0} disabled={!props.canUpdateActor || damagePending} onBlur={(event) => commitHitPointInput(event.currentTarget)} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
            </div>
            {damageRequiresReview && <p id="actor-hp-tab-guidance" className="admin-status">{t("Higher HP heals immediately. Lower HP opens a damage review for the difference before defenses.")}</p>}
            {!demoActor && props.xpProgress && (
              <div className="xp-row">
                <div className="xp-bar" role="meter" aria-label={`Experience ${props.xpProgress.xp}${props.xpProgress.nextLevelXp ? ` of ${props.xpProgress.nextLevelXp}` : ""}`} aria-valuemin={props.xpProgress.previousLevelXp} aria-valuemax={props.xpProgress.nextLevelXp ?? props.xpProgress.xp} aria-valuenow={props.xpProgress.xp}>
                  <div className="xp-bar-fill" style={{ width: `${props.xpProgress.nextLevelXp ? Math.max(0, Math.min(100, Math.round(((props.xpProgress.xp - props.xpProgress.previousLevelXp) / Math.max(1, props.xpProgress.nextLevelXp - props.xpProgress.previousLevelXp)) * 100))) : 100}%` }} />
                  <span className="xp-bar-value">XP {formatNumber(props.xpProgress.xp)}{props.xpProgress.nextLevelXp !== undefined ? ` / ${formatNumber(props.xpProgress.nextLevelXp)}` : ""}</span>
                </div>
                {props.advancementReady && (
                  <button className="ghost-button level-up-button" type="button" onClick={() => props.onLevelUp()}>
                    <ChevronUp size={14} /> {t("Level Up")}
                  </button>
                )}
                {props.canAwardActorXp && (
                  <form className="xp-award" onSubmit={(event) => { event.preventDefault(); const input = event.currentTarget.elements.namedItem("xp-award-amount") as HTMLInputElement; const amount = Number(input.value); if (Number.isFinite(amount) && amount !== 0) void tokenAction.runAction(`Award ${props.actor!.name} XP`, async () => { await props.awardActorXp(props.actor!, amount); input.value = ""; }); }}>
                    <input name="xp-award-amount" aria-label={t("Award XP amount")} type="number" placeholder={t("XP")} />
                    <button className="ghost-button small" type="submit">{t("Award")}</button>
                  </form>
                )}
              </div>
            )}
            {deviceSeat && props.canUpdateActor && props.actor.type === "character" && props.actor.systemId === "dnd-5e-srd" && props.xpProgress && (
              <button type="button" className="ghost-button small" onClick={() => props.onLevelUp("plan")}>{t("Plan levels")}</button>
            )}
            {!demoActor && <details className="actor-maintenance-disclosure actor-rest-disclosure">
              <summary>{t("Rest & recovery")}</summary>
              <HitDiceRestCard actor={props.actor} canRest={props.canRestActor} onPreviewRest={props.onPreviewRestActor} onRest={props.onRestActor} />
            </details>}
            {props.actor.systemId === "dnd-5e-srd" && (
              <details className="actor-maintenance-disclosure actor-damage-disclosure" open={damageReviewOpen} onToggle={(event) => setDamageReviewOpen(event.currentTarget.open)}>
                <summary>{t("Damage & defenses")}</summary>
                <section id={typedDamageSectionId} tabIndex={-1} aria-label={t("Reviewed typed damage")}>
                  <TypedDamageCard campaignId={props.campaignId} actor={props.actor} actors={props.actors}
                    scope={{ viewerId: props.currentUserId, sceneId: props.scene?.id, tokens: sceneTargetTokens, manageAll: canManageActorRules }}
                    prefill={hpReduction?.viewerId === props.currentUserId ? hpReduction : undefined}
                    onDiscardPrefill={() => setHpReduction(undefined)} onPendingChange={setDamagePending}
                    canApply={props.canUpdateActor} onApplied={(result) => {
                      setHpReduction(undefined);
                      props.onTypedDamageApplied(result);
                    }} onEndConcentration={props.onEndConcentration} />
                </section>
              </details>
            )}
            {canManageActorRules && props.canUpdateActor && props.onActorUpdated && !props.onDemoCheck &&
              props.actor.systemId === "dnd-5e-srd" && props.actor.type === "monster" &&
              currentSheet?.kind === undefined && currentSheet?.data?.monsterDefenseUpdate != null && (
                <MonsterDefenseReview key={JSON.stringify([actorSheetScope, viewer?.updatedAt, props.actor.updatedAt])}
                  actor={props.actor} userId={props.currentUserId} update={currentSheet.data.monsterDefenseUpdate} onUpdated={props.onActorUpdated} />
              )}
            <ActorConditionPicker entries={props.compendiumEntries} active={activeConditionIds}
              canUpdate={props.canUpdateActor} toggle={toggleCondition} />
            <details className="actor-maintenance-disclosure actor-condition-editor">
              <summary>Custom conditions &amp; rulings{conditionOverrideReason.trim() && <span className="actor-override-active">{t("Override active")}</span>}</summary>
              <div className="actor-maintenance-body">
            {props.actor.systemId === "dnd-5e-srd" && canManageActorRules && (
              <label>
                <span>{t("Optional condition-immunity override")}</span>
                <input
                  aria-label={t("Condition immunity override reason")}
                  type="text"
                  maxLength={500}
                  value={conditionOverrideReason}
                  placeholder={t("Document the specific effect or table ruling")}
                  onChange={(event) => setConditionOverrideReason(event.currentTarget.value)}
                />
              </label>
            )}
            <div className="sheet-row">
              <label htmlFor="actor-conditions-tab">{t("Custom conditions")}</label>
              <ActorEditInput key={editScope} id="actor-conditions-tab" aria-label={t("Actor sheet conditions")} value={formatActorConditions(props.actor)} disabled={!props.canUpdateActor} onBlur={(event) => props.updateActorData(props.actor!, { conditions: parseActorConditions(event.currentTarget.value) })} />
            </div>
              </div>
            </details>
            <details className="actor-rules-trace-disclosure" onToggle={(event) => setRulesTraceOpen(event.currentTarget.open)}>
              <summary>{t("Rules trace & calculation sources")}</summary>
              {rulesTraceOpen && <CalculationExplanationPanel campaignId={props.campaignId} actor={props.actor} canManageOverrides={props.canUpdateActor} />}
            </details>
          </section>
        )}
        {sheetView === "loadout" && readableActor?.systemId === "dnd-5e-srd" && !props.onDemoCheck && (
          <ActivePotions key={JSON.stringify([actorSheetScope, viewer?.updatedAt, readableActor.updatedAt, props.combat?.updatedAt])}
            actor={readableActor} userId={props.currentUserId} combat={props.combat}
            canUpdate={props.canUpdateActor} onUpdated={props.onActorUpdated} onTrackerChange={props.onCharacterChange} />
        )}
        {sheetView === "loadout" && (
            <ActorLoadoutPanel
              key={`${props.campaignId}:${props.actor.id}:${props.currentUserId}:${viewer?.updatedAt}`}
              actor={props.actor}
              actors={props.actors}
              items={sheetItems}
              consumables={canUseDose ? {
                rolls: sheetRolls, use: props.useActorAction,
                recipients: actionTargetActors.filter(actor => actor.id !== props.actor?.id && actor.systemId === "dnd-5e-srd" &&
                  (props.combat?.active || canManageActorRules || actor.ownerUserId === props.currentUserId))
                  .map(actor => ({ id: actor.id, name: actionTargetDisplayLabel(actor) })),
              } : undefined}
              commerce={props.actor.systemId === "dnd-5e-srd" ? {
                combat: props.combat,
                canManageCampaign: Boolean(viewer?.permissions.includes("campaign.update")),
                canManageCombat: Boolean(viewer?.permissions.includes("combat.manage")),
              } : undefined}
              requestedItemId={props.focusItemId}
              search={loadoutSearch}
              filter={loadoutFilter}
              canUpdateActor={props.canUpdateActor}
              canManageActorRules={canManageActorRules}
              onSearchChange={setLoadoutSearch}
              onFilterChange={setLoadoutFilter}
              updateItemData={props.updateItemData}
              onActorUpdated={props.onActorUpdated}
              changeActorAttunement={props.changeActorAttunement}
              assignItemToActor={props.assignItemToActor}
              onSpellPreparationApplied={props.onSpellPreparationApplied}
              spellPreparation={{ classes: spellClasses, catalog: props.compendiumEntries, trigger: preparationTrigger,
                onFocused: () => setPreparationTrigger(undefined) }}
            />
        )}
        {sheetView === "actions" && (
          <section className="operator-section actor-actions" aria-label={t("Actor action sheet")} ref={actionRegion} tabIndex={-1}>
            <ActorTurnActions actor={props.actor} combat={props.combat} />
            {props.canUseAction && currentSheet?.kind === undefined && currentSheet?.data?.monsterMultiattack != null && (
              <ActorMultiattack actor={props.actor} combat={props.combat} profile={currentSheet.data.monsterMultiattack}
                actions={actionOptions} current={previewAction?.rollId} targetId={actionTargetActorId} select={selectActionPreview} />
            )}
            {actionOptions.length === 0 ? (
              <div className="empty-state compact">{t("No system actions are currently available.")}</div>
            ) : (
              <>
                {actionOptions.length > 1 && <div className="actor-action-setup">
                  <label className="actor-action-selector">
                    <span>{t("Choose an action")} <small>{t("{0} available", formatNumber(actionOptions.length))}</small></span>
                    <select ref={actionSetupRef} aria-label={t("Choose an action")} value={previewAction?.rollId ?? ""} disabled={!props.canUseAction}
                      onChange={(event) => selectActionPreview(event.currentTarget.value, false)}>
                      {actionOptions.map((action) => <option key={action.rollId} value={action.rollId}>{action.label}</option>)}
                    </select>
                  </label>
                </div>}
                <div className="asset-pressure-list actor-action-setup" role="region" aria-label={t("Action resolution preview")}>
                  {actionControls}
                  <div className="operator-row actor-preview-result">
                    <div>
                      <span>{t("Previewed action")}</span>
                      <strong>{previewAction?.label ?? t("No action")}</strong>
                    </div>
                    {previewRoll && <ActionRollPreview roll={previewRoll} sheet={sheetRolls.get(previewRoll.rollId)} />}
                  </div>
                  {actionPreview?.action?.ledger && !actionPreview.blocked && (
                    <div className="operator-row tool-call-row">
                      <span>{t("After this action")}</span>
                      <strong>{turnAllowance(actionPreview.action.ledger).after}</strong>
                    </div>
                  )}
                  {previewContinuation.continuationId && (
                    <div className="operator-row tool-call-row">
                      <span>{t("Attack continuation")}</span>
                      <strong title={previewContinuation.continuationId}>{t("Bound to exact server ticket")}</strong>
                    </div>
                  )}
                  {previewContinuation.criticalOutcomes.length > 0 && (
                    <div className="operator-row tool-call-row">
                      <span>{t("Critical outcome")}</span>
                      <strong>{previewContinuation.criticalOutcomes.map((outcome) => `${actionSaveActorName(outcome.targetActorId)}: ${outcome.finalCritical ? "critical hit" : outcome.criticalNegated ? "critical negated" : outcome.outcome} (d20 ${outcome.naturalD20 ?? "?"}, threshold ${outcome.criticalMinimum})`).join(", ")}</strong>
                    </div>
                  )}
                  <WeaponMasteryControls
                    selection={previewWeaponMasterySelection}
                    draft={weaponMasteryDraft}
                    actors={actionTargetActors}
                    sourceActorId={props.actor.id}
                    primaryTargetActorId={actionTargetActorId}
                    disabled={!props.canUseAction}
                    onChange={selectWeaponMasteryDraft}
                  />
                  {actionPreview?.weaponMastery && (
                    <div className="operator-row tool-call-row" role="status" aria-label={t("Weapon Mastery resolution")}>
                      <span>{t("{0} Weapon Mastery", titleCaseLabel(actionPreview.weaponMastery.property))}</span>
                      <strong>{titleCaseLabel(actionPreview.weaponMastery.capability)} / {titleCaseLabel(actionPreview.weaponMastery.status)}</strong>
                      <small>{actionPreview.weaponMastery.message}</small>
                      {actionPreview.weaponMastery.geometry && <small>Geometry inferred: no; reviewed: {actionPreview.weaponMastery.geometry.confirmedByUser ? t("yes") : t("no")}. {actionPreview.weaponMastery.geometry.instruction}</small>}
                      <small><a href={actionPreview.weaponMastery.sourceUrl} target="_blank" rel="noreferrer">{t("{0}, page {1}", actionPreview.weaponMastery.source, formatNumber(actionPreview.weaponMastery.sourcePage))}</a></small>
                    </div>
                  )}
                  {actionPreview && <RulesSupportBoundaryNotice boundary={previewRulesBoundary} blocked={!!actionPreview.blocked} />}
                  {actionPreview?.resourceConsumption && actionPreview.resourceConsumption.length > 0 && (
                    <div className="operator-row tool-call-row">
                      <span>{t("Spend")}</span>
                      <strong>{actionPreview.resourceConsumption.map((resource) => `${resource.label} ${resource.amount} (${resource.remaining} left)`).join(", ")}</strong>
                    </div>
                  )}
                  {actionPreview?.conditions && actionPreview.conditions.length > 0 && (
                    <div className="operator-row tool-call-row">
                      <span>{t("Conditions")}</span>
                      <strong>{actionPreview.conditions.map((condition) => condition.conditionName ?? condition.operation).join(", ")}</strong>
                    </div>
                  )}
                  {actionPreview?.pendingSaves?.map((save) => (
                    <div className="operator-row tool-call-row" key={`action-save-${save.actorId}-${save.ability}-${save.reason}`}>
                      <span>{actionSaveActorName(save.actorId)} {titleCaseLabel(save.ability)} save{save.dc ? t(" DC {0}", save.dc) : ""}</span>
                      {save.requiredForCommit === true ? (
                        <div className="button-row" role="group" aria-label={t("{0} {1} save outcome", actionSaveActorName(save.actorId), save.ability)}>
                          <button className={actionSaveOutcomes[save.actorId] === "success" ? "ghost-button active" : "ghost-button"} type="button" aria-pressed={actionSaveOutcomes[save.actorId] === "success"} onClick={() => updateActionSaveOutcome(save.actorId, "success")}>
                            <Check size={14} /> {t("Success")}
                          </button>
                          <button className={actionSaveOutcomes[save.actorId] === "failure" ? "ghost-button active" : "ghost-button"} type="button" aria-pressed={actionSaveOutcomes[save.actorId] === "failure"} onClick={() => updateActionSaveOutcome(save.actorId, "failure")}>
                            <X size={14} /> {t("Failure")}
                          </button>
                        </div>
                      ) : (
                        <strong>{save.reason}</strong>
                      )}
                    </div>
                  ))}
                  {actionPreview?.pendingReactions && actionPreview.pendingReactions.length > 0 && (
                    <div className="operator-row tool-call-row">
                      <span>{t("Reactions")}</span>
                      <strong>{actionPreview.pendingReactions.map((reaction) => reaction.reason).join(", ")}</strong>
                    </div>
                  )}
                  {actionPreview?.attunement && actionPreview.attunement.overLimitBy > 0 && (
                    <div className="operator-row tool-call-row">
                      <span>{t("Attunement")}</span>
                      <strong>{actionPreview.attunement.attunedItemIds.length}/{actionPreview.attunement.limit}</strong>
                    </div>
                  )}
                  {previewAction && previewRoll?.formula !== "" && previewAction.description !== previewAction.label + ": " + previewRoll?.formula &&
                    previewAction.description !== previewAction.label && <p className="actor-preview-description">{previewAction.description}</p>}
                  {previewAction && actionApplyEffect && !previewActionSupportsEffect && <p className="admin-status">{t("Effect unsupported: clear Apply action effect to roll this action.")}</p>}
                  {actionPreview?.blocked && !previewRulesBoundary.explanation.includes(actionPreview.blocked.reason) &&
                    <p className="admin-status">{actionPreview.blocked.reason}</p>}
                  {actionPreview?.pendingChoice && (
                    <div className="operator-row tool-call-row">
                      <span>{actionPreview.pendingChoice.reason}</span>
                      <select aria-label={t("Action effect choice")} value={actionEffectChoice} onChange={(event) => selectActionEffectChoice(event.target.value)}>
                        <option value="">{t("Choose option")}</option>
                        {actionPreview.pendingChoice.options.map((option) => (
                          <option key={`action-choice-${option}`} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {actionPreview && additionalActionWarnings(actionPreview).map((warning) => <p className="admin-status" key={`action-preview-warning-${warning}`}>{warning}</p>)}
                  <div className="operator-row actor-preview-status" role="status" aria-label={t("Action review progress")}
                    data-ready={actionPreviewReady && canCommitPreview || undefined}>
                    <span>{t("Resolver")}</span>
                    <strong>{!props.canUseAction ? t("View only") : actionPreview?.blocked ? t("Blocked - nothing committed")
                      : actionPreviewReady && !canCommitPreview ? t("Check your choices above")
                      : actionPreviewReady ? t("Preview ready - nothing committed")
                      : resourcePlan.problem || weaponPath.problem || actionContinuationSelectionRequired ? t("Choose an input to preview") : actionPreviewStatus || t("Preparing preview")}</strong>
                    {actionPreviewState.phase === "error" && actionPreviewState.fingerprint === actionPreviewFingerprint && (
                      <button className="ghost-button small" type="button" onClick={invalidateActionPreview}>{t("Retry preview")}</button>
                    )}
                  </div>
                  <div className="actor-preview-decisions">
                    <ActionPreviewUseButton state={actionPreviewState} fingerprint={actionPreviewFingerprint} canCommit={canCommitPreview} onUse={useCurrentActionPreviewNow} />
                    <ActionPreviewCommitButton state={actionPreviewState} fingerprint={actionPreviewFingerprint} canCommit={canCommitPreview} onCommit={commitCurrentActionPreview} />
                  </div>
                  {actionPreviewReady && canCommitPreview && <p className="account-summary">{t("Use action applies a resolved result or sends it to the GM. Continue to final review shows the exact outcome first. Rulings always open review.")}</p>}
                </div>
                <div className="actor-sheet-subheading"><span>{t("All actions")}</span><strong>{formatNumber(actionOptions.length)}</strong></div>
                {actionOptions.map((action) => {
                  const supportsEffect = strikeActive && action.rollId === previewAction?.rollId || actorActionSupportsEffect(action);
                  const unsupportedEffect = actionApplyEffect && !supportsEffect;
                  const isPreviewed = action.rollId === previewAction?.rollId;
                  const previewBlocked = isPreviewed ? actionPreview?.blocked : undefined;
                  const previewRequiresInput = isPreviewed ? actionPreviewRequiresInput : false;
                  return (
                    <article className="operator-item admin-item actor-action-card" data-selected={isPreviewed || undefined} key={action.rollId}>
                      <strong>{action.label}</strong>
                      <p>{action.description}</p>
                      {action.resolutionNote && <p className="admin-status">{action.resolutionNote}</p>}
                      <div className="admin-meta">
                        <span>{supportsEffect ? t("effect supported") : t("roll only action")}</span>
                      </div>
                      {unsupportedEffect && <p className="admin-status">{t("Effect unsupported: clear Apply action effect to roll this action.")}</p>}
                      {previewBlocked && <p className="admin-status">{previewBlocked.reason}</p>}
                      {previewRequiresInput && <p className="admin-status">{t("Resolve pending inputs before committing.")}</p>}
                      <div className="button-row">
                        <button className={isPreviewed ? "ghost-button active" : "ghost-button"} type="button" aria-pressed={isPreviewed} disabled={!props.canUseAction} onClick={() => selectActionPreview(action.rollId)}>
                          <Eye size={14} /> {t("Preview")}
                        </button>
                        <button className="primary-button" type="button" aria-label={t("Use {0} now", action.label)} title={t("Commit at once when fully resolved; you can undo it")} disabled={!props.canUseAction || !isPreviewed || !actionPreviewReady || unsupportedEffect || Boolean(previewBlocked) || previewRequiresInput} onClick={useCurrentActionPreviewNow}>
                          <Zap size={14} /> {t("Use")}
                        </button>
                        <button className="ghost-button" type="button" aria-label={t("Continue to final review")} aria-haspopup="dialog" disabled={!props.canUseAction || !isPreviewed || !actionPreviewReady || unsupportedEffect || Boolean(previewBlocked) || previewRequiresInput} onClick={commitCurrentActionPreview}>
                          <WandSparkles size={14} /> {t("Review")}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </>
            )}
          </section>
        )}
        {sheetView === "compendium" && <ActorCompendiumPanel key={actorSheetScope}
          actor={props.actor} systemLabel={props.systemLabel} entries={props.compendiumEntries} search={props.compendiumSearch}
          onSearch={props.setCompendiumSearch} status={props.compendiumStatus} canEdit={props.canUpdateActor}
          onAdd={props.onImportCompendiumEntry} onPurchase={props.onPurchaseCompendiumEntry} />}
      </div>}
      {tokenEditor}
      {(readableActor || props.canDeleteActor) && <details className="operator-section actor-detail-disclosure actor-advanced-details" onToggle={(event) => setActorDetailsOpen(event.currentTarget.open)}>
        <summary>{t("Actor details")}</summary>
      <div className="actor-detail-body">
      {standardSheet && <>
      <div className="metric-row">
        <span>{t("HP")}</span>
        <strong>
          {hp?.current ?? "?"}/{hp?.max ?? "?"}
        </strong>
      </div>
      {armorClass && (
        <div className="metric-row">
          <span>{t(armorClass.name ?? "AC")}</span>
          <strong>{armorClass.label ? `${armorClass.value} (${armorClass.label})` : armorClass.value}</strong>
        </div>
      )}
      {conditions.length > 0 && (
        <div className="metric-row">
          <span>{t("Conditions")}</span>
          <strong>{conditions.join(", ")}</strong>
        </div>
      )}
      {combatState.length > 0 && (
        <div className="metric-row">
          <span>{t("Combat State")}</span>
          <strong>{combatState.join(" - ")}</strong>
        </div>
      )}
      {resources.length > 0 && (
        <div className="metric-row">
          <span>{t("Resources")}</span>
          <strong>{resources.join(", ")}</strong>
        </div>
      )}
      {inventory.length > 0 && (
        <div className="metric-row">
          <span>{t("Inventory")}</span>
          <strong>{inventory.map((item) => itemDisplayLabel(item)).join(", ")}</strong>
        </div>
      )}
      {spells.length > 0 && (
        <div className="metric-row">
          <span>{t("Spells")}</span>
          <strong>{spells.map((item) => itemDisplayLabel(item)).join(", ")}</strong>
        </div>
      )}
      {talents.length > 0 && (
        <div className="metric-row">
          <span>{t("Talents")}</span>
          <strong>{talents.map((item) => itemDisplayLabel(item)).join(", ")}</strong>
        </div>
      )}
      {clues.length > 0 && (
        <div className="metric-row">
          <span>{t("Clues")}</span>
          <strong>{clues.map((item) => itemDisplayLabel(item)).join(", ")}</strong>
        </div>
      )}
      {rituals.length > 0 && (
        <div className="metric-row">
          <span>{t("Rituals")}</span>
          <strong>{rituals.map((item) => itemDisplayLabel(item)).join(", ")}</strong>
        </div>
      )}
      {actionLabels.length > 0 && (
        <div className="metric-row">
          <span>{t("Actions")}</span>
          <strong>{actionLabels.join(", ")}</strong>
        </div>
      )}
      {firstAction && sheetView !== "actions" && (
        <>
          <div className="actor-action-setup">{actionControls}</div>
          <button className="primary-button wide" aria-label={t("Use {0} now", previewAction?.label ?? firstAction.label)} title={t("Commit at once when fully resolved; you can undo it")} onClick={useCurrentActionPreviewNow} disabled={!props.canUseAction || !actionPreviewReady || !previewAction || Boolean(actionPreview?.blocked) || actionPreviewRequiresInput}>
            <Zap size={16} /> {t("Use action")}
          </button>
          <button className="ghost-button wide" aria-label={t("Continue to final review for {0}", previewAction?.label ?? firstAction.label)} aria-haspopup="dialog" onClick={commitCurrentActionPreview} disabled={!props.canUseAction || !actionPreviewReady || !previewAction || Boolean(actionPreview?.blocked) || actionPreviewRequiresInput}>
            <WandSparkles size={16} /> {t("Continue to final review")}
          </button>
        </>
      )}
      <div className="sheet-row">
        <label htmlFor="actor-hp">{damageRequiresReview ? t("Target HP") : t("Current HP")}</label>
        <ActorEditInput key={editScope} id="actor-hp" aria-describedby={damageRequiresReview ? "actor-hp-guidance" : undefined} type="number" min={0} max={hp?.max} value={hp?.current ?? 0} disabled={!props.canUpdateActor || damagePending} onBlur={(event) => commitHitPointInput(event.currentTarget)} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
      </div>
      {damageRequiresReview && <p id="actor-hp-guidance" className="admin-status">{t("Higher HP heals immediately. Lower HP opens a damage review for the difference before defenses.")}</p>}
      <div className="sheet-row">
        <label htmlFor="actor-conditions">{t("Actor conditions")}</label>
        <ActorEditInput key={editScope} id="actor-conditions" aria-label={t("Actor conditions")} value={formatActorConditions(props.actor)} disabled={!props.canUpdateActor} onBlur={(event) => props.updateActorData(props.actor!, { conditions: parseActorConditions(event.currentTarget.value) })} />
      </div>
      {resourceControls.map((resource) => (
        <div className="sheet-row" key={resource.key}>
          <label htmlFor={`actor-resource-${resource.key}`}>{resource.label}</label>
          <ActorEditInput key={editScope + ":" + resource.current} id={`actor-resource-${resource.key}`}
            aria-label={t("{0} resource current", resource.label)} type="number" min={0} value={resource.current} disabled={!props.canUpdateActor}
            onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
            onBlur={({ currentTarget }) => {
              if (!currentTarget.validity.valid || !Number.isFinite(currentTarget.valueAsNumber)) return;
              props.updateActorData(props.actor!, { resources: actorResourceUpdate(props.actor!, resource.key, currentTarget.valueAsNumber) });
            }} />
        </div>
      ))}
      </>}
        </div>
      {readableActor && <details className="operator-section raw-data-details">
        <summary>{t("Raw actor data")}</summary>
        <pre>{JSON.stringify(readableActor.data, null, 2)}</pre>
      </details>}
      {props.canDeleteActor && (
        <section className="operator-section" aria-label={t("Actor lifecycle")}>
          <div className="operator-heading">
            <div>
              <div className="section-title">{t("Actor lifecycle")}</div>
              <p>{t("Remove this actor from the campaign roster.")}</p>
            </div>
          </div>
          <button className="ghost-button danger-button wide" type="button" aria-haspopup="dialog" onClick={() => setActorDeleteDialogOpen(true)}>
            <X size={16} /> {t("Delete actor")}
          </button>
          {actorDeleteDialogOpen && (
            <div className="modal-backdrop" role="presentation">
              <div ref={actorDeleteDialogRef} className="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="actor-delete-dialog-title" aria-describedby="actor-delete-dialog-description" tabIndex={-1}>
                <div className="section-title" id="actor-delete-dialog-title">{t("Permanently delete {0}?", props.actor.name)}</div>
                <p id="actor-delete-dialog-description">{t("The actor sheet will be deleted. Linked tokens and items remain but become unlinked; campaign, encounter, combat, journal, and handout references are cleaned up. This cannot be undone.")}</p>
                <div className="admin-actions">
                  <button className="ghost-button danger-button" type="button" ref={actorDeleteConfirmRef} onClick={() => {
                    setActorDeleteDialogOpen(false);
                    void props.deleteActor(props.actor!);
                  }}>
                    <X size={16} /> {t("Confirm delete actor")}
                  </button>
                  <button className="ghost-button" type="button" onClick={() => setActorDeleteDialogOpen(false)}>
                    {t("Cancel")}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}
      </details>}
    </div>
  );
}

const MemoizedActorPanel = memoWithEventProps(ActorPanel, [
  "setCompendiumSearch", "updateActorHp", "adjustActorHp", "awardActorXp", "onLevelUp",
  "onPreviewRestActor", "onRestActor", "onTypedDamageApplied", "onEndConcentration", "updateActorData", "onActorUpdated",
  "toggleActorCondition", "updateItemData", "changeActorAttunement", "assignItemToActor",
  "onSpellPreparationApplied", "updateToken", "onUploadTokenImage", "targetToken", "targetTokens",
  "deleteToken", "deleteActor", "updateTokenVision", "useActorAction", "onDemoCheck", "onImportCompendiumEntry",
  "onPurchaseCompendiumEntry", "onPlaceActor", "onCreateCharacter", "onPlanCharacter",
  "onOpenLamp", "onSwitchLamp", "onFaceChange",
]);

export function LiveActorPanel(props: ComponentProps<typeof ActorPanel>) {
  const xpProgress = useStructurallyStable(props.xpProgress);
  return <MemoizedActorPanel {...props} xpProgress={xpProgress} />;
}
