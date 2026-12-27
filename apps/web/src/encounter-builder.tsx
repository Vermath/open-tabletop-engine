import { EmptyState } from "./workspace-states.js";
import type { Actor, Encounter, EncounterMonsterPlacementBatchInput, Scene, Token } from "@open-tabletop/core";
import { FilePlus2, Minus, Plus, Save, Search, Swords, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ApiError, apiDelete, apiGet, apiPatch, apiPost, type CampaignMemberInfo, type EncounterPlanInfo } from "./api.js";
import { builderDraftKey } from "./builder-device-draft.js";
import { DeleteAction, useDeleteConfirmation } from "./delete-confirmation.js";
import { useEncounterDraft } from "./encounter-draft.js";
import { EncounterFormation } from "./encounter-formation.js";
import { defaultFormation, planEncounterStaging, type EncounterStagingPlan } from "./encounter-staging.js";
import { t } from "./i18n.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { rulesSystemLabel, type RulesSystemNames } from "./rules-system-label.js";
import { errorMessage, formatNumber, titleCaseLabel } from "./sheet-format.js";
import { isStaleWriteError, sharedMutationIdempotencyKey, staleDraftPreservedMessage } from "./shared-mutation.js";

export interface EncounterThreatInfo {
  id: string;
  systemId: string;
  name: string;
  summary: string;
  role: string;
  budget: number;
  challengeRating?: string | number;
}

export interface EncounterCompositionInput {
  campaignId: string;
  systemId: string;
  encounterId?: string;
  expectedUpdatedAt: string;
  name: string;
  summary: string;
  difficulty?: string;
  partyActorIds: string[];
  threats: Array<{ id: string; count: number }>;
}

export interface EncounterPartyEligibility {
  eligibleActors: Actor[];
  excludedActors: Actor[];
}

export interface EncounterPartyReadinessItem {
  actor: Actor;
  token?: Token;
  status: "placed" | "missing";
}

export const ENCOUNTER_CATALOG_WINDOW_SIZE = 40;

export interface EncounterCatalogWindow<T> {
  items: T[];
  page: number;
  pageCount: number;
  start: number;
  end: number;
}

/**
 * Keeps the threat catalog DOM bounded even when a system exposes thousands
 * of entries. The complete filtered collection remains available for search
 * and encounter composition; only one keyboard-navigable page is mounted.
 */
export function encounterCatalogWindow<T>(items: T[], requestedPage: number, windowSize = ENCOUNTER_CATALOG_WINDOW_SIZE): EncounterCatalogWindow<T> {
  const safeWindowSize = Math.max(1, Math.floor(windowSize));
  const pageCount = Math.max(1, Math.ceil(items.length / safeWindowSize));
  const page = Math.min(pageCount - 1, Math.max(0, Math.floor(requestedPage)));
  const start = page * safeWindowSize;
  const end = Math.min(items.length, start + safeWindowSize);
  return { items: items.slice(start, end), page, pageCount, start, end };
}

export function encounterPartyReadiness(
  actors: Actor[],
  selectedActorIds: string[],
  activeScene: Scene | undefined,
  sceneTokens: Token[]
): EncounterPartyReadinessItem[] {
  const selectedIds = new Set(selectedActorIds);
  return actors
    .filter((actor) => selectedIds.has(actor.id))
    .map((actor) => {
      const token = activeScene
        ? sceneTokens.find((candidate) => candidate.sceneId === activeScene.id && candidate.actorId === actor.id && candidate.layer !== "map")
        : undefined;
      return { actor, token, status: token ? "placed" as const : "missing" as const };
    });
}

/**
 * Mirrors the encounter API's party contract so the builder never submits
 * actors that its active rules system cannot use for encounter math.
 */
export function encounterPartyEligibility(
  actors: Actor[],
  campaignId: string,
  systemId: string
): EncounterPartyEligibility {
  const eligibleActors: Actor[] = [];
  const excludedActors: Actor[] = [];
  for (const actor of actors) {
    if (actor.campaignId === campaignId && actor.systemId === systemId && actor.type === "character") eligibleActors.push(actor);
    else excludedActors.push(actor);
  }
  return { eligibleActors, excludedActors };
}

export function encounterPartyReadinessLabel(selected: number, missing: number): string {
  if (!selected) return "";
  if (missing === 1) return t("1 selected character needs a token before combat review.");
  if (missing > 1) return t("{0} selected characters need a token before combat review.", formatNumber(missing));
  return selected === 1
    ? t("The selected character is on the scene.")
    : t("All {0} selected characters are on the scene.", formatNumber(selected));
}

export function savedEncountersForSystem(encounters: Encounter[], systemId: string): Encounter[] {
  return encounters
    .filter((encounter) => encounter.systemId === systemId || encounter.systemId === undefined)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export function encounterSearchAnchorId(encounterId: string): string {
  return `campaign-search-encounter-${encodeURIComponent(encounterId)}`;
}

export function encounterThreatCounts(encounter: Pick<Encounter, "threats">): Record<string, number> {
  return Object.fromEntries((encounter.threats ?? []).map((threat) => [threat.id, threat.count]));
}

export function encounterThreatFingerprint(threats: Array<{ id: string; count: number }> | undefined): string {
  return [...(threats ?? [])]
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((threat) => `${threat.id}:${threat.count}`)
    .join("|");
}

// Token placement can change the server revision without changing anything
// the composition editor would overwrite. Other changes need a fresh review.
export function sameEncounterContent(before: Encounter, after: Encounter) {
  return before.id === after.id && before.campaignId === after.campaignId && before.systemId === after.systemId
    && before.name === after.name && before.summary === after.summary && before.difficulty === after.difficulty
    && JSON.stringify(before.partyActorIds) === JSON.stringify(after.partyActorIds)
    && encounterThreatFingerprint(before.threats) === encounterThreatFingerprint(after.threats);
}

export async function persistEncounterComposition(input: EncounterCompositionInput, onReplay?: () => void): Promise<Encounter> {
  const payload = {
    name: input.name.trim() || "New Encounter",
    summary: input.summary,
    difficulty: input.difficulty,
    systemId: input.systemId,
    partyActorIds: input.partyActorIds,
    threats: input.threats,
    expectedUpdatedAt: input.expectedUpdatedAt
  };
  if (input.encounterId) return apiPatch<Encounter>(`/api/v1/encounters/${input.encounterId}`, payload, {
    idempotencyKey: sharedMutationIdempotencyKey(`encounter:update:${input.encounterId}`, input.expectedUpdatedAt, payload)
  });
  const createPayload = {
    partyActorIds: input.partyActorIds,
    threats: input.threats,
    createEncounter: true,
    name: payload.name,
    expectedUpdatedAt: input.expectedUpdatedAt
  };
  const result = await apiPost<{ plan: EncounterPlanInfo; encounter?: Encounter }>(`/api/v1/campaigns/${input.campaignId}/systems/${input.systemId}/encounter-plan`, createPayload, {
    idempotencyKey: sharedMutationIdempotencyKey(`encounter:create:${input.campaignId}`, input.expectedUpdatedAt, createPayload), onReplay
  });
  if (!result.encounter) throw new Error("The encounter plan was created but no saved encounter was returned.");
  return result.encounter;
}

export function deleteSavedEncounter(encounterId: string, expectedUpdatedAt: string): Promise<Encounter> {
  return apiDelete<Encounter>(`/api/v1/encounters/${encounterId}?expectedUpdatedAt=${encodeURIComponent(expectedUpdatedAt)}`, {
    idempotencyKey: sharedMutationIdempotencyKey(`encounter:delete:${encounterId}`, expectedUpdatedAt, {})
  });
}

interface EncounterBuilderProps {
  seat?: CampaignMemberInfo;
  campaignId: string;
  campaignUpdatedAt: string;
  systemId: string;
  systemName?: string;
  systems?: RulesSystemNames;
  partyActors: Actor[];
  actors: Actor[];
  sceneTokens: Token[];
  savedEncounters: Encounter[];
  initialEncounterId?: string;
  activeScene?: Scene;
  canSave: boolean;
  canSpawn: boolean;
  canLaunch: boolean;
  onClose(): void;
  onPlan?(plan?: EncounterPlanInfo): void;
  onEncounterSaved(encounter: Encounter): void;
  onEncounterDeleted(encounter: Encounter): void;
  onRefreshSharedState(): Promise<void>;
  pendingPlacement(encounterId: string): EncounterMonsterPlacementBatchInput | undefined;
  onSpawnThreats(plan: EncounterStagingPlan, signal: AbortSignal): Promise<void>;
  onPlacePartyActor(actor: Actor): Promise<void>;
  onLaunchThreats(plan: EncounterStagingPlan, partyActorIds: string[], signal: AbortSignal): Promise<void>;
  onStatus(message: string): void;
}

export function EncounterBuilderDialog(props: EncounterBuilderProps) {
  const draftKey = builderDraftKey({ kind: "encounter-builder", ...props });
  return <EncounterEditor key={draftKey ?? JSON.stringify([props.campaignId, props.systemId])} {...props} draftKey={draftKey} />;
}

function EncounterEditor(props: EncounterBuilderProps & { draftKey?: string }) {
  const partyEligibility = encounterPartyEligibility(props.partyActors, props.campaignId, props.systemId);
  const eligiblePartyActors = partyEligibility.eligibleActors;
  const systemName = rulesSystemLabel(props.systemId, props.systems, props.systemName);
  const excludedParty = partyEligibility.excludedActors.map((actor) =>
    `${actor.name} (${actor.systemId === props.systemId ? systemName : rulesSystemLabel(actor.systemId, props.systems)})`);
  const [threats, setThreats] = useState<EncounterThreatInfo[]>([]);
  const [loadingThreats, setLoadingThreats] = useState(true);
  const [catalogReady, setCatalogReady] = useState(false);
  const [filter, setFilter] = useState("");
  const [threatCatalogPage, setThreatCatalogPage] = useState(0);
  const [saving, setSaving] = useState(false);
  const [spawning, setSpawning] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [placingPartyActorId, setPlacingPartyActorId] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [savedEncounter, setSavedEncounter] = useState<Encounter | undefined>();
  const mounted = useRef(true);
  const latestEncounters = useRef(props.savedEncounters);
  useLayoutEffect(() => { latestEncounters.current = props.savedEncounters; }, [props.savedEncounters]);
  const spawnAbortRef = useRef<AbortController | null>(null);
  const [formation, setFormation] = useState(defaultFormation);
  const openedInitialEncounterRef = useRef("");
  const closeDialog = () => {
    mounted.current = false;
    spawnAbortRef.current?.abort();
    props.onClose();
  };
  const dialogRef = useModalAccessibility<HTMLDivElement>(closeDialog);

  const filterTerm = filter.trim().toLowerCase();
  const partyActorKey = eligiblePartyActors.map((actor) => actor.id).join("|");
  const actorIds = useMemo(() => eligiblePartyActors.map((actor) => actor.id), [partyActorKey]);
  const busy = saving || deleting || spawning || launching || Boolean(placingPartyActorId);
  const draft = useEncounterDraft({
    draftKey: props.draftKey, actorIds, threats, catalogReady, saved: savedEncounter, canSave: props.canSave, busy,
  });
  const { name } = draft.fields;
  const counts = useMemo(() => encounterThreatCounts(draft.fields), [draft.fields.threats]);
  const partyActorIds = useMemo(() => new Set(draft.fields.partyActorIds), [draft.fields.partyActorIds]);
  const savedThreatFingerprint = savedEncounter?.systemId === props.systemId && savedEncounter.threats
    ? encounterThreatFingerprint(savedEncounter.threats) : "";
  const visibleThreats = useMemo(() => {
    if (!filterTerm) return threats;
    return threats.filter((threat) => [threat.name, threat.summary, threat.role, String(threat.challengeRating ?? "")].some((value) => value.toLowerCase().includes(filterTerm)));
  }, [filterTerm, threats]);
  const threatWindow = useMemo(() => encounterCatalogWindow(visibleThreats, threatCatalogPage), [threatCatalogPage, visibleThreats]);
  const renderedThreats = threatWindow.items;
  const availableSavedEncounters = useMemo(() => savedEncountersForSystem(
    props.savedEncounters.filter((entry) => entry.campaignId === props.campaignId), props.systemId
  ), [props.campaignId, props.savedEncounters, props.systemId]);
  const composition = useMemo(() => threats
    .map((threat) => ({ threat, count: counts[threat.id] ?? 0 }))
    .filter((item) => item.count > 0), [counts, threats]);
  const selectedPartyIds = useMemo(() => [...partyActorIds].filter((id) => eligiblePartyActors.some((actor) => actor.id === id)).sort(), [partyActorIds, partyActorKey]);
  const partyReadiness = useMemo(
    () => encounterPartyReadiness(eligiblePartyActors, selectedPartyIds, props.activeScene, props.sceneTokens),
    [eligiblePartyActors, props.activeScene, props.sceneTokens, selectedPartyIds]
  );
  const missingPartyActors = partyReadiness.filter((item) => item.status === "missing").map((item) => item.actor);
  // Contributions can change when a selected character levels up in another tab.
  const partyRevision = JSON.stringify(eligiblePartyActors.filter(actor => partyActorIds.has(actor.id)).map(actor => [actor.id, actor.updatedAt]));
  const planInput = useMemo(() => ({
    partyActorIds: selectedPartyIds,
    threats: composition.map(({ threat, count }) => ({ id: threat.id, count })),
  }), [composition, selectedPartyIds, partyRevision]);
  const [preview, setPreview] = useState<{ input: typeof planInput; plan?: EncounterPlanInfo }>();
  const current = availableSavedEncounters.find((entry) => entry.id === savedEncounter?.id);
  const changed = !!savedEncounter && (!current || !sameEncounterContent(savedEncounter, current));
  const deletion = useDeleteConfirmation(changed || !props.canSave ? undefined : current);
  const canPlan = draft.ready && !draft.creating.pending && composition.length > 0;
  // Reject the previous summary and difficulty in the edit render itself,
  // before the debounced request or even its effect has started.
  const plan = canPlan && preview?.input === planInput ? preview.plan : undefined;
  const planning = canPlan && preview?.input !== planInput;
  const canSave = props.canSave && !changed && !busy && draft.ready && (draft.creating.pending || Boolean(plan));
  const savedCompositionIsCurrent = current && !changed && draft.ready && composition.length > 0 &&
    savedThreatFingerprint === encounterThreatFingerprint(current.threats) &&
    savedThreatFingerprint === encounterThreatFingerprint(composition.map(({ threat, count }) => ({ id: threat.id, count })));
  const pending = current && props.canSpawn ? props.pendingPlacement(current.id) : undefined;
  const staging = useMemo(() => {
    if (!current || (!savedCompositionIsCurrent && !pending) || !props.canSpawn || !props.activeScene ||
        props.systemId !== "dnd-5e-srd" || loadingThreats) return undefined;
    const names = new Map(threats.map((threat) => [threat.id, threat.name]));
    return planEncounterStaging(props.activeScene, current, props.sceneTokens, props.actors, names, formation, pending);
  }, [current, savedCompositionIsCurrent, pending, props.canSpawn, props.activeScene, props.systemId, props.sceneTokens, props.actors, threats, formation, loadingThreats]);
  const canPlace = staging && !staging.problem && staging.input.placements.length > 0 && !busy;
  const canLaunch = props.canLaunch && staging && !staging.problem && !staging.recovering && missingPartyActors.length === 0 && !busy;
  const launchTitle = !props.activeScene
    ? "Select a scene first"
    : missingPartyActors.length > 0
      ? `Place selected party tokens first: ${missingPartyActors.map((actor) => actor.name).join(", ")}`
      : `Place monsters on ${props.activeScene.name} and review every participant's initiative`;

  useEffect(() => {
    let cancelled = false;
    setLoadingThreats(true);
    setCatalogReady(false);
    setError("");
    apiGet<EncounterThreatInfo[]>(`/api/v1/campaigns/${props.campaignId}/systems/${props.systemId}/encounter-threats`)
      .then((catalog) => {
        if (cancelled) return;
        setThreats(catalog);
        setCatalogReady(true);
        setLoadingThreats(false);
      })
      .catch((loadError) => {
        if (cancelled) return;
        setError(errorMessage(loadError));
        setLoadingThreats(false);
      });
    return () => {
      cancelled = true;
    };
  }, [props.campaignId, props.systemId]);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; spawnAbortRef.current?.abort(); };
  }, []);

  useEffect(() => {
    setThreatCatalogPage(0);
  }, [filterTerm, props.campaignId, props.systemId]);

  useEffect(() => {
    setFormation(defaultFormation);
  }, [props.activeScene?.id, savedEncounter?.id]);

  useEffect(() => {
    const encounterId = props.initialEncounterId;
    if (!encounterId || busy || openedInitialEncounterRef.current === encounterId) return;
    const encounter = availableSavedEncounters.find((candidate) => candidate.id === encounterId);
    openedInitialEncounterRef.current = encounterId;
    if (!encounter) {
      setError("That search result is no longer available in this system. Refresh campaign search and try again.");
      return;
    }
    reopenEncounter(encounter);
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(encounterSearchAnchorId(encounter.id));
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [availableSavedEncounters, props.initialEncounterId, busy]);

  useEffect(() => {
    if (!canPlan) {
      setPreview(undefined);
      props.onPlan?.(undefined);
      return;
    }
    const controller = new AbortController();
    setError("");
    const timer = window.setTimeout(() => {
      apiPost<{ plan: EncounterPlanInfo }>(`/api/v1/campaigns/${props.campaignId}/systems/${props.systemId}/encounter-plan`, planInput, { signal: controller.signal })
        .then((result) => {
          if (controller.signal.aborted || !mounted.current) return;
          setPreview({ input: planInput, plan: result.plan });
          props.onPlan?.(result.plan);
        })
        .catch((planError) => {
          if (controller.signal.aborted) return;
          setError(errorMessage(planError));
          setPreview({ input: planInput });
          props.onPlan?.(undefined);
        });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [canPlan, planInput, props.campaignId, props.systemId, props.onPlan]);

  function setThreatCount(threatId: string, nextCount: number) {
    const count = Math.max(0, Math.min(99, Math.floor(nextCount)));
    const next = { ...counts, [threatId]: count };
    const selections = threats.flatMap(({ id }) => next[id] ? [{ id, count: next[id]! }] : []);
    draft.change({ threats: selections });
  }

  function setPartyActorIds(next: Set<string>) {
    draft.change({ partyActorIds: [...next].sort() });
  }

  function togglePartyActor(actorId: string, checked: boolean) {
    const next = new Set(partyActorIds);
    if (checked) next.add(actorId);
    else next.delete(actorId);
    setPartyActorIds(next);
  }

  async function placePartyActor(actor: Actor) {
    if (!props.activeScene || placingPartyActorId) return;
    setPlacingPartyActorId(actor.id);
    setError("");
    try {
      await props.onPlacePartyActor(actor);
      setNotice(`${actor.name} is ready on ${props.activeScene.name}.`);
    } catch (placeError) {
      setError(errorMessage(placeError));
    } finally {
      setPlacingPartyActorId("");
    }
  }

  function beginNewEncounter() {
    setSavedEncounter(undefined);
    deletion.cancel();
    draft.open();
    setPreview(undefined);
    props.onPlan?.(undefined);
    setError("");
    setNotice("");
  }

  function reopenEncounter(encounter: Encounter) {
    const reopenable = encounter.systemId === props.systemId && encounter.threats !== undefined;
    setSavedEncounter(encounter);
    deletion.cancel();
    draft.open(encounter);
    setError("");
    setNotice(reopenable ? `${encounter.name} reopened for editing.` : "This legacy save has no stored composition. Add threats and save to upgrade it.");
  }

  async function saveEncounter() {
    if (!canSave) return;
    const attempt = savedEncounter ? undefined : draft.creating.begin(props.campaignUpdatedAt);
    if (!attempt && !current) return;
    setSaving(true);
    setError("");
    try {
      const save = (expectedUpdatedAt: string, onReplay?: () => void) => persistEncounterComposition({
        campaignId: props.campaignId,
        systemId: props.systemId,
        encounterId: savedEncounter?.id,
        expectedUpdatedAt,
        name,
        summary: plan?.summary ?? savedEncounter?.summary ?? "",
        difficulty: plan?.difficulty,
        partyActorIds: draft.fields.partyActorIds,
        threats: draft.fields.threats,
      }, onReplay);
      const encounter = attempt ? await attempt.send(save) : await save(current!.updatedAt);
      if (!mounted.current) return;
      if (!encounter.id || encounter.campaignId !== props.campaignId || encounter.systemId !== props.systemId ||
        (savedEncounter && encounter.id !== savedEncounter.id) || encounter.name !== (name.trim() || "New Encounter") ||
        encounterThreatFingerprint(encounter.threats) !== encounterThreatFingerprint(draft.fields.threats) ||
        JSON.stringify([...(encounter.partyActorIds ?? [])].sort()) !== JSON.stringify(selectedPartyIds)) {
        throw new Error("Save could not be verified. Check the saved encounters before retrying.");
      }
      const latest = latestEncounters.current.find((entry) => entry.id === encounter.id);
      if (attempt?.retry || (latest && latest.updatedAt > encounter.updatedAt)) {
        // A replay receipt proves the create succeeded, not that its payload
        // is still current. A later edit or deletion must survive the retry.
        attempt?.confirm();
        if (attempt) beginNewEncounter();
        setNotice("Save confirmed. Reopen the current version from Saved Encounters.");
        try { await props.onRefreshSharedState(); }
        catch { if (mounted.current) setError("Save confirmed. Refresh to see current encounters."); }
        return;
      }
      attempt?.confirm();
      reopenEncounter(encounter);
      setNotice(`${encounter.name} saved. You can reopen it from this builder later.`);
      props.onEncounterSaved(encounter);
      props.onStatus(`${encounter.name} saved`);
      if (!savedEncounter) {
        try { await props.onRefreshSharedState(); }
        catch { if (mounted.current) setError("Encounter saved. Refresh the campaign before making more changes."); }
      }
    } catch (saveError) {
      if (!mounted.current) return;
      if (isStaleWriteError(saveError)) {
        await refreshStaleEncounter();
      } else {
        setError(errorMessage(saveError));
      }
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  async function refreshStaleEncounter() {
    try {
      await props.onRefreshSharedState();
      if (mounted.current) setError(staleDraftPreservedMessage);
    } catch {
      if (mounted.current) setError("Could not reload this encounter. Refresh the campaign before retrying.");
    }
  }

  async function deleteEncounter() {
    if (!props.canSave || !savedEncounter || !current || busy || changed || !deletion.armed) return;
    deletion.cancel();
    setDeleting(true);
    setError("");
    try {
      const deleted = await deleteSavedEncounter(savedEncounter.id, current.updatedAt);
      if (!mounted.current) return;
      props.onEncounterDeleted(deleted);
      props.onStatus(`${deleted.name} deleted`);
      beginNewEncounter();
    } catch (deleteError) {
      if (!mounted.current) return;
      if (isStaleWriteError(deleteError)) {
        await refreshStaleEncounter();
      } else {
        setError(errorMessage(deleteError));
      }
    } finally {
      if (mounted.current) setDeleting(false);
    }
  }

  async function placementError(cause: unknown, signal: AbortSignal) {
    if (signal.aborted) return;
    setError(errorMessage(cause));
    if (cause instanceof ApiError && cause.status === 409) {
      try { await props.onRefreshSharedState(); }
      catch { if (!signal.aborted) setError("Refresh the campaign before retrying this formation."); }
    }
  }

  async function placeMonsters() {
    if (!canPlace || !staging) return;
    const controller = new AbortController();
    spawnAbortRef.current = controller;
    setSpawning(true);
    setError("");
    try {
      await props.onSpawnThreats(staging, controller.signal);
      if (!controller.signal.aborted) setNotice("Placement confirmed. Review combat when the party is ready.");
    } catch (spawnError) {
      await placementError(spawnError, controller.signal);
    } finally {
      if (spawnAbortRef.current === controller) {
        spawnAbortRef.current = null;
        setSpawning(false);
      }
    }
  }

  async function launchCombat() {
    if (!canLaunch || !staging) return;
    if (missingPartyActors.length > 0) {
      setError(`Place selected party tokens first: ${missingPartyActors.map((actor) => actor.name).join(", ")}.`);
      return;
    }
    const controller = new AbortController();
    spawnAbortRef.current = controller;
    setLaunching(true);
    setError("");
    try {
      await props.onLaunchThreats(staging, selectedPartyIds, controller.signal);
    } catch (launchError) {
      await placementError(launchError, controller.signal);
    } finally {
      if (spawnAbortRef.current === controller) {
        spawnAbortRef.current = null;
        setLaunching(false);
      }
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDialog(); }}>
      <div ref={dialogRef} className="modal-dialog encounter-builder" role="dialog" aria-modal="true" aria-label="Encounter builder" tabIndex={-1}>
        <header className="creator-header">
          <div>
            <h2>Encounter Builder</h2>
            <p>{t("{0} threat catalog", systemName)}</p>
          </div>
          <button className="icon-button" type="button" aria-label={spawning || launching ? "Cancel monster placement and close encounter builder" : "Close encounter builder"} onClick={closeDialog}><X size={16} /></button>
        </header>

        <section className="encounter-saved-library" aria-label="Saved encounters">
          <div className="encounter-saved-heading">
            <div>
              <div className="section-title">Saved Encounters</div>
              <p>Reopen a composition to adjust the party or threats.</p>
            </div>
            {!savedEncounter && draft.hasLocal ? draft.discard : (
              <button className="ghost-button small" type="button" disabled={busy} onClick={beginNewEncounter}>
                <FilePlus2 size={14} /> {draft.hasLocal ? "Open device draft" : "New encounter"}
              </button>
            )}
          </div>
          <div className="encounter-saved-list">
            {availableSavedEncounters.length === 0 ? <EmptyState icon={<Swords size={17} />} text="No saved encounters yet." action={props.canSave ? { label: "Start an encounter", disabled: saving || deleting, run: beginNewEncounter } : undefined} /> : availableSavedEncounters.map((encounter) => {
              const count = encounter.systemId === props.systemId
                ? encounter.threats?.reduce((total, threat) => total + threat.count, 0) : undefined;
              return (
                <button
                  id={encounterSearchAnchorId(encounter.id)}
                  className={savedEncounter?.id === encounter.id ? "encounter-saved-card selected" : "encounter-saved-card"}
                  type="button"
                  key={encounter.id}
                  aria-pressed={savedEncounter?.id === encounter.id}
                  disabled={busy}
                  onClick={() => reopenEncounter(encounter)}
                >
                  <strong>{encounter.name}</strong>
                  <span>{count === undefined ? "Legacy save · add composition to upgrade"
                    : `${count === 1 ? t("1 threat") : t("{0} threats", formatNumber(count))} · ${titleCaseLabel(encounter.difficulty ?? "unrated")}`}</span>
                </button>
              );
            })}
          </div>
        </section>

        {draft.recovery}
        {changed && current && <div className="encounter-draft" role="group" aria-label="Review newer encounter">
          <span>The saved plan changed to “{current.name}”. Reopen it to load the latest composition or keep your changes for review.</span>
          <button className="ghost-button small" type="button" disabled={busy} onClick={() => reopenEncounter(current)}>Load latest</button>
          <button className="ghost-button small" type="button" disabled={busy} onClick={() => {
            setSavedEncounter(current);
            deletion.cancel();
            setError("");
            setNotice("Review the party and threats. Updating will replace the latest composition.");
          }}>Keep my changes</button>
        </div>}
        <div className="encounter-builder-layout">
          <section className="encounter-catalog" aria-label="Threat catalog">
            <label className="encounter-search">
              <span><Search size={14} /> Search threats</span>
              <input aria-label="Search encounter threats" value={filter} onChange={(event) => setFilter(event.target.value)} />
            </label>
            <div className="encounter-threat-list" data-catalog-window-size={ENCOUNTER_CATALOG_WINDOW_SIZE}>
              {loadingThreats ? <div className="empty-state compact">Loading threats...</div> : null}
              {!loadingThreats && visibleThreats.length === 0 ? <div className="empty-state compact">No threats match this search.</div> : null}
              {renderedThreats.map((threat) => {
                const count = counts[threat.id] ?? 0;
                return (
                  <article className={count > 0 ? "encounter-threat selected" : "encounter-threat"} key={threat.id}>
                    <div>
                      <strong>{threat.name}</strong>
                      <p>{threat.summary}</p>
                      <div className="admin-meta">
                        <span>{titleCaseLabel(threat.role)}</span>
                        {threat.challengeRating !== undefined && <span>CR {String(threat.challengeRating)}</span>}
                        <span>{formatNumber(threat.budget)} XP</span>
                      </div>
                    </div>
                    <ThreatStepper threatName={threat.name} context="catalog" count={count} disabled={draft.locked} onDecrease={() => setThreatCount(threat.id, count - 1)} onIncrease={() => setThreatCount(threat.id, count + 1)} />
                  </article>
                );
              })}
              {!loadingThreats && visibleThreats.length > ENCOUNTER_CATALOG_WINDOW_SIZE ? (
                <nav className="encounter-catalog-more" aria-label="Threat catalog pages">
                  <span>
                    Showing {formatNumber(threatWindow.start + 1)}-{formatNumber(threatWindow.end)} of {formatNumber(visibleThreats.length)} threats
                  </span>
                  <div className="button-row compact">
                    <button className="ghost-button small" type="button" disabled={threatWindow.page === 0} onClick={() => setThreatCatalogPage((current) => Math.max(0, current - 1))}>Previous 40</button>
                    <span aria-live="polite">Page {formatNumber(threatWindow.page + 1)} of {formatNumber(threatWindow.pageCount)}</span>
                    <button className="ghost-button small" type="button" disabled={threatWindow.page + 1 >= threatWindow.pageCount} onClick={() => setThreatCatalogPage((current) => current + 1)}>Next 40</button>
                  </div>
                </nav>
              ) : null}
            </div>
          </section>

          <section className="encounter-compose" aria-label="Encounter composition">
            <label>
              <span>Encounter name</span>
              <input aria-label="Encounter name" value={name} maxLength={200} disabled={draft.locked} onChange={(event) => draft.change({ name: event.target.value })} />
            </label>
            {draft.notice}
            <div className="encounter-party" aria-label="Party members">
              <div className="encounter-party-heading">
                <div className="section-title">Party</div>
                {eligiblePartyActors.length > 0 ? (
                  <div className="button-row compact">
                    <button className="ghost-button small" type="button" disabled={draft.locked || selectedPartyIds.length === eligiblePartyActors.length} onClick={() => setPartyActorIds(new Set(actorIds))}>Select all</button>
                    <button className="ghost-button small" type="button" disabled={draft.locked || selectedPartyIds.length === 0} onClick={() => setPartyActorIds(new Set())}>Clear party</button>
                  </div>
                ) : null}
              </div>
              <div className="encounter-party-roster">
                {eligiblePartyActors.length === 0 ? (
                  <p>{t("No {0} character actors are available. Difficulty preview uses the system baseline until you create or import a compatible character.", systemName)}</p>
                ) : eligiblePartyActors.map((actor) => {
                  const readiness = partyReadiness.find((item) => item.actor.id === actor.id);
                  const selected = partyActorIds.has(actor.id);
                  return (
                    <div className="encounter-party-row" key={actor.id}>
                      <label className="inline-check">
                        <input type="checkbox" checked={selected} disabled={draft.locked} onChange={(event) => togglePartyActor(actor.id, event.target.checked)} />
                        <span>{actor.name}</span>
                      </label>
                      {selected ? (
                        readiness?.status === "placed" ? (
                          <span className="status-pill success">On scene</span>
                        ) : (
                          <button
                            className="ghost-button small"
                            type="button"
                            disabled={!props.activeScene || draft.locked || !props.canSpawn}
                            onClick={() => void placePartyActor(actor)}
                            title={props.activeScene ? `Place ${actor.name} near the party staging area on ${props.activeScene.name}` : "Select a scene first"}
                          >
                            <Plus size={14} /> {placingPartyActorId === actor.id ? "Placing..." : "Place on scene"}
                          </button>
                        )
                      ) : null}
                    </div>
                  );
                })}
              </div>
              {selectedPartyIds.length > 0 && (
                <p className={missingPartyActors.length > 0 ? "encounter-party-readiness needs-placement" : "encounter-party-readiness ready"} role="status">
                  {encounterPartyReadinessLabel(selectedPartyIds.length, missingPartyActors.length)}
                </p>
              )}
              {excludedParty.length > 0 && (
                <p className="encounter-party-exclusion" role="status">
                  {excludedParty.length === 1
                    ? t("{0} is not included. Encounter math only uses character actors created for {1}.", excludedParty[0], systemName)
                    : t("{0} are not included. Encounter math only uses character actors created for {1}.", excludedParty.join(", "), systemName)}
                </p>
              )}
            </div>
            <div className="encounter-composition-list">
              <div className="section-title">Composition</div>
              {composition.length === 0 ? <div className="empty-state compact">Add threats from the catalog.</div> : composition.map(({ threat, count }) => {
                const plannedThreat = plan?.threats.find((item) => item.id === threat.id);
                const total = plannedThreat?.budgetTotal ?? threat.budget * count;
                return (
                  <div className="encounter-composition-row" key={threat.id}>
                    <span>{threat.name}</span>
                    <strong>x{formatNumber(count)}</strong>
                    <small>{formatNumber(total)} XP</small>
                    <ThreatStepper threatName={threat.name} context="composition" count={count} disabled={draft.locked} onDecrease={() => setThreatCount(threat.id, count - 1)} onIncrease={() => setThreatCount(threat.id, count + 1)} />
                  </div>
                );
              })}
            </div>
          </section>

          <section className="encounter-live-plan" aria-label="Live encounter plan" data-staging={Boolean(staging)}>
            {staging && props.activeScene ? <>
              <div className="formation-summary">
                {plan && !planning && <>
                  <span className={`encounter-difficulty ${plan.difficulty}`}>{titleCaseLabel(plan.difficulty)}</span>
                  <span>Party {formatNumber(plan.partyRating)} · Threat {formatNumber(plan.threatBudget)}</span>
                </>}
                {planning && <span>Calculating difficulty…</span>}
              </div>
              <EncounterFormation scene={props.activeScene} tokens={props.sceneTokens} plan={staging}
                formation={formation} change={(value) => { setFormation(value); setError(""); }} disabled={busy} />
            </> : <>
              <div className="operator-heading">
                <div>
                  <div className="section-title">Live Plan</div>
                  <p>{planning ? "Calculating difficulty..." : plan ? plan.summary : "Add threats to calculate difficulty."}</p>
                </div>
                <Swords size={16} />
              </div>
              {plan ? (
                <>
                  <span className={`encounter-difficulty ${plan.difficulty}`}>{titleCaseLabel(plan.difficulty)}</span>
                  <div className="metric-grid">
                    <div className="metric-tile"><span>Party</span><strong>{formatNumber(plan.partyRating)}</strong></div>
                    <div className="metric-tile"><span>Threat</span><strong>{formatNumber(plan.threatBudget)}</strong></div>
                  </div>
                  <div className="encounter-plan-threats">
                    {plan.threats.map((threat) => (
                      <span key={threat.id}>{threat.name} x{formatNumber(threat.count)} ({formatNumber(threat.budgetTotal)} XP)</span>
                    ))}
                  </div>
                </>
              ) : null}
              {savedEncounter && !loadingThreats && <p className="encounter-notice">
                {!current ? "This encounter is no longer available. Reopen a saved plan."
                  : props.systemId !== "dnd-5e-srd" ? "Automatic monster placement is available for D&D SRD plans."
                    : !props.activeScene ? "Select a scene before placing monsters."
                      : !props.canSpawn ? "Placement requires full scene and monster access."
                        : "Save these changes or reopen the current roster to preview the formation."}
              </p>}
            </>}
            {error && <p className="creator-error" role="alert">{error}</p>}
            {notice && !error && <p className="encounter-notice" role="status">{notice}</p>}
          </section>
        </div>

        <footer className="creator-footer encounter-builder-footer">
          <div className="button-row">
            <button className="ghost-button" type="button" onClick={closeDialog}>Close</button>
            {savedEncounter && props.canSave ? (
              <DeleteAction confirmation={deletion} keep="Keep encounter" busy={busy} onConfirm={() => void deleteEncounter()} />
            ) : null}
          </div>
          <div className="button-row">
            {savedEncounter && (
              <button className="ghost-button" type="button" disabled={!canPlace} onClick={() => void placeMonsters()} title={props.activeScene ? `Place on ${props.activeScene.name}` : "Select a scene first"}>
                <Swords size={14} /> {spawning ? "Placing..." : staging?.recovering ? "Place monsters on scene · retry" : "Place monsters on scene"}
              </button>
            )}
            {savedEncounter && (
              <button className="primary-button" type="button" disabled={!canLaunch} onClick={() => void launchCombat()} title={launchTitle}>
                <Swords size={14} /> {launching ? "Preparing combat..." : "Place & review combat"}
              </button>
            )}
            <button className="primary-button" type="button" disabled={!canSave || launching} onClick={() => void saveEncounter()} title={props.canSave ? undefined : "You need combat management permission to save encounters"}>
              <Save size={14} /> {saving ? "Saving..." : savedEncounter ? "Update encounter" : draft.creating.pending ? "Retry encounter save" : "Save encounter"}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

export function ThreatStepper(props: { threatName: string; context: "catalog" | "composition"; count: number; disabled?: boolean; onDecrease(): void; onIncrease(): void }) {
  const contextLabel = props.context === "catalog" ? "in threat catalog" : "in encounter composition";
  return (
    <div className="encounter-threat-stepper" aria-label={`${props.threatName} count controls ${contextLabel}`}>
      {props.count > 0 ? (
        <button className="icon-button" type="button" aria-label={`Decrease ${props.threatName} count ${contextLabel}`} disabled={props.disabled} onClick={props.onDecrease}><Minus size={14} /></button>
      ) : null}
      {props.count > 0 ? <span>{formatNumber(props.count)}</span> : null}
      <button className="ghost-button small" type="button" aria-label={props.count > 0 ? `Increase ${props.threatName} count ${contextLabel}` : `Add ${props.threatName} from threat catalog`} disabled={props.disabled} onClick={props.onIncrease}>
        {props.count > 0 ? <Plus size={14} /> : "Add"}
      </button>
    </div>
  );
}
