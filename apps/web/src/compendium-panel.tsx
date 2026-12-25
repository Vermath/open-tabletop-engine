import { ChevronLeft, RefreshCw, Search, X } from "lucide-react";
import { COMPENDIUM_CATALOG_WINDOW_SIZE, compendiumCatalogWindow } from "./compendium-catalog-window.js";
import {
  compendiumEntryLine, compendiumFacets, compendiumShelf, compendiumShelfLabel, compendiumShelves, findCompendiumEntries, type StatBlocks,
} from "./compendium-entries.js";
import { CompendiumEntryCard, CompendiumEntryIcon } from "./compendium-entry-card.js";
import { t } from "./i18n.js";
import { isPlaceableMonster, MonsterPlacementButton } from "./monster-placement-button.js";
import "./compendium.css";
import type {
  Actor,
  CompendiumCatalogEntry,
  CompendiumConflict,
  CompendiumConflictChoice,
  CompendiumProvenance,
  CompendiumProvenanceSummary,
  Item
} from "@open-tabletop/core";
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ApiError, apiGet, apiPost, type SystemRuntimeInfo } from "./api.js";
import { newMutationAttemptKey } from "./shared-mutation.js";

interface CompendiumCatalogResponse {
  systemId: string;
  entries: CompendiumCatalogEntry[];
  provenanceSummary: CompendiumProvenanceSummary;
  filters: { q: string; types: string[] };
}

interface CompendiumMutationResponse {
  entry: CompendiumCatalogEntry;
  resolution: "added" | "kept_existing" | "replaced_existing";
  actor: Actor;
  item?: Item;
}

interface CompendiumPurchaseResponse {
  entry: CompendiumCatalogEntry;
  resolution: "purchased" | "kept_existing" | "merged_existing" | "replaced_existing";
  purchase: { totalCostGp?: number; quantity?: number };
  actor: Actor;
  item: Item;
}

interface CompendiumConflictBody {
  error: "conflict";
  code: "compendium_conflict";
  message: string;
  conflict: CompendiumConflict;
  entry: CompendiumCatalogEntry;
}

export type CompendiumActionKind = "import" | "purchase";

interface CompendiumMutationAttempt {
  kind: CompendiumActionKind;
  actorId: string;
  entry: CompendiumCatalogEntry;
  expectedUpdatedAt: string;
  idempotencyKey: string;
  quantity: number;
  conflictChoice?: CompendiumConflictChoice;
}

interface VisibleCompendiumConflict {
  body: CompendiumConflictBody;
  attempt: CompendiumMutationAttempt;
}

export { COMPENDIUM_CATALOG_WINDOW_SIZE, compendiumCatalogWindow };

export function compendiumEntryAnchorId(entryId: string): string {
  return `campaign-search-compendium-${encodeURIComponent(entryId)}`;
}

interface CompendiumPanelProps {
  campaignId: string;
  systems: SystemRuntimeInfo[];
  actors: Actor[];
  items: Item[];
  initialSystemId?: string;
  initialSearch?: string;
  initialEntryId?: string;
  initialActorId?: string;
  sceneId?: string;
  onPlaceMonster?(entryId: string, attemptId: string): Promise<void>;
  canUpdateActor(actor: Actor): boolean;
  onMutation(result: { actor: Actor; item?: Item }): void;
  onStatus(message: string): void;
  /** Present for a GM who can add books. */
  onAddRulebook?(): void;
}

export function CompendiumPanel({
  campaignId,
  systems,
  actors,
  items,
  initialSystemId,
  initialSearch,
  initialEntryId,
  initialActorId,
  sceneId,
  onPlaceMonster,
  canUpdateActor,
  onMutation,
  onStatus,
  onAddRulebook
}: CompendiumPanelProps) {
  const searchId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const preferredSystemId = initialSystemId && systems.some((system) => system.id === initialSystemId)
    ? initialSystemId
    : systems.find((system) => system.active)?.id ?? systems[0]?.id ?? "";
  const [systemId, setSystemId] = useState(preferredSystemId);
  const [chosenActorId, setActorId] = useState(initialActorId ?? "");
  const [search, setSearch] = useState(initialEntryId ? "" : initialSearch ?? "");
  const [shelf, setShelf] = useState("");
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [byRank, setByRank] = useState(false);
  const [shown, setShown] = useState(1);
  const [openEntryId, setOpenEntryId] = useState(initialEntryId ?? "");
  const [catalog, setCatalog] = useState<CompendiumCatalogResponse>();
  const [statBlocks, setStatBlocks] = useState<StatBlocks>(new Map());
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState("");
  const [reloadVersion, setReloadVersion] = useState(0);
  const [pendingEntryId, setPendingEntryId] = useState("");
  const [mutationMessage, setMutationMessage] = useState("");
  const [mutationError, setMutationError] = useState("");
  const [lastAttempt, setLastAttempt] = useState<CompendiumMutationAttempt>();
  const [visibleConflict, setVisibleConflict] = useState<VisibleCompendiumConflict>();
  const mutationControllerRef = useRef<AbortController | undefined>(undefined);
  const focusedEntryRef = useRef("");

  useEffect(() => {
    if (systems.some((system) => system.id === systemId)) return;
    setSystemId(preferredSystemId);
  }, [preferredSystemId, systemId, systems]);

  useEffect(() => {
    if (initialSystemId && systems.some((system) => system.id === initialSystemId)) setSystemId(initialSystemId);
    if (initialEntryId) {
      setSearch("");
      setShelf("");
      setOpenEntryId(initialEntryId);
    } else if (initialSearch !== undefined) setSearch(initialSearch);
    focusedEntryRef.current = "";
  }, [initialEntryId, initialSearch, initialSystemId, systems]);

  const systemActors = useMemo(
    () => actors.filter((actor) => actor.systemId === systemId && canUpdateActor(actor))
      .sort((left, right) => Number(right.type === "character") - Number(left.type === "character") || left.name.localeCompare(right.name)),
    [actors, canUpdateActor, systemId]
  );
  const selectedActor = systemActors.find((actor) => actor.id === chosenActorId)
    ?? (systemActors.filter((actor) => actor.type === "character").length === 1 ? systemActors[0] : undefined);

  // Homebrew belongs to the campaign, not to a character, so a change to one of
  // those records is a change to this catalog.
  const homebrewRevision = useMemo(() => items.filter((item) => !item.actorId).map((item) => item.id + item.updatedAt).join(), [items]);
  useEffect(() => {
    if (!campaignId || !systemId) {
      setCatalog(undefined);
      setLoadState("ready");
      return;
    }
    const controller = new AbortController();
    setLoadState("loading");
    setLoadError("");
    void apiGet<CompendiumCatalogResponse>(compendiumCatalogPath(campaignId, systemId, "", "", systemId === "dnd-5e-srd"), { signal: controller.signal })
      .then((response) => {
        setCatalog(response);
        setLoadState("ready");
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(messageForError(error));
        setLoadState("error");
      });
    return () => controller.abort();
  }, [campaignId, homebrewRevision, reloadVersion, systemId]);

  // Stat blocks are the heavy part, so names appear first and these fill in.
  useEffect(() => {
    if (!campaignId || systemId !== "dnd-5e-srd") return setStatBlocks(new Map());
    const controller = new AbortController();
    void apiGet<{ id: string; data?: Record<string, unknown> }[]>(
      `/api/v1/campaigns/${encodeURIComponent(campaignId)}/systems/${encodeURIComponent(systemId)}/encounter-threats`, { signal: controller.signal })
      .then((threats) => setStatBlocks(new Map(threats.flatMap((threat) => threat.data ? [[`srd-monster:${threat.id}`, threat.data] as const] : []))))
      .catch(() => undefined);
    return () => controller.abort();
  }, [campaignId, systemId]);

  useEffect(() => () => mutationControllerRef.current?.abort(), []);

  async function runMutation(attempt: CompendiumMutationAttempt): Promise<void> {
    const actor = actors.find((candidate) => candidate.id === attempt.actorId && candidate.systemId === attempt.entry.provenance.systemId);
    if (!actor) {
      setMutationError(t("That character isn’t available any more."));
      return;
    }
    mutationControllerRef.current?.abort();
    const controller = new AbortController();
    mutationControllerRef.current = controller;
    setPendingEntryId(attempt.entry.id);
    setMutationError("");
    setLastAttempt(undefined);
    setVisibleConflict(undefined);
    setMutationMessage("");
    try {
      const path = `/api/v1/campaigns/${encodeURIComponent(campaignId)}/systems/${encodeURIComponent(attempt.entry.provenance.systemId)}/actors/${encodeURIComponent(actor.id)}/${attempt.kind === "purchase" ? "purchase" : "compendium"}`;
      const response = attempt.kind === "purchase"
        ? await apiPost<CompendiumPurchaseResponse>(path, {
            entryId: attempt.entry.id,
            quantity: attempt.quantity,
            expectedUpdatedAt: attempt.expectedUpdatedAt,
            ...(attempt.conflictChoice ? { conflictChoice: attempt.conflictChoice } : {})
          }, { idempotencyKey: attempt.idempotencyKey, signal: controller.signal })
        : await apiPost<CompendiumMutationResponse>(path, {
            entryId: attempt.entry.id,
            expectedUpdatedAt: attempt.expectedUpdatedAt,
            ...(attempt.conflictChoice ? { conflictChoice: attempt.conflictChoice } : {})
          }, { idempotencyKey: attempt.idempotencyKey, signal: controller.signal });
      onMutation({ actor: response.actor, item: response.item });
      const message = mutationResultMessage(response.resolution, response.entry, response.actor);
      setMutationMessage(message);
      onStatus(message);
    } catch (error) {
      if (controller.signal.aborted) return;
      const conflictBody = compendiumConflictFromError(error);
      if (conflictBody) {
        setVisibleConflict({ body: conflictBody, attempt });
        return;
      }
      const staleActor = staleActorFromError(error);
      if (staleActor) {
        onMutation({ actor: staleActor });
        setLastAttempt({
          ...attempt,
          expectedUpdatedAt: staleActor.updatedAt,
          idempotencyKey: newMutationAttemptKey(`compendium-${attempt.kind}`)
        });
        setMutationError(t("{0} changed while you were doing that. Check the sheet, then try again.", staleActor.name));
      } else {
        setLastAttempt(attempt);
        setMutationError(messageForError(error));
      }
    } finally {
      if (mutationControllerRef.current === controller) {
        mutationControllerRef.current = undefined;
        setPendingEntryId("");
      }
    }
  }

  function beginMutation(kind: CompendiumActionKind, entry: CompendiumCatalogEntry, quantity: number): void {
    if (!selectedActor || !canUpdateActor(selectedActor)) return;
    void runMutation({
      kind,
      actorId: selectedActor.id,
      entry,
      expectedUpdatedAt: selectedActor.updatedAt,
      idempotencyKey: newMutationAttemptKey(`compendium-${kind}`),
      quantity
    });
  }

  function resolveConflict(choice: CompendiumConflictChoice): void {
    if (!visibleConflict) return;
    const actor = actors.find((candidate) => candidate.id === visibleConflict.attempt.actorId);
    if (!actor) return;
    void runMutation({
      ...visibleConflict.attempt,
      expectedUpdatedAt: actor.updatedAt,
      conflictChoice: choice,
      idempotencyKey: newMutationAttemptKey(`compendium-${visibleConflict.attempt.kind}`)
    });
  }

  const entries = catalog?.entries;
  const deferredSearch = useDeferredValue(search);
  const shelves = useMemo(() => compendiumShelves(entries ?? []), [entries]);
  const facets = useMemo(() => compendiumFacets(shelf, entries ?? [], statBlocks), [entries, shelf, statBlocks]);
  const results = useMemo(() => findCompendiumEntries(entries ?? [], { search: deferredSearch, shelf, chosen, byRank }, statBlocks),
    [byRank, chosen, deferredSearch, entries, shelf, statBlocks]);
  const visible = compendiumCatalogWindow(results, 0, COMPENDIUM_CATALOG_WINDOW_SIZE * shown);
  const openEntry = entries?.find((entry) => entry.id === openEntryId);
  // A wide screen always has something on the page. A narrow one shows the list.
  const entry = openEntry ?? results[0];

  function narrow(change: () => void) {
    change();
    setShown(1);
    setOpenEntryId("");
    listRef.current?.scrollTo?.({ top: 0 });
  }
  function open(entryId: string) {
    setOpenEntryId(entryId);
    setMutationMessage("");
    setMutationError("");
    setVisibleConflict(undefined);
  }
  function moveThroughList(event: KeyboardEvent<HTMLUListElement>) {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(".compendium-row-open"));
    const next = rows[rows.indexOf(document.activeElement as HTMLButtonElement) + step];
    if (!step || !next) return;
    event.preventDefault();
    next.focus();
    if (cardRef.current?.offsetParent) next.click();
  }
  function showCard() {
    cardRef.current?.focus({ preventScroll: true });
    cardRef.current?.parentElement?.scrollIntoView({ block: "start" });
  }
  function closeCard() {
    const row = listRef.current?.querySelector<HTMLButtonElement>(`[data-entry="${CSS.escape(openEntryId)}"]`);
    setOpenEntryId("");
    window.requestAnimationFrame(() => row?.focus());
  }

  // A link from campaign search opens the card itself.
  useEffect(() => {
    if (!initialEntryId || loadState !== "ready" || openEntry?.id !== initialEntryId || focusedEntryRef.current === initialEntryId) return;
    focusedEntryRef.current = initialEntryId;
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(compendiumEntryAnchorId(initialEntryId));
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [initialEntryId, loadState, openEntry]);

  return (
    <div className="compendium-frame"><section className="standalone-compendium" aria-labelledby={`${searchId}-heading`} data-open={openEntry ? "true" : undefined}>
      <header className="compendium-head">
        <h3 id={`${searchId}-heading`}>{t("Compendium")}</h3>
        <div className="compendium-search">
          <Search size={18} aria-hidden="true" />
          <input type="search" aria-label={t("Search")} value={search} placeholder={systemId === "dnd-5e-srd" ? t("Search monsters, spells and items") : t("Search the compendium")}
            onChange={(event) => { const value = event.target.value; narrow(() => setSearch(value)); }} />
          {search && <button type="button" className="icon-button" aria-label={t("Clear search")} onClick={() => narrow(() => setSearch(""))}><X size={16} aria-hidden="true" /></button>}
        </div>
        {systems.length > 1 && <select aria-label={t("System")} value={systemId} disabled={Boolean(pendingEntryId)}
          onChange={(event) => { const next = event.target.value; narrow(() => { setSystemId(next); setActorId(""); setShelf(""); setChosen({}); }); }}>
          {systems.map((system) => <option key={system.id} value={system.id}>{system.name}</option>)}
        </select>}
        {onAddRulebook && <button className="ghost-button small" type="button" onClick={onAddRulebook}>{t("Add a rulebook")}</button>}
        <button className="icon-button" type="button" aria-label={t("Refresh")} title={t("Refresh")} disabled={loadState === "loading"} onClick={() => setReloadVersion((version) => version + 1)}><RefreshCw size={16} aria-hidden="true" /></button>
      </header>
      <div className="compendium-shelves" role="group" aria-label={t("Browse by kind")}>
        {["", ...shelves.map((item) => item.shelf)].map((item) => (
          <button type="button" key={item} aria-pressed={shelf === item} onClick={() => narrow(() => { setShelf(item); setChosen({}); setByRank(false); })}>
            {item ? compendiumShelfLabel(item) : t("Everything")}
          </button>
        ))}
      </div>
      {facets.length > 0 && <div className="compendium-facets">
        {facets.map((facet) => <select key={facet.key} aria-label={facet.label} value={chosen[facet.key] ?? ""} data-set={chosen[facet.key] ? "true" : undefined}
          onChange={(event) => { const value = event.target.value; narrow(() => setChosen((current) => ({ ...current, [facet.key]: value }))); }}>
          <option value="">{facet.all}</option>
          {facet.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>)}
        {(shelf === "monster" || shelf === "spell") && <select aria-label={t("Sort by")} value={byRank ? "rank" : "name"} onChange={(event) => { const next = event.target.value === "rank"; narrow(() => setByRank(next)); }}>
          <option value="name">{t("A to Z")}</option>
          <option value="rank">{shelf === "monster" ? t("Easiest first") : t("By level")}</option>
        </select>}
      </div>}

      {loadState === "error" && <div className="empty-state compact" role="alert">
        <p>{loadError}</p>
        <button className="ghost-button small" type="button" onClick={() => setReloadVersion((version) => version + 1)}>{t("Try again")}</button>
      </div>}
      {loadState === "loading" && !catalog && <div className="compendium-loading" role="status"><span className="sr-only">{t("Opening the compendium…")}</span>{Array.from({ length: 8 }, (_, index) => <i key={index} />)}</div>}
      {catalog && <div className="compendium-pages">
        <div className="compendium-results">
          <p className="compendium-count" role="status">{results.length === 1 ? t("1 result") : t("{0} results", String(results.length))}</p>
          {results.length === 0 && <div className="empty-state compact">
            <p>{t("Nothing matches that.")}</p>
            <button type="button" className="ghost-button" onClick={() => narrow(() => { setSearch(""); setShelf(""); setChosen({}); })}>{t("Clear search and filters")}</button>
          </div>}
          <ul className="compendium-rows" ref={listRef} aria-label={t("Compendium results")} onKeyDown={moveThroughList} data-catalog-window-size={COMPENDIUM_CATALOG_WINDOW_SIZE}>
            {visible.items.map((item) => <li key={item.id} className="compendium-row" data-current={item.id === entry?.id || undefined}>
              <button type="button" className="compendium-row-open" data-entry={item.id} aria-current={item.id === openEntryId || undefined}
                onClick={() => { const alone = !cardRef.current?.offsetParent; open(item.id); if (alone) window.requestAnimationFrame(showCard); }}>
                <CompendiumEntryIcon entry={item} blocks={statBlocks} />
                <span><strong>{item.name}</strong><small>{compendiumEntryLine(item, statBlocks) || compendiumShelfLabel(compendiumShelf(item))}</small></span>
              </button>
              {onPlaceMonster && sceneId && isPlaceableMonster(item) && <MonsterPlacementButton compact entry={item} sceneId={sceneId} onPlace={onPlaceMonster} />}
            </li>)}
          </ul>
          {visible.end < results.length && <button type="button" className="ghost-button compendium-more" ref={(button) => watchForMore(button, () => setShown((count) => count + 1))}
            onClick={() => setShown((count) => count + 1)}>{t("Show more")}</button>}
        </div>
        {entry && <div className="compendium-page">
          <button type="button" className="ghost-button compendium-back" onClick={closeCard}><ChevronLeft size={16} aria-hidden="true" /> {t("Back to results")}</button>
          <CompendiumEntryCard key={entry.id} anchorId={compendiumEntryAnchorId(entry.id)} cardRef={cardRef} entry={entry} blocks={statBlocks}
            actors={systemActors} actor={selectedActor} state={compendiumEntryUpdateState(selectedActor, items, entry)}
            pending={pendingEntryId === entry.id} sceneId={sceneId} onActor={setActorId} onPlaceMonster={onPlaceMonster}
            onAdd={() => beginMutation("import", entry, 1)} onBuy={(quantity) => beginMutation("purchase", entry, quantity)}>
            <div className="compendium-outcome" role="status" aria-live="polite">{!mutationError && mutationMessage}</div>
            {mutationError && <div className="compendium-retry" role="alert">
              <span>{mutationError}</span>
              {lastAttempt && <button className="ghost-button small" type="button" disabled={Boolean(pendingEntryId)} onClick={() => void runMutation(lastAttempt)}>{t("Try again")}</button>}
            </div>}
            {visibleConflict && <section className="compendium-conflict" aria-labelledby={`${searchId}-conflict-heading`}>
              <h4 id={`${searchId}-conflict-heading`}>{t("{0} already has {1}", selectedActor?.name ?? t("This character"), visibleConflict.body.entry.name)}</h4>
              <p>{visibleConflict.body.conflict.kind === "exact_duplicate" ? t("Nothing has changed yet. What would you like to do?") : t("It’s from a different version of the rules. Nothing has changed yet.")}</p>
              <div className="compendium-conflict-actions">
                {visibleConflict.body.conflict.choices.map((choice) => (
                  <button className="ghost-button" type="button" key={choice} disabled={Boolean(pendingEntryId)} onClick={() => resolveConflict(choice)}>
                    {conflictChoiceLabel(choice, visibleConflict.attempt.kind)}
                  </button>
                ))}
              </div>
              <p>{conflictChoiceDetail(visibleConflict.body.conflict.choices, visibleConflict.attempt.kind)}</p>
            </section>}
          </CompendiumEntryCard>
        </div>}
      </div>}
      {catalog && <details className="compendium-sources">
        <summary>{t("Sources and licenses")}</summary>
        <ul>
          {catalog.provenanceSummary.sources.map((source) => (
            <li key={`${source.sourceKind}:${source.sourceName}:${source.contentVersion}`}>
              {source.sourceName} v{source.contentVersion} · {source.license.name}{source.license.attribution && <span> · {source.license.attribution}</span>}
            </li>
          ))}
        </ul>
      </details>}
    </section></div>
  );
}

/** Load the next stretch as the end of the list comes near. The button stays
 * for keyboards, screen readers and browsers that cannot watch for it. */
function watchForMore(button: HTMLButtonElement | null, more: () => void) {
  if (!button || typeof IntersectionObserver === "undefined") return;
  const observer = new IntersectionObserver(([hit]) => { if (hit?.isIntersecting) more(); }, { rootMargin: "300px" });
  observer.observe(button);
  return () => observer.disconnect();
}

function messageForError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function compendiumConflictFromError(error: unknown): CompendiumConflictBody | undefined {
  if (!(error instanceof ApiError) || error.status !== 409 || !isRecord(error.body)) return undefined;
  if (error.body.code !== "compendium_conflict" || !isRecord(error.body.conflict) || !isRecord(error.body.entry)) return undefined;
  return error.body as unknown as CompendiumConflictBody;
}

function staleActorFromError(error: unknown): Actor | undefined {
  if (!(error instanceof ApiError) || error.status !== 409 || !isRecord(error.body) || error.body.code !== "stale_write" || !isRecord(error.body.current)) return undefined;
  const current = error.body.current;
  return typeof current.id === "string" && typeof current.systemId === "string" && typeof current.updatedAt === "string" ? current as unknown as Actor : undefined;
}

function mutationResultMessage(resolution: CompendiumMutationResponse["resolution"] | CompendiumPurchaseResponse["resolution"], entry: CompendiumCatalogEntry, actor: Actor): string {
  if (resolution === "kept_existing") return t("{0} kept their {1}.", actor.name, entry.name);
  if (resolution === "replaced_existing") return t("{0}’s {1} was replaced.", actor.name, entry.name);
  if (resolution === "merged_existing") return t("Bought. {0} now has more {1}.", actor.name, entry.name);
  if (resolution === "purchased") return t("{0} bought {1}.", actor.name, entry.name);
  return t("Added {0} to {1}.", entry.name, actor.name);
}

export function conflictChoiceLabel(choice: CompendiumConflictChoice, kind: CompendiumActionKind): string {
  if (choice === "keep_existing") return t("Keep what they have");
  if (choice === "merge_existing") return t("Buy more");
  return kind === "purchase" ? t("Buy a new one in its place") : t("Replace it");
}

export function conflictChoiceDetail(choices: CompendiumConflictChoice[], kind: CompendiumActionKind): string {
  if (kind === "purchase" && choices.includes("merge_existing")) return t("Buying more adds to the same stack and charges the cost.");
  if (kind === "purchase" && choices.includes("replace_existing")) return t("Buying a new one charges the cost and resets the quantity. It won’t stack.");
  return t("Replacing updates the one they have. They’ll never end up with two.");
}

/** Whether the chosen character already has this, and if it is out of date. */
export function compendiumEntryUpdateState(actor: Actor | undefined, items: Item[], entry: CompendiumCatalogEntry): "none" | "current" | "outdated" {
  if (!actor) return "none";
  const item = items.find((candidate) => candidate.actorId === actor.id && candidate.data.compendiumId === entry.id);
  if (entry.type === "condition" ? !actorHasCondition(actor, entry.id) : !item) return "none";
  const existing = entry.type === "condition" ? actorConditionProvenance(actor, entry.id) : itemCompendiumProvenance(item);
  return existing?.contentVersion === entry.provenance.contentVersion ? "current" : "outdated";
}

function itemCompendiumProvenance(item: Item | undefined): CompendiumProvenance | undefined {
  return item ? provenanceFromValue(item.data.compendiumProvenance) : undefined;
}

function actorConditionProvenance(actor: Actor, conditionId: string): CompendiumProvenance | undefined {
  if (!isRecord(actor.data.compendiumConditionProvenance)) return undefined;
  return provenanceFromValue(actor.data.compendiumConditionProvenance[conditionId]);
}

function provenanceFromValue(value: unknown): CompendiumProvenance | undefined {
  if (!isRecord(value) || !isRecord(value.license)) return undefined;
  return typeof value.sourceKind === "string" && typeof value.sourceName === "string" && typeof value.sourceVersion === "string" &&
    typeof value.contentVersion === "string" && typeof value.systemId === "string" && typeof value.systemVersion === "string" &&
    typeof value.rulesVersion === "string" && typeof value.license.name === "string" && typeof value.license.usage === "string"
    ? value as unknown as CompendiumProvenance
    : undefined;
}

function actorHasCondition(actor: Actor, conditionId: string): boolean {
  return Array.isArray(actor.data.conditions) && actor.data.conditions.some((condition) => condition === conditionId || (isRecord(condition) && condition.id === conditionId));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function compendiumCatalogPath(campaignId: string, systemId: string, search = "", type = "", includeMonsters = false): string {
  const query = new URLSearchParams();
  if (search.trim()) query.set("q", search.trim());
  if (type.trim()) query.set("type", type.trim());
  if (includeMonsters) query.set("includeMonsters", "true");
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return `/api/v1/campaigns/${encodeURIComponent(campaignId)}/systems/${encodeURIComponent(systemId)}/compendium${suffix}`;
}
