import { reviewAdvancementSkills, type AdvancementSkillPool, type AdvancementTraining, type AdvancementTrainingSelection, type ProgressionFeat } from "@open-tabletop/api-contracts/character-progression";
import { CharacterPlanner } from "./character-planner.js";
import type { PlannedStep } from "./advancement-plan.js";
import { dnd5eFightingStyleChoices, dnd5eLearnedFightingStyles } from "@open-tabletop/api-contracts/dnd-gear";
import { AdvancementSkills, FightingStyleChoice, MulticlassTraining, missingTraining } from "./advancement-training.js";
import { abilityAllocationStatus } from "./advancement-ability.js";
export type { AdvancementAbilityAllocationStatus } from "./advancement-ability.js";
import { browserUuid } from "./browser-uuid.js";
import type { Actor, Dnd5eSrdPendingAdvancement } from "@open-tabletop/core";
import { ChevronLeft, Eye, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AdvancementSpellChoices, advancementSpellChoicePayload, advancementSpellPathFor, advancementSpellPathKey, advancementSpellSelectionStatus, type AdvancementSpellPathInfo } from "./advancement-spell-choices.js";
import { errorMessage, formatNumber, numericValue, recordValue, stringArrayValue, stringValue, titleCaseLabel } from "./sheet-format.js";
import { isStaleWriteError } from "./shared-mutation.js";
import { systemAdvancementLabel, type AdvancementOptionInfo } from "./system-actions.js";

export type AdvancementHitPointMode = "fixed" | "roll";

export interface AdvancementFeatInfo {
  id: string;
  name: string;
  category: string;
  summary: string;
  abilityPoints: number;
  abilityChoices: string[];
  maximumScore: number;
  source?: ProgressionFeat["source"];
}

export interface AdvancementMulticlassOption {
  className: string;
  eligible: boolean;
  training?: AdvancementTraining;
  feats?: AdvancementFeatInfo[];
  reasons: string[];
  nextClassLevel: number;
  grantsFeat: boolean;
  requiresSubclass?: boolean;
  weaponMastery?: AdvancementWeaponMasteryInfo;
}

export interface AdvancementWeaponMasteryOption {
  id: string;
  name: string;
  mastery: string;
}

export interface AdvancementWeaponMasteryInfo {
  className: string;
  nextClassLevel: number;
  requiredCount: number;
  requiresSelection: boolean;
  selectedWeaponIds: string[];
  options: AdvancementWeaponMasteryOption[];
}

export interface AdvancementSubclassOption {
  id: string;
  name: string;
  className: string;
  selectionLevel: number;
  summary?: string;
  featureNames?: string[];
  alwaysPreparedSpells?: string[];
}

export interface AdvancementChoicePayload extends AdvancementTrainingSelection {
  featId?: string;
  abilityChoices?: Record<string, number>;
  multiclassInto?: string;
  hitPointMode?: AdvancementHitPointMode;
  subclassId?: string;
  weaponMasteryChoices?: string[];
  wizardSpellbookAdditions?: string[];
  wizardSpellbookRecovery?: string[];
  classPreparedSpellChoices?: string[];
  classCantripChoices?: string[];
  /** Durable server-side preview selected by the player. */
  preparedPreviewKey?: string;
  /** Stable retry key for the final commit. */
  idempotencyKey?: string;
}

export interface AdvancementPreviewChange {
  path: string;
  operation: "add" | "remove" | "replace";
  before?: unknown;
  after?: unknown;
  source: { systemId: string; rulesVersion: string; schemaVersion: string; rule: string };
}

export interface AdvancementPreviewEnvelope {
  actorId: string;
  status: "ready" | "blocked";
  blockers: Array<{ path: string; code: string; message: string }>;
  serverRolls: Array<{ id: string; path: string; formula: string; reason: string }>;
  changes: AdvancementPreviewChange[];
  validation: { actor: { issues: Array<{ path: string; severity: "error" | "warning"; code: string; message: string }> } };
  preparation?: {
    preparedPreviewKey?: string;
    idempotencyKey?: string;
    actorUpdatedAt: string;
    request: Record<string, unknown>;
    pendingAdvancement?: Dnd5eSrdPendingAdvancement;
    advancementRoll?: { formula: string; total: number };
  };
  draft?: { pendingAdvancement: Dnd5eSrdPendingAdvancement };
  details?: {
    spellAdvancement?: {
      className: string;
      classLevel: number;
      spellcastingAbility: "intelligence" | "wisdom" | "charisma";
      acquisitionMode: "prepared-class-level" | "prepared-long-rest" | "spellbook";
      maxSpellLevel: number;
      preparedSpellCapacity: number;
      preparedSpellIds: string[];
      alwaysPreparedSpellIds?: string[];
      wizardSpellbookAdditions: string[];
      wizardSpellbookRecovery?: string[];
      cantripIds?: string[];
      resultingSpellbookSpellIds: string[];
      materializedSpellIds: string[];
    };
    [key: string]: unknown;
  };
}

export type AdvancementFlowProps = {
  planner?: { storageKey: string; canUseNext: boolean };
  advancementOptions: AdvancementOptionInfo[];
  advancementGrantsFeat: boolean;
  advancementFeats: AdvancementFeatInfo[];
  multiclassOptions: AdvancementMulticlassOption[];
  skillPool?: AdvancementSkillPool;
  advancementClassName?: string;
  nextClassLevel?: number;
  requiresSubclass?: boolean;
  subclassOptions: AdvancementSubclassOption[];
  weaponMastery?: AdvancementWeaponMasteryInfo;
  spellAdvancementPaths?: AdvancementSpellPathInfo[];
  onPreviewActor?(optionId: string | undefined, choices: AdvancementChoicePayload, idempotencyKey: string): Promise<AdvancementPreviewEnvelope>;
  onAdvanceActor(optionId?: string, choices?: AdvancementChoicePayload): void | Promise<void>;
  pendingAdvancement?: Dnd5eSrdPendingAdvancement;
  onCancelPendingAdvancement?(pending: Dnd5eSrdPendingAdvancement): void | Promise<void>;
  loadError?: string;
  loadState?: "idle" | "loading" | "ready" | "error";
  onRetryLoad?(): void;
  onRefreshActor?(): Promise<void>;
  canAdvanceActor: boolean;
  actor?: Actor;
};

const dndSpellcastingClasses = new Set(["bard", "cleric", "druid", "paladin", "ranger", "sorcerer", "warlock", "wizard"]);
interface AdvancementSpellChoicesState {
  preparedSpellIds: string[];
  wizardSpellbookAdditions: string[];
  wizardSpellbookRecovery: string[];
  cantripIds: string[];
}
const emptyAdvancementSpellChoices: AdvancementSpellChoicesState = { preparedSpellIds: [], wizardSpellbookAdditions: [], wizardSpellbookRecovery: [], cantripIds: [] };

export interface AdvancementWeaponMasterySelectionStatus {
  complete: boolean;
  selectedCount: number;
  requiredCount: number;
  error?: string;
}

export function advancementWeaponMasterySelectionStatus(info: AdvancementWeaponMasteryInfo | undefined, selectedWeaponIds: string[]): AdvancementWeaponMasterySelectionStatus {
  const requiredCount = info?.requiresSelection ? Math.max(0, Math.floor(info.requiredCount)) : 0;
  const eligible = new Set(info?.options.map((option) => option.id) ?? []);
  const unique = [...new Set(selectedWeaponIds)];
  const invalid = unique.find((weaponId) => !eligible.has(weaponId));
  const complete = requiredCount === 0 || (!invalid && unique.length === requiredCount);
  return {
    complete,
    selectedCount: unique.length,
    requiredCount,
    ...(!complete
      ? { error: invalid ? `${invalid} is not an eligible Weapon Mastery choice.` : `Choose exactly ${formatNumber(requiredCount)} Weapon Mastery weapon${requiredCount === 1 ? "" : "s"}.` }
      : {})
  };
}

export function advancementAbilityAllocationStatus(actor: Actor, feat: AdvancementFeatInfo, allocations: Record<string, number>) {
  return abilityAllocationStatus(recordValue(actor.data.attributes), feat, allocations);
}

export type AdvancementChoiceField = "option" | "hitPoints" | "multiclass" | "subclass" | "fightingStyle" | "skills" | "weaponMastery" | "feat" | "abilityChoices" | "preparedSpells" | "spellbookAdditions" | "spellbookRecovery" | "cantrips";

export function advancementChoiceFieldForPath(path: string): AdvancementChoiceField | undefined {
  const normalized = path.toLowerCase();
  if (normalized.includes("classcantripchoices")) return "cantrips";
  if (normalized.includes("wizardspellbookrecovery")) return "spellbookRecovery";
  if (normalized.includes("wizardspellbookadditions")) return "spellbookAdditions";
  if (normalized.includes("classpreparedspellchoices")) return "preparedSpells";
  if (normalized.includes("skillexpertisechoices") || normalized.includes("bonusskillchoices")) return "skills";
  if (normalized.includes("fightingstyle")) return "fightingStyle";
  if (normalized.includes("weaponmastery")) return "weaponMastery";
  if (normalized.includes("abilitychoices") || normalized.includes("attributes")) return "abilityChoices";
  if (normalized.includes("hitpoint")) return "hitPoints";
  if (normalized.includes("subclass")) return "subclass";
  if (normalized.includes("classname") || normalized.includes("multiclass")) return "multiclass";
  if (normalized.includes("featid") || normalized.includes("feat")) return "feat";
  if (normalized.includes("optionid") || normalized.includes("option")) return "option";
  return undefined;
}

export function invalidatedAdvancementChoiceFields(blockers: AdvancementPreviewEnvelope["blockers"]): AdvancementChoiceField[] {
  return [...new Set(blockers.flatMap((blocker) => advancementChoiceFieldForPath(blocker.path) ?? []))];
}

interface PlannedAdvancement {
  step: PlannedStep;
  className: string;
}

export function AdvancementFlow(props: AdvancementFlowProps) {
  const [seed, setSeed] = useState<PlannedAdvancement>();
  if (props.planner && !seed && props.actor && props.canAdvanceActor) {
    return <CharacterPlanner {...props.planner} actor={props.actor} pending={!!props.pendingAdvancement}
      onRefreshActor={props.onRefreshActor} onUse={(step, className) => setSeed({ step, className })} />;
  }
  return <AdvancementEditor key={props.actor?.id} {...props} seed={seed} />;
}

const noMasteries: string[] = [];

function AdvancementEditor(props: AdvancementFlowProps & { seed?: PlannedAdvancement }) {
  const initial = props.seed;
  const initialClass = initial && initial.className !== props.advancementClassName ? initial.className : "";
  const [advancementOptionId, setAdvancementOptionId] = useState("");
  const [advancementStep, setAdvancementStep] = useState<"choose" | "review">("choose");
  const [advancementConfirmed, setAdvancementConfirmed] = useState(false);
  const [advancementMode, setAdvancementMode] = useState<"level" | "multiclass">(initialClass ? "multiclass" : "level");
  const [selectedFeatId, setSelectedFeatId] = useState(initial?.step.featId ?? "");
  const [selectedMulticlass, setSelectedMulticlass] = useState(initialClass);
  const [selectedSubclassId, setSelectedSubclassId] = useState(initial?.step.subclassId ?? "");
  const [hitPointMode, setHitPointMode] = useState<AdvancementHitPointMode | "">(initial ? "fixed" : "");
  const [abilityAllocations, setAbilityAllocations] = useState<Record<string, number>>(initial?.step.abilityChoices ?? {});
  const [trainingChoices, setTrainingChoices] = useState<AdvancementTrainingSelection>({
    fightingStyle: initial?.step.fightingStyle, multiclassSkillId: initial?.step.multiclassSkillId,
    skillExpertiseChoices: initial?.step.skillExpertiseChoices, bonusSkillChoices: initial?.step.bonusSkillChoices,
  });
  const [masteryChoices, setWeaponMasteryChoices] = useState<string[]>();
  const [spellChoicesByPath, setSpellChoicesByPath] = useState<Record<string, AdvancementSpellChoicesState>>({});
  const [advancementError, setAdvancementError] = useState("");
  const [advancementPreview, setAdvancementPreview] = useState<AdvancementPreviewEnvelope>();
  const [previewing, setPreviewing] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [cancellingPending, setCancellingPending] = useState(false);
  const [invalidatedChoiceMessages, setInvalidatedChoiceMessages] = useState<string[]>([]);
  const previewingRef = useRef(false);
  const advancingRef = useRef(false);
  const previewAttemptKeyRef = useRef("");
  const commitAttemptKeyRef = useRef("");
  const requestGenerationRef = useRef(0);
  const optionRef = useRef<HTMLSelectElement | null>(null);
  const hitPointsRef = useRef<HTMLInputElement | null>(null);
  const multiclassRef = useRef<HTMLSelectElement | null>(null);
  const subclassRef = useRef<HTMLSelectElement | null>(null);
  const fightingStyleRef = useRef<HTMLSelectElement | null>(null);
  const skillsRef = useRef<HTMLInputElement | null>(null);
  const weaponMasteryRef = useRef<HTMLInputElement | null>(null);
  const featRef = useRef<HTMLSelectElement | null>(null);
  const abilityChoicesRef = useRef<HTMLInputElement | null>(null);
  const cantripsRef = useRef<HTMLInputElement | null>(null);
  const preparedSpellsRef = useRef<HTMLInputElement | null>(null);
  const recoveryRef = useRef<HTMLInputElement | null>(null);
  const spellbookAdditionsRef = useRef<HTMLInputElement | null>(null);
  const canEdit = props.canAdvanceActor && !previewing && !advancing && !cancellingPending;
  const stalePending = props.pendingAdvancement && props.pendingAdvancement.actorUpdatedAt !== props.actor?.updatedAt;
  const advancementLabel = systemAdvancementLabel(props.actor?.systemId);
  const selectedAdvancementOption = props.advancementOptions.find((option) => option.id === advancementOptionId) ?? props.advancementOptions[0];
  const selectedMulticlassOption = props.multiclassOptions.find((option) => option.className === selectedMulticlass);
  const activeClassName = advancementMode === "multiclass" ? selectedMulticlass : props.advancementClassName ?? stringValue(props.actor?.data.class) ?? "";
  const activeNextClassLevel = advancementMode === "multiclass" ? selectedMulticlassOption?.nextClassLevel : props.nextClassLevel;
  const actorSubclasses = recordValue(props.actor?.data.subclasses);
  const existingSubclass = Object.entries(actorSubclasses).find(([className]) => className.toLowerCase() === activeClassName.toLowerCase())?.[1]
    ?? (activeClassName && activeClassName.toLowerCase() === stringValue(props.actor?.data.class)?.toLowerCase() ? props.actor?.data.subclass : undefined);
  const activeSubclassOptions = props.subclassOptions.filter((option) => option.className.toLowerCase() === activeClassName.toLowerCase() && (!activeNextClassLevel || option.selectionLevel <= activeNextClassLevel));
  const derivedRequiresSubclass = Boolean(!existingSubclass && activeNextClassLevel && activeSubclassOptions.some((option) => activeNextClassLevel >= option.selectionLevel));
  const pathRequiresSubclass = advancementMode === "multiclass" ? selectedMulticlassOption?.requiresSubclass ?? derivedRequiresSubclass : props.requiresSubclass ?? derivedRequiresSubclass;
  const selectedSubclass = activeSubclassOptions.find((option) => option.id === selectedSubclassId);
  const activeSpellPath = advancementSpellPathFor(props.spellAdvancementPaths ?? [], activeClassName, activeNextClassLevel);
  const activeSpellPathKey = activeSpellPath ? advancementSpellPathKey(activeSpellPath) : "";
  const activeSpellChoices = spellChoicesByPath[activeSpellPathKey] ?? emptyAdvancementSpellChoices;
  const actorSpellcasting = recordValue(props.actor?.data.spellcasting);
  const existingSpellbookIds = activeSpellPath?.wizardBook?.spellIds ?? stringArrayValue(actorSpellcasting.spellbookSpells) ?? [];
  // Empty is a valid class-specific result. Older catalogs lacked this projection.
  const currentGrants = activeSpellPath?.alwaysPreparedSpellIds ?? stringArrayValue(actorSpellcasting.alwaysPreparedSpells) ?? [];
  const alwaysPreparedSpellIds = [...new Set([...currentGrants, ...(selectedSubclass?.alwaysPreparedSpells ?? [])])];
  const spellSelectionStatus = advancementSpellSelectionStatus(activeSpellPath, activeSpellChoices.preparedSpellIds, activeSpellChoices.wizardSpellbookAdditions, existingSpellbookIds, alwaysPreparedSpellIds, activeSpellChoices.cantripIds, activeSpellChoices.wizardSpellbookRecovery);
  const spellProfileMissing = Boolean(activeClassName && activeNextClassLevel && dndSpellcastingClasses.has(activeClassName.toLowerCase()) && !activeSpellPath);
  const pathGrantsFeat = advancementMode === "multiclass" ? selectedMulticlassOption?.grantsFeat ?? false : props.advancementGrantsFeat;
  const weaponMastery = advancementMode === "multiclass" ? selectedMulticlassOption?.weaponMastery : props.weaponMastery;
  const training = advancementMode === "multiclass" ? selectedMulticlassOption?.training : undefined;
  const styles = props.actor?.systemId === "dnd-5e-srd"
    ? dnd5eFightingStyleChoices(activeClassName, activeNextClassLevel, stringValue(existingSubclass) ?? selectedSubclass?.id, dnd5eLearnedFightingStyles(props.actor.data))
    : undefined;
  const style = styles?.find(({ id }) => id === trainingChoices.fightingStyle);
  const skills = props.skillPool && activeNextClassLevel
    ? reviewAdvancementSkills(props.skillPool, activeClassName, activeNextClassLevel, stringValue(existingSubclass) ?? selectedSubclass?.id, trainingChoices)
    : undefined;
  const trainingError = missingTraining(training, trainingChoices)
    ?? skills?.issue?.message
    ?? (styles && trainingChoices.fightingStyle && !style ? "Choose a new Fighting Style or review it with your GM." : undefined);
  const weaponMasteryChoices = masteryChoices ?? (weaponMastery?.requiresSelection ? weaponMastery.selectedWeaponIds : noMasteries);
  const weaponMasteryStatus = advancementWeaponMasterySelectionStatus(weaponMastery, weaponMasteryChoices);
  const activeFeats = advancementMode === "multiclass" ? selectedMulticlassOption?.feats ?? props.advancementFeats : props.advancementFeats;
  const selectedFeat = pathGrantsFeat ? activeFeats.find((feat) => feat.id === selectedFeatId) : undefined;
  const allocationStatus = props.actor && selectedFeat ? advancementAbilityAllocationStatus(props.actor, selectedFeat, abilityAllocations) : undefined;
  const requiresHitPointMode = props.actor?.systemId === "dnd-5e-srd";
  const advancementBlockingMessage = !selectedAdvancementOption
    ? "Select an advancement."
    : requiresHitPointMode && !hitPointMode
      ? "Choose how to determine the hit point increase."
      : advancementMode === "multiclass" && !selectedMulticlass
        ? "Select a class for this level."
      : advancementMode === "multiclass" && selectedMulticlassOption?.eligible !== true
          ? selectedMulticlassOption?.reasons[0] ?? "That multiclass path is not eligible."
        : trainingError ? trainingError
        : pathRequiresSubclass && activeSubclassOptions.length === 0
          ? `No subclass choices are available for ${activeClassName || "this class"}; refresh the advancement catalog.`
        : pathRequiresSubclass && !selectedSubclass
          ? `Select a subclass for ${activeClassName} level ${formatNumber(activeNextClassLevel ?? 3)}.`
          : spellProfileMissing
            ? `Spell choices for ${activeClassName} level ${formatNumber(activeNextClassLevel ?? 1)} could not be loaded; refresh the advancement catalog.`
          : spellSelectionStatus.complete !== true
            ? spellSelectionStatus.error ?? "Complete the class spell choices."
          : weaponMasteryStatus.complete !== true
            ? weaponMasteryStatus.error ?? "Complete the Weapon Mastery choices."
          : pathGrantsFeat && !selectedFeat
            ? "Select a feat or Ability Score Improvement for this class level."
            : pathGrantsFeat && allocationStatus?.complete !== true
              ? allocationStatus?.error ?? "Complete the feat ability allocation."
              : "";
  const advancementReadyToReview = Boolean(props.actor && props.canAdvanceActor && !advancementBlockingMessage);
  const invalidFields = invalidatedAdvancementChoiceFields(advancementPreview?.blockers ?? []);
  const reviewedSpellPlan = advancementPreview?.details?.spellAdvancement;
  const spellNames = (ids: readonly string[]) => ids.map((id) =>
    activeSpellPath?.eligibleSpells.find((spell) => spell.id === id)?.name ??
    activeSpellPath?.cantrips?.options.find((option) => option.id === id)?.name ?? titleCaseLabel(id)
  ).join(", ");

  useEffect(() => {
    requestGenerationRef.current += 1;
    previewingRef.current = false;
    advancingRef.current = false;
    setPreviewing(false);
    setAdvancing(false);
    setCancellingPending(false);
    if (props.advancementOptions.length === 0) {
      if (advancementOptionId) setAdvancementOptionId("");
      setAdvancementStep("choose");
      setAdvancementConfirmed(false);
      return;
    }
    if (!props.advancementOptions.some((option) => option.id === advancementOptionId)) setAdvancementOptionId(props.advancementOptions[0]!.id);
  }, [props.advancementOptions, advancementOptionId]);

  useEffect(() => {
    setAdvancementStep("choose");
    setAdvancementConfirmed(false);
    setAdvancementPreview(undefined);
    previewAttemptKeyRef.current = "";
    commitAttemptKeyRef.current = "";
  }, [selectedAdvancementOption?.id, props.actor?.updatedAt]);

  useEffect(() => {
    setAdvancementStep("choose");
    setAdvancementConfirmed(false);
    setAdvancementPreview(undefined);
    previewAttemptKeyRef.current = "";
    commitAttemptKeyRef.current = "";
  }, [advancementMode, selectedFeatId, selectedMulticlass, selectedSubclassId]);

  // Reset dependent choices on explicit path changes. Restoring a saved
  // review sets all fields together and must not wipe its selections.
  const choosePath = (mode: "level" | "multiclass", className = "") => {
    if (mode === advancementMode && className === selectedMulticlass) return;
    setAdvancementMode(mode);
    setSelectedMulticlass(className);
    setSelectedFeatId("");
    setSelectedSubclassId("");
    setAbilityAllocations({});
    setTrainingChoices({});
    setWeaponMasteryChoices(undefined);
    setInvalidatedChoiceMessages([]);
    setAdvancementError("");
  };

  useEffect(() => {
    setAdvancementStep("choose");
    setAdvancementConfirmed(false);
    setAdvancementPreview(undefined);
    previewAttemptKeyRef.current = "";
    commitAttemptKeyRef.current = "";
  }, [hitPointMode, trainingChoices, abilityAllocations, weaponMasteryChoices, activeSpellChoices]);

  const setAbilityAllocation = (ability: string, rawAmount: string) => {
    const amount = Math.max(0, Math.floor(Number(rawAmount) || 0));
    setAbilityAllocations((current) => {
      const next = { ...current };
      if (amount === 0) delete next[ability];
      else next[ability] = amount;
      return next;
    });
  };

  const toggleWeaponMastery = (weaponId: string, selected: boolean) => {
    setWeaponMasteryChoices((previous) => {
      const current = previous ?? weaponMasteryChoices;
      if (!selected) return current.filter((candidate) => candidate !== weaponId);
      if (current.includes(weaponId) || current.length >= (weaponMastery?.requiredCount ?? 0)) return current;
      return [...current, weaponId];
    });
  };

  const setActiveSpellChoices = (next: Partial<AdvancementSpellChoicesState>) => {
    if (!activeSpellPathKey) return;
    setSpellChoicesByPath((current) => ({
      ...current,
      [activeSpellPathKey]: { ...emptyAdvancementSpellChoices, ...current[activeSpellPathKey], ...next }
    }));
  };

  const changeBook = (wizardSpellbookAdditions: string[], wizardSpellbookRecovery: string[], prepared = activeSpellChoices.preparedSpellIds) => {
    const book = new Set([...existingSpellbookIds, ...wizardSpellbookRecovery, ...wizardSpellbookAdditions]);
    for (const free of alwaysPreparedSpellIds) book.delete(free);
    setActiveSpellChoices({ wizardSpellbookAdditions, wizardSpellbookRecovery, preparedSpellIds: prepared.filter((id) => book.has(id)) });
    setInvalidatedChoiceMessages([]);
  };

  const selectedChoices = (): AdvancementChoicePayload => ({
    ...(requiresHitPointMode && hitPointMode ? { hitPointMode } : {}),
    ...(advancementMode === "multiclass" ? { multiclassInto: selectedMulticlass } : {}),
    ...trainingChoices,
    fightingStyle: style?.id,
    ...(selectedSubclass ? { subclassId: selectedSubclass.id } : {}),
    ...(weaponMastery?.requiresSelection ? { weaponMasteryChoices: [...weaponMasteryChoices] } : {}),
    ...(selectedFeat ? { featId: selectedFeat.id, abilityChoices: { ...abilityAllocations } } : {}),
    ...advancementSpellChoicePayload(activeSpellPath, activeSpellChoices.preparedSpellIds, activeSpellChoices.wizardSpellbookAdditions, activeSpellChoices.cantripIds, activeSpellChoices.wizardSpellbookRecovery)
  });

  const focusChoiceField = (field: AdvancementChoiceField | undefined) => {
    const target = field === "option" ? optionRef.current
      : field === "hitPoints" ? hitPointsRef.current
        : field === "multiclass" ? multiclassRef.current
          : field === "subclass" ? subclassRef.current
            : field === "skills" ? skillsRef.current
            : field === "fightingStyle" ? fightingStyleRef.current
            : field === "weaponMastery" ? weaponMasteryRef.current
              : field === "feat" ? featRef.current
                : field === "abilityChoices" ? abilityChoicesRef.current
                  : field === "cantrips" ? cantripsRef.current
                  : field === "preparedSpells" ? preparedSpellsRef.current
                    : field === "spellbookRecovery" ? recoveryRef.current
                    : field === "spellbookAdditions" ? spellbookAdditionsRef.current
                  : undefined;
    window.requestAnimationFrame(() => target?.focus());
  };

  const clearInvalidatedChoices = (fields: AdvancementChoiceField[]) => {
    if (fields.includes("option")) setAdvancementOptionId(props.advancementOptions[0]?.id ?? "");
    if (fields.includes("hitPoints")) setHitPointMode("");
    if (fields.includes("multiclass")) choosePath("multiclass");
    if (fields.includes("subclass")) setSelectedSubclassId("");
    if (fields.includes("skills")) setTrainingChoices((previous) => ({ ...previous, skillExpertiseChoices: undefined, bonusSkillChoices: undefined }));
    if (fields.includes("fightingStyle")) setTrainingChoices((previous) => ({ ...previous, fightingStyle: undefined }));
    if (fields.includes("weaponMastery")) setWeaponMasteryChoices([]);
    if (fields.includes("feat")) setSelectedFeatId("");
    if (fields.includes("abilityChoices") || fields.includes("feat")) setAbilityAllocations({});
    if (fields.includes("cantrips")) setActiveSpellChoices({ cantripIds: [] });
    if (fields.includes("spellbookAdditions") || fields.includes("spellbookRecovery")) {
      changeBook(fields.includes("spellbookAdditions") ? [] : activeSpellChoices.wizardSpellbookAdditions,
        fields.includes("spellbookRecovery") ? [] : activeSpellChoices.wizardSpellbookRecovery,
        fields.includes("preparedSpells") ? [] : activeSpellChoices.preparedSpellIds);
    } else if (fields.includes("preparedSpells")) setActiveSpellChoices({ preparedSpellIds: [] });
  };

  const resumePendingAdvancement = async () => {
    const pending = props.pendingAdvancement;
    if (!pending || previewingRef.current) return;
    const request = recordValue(pending.request);
    const requestedOptionId = stringValue(request.optionId) ?? props.advancementOptions[0]?.id ?? "";
    const requestedClassName = stringValue(request.className) ?? "";
    const requestedTraining: AdvancementTrainingSelection = {
      multiclassSkillId: stringValue(request.multiclassSkillId),
      skillExpertiseChoices: stringArrayValue(request.skillExpertiseChoices),
      bonusSkillChoices: stringArrayValue(request.bonusSkillChoices),
      multiclassToolId: stringValue(request.multiclassToolId),
      fightingStyle: stringValue(request.fightingStyle),
    };
    const requestedFeatId = stringValue(request.featId) ?? "";
    const requestedSubclassId = stringValue(request.subclassId) ?? "";
    const requestedHitPointMode = request.hitPointMode === "fixed" || request.hitPointMode === "roll" ? request.hitPointMode : "";
    const requestedWeaponMasteryChoices = Array.isArray(request.weaponMasteryChoices)
      ? request.weaponMasteryChoices.filter((weaponId): weaponId is string => typeof weaponId === "string" && Boolean(weaponId.trim()))
      : [];
    const requestedCantripIds = stringArrayValue(request.classCantripChoices) ?? [];
    const requestedPreparedSpellChoices = stringArrayValue(request.classPreparedSpellChoices) ?? [];
    const requestedRecovery = stringArrayValue(request.wizardSpellbookRecovery) ?? [];
    const requestedWizardSpellbookAdditions = stringArrayValue(request.wizardSpellbookAdditions) ?? [];
    const requestedSpellClassName = requestedClassName || props.advancementClassName || "";
    const requestedSpellClassLevel = requestedClassName
      ? props.multiclassOptions.find((option) => option.className.toLowerCase() === requestedClassName.toLowerCase())?.nextClassLevel
      : props.nextClassLevel;
    const requestedSpellPath = advancementSpellPathFor(props.spellAdvancementPaths ?? [], requestedSpellClassName, requestedSpellClassLevel);
    const requestedAbilityChoices = Object.fromEntries(
      Object.entries(recordValue(request.abilityChoices)).flatMap(([ability, amount]) =>
        typeof amount === "number" && Number.isInteger(amount) && amount > 0 ? [[ability, amount]] : []
      )
    );
    if (requestedOptionId) setAdvancementOptionId(requestedOptionId);
    setAdvancementMode(requestedClassName ? "multiclass" : "level");
    setSelectedMulticlass(requestedClassName);
    setSelectedFeatId(requestedFeatId);
    setSelectedSubclassId(requestedSubclassId);
    setHitPointMode(requestedHitPointMode);
    setAbilityAllocations(requestedAbilityChoices);
    setTrainingChoices(requestedTraining);
    setWeaponMasteryChoices(requestedWeaponMasteryChoices.length ? requestedWeaponMasteryChoices : undefined);
    if (requestedSpellPath) {
      setSpellChoicesByPath((current) => ({ ...current, [advancementSpellPathKey(requestedSpellPath)]: { preparedSpellIds: requestedPreparedSpellChoices, wizardSpellbookAdditions: requestedWizardSpellbookAdditions, wizardSpellbookRecovery: requestedRecovery, cantripIds: requestedCantripIds } }));
    }
    setAdvancementError("");
    setAdvancementConfirmed(false);
    setAdvancementPreview(undefined);
    setAdvancementStep("choose");
    if (stalePending || pending.status !== "ready" || !pending.preparedPreviewKey || !props.onPreviewActor) return;
    previewingRef.current = true;
    setPreviewing(true);
    const generation = requestGenerationRef.current;
    previewAttemptKeyRef.current = pending.preparedPreviewKey;
    try {
      const preview = await props.onPreviewActor(requestedOptionId || undefined, {
        ...(requestedFeatId ? { featId: requestedFeatId } : {}),
        ...(Object.keys(requestedAbilityChoices).length > 0 ? { abilityChoices: requestedAbilityChoices } : {}),
        ...(requestedClassName ? { multiclassInto: requestedClassName } : {}),
        ...requestedTraining,
        ...(requestedSubclassId ? { subclassId: requestedSubclassId } : {}),
        ...(requestedWeaponMasteryChoices.length > 0 ? { weaponMasteryChoices: requestedWeaponMasteryChoices } : {}),
        ...(requestedHitPointMode ? { hitPointMode: requestedHitPointMode } : {}),
        ...advancementSpellChoicePayload(requestedSpellPath, requestedPreparedSpellChoices, requestedWizardSpellbookAdditions, requestedCantripIds, requestedRecovery)
      }, pending.preparedPreviewKey);
      if (generation !== requestGenerationRef.current) return;
      setAdvancementPreview(preview);
      setAdvancementStep("review");
      if (preview.status !== "ready") setAdvancementError(preview.blockers[0]?.message ?? "Saved advancement is no longer ready.");
    } catch (error) {
      if (generation !== requestGenerationRef.current) return;
      setAdvancementError(errorMessage(error));
    } finally {
      if (generation === requestGenerationRef.current) {
        previewingRef.current = false;
        setPreviewing(false);
      }
    }
  };

  const cancelPendingAdvancement = async () => {
    const pending = props.pendingAdvancement;
    if (!pending || !props.onCancelPendingAdvancement || cancellingPending) return;
    setCancellingPending(true);
    const generation = requestGenerationRef.current;
    setAdvancementError("");
    try {
      await props.onCancelPendingAdvancement(pending);
      if (generation !== requestGenerationRef.current) return;
      setAdvancementPreview(undefined);
      setAdvancementStep("choose");
      setAdvancementConfirmed(false);
      previewAttemptKeyRef.current = "";
      commitAttemptKeyRef.current = "";
    } catch (error) {
      if (generation !== requestGenerationRef.current) return;
      setAdvancementError(errorMessage(error));
      props.onRetryLoad?.();
    } finally {
      if (generation === requestGenerationRef.current) setCancellingPending(false);
    }
  };

  const reviewAdvancement = async () => {
    if (previewingRef.current || !selectedAdvancementOption || !advancementReadyToReview) return;
    setAdvancementError("");
    setAdvancementConfirmed(false);
    if (!props.onPreviewActor) {
      setAdvancementStep("review");
      return;
    }
    previewingRef.current = true;
    setPreviewing(true);
    const generation = requestGenerationRef.current;
    const idempotencyKey = previewAttemptKeyRef.current || `advancement-preview:${browserUuid()}`;
    previewAttemptKeyRef.current = idempotencyKey;
    try {
      const preview = await props.onPreviewActor(selectedAdvancementOption.id, selectedChoices(), idempotencyKey);
      if (generation !== requestGenerationRef.current) return;
      setAdvancementPreview(preview);
      setAdvancementStep("review");
      if (preview.status !== "ready") {
        const blocker = preview.blockers[0];
        setAdvancementError(blocker?.message ?? preview.serverRolls[0]?.reason ?? "Advancement is not ready to commit.");
        focusChoiceField(advancementChoiceFieldForPath(blocker?.path ?? ""));
      }
    } catch (error) {
      if (generation !== requestGenerationRef.current) return;
      setAdvancementError(errorMessage(error));
    } finally {
      if (generation === requestGenerationRef.current) {
        previewingRef.current = false;
        setPreviewing(false);
      }
    }
  };

  const saveAdvancementDraft = async () => {
    if (previewingRef.current || !props.onPreviewActor || !props.actor || !props.canAdvanceActor || !selectedAdvancementOption) return;
    previewingRef.current = true;
    setPreviewing(true);
    setAdvancementError("");
    setAdvancementConfirmed(false);
    const generation = requestGenerationRef.current;
    const idempotencyKey = `advancement-draft:${browserUuid()}`;
    try {
      const draft = await props.onPreviewActor(selectedAdvancementOption.id, selectedChoices(), idempotencyKey);
      if (generation !== requestGenerationRef.current) return;
      setAdvancementPreview(draft);
      setAdvancementStep("choose");
      if (draft.draft?.pendingAdvancement) {
        setAdvancementError(`${draft.blockers[0]?.message ?? "Choices are incomplete."} Draft saved.`);
      } else {
        setAdvancementError(draft.blockers[0]?.message ?? "This advancement cannot be saved until its invalid choices are corrected.");
      }
      focusChoiceField(advancementChoiceFieldForPath(draft.blockers[0]?.path ?? ""));
    } catch (error) {
      if (generation !== requestGenerationRef.current) return;
      setAdvancementError(`${errorMessage(error)} Your advancement choices are preserved; retry when ready.`);
    } finally {
      if (generation === requestGenerationRef.current) {
        previewingRef.current = false;
        setPreviewing(false);
      }
    }
  };

  const submitAdvancement = async () => {
    if (advancingRef.current || !selectedAdvancementOption) return;
    if (!advancementReadyToReview || (props.onPreviewActor && (advancementPreview?.status !== "ready" || !advancementPreview.preparation))) return;
    const choices: AdvancementChoicePayload = {
      ...selectedChoices(),
      ...(advancementPreview?.preparation?.preparedPreviewKey || advancementPreview?.preparation?.idempotencyKey
        ? { preparedPreviewKey: advancementPreview.preparation.preparedPreviewKey ?? advancementPreview.preparation.idempotencyKey }
        : {}),
      idempotencyKey: commitAttemptKeyRef.current || `advancement-commit:${browserUuid()}`
    };
    commitAttemptKeyRef.current = choices.idempotencyKey!;
    advancingRef.current = true;
    setAdvancing(true);
    const generation = requestGenerationRef.current;
    setAdvancementError("");
    try {
      await props.onAdvanceActor(selectedAdvancementOption.id, choices);
      if (generation !== requestGenerationRef.current) return;
      setAdvancementStep("choose");
      setAdvancementConfirmed(false);
      setSelectedFeatId("");
      setSelectedMulticlass("");
      setSelectedSubclassId("");
      setHitPointMode("");
      setAbilityAllocations({});
      setWeaponMasteryChoices(undefined);
      setTrainingChoices({});
      setSpellChoicesByPath({});
      setAdvancementPreview(undefined);
      previewAttemptKeyRef.current = "";
      commitAttemptKeyRef.current = "";
    } catch (error) {
      if (generation !== requestGenerationRef.current) return;
      if (isStaleWriteError(error) && props.onPreviewActor) {
        commitAttemptKeyRef.current = "";
        previewAttemptKeyRef.current = `advancement-preview:${browserUuid()}`;
        setAdvancementConfirmed(false);
        try {
          const refreshed = await props.onPreviewActor(selectedAdvancementOption.id, selectedChoices(), previewAttemptKeyRef.current);
          if (generation !== requestGenerationRef.current) return;
          const invalidatedFields = invalidatedAdvancementChoiceFields(refreshed.blockers);
          setAdvancementPreview(refreshed);
          if (invalidatedFields.length > 0) {
            clearInvalidatedChoices(invalidatedFields);
            setInvalidatedChoiceMessages(refreshed.blockers.map((blocker) => blocker.message));
            setAdvancementStep("choose");
            setAdvancementError("The actor changed. Invalid choices were removed; your other choices are preserved. Correct the highlighted field and review again.");
            focusChoiceField(invalidatedFields[0]);
          } else {
            setInvalidatedChoiceMessages([]);
            setAdvancementStep("review");
            setAdvancementError("The actor changed. The exact preview was refreshed; review the updated diff before retrying.");
          }
          await props.onRefreshActor?.();
        } catch (refreshError) {
          setAdvancementError(`The actor changed. Your choices are preserved, but the refreshed review failed: ${errorMessage(refreshError)}`);
        }
      } else {
        setAdvancementError(`${errorMessage(error)} Your advancement choices are preserved; retry when ready.`);
      }
    } finally {
      if (generation === requestGenerationRef.current) {
        advancingRef.current = false;
        setAdvancing(false);
      }
    }
  };

  return (
    <>
      <section className="operator-section content-import-form" aria-label="Actor advancement choices">
        <div className="operator-heading">
          <div className="section-title">Advancement</div>
          <strong>{formatNumber(props.advancementOptions.length)} choices</strong>
        </div>
        {initial && <p className="creator-note">From your plan · {initial.className} with fixed Hit Points. Complete any remaining choices, then review the exact changes.</p>}
        {props.loadError && (
          <div className="lore-load-state error" role="alert" aria-label="Advancement load failed">
            <strong>Advancement could not be refreshed</strong>
            <span>{props.loadError} Existing choices and any saved draft remain available.</span>
            {props.onRetryLoad && <button className="ghost-button small" type="button" onClick={props.onRetryLoad}>Retry advancement load</button>}
          </div>
        )}
        {props.pendingAdvancement && (
          <div className="operator-item admin-item" role="status" aria-label="Saved advancement">
            <strong>{stalePending ? "Sheet changed since this advancement was saved" : props.pendingAdvancement.status === "ready" ? "Saved advancement ready for review" : "Saved advancement draft"}</strong>
            <p>{stalePending ? "Resume your choices for a new review or cancel the saved advancement. Your sheet and local plan will stay unchanged."
              : props.pendingAdvancement.status === "ready" ? "Resume the exact server-prepared result before committing it." : "Resume your saved choices and finish the missing decisions."}</p>
            <div className="admin-actions">
              <button className="ghost-button small" type="button" disabled={!canEdit} onClick={() => void resumePendingAdvancement()}>
                {previewing ? "Resuming..." : "Resume saved advancement"}
              </button>
              {props.onCancelPendingAdvancement && (
                <button className="ghost-button small danger" type="button" disabled={!canEdit} onClick={() => void cancelPendingAdvancement()}>
                  {cancellingPending ? "Cancelling..." : "Cancel saved advancement"}
                </button>
              )}
            </div>
          </div>
        )}
        {props.advancementOptions.length === 0 ? (
          <div className="empty-state compact" role={props.loadState === "loading" ? "status" : undefined}>{props.loadState === "loading" ? "Loading advancement choices..." : props.loadError ? "Retry the advancement load without losing the current actor context." : "No advancement choices are available for this actor."}</div>
        ) : (
          <>
            <label>
              <span>Choice</span>
              <select ref={optionRef} aria-label="Advancement option" aria-invalid={invalidFields.includes("option")} aria-describedby={invalidFields.includes("option") ? "advancement-error" : undefined} value={selectedAdvancementOption?.id ?? ""} disabled={!canEdit} onChange={(event) => { setAdvancementOptionId(event.target.value); setInvalidatedChoiceMessages([]); }}>
                {props.advancementOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="admin-meta">
              <span>{selectedAdvancementOption?.summary ?? "No advancement selected"}</span>
              {selectedAdvancementOption && <span>next {formatNumber(selectedAdvancementOption.nextValue)}</span>}
            </div>
            {props.multiclassOptions.length > 0 && (
              <div className="segmented-control" role="group" aria-label="Advancement type">
                <button className={advancementMode === "level" ? "active" : ""} type="button" disabled={!canEdit} onClick={() => choosePath("level")}>Level up class</button>
                <button className={advancementMode === "multiclass" ? "active" : ""} type="button" disabled={!canEdit} onClick={() => choosePath("multiclass", selectedMulticlass)}>Multiclass</button>
              </div>
            )}
            {advancementMode === "multiclass" && (
              <label>
                <span>Add a level in</span>
                <select ref={multiclassRef} aria-label="Multiclass into" aria-invalid={invalidFields.includes("multiclass")} aria-describedby={invalidFields.includes("multiclass") ? "advancement-error" : undefined} value={selectedMulticlass} disabled={!canEdit} onChange={(event) => choosePath("multiclass", event.target.value)}>
                  <option value="">Select a class</option>
                  {props.multiclassOptions.map((option) => (
                    <option key={option.className} value={option.className} disabled={!option.eligible}>
                      {option.className} level {formatNumber(option.nextClassLevel)}{option.grantsFeat ? " - feat/ASI" : ""}{option.eligible ? "" : " (ineligible)"}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {advancementMode === "multiclass" && props.multiclassOptions.some((option) => !option.eligible) && (
              <details>
                <summary>Multiclass requirements</summary>
                {props.multiclassOptions.filter((option) => !option.eligible).map((option) => (
                  <p key={option.className}><strong>{option.className}</strong> · {option.reasons.join(" ")}</p>
                ))}
                <small>Continue a class you already hold, or raise the required scores before adding a new class.</small>
              </details>
            )}
            {advancementMode === "multiclass" && selectedMulticlass && (
              <div className="admin-meta">
                <span>{selectedMulticlassOption?.eligible ? `Adds ${selectedMulticlass} level ${formatNumber(selectedMulticlassOption.nextClassLevel)}. Proficiency uses your total level.` : selectedMulticlassOption?.reasons[0] ?? "Ineligible"}</span>
              </div>
            )}
            {training && <MulticlassTraining training={training} selection={trainingChoices} disabled={!canEdit} onChange={setTrainingChoices} />}
            {styles && <FightingStyleChoice className={activeClassName} styles={styles} disabled={!canEdit}
              selectRef={fightingStyleRef} invalid={invalidFields.includes("fightingStyle")} value={trainingChoices.fightingStyle}
              onChange={(fightingStyle) => { setTrainingChoices({ ...trainingChoices, fightingStyle }); setInvalidatedChoiceMessages([]); }} />}
            {pathRequiresSubclass && (
              <label className="advancement-subclass-choice">
                <span>Subclass for {activeClassName}</span>
                <select ref={subclassRef} aria-label="Advancement subclass" aria-invalid={invalidFields.includes("subclass")} aria-describedby={invalidFields.includes("subclass") ? "advancement-error" : undefined} value={selectedSubclassId} disabled={!canEdit || activeSubclassOptions.length === 0} onChange={(event) => { setSelectedSubclassId(event.target.value); setInvalidatedChoiceMessages([]); }}>
                  <option value="">Select a subclass</option>
                  {activeSubclassOptions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                </select>
              </label>
            )}
            {selectedSubclass && (
              <div className="advancement-subclass-summary" role="status">
                <strong>{selectedSubclass.name}</strong>
                <span>{selectedSubclass.summary ?? `Selects the ${selectedSubclass.name} subclass for ${selectedSubclass.className}.`}</span>
                {selectedSubclass.featureNames?.length ? <small>Class-aware grants in this review: {selectedSubclass.featureNames.join(", ")}</small> : <small>Class-aware feature and always-prepared spell grants appear in the exact server preview before commit.</small>}
                {selectedSubclass.alwaysPreparedSpells?.length ? <small>Always prepared: {selectedSubclass.alwaysPreparedSpells.join(", ")}. Other prepared spells remain managed from the sheet after advancement.</small> : <small>Later spell preparation remains available from the character sheet after advancement.</small>}
              </div>
            )}
            <AdvancementSkills grant={skills?.grant} selection={trainingChoices} disabled={!canEdit}
              invalid={invalidFields.includes("skills")} firstRef={skillsRef}
              onChange={(choices) => { setTrainingChoices({ ...trainingChoices, ...choices }); setInvalidatedChoiceMessages([]); }} />
            {activeSpellPath && (
              <AdvancementSpellChoices
                key={activeSpellPathKey}
                path={activeSpellPath}
                cantripIds={activeSpellChoices.cantripIds}
                firstCantripRef={cantripsRef}
                invalidCantrips={invalidFields.includes("cantrips")}
                onCantripIdsChange={(cantripIds) => { setActiveSpellChoices({ cantripIds }); setInvalidatedChoiceMessages([]); }}
                preparedSpellIds={activeSpellChoices.preparedSpellIds}
                wizardSpellbookAdditions={activeSpellChoices.wizardSpellbookAdditions}
                wizardSpellbookRecovery={activeSpellChoices.wizardSpellbookRecovery}
                firstRecoveryRef={recoveryRef}
                invalidRecovery={invalidFields.includes("spellbookRecovery")}
                existingSpellbookIds={existingSpellbookIds}
                alwaysPreparedSpellIds={alwaysPreparedSpellIds}
                canChoose={canEdit}
                invalidPrepared={invalidFields.includes("preparedSpells")}
                invalidSpellbook={invalidFields.includes("spellbookAdditions")}
                firstPreparedRef={preparedSpellsRef}
                firstSpellbookRef={spellbookAdditionsRef}
                onPreparedSpellIdsChange={(preparedSpellIds) => { setActiveSpellChoices({ preparedSpellIds }); setInvalidatedChoiceMessages([]); }}
                onWizardSpellbookChange={changeBook}
              />
            )}
            {requiresHitPointMode && (
              <fieldset className="advancement-choice-fieldset">
                <legend>Hit point increase</legend>
                <label>
                  <input ref={hitPointsRef} aria-invalid={invalidFields.includes("hitPoints")} aria-describedby={invalidFields.includes("hitPoints") ? "advancement-error" : undefined} type="radio" name="advancement-hit-point-mode" value="fixed" checked={hitPointMode === "fixed"} disabled={!canEdit} onChange={() => { setHitPointMode("fixed"); setInvalidatedChoiceMessages([]); }} />
                  <span><strong>Fixed average</strong><small>Use the class's reliable fixed increase.</small></span>
                </label>
                <label>
                  <input type="radio" name="advancement-hit-point-mode" value="roll" checked={hitPointMode === "roll"} disabled={!canEdit} onChange={() => { setHitPointMode("roll"); setInvalidatedChoiceMessages([]); }} />
                  <span><strong>Roll on server</strong><small>Roll the class hit die authoritatively when submitted.</small></span>
                </label>
              </fieldset>
            )}
            {weaponMastery?.requiresSelection && (
              <fieldset className="advancement-ability-allocation" aria-label="Weapon Mastery choices">
                <legend>Choose exactly {formatNumber(weaponMastery.requiredCount)} Weapon Mastery weapon{weaponMastery.requiredCount === 1 ? "" : "s"}</legend>
                <div className="advancement-ability-grid">
                  {weaponMastery.options.map((option, optionIndex) => {
                    const selected = weaponMasteryChoices.includes(option.id);
                    return (
                      <label key={option.id}>
                        <input
                          ref={optionIndex === 0 ? weaponMasteryRef : undefined}
                          aria-label={`${option.name} Weapon Mastery`}
                          aria-invalid={invalidFields.includes("weaponMastery")}
                          aria-describedby={invalidFields.includes("weaponMastery") ? "advancement-error" : undefined}
                          type="checkbox"
                          checked={selected}
                          disabled={!canEdit || (!selected && weaponMasteryChoices.length >= weaponMastery.requiredCount)}
                          onChange={(event) => { toggleWeaponMastery(option.id, event.target.checked); setInvalidatedChoiceMessages([]); }}
                        />
                        <span>{option.name} <small>{titleCaseLabel(option.mastery)}</small></span>
                      </label>
                    );
                  })}
                </div>
                <p className={weaponMasteryStatus.complete ? "advancement-choice-status complete" : "advancement-choice-status"} role="status">
                  {weaponMasteryStatus.complete
                    ? `${formatNumber(weaponMasteryStatus.selectedCount)} of ${formatNumber(weaponMasteryStatus.requiredCount)} Weapon Mastery weapons selected.`
                    : weaponMasteryStatus.error}
                </p>
              </fieldset>
            )}
            {pathGrantsFeat && (
              <label>
                <span>Feat or Ability Score Improvement</span>
                <select ref={featRef} aria-label="Advancement feat" aria-invalid={invalidFields.includes("feat")} aria-describedby={invalidFields.includes("feat") ? "advancement-error" : undefined} value={selectedFeatId} disabled={!canEdit || activeFeats.length === 0} onChange={(event) => { setSelectedFeatId(event.target.value); setAbilityAllocations({}); setInvalidatedChoiceMessages([]); }}>
                  <option value="">Select a feat or ASI</option>
                  {activeFeats.map((feat) => (
                    <option key={feat.id} value={feat.id}>{feat.name}{feat.source && feat.source !== "SRD 5.2.1" ? ` · ${feat.source}` : ""}</option>
                  ))}
                </select>
              </label>
            )}
            {selectedFeat && (
              <div className="advancement-feat-summary">
                <strong>{selectedFeat.name}</strong>
                <span>{selectedFeat.summary}</span>
              </div>
            )}
            {selectedFeat && allocationStatus && allocationStatus.abilityPoints > 0 && (
              <fieldset className="advancement-ability-allocation">
                <legend>Allocate exactly {formatNumber(allocationStatus.abilityPoints)} ability point{allocationStatus.abilityPoints === 1 ? "" : "s"}</legend>
                <div className="advancement-ability-grid">
                  {allocationStatus.allowedAbilities.map((ability, abilityIndex) => {
                    const currentScore = numericValue(recordValue(props.actor?.data.attributes)[ability], 10);
                    const availableIncrease = Math.max(0, Math.min(allocationStatus.abilityPoints, allocationStatus.maximumScore - currentScore));
                    return (
                      <label key={ability}>
                        <span>{titleCaseLabel(ability)} <small>{formatNumber(currentScore)} / {formatNumber(allocationStatus.maximumScore)}</small></span>
                        <input ref={abilityIndex === 0 ? abilityChoicesRef : undefined} aria-label={`${titleCaseLabel(ability)} ability points`} aria-invalid={invalidFields.includes("abilityChoices")} aria-describedby={invalidFields.includes("abilityChoices") ? "advancement-error" : undefined} type="number" inputMode="numeric" min={0} max={availableIncrease} step={1} value={abilityAllocations[ability] ?? 0} disabled={!canEdit || availableIncrease === 0} onChange={(event) => { setAbilityAllocation(ability, event.target.value); setInvalidatedChoiceMessages([]); }} />
                      </label>
                    );
                  })}
                </div>
                <p className={allocationStatus.complete ? "advancement-choice-status complete" : "advancement-choice-status"} role="status">
                  {allocationStatus.complete ? `${formatNumber(allocationStatus.pointsSpent)} of ${formatNumber(allocationStatus.abilityPoints)} points allocated.` : allocationStatus.error}
                </p>
              </fieldset>
            )}
            {advancementBlockingMessage && <p className="advancement-choice-status" role="status">{advancementBlockingMessage}</p>}
            {invalidatedChoiceMessages.length > 0 && <div className="lore-load-state error" role="alert" aria-label="Invalidated advancement choices"><strong>Choices changed</strong><ul>{invalidatedChoiceMessages.map((message) => <li key={message}>{message}</li>)}</ul></div>}
            {advancementError && <div id="advancement-error" className="lore-load-state error" role="alert">{advancementError}</div>}
            <div className="button-row">
              <button className="ghost-button" type="button" disabled={!advancementReadyToReview || !canEdit} onClick={() => void reviewAdvancement()}>
                <Eye size={14} /> {previewing ? "Preparing review..." : advancementError ? "Retry advancement review" : "Review advancement"}
              </button>
              {props.actor?.systemId === "dnd-5e-srd" && props.onPreviewActor && advancementBlockingMessage && (
                <button className="ghost-button" type="button" disabled={!canEdit || !selectedAdvancementOption} onClick={() => void saveAdvancementDraft()}>
                  {previewing ? "Saving draft..." : "Save advancement draft"}
                </button>
              )}
              {advancementStep === "review" && (
                <button className="ghost-button" type="button" onClick={() => setAdvancementStep("choose")}>
                  <ChevronLeft size={14} /> Back to choice
                </button>
              )}
            </div>
            {advancementStep === "review" && selectedAdvancementOption && (
              <div className="asset-pressure-list" role="region" aria-label="Advancement review step">
                <div className="operator-row tool-call-row">
                  <span>Actor</span>
                  <strong>{props.actor?.name ?? "No actor"}</strong>
                </div>
                <div className="operator-row tool-call-row">
                  <span>Advancement</span>
                  <strong>{selectedAdvancementOption.name}</strong>
                </div>
                <div className="operator-row tool-call-row">
                  <span>Mode</span>
                  <strong>{advancementMode === "multiclass" ? `Multiclass into ${selectedMulticlass}` : "Level up class"}</strong>
                </div>
                {requiresHitPointMode && (
                  <div className="operator-row tool-call-row">
                    <span>Hit points</span>
                    <strong>{hitPointMode === "roll" ? "Server roll" : "Fixed average"}</strong>
                  </div>
                )}
                {styles && <div className="operator-row tool-call-row">
                  <span>Fighting Style</span>
                  <strong>{style?.name ?? "Review with GM"}</strong>
                </div>}
                {skills?.grant && <div className="operator-row tool-call-row">
                  <span>{skills.grant.title}</span>
                  <strong>{trainingChoices[skills.grant.field]?.map(titleCaseLabel).join(", ") || "Review with GM"}</strong>
                </div>}
                {training && (trainingChoices.multiclassSkillId || trainingChoices.multiclassToolId) && (
                  <div className="operator-row tool-call-row">
                    <span>New proficiencies</span>
                    <strong>{[trainingChoices.multiclassSkillId, trainingChoices.multiclassToolId].filter((id): id is string => !!id).map(titleCaseLabel).join(", ")}</strong>
                  </div>
                )}
                {weaponMastery?.requiresSelection && (
                  <div className="operator-row tool-call-row">
                    <span>Weapon Mastery</span>
                    <strong>{weaponMasteryChoices.map((weaponId) => weaponMastery.options.find((option) => option.id === weaponId)?.name ?? weaponId).join(", ")}</strong>
                  </div>
                )}
                {selectedFeat && (
                  <div className="operator-row tool-call-row">
                    <span>Feat / ASI</span>
                    <strong>{selectedFeat.name}</strong>
                  </div>
                )}
                {selectedSubclass && (
                  <div className="operator-row tool-call-row">
                    <span>Subclass</span>
                    <strong>{selectedSubclass.name}</strong>
                  </div>
                )}
                {activeSpellPath && (
                  <div className="operator-row tool-call-row">
                    <span>{activeSpellPath.className} spell choices</span>
                    <strong>{formatNumber(activeSpellChoices.preparedSpellIds.length)}/{formatNumber(activeSpellPath.preparedSpellCapacity)} prepared{activeSpellPath.spellbookAdditions > 0 ? ` · ${formatNumber(activeSpellChoices.wizardSpellbookAdditions.length)}/${formatNumber(activeSpellPath.spellbookAdditions)} spellbook additions` : ""}</strong>
                  </div>
                )}
                {activeSpellPath?.cantrips && (
                  <div className="operator-row tool-call-row">
                    <span>New cantrips</span>
                    <strong>{spellNames(reviewedSpellPlan?.cantripIds ?? activeSpellChoices.cantripIds) || "None selected · GM to handle"}</strong>
                  </div>
                )}
                {reviewedSpellPlan && (
                  <div className="advancement-preview-diff" aria-label="Reviewed spell advancement">
                    <div className="operator-row tool-call-row"><span>Spellcasting</span><strong>{reviewedSpellPlan.className} level {formatNumber(reviewedSpellPlan.classLevel)} · {titleCaseLabel(reviewedSpellPlan.spellcastingAbility)}</strong></div>
                    <div className="operator-row tool-call-row"><span>Prepared spells</span><strong>{spellNames(reviewedSpellPlan.preparedSpellIds)}</strong></div>
                    {reviewedSpellPlan.alwaysPreparedSpellIds?.length ? (
                      <div className="operator-row tool-call-row"><span>Always prepared</span>
                        <strong>{spellNames(reviewedSpellPlan.alwaysPreparedSpellIds)}</strong>
                      </div>
                    ) : null}
                    {reviewedSpellPlan.wizardSpellbookRecovery && <div className="operator-row tool-call-row"><span>Restored spells</span><strong>{spellNames(reviewedSpellPlan.wizardSpellbookRecovery)}</strong></div>}
                    {reviewedSpellPlan.wizardSpellbookAdditions.length > 0 && <div className="operator-row tool-call-row"><span>Spellbook additions</span><strong>{spellNames(reviewedSpellPlan.wizardSpellbookAdditions)}</strong></div>}
                    <div className="operator-row tool-call-row"><span>Spells in this update</span><strong>{formatNumber(reviewedSpellPlan.materializedSpellIds.length)}</strong></div>
                  </div>
                )}
                {allocationStatus && allocationStatus.abilityPoints > 0 && (
                  <div className="operator-row tool-call-row">
                    <span>Ability increases</span>
                    <strong>{Object.entries(abilityAllocations).map(([ability, amount]) => `${titleCaseLabel(ability)} +${formatNumber(amount)}`).join(", ")}</strong>
                  </div>
                )}
                <div className="operator-row tool-call-row">
                  <span>Next value</span>
                  <strong>{formatNumber(selectedAdvancementOption.nextValue)}</strong>
                </div>
                <div className="operator-row tool-call-row">
                  <span>Review</span>
                  <strong>{selectedAdvancementOption.summary}</strong>
                </div>
                {advancementPreview?.preparation?.advancementRoll && (
                  <div className="operator-row tool-call-row">
                    <span>Server Hit Point roll</span>
                    <strong>{advancementPreview.preparation.advancementRoll.formula} = {formatNumber(advancementPreview.preparation.advancementRoll.total)}</strong>
                  </div>
                )}
                {advancementPreview && advancementPreview.changes.length > 0 && (
                  <div className="advancement-preview-diff" aria-label="Proposed advancement changes">
                    {advancementPreview.changes.map((change) => (
                      <div className="operator-row tool-call-row" key={`${change.path}:${change.operation}`}>
                        <span>{advancementPreviewPath(change.path)}</span>
                        <strong>{advancementPreviewValue(change.before)} → {advancementPreviewValue(change.after)}</strong>
                        <small>{change.source.rulesVersion} · {change.source.rule}</small>
                      </div>
                    ))}
                  </div>
                )}
                {advancementPreview?.validation.actor.issues.filter((issue) => issue.severity === "warning").map((issue) => (
                  <p className="advancement-choice-status" key={`${issue.path}:${issue.code}`}>{issue.message}</p>
                ))}
                {advancementPreview?.blockers.map((blocker) => (
                  <p className="advancement-choice-status" key={`${blocker.path}:${blocker.code}`}>{blocker.message}</p>
                ))}
                <label className="inline-check">
                  <input aria-label="Confirm advancement review" type="checkbox" checked={advancementConfirmed} disabled={Boolean(props.onPreviewActor && advancementPreview?.status !== "ready")} onChange={(event) => setAdvancementConfirmed(event.target.checked)} />
                  <span>Reviewed the exact proposed changes</span>
                </label>
              </div>
            )}
          </>
        )}
      </section>
      <button className="ghost-button wide" onClick={() => void submitAdvancement()} disabled={!advancementReadyToReview || props.advancementOptions.length === 0 || advancementStep !== "review" || !advancementConfirmed || !canEdit}>
        <RefreshCw size={16} /> {advancing ? "Advancing..." : advancementMode === "multiclass" ? "Multiclass" : advancementLabel}
      </button>
    </>
  );
}

export function advancementPreviewPath(path: string): string {
  const label = path.split("/").filter(Boolean).map(titleCaseLabel).join(" · ");
  return label || "Actor data";
}

export function advancementPreviewValue(value: unknown): string {
  if (value === undefined) return "not set";
  if (value === null) return "none";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return "structured value";
  }
}
