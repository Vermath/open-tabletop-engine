import { LibraryHeader, visibilityLabel } from "./library-header.js";
import { t } from "./i18n.js";
import { searchKey } from "./player-text.js";
import { browserUuid } from "./browser-uuid.js";
import { usePaletteTarget } from "./palette-launch.js";
import { journalWriterAccess } from "./journal-commands.js";
import type { JournalLinkTargetOption, JournalDraft, JournalCreateOptions } from "./journal-commands.js";
export { journalDraftPayload, journalUpdateIdempotencyKey, updateJournalEntry, deleteJournalEntry, type JournalLinkTargetOption, type JournalDraft, type JournalCreateOptions } from "./journal-commands.js";
import { EmptyState } from "./workspace-states.js";
import type {
  Actor,
  JournalBacklink,
  JournalCanonStatus,
  JournalEntityLink,
  JournalEntityType,
  JournalEntry,
  JournalEntryRevision,
  Visibility,
} from "@open-tabletop/core";
import { writePinDrag } from "./scene-pin-drag.js";
import { Film, Folder, History, Link2, NotebookPen, PencilLine, Plus, Save, ScrollText, Trash2, X } from "lucide-react";
import { DeleteAction, useDeleteConfirmation } from "./delete-confirmation.js";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { apiGet, type CampaignSessionInfo, type Snapshot } from "./api.js";
import { campaignSearchAnchorId } from "./campaign-search-navigation.js";
import { WorkspaceLinkButton } from "./workspace-link.js";
import { workspaceSharePath } from "./workspace-route.js";
import { localDraftKey } from "./local-draft-storage.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import { JournalCanonReview } from "./journal-canon-review.js";
import { loreSeat, useLoreDraft } from "./lore-device-draft.js";
import { errorMessage, formatDateTime, formatNumber } from "./sheet-format.js";
import type { SessionRecapSnapshot } from "./session-recap.js";
import { DeferredPanel, LazyPersonalNotebook as PersonalNotebook, LazySessionReplayEditor, LazySessionReplayViewer } from "./deferred-panels.js";
import type { NotebookContext } from "./personal-notebook.js";
import { canUseNotebook } from "./offline-notebook.js";

type JournalCreateDraft = Omit<JournalDraft, "expectedUpdatedAt"> & { pendingKey?: string };

interface JournalBacklinksResponse {
  entryId: string;
  backlinks: JournalBacklink[];
}

interface JournalHistoryResponse {
  entryId: string;
  currentRevision: number;
  revisions: JournalEntryRevision[];
}

export function journalVisibilityHasTargets(visibility: Visibility, visibleToUserIds: readonly string[], visibleToActorIds: readonly string[]): boolean {
  if (visibility === "specific_players") return visibleToUserIds.length > 0;
  if (visibility === "specific_characters") return visibleToActorIds.length > 0;
  return true;
}

export function storedJournalDraft(value: unknown): JournalDraft | undefined {
  if (!value || typeof value !== "object") return undefined;
  const draft = value as Partial<JournalDraft>;
  if ((draft.kind !== "entry" && draft.kind !== "folder") || typeof draft.title !== "string" || typeof draft.body !== "string" || typeof draft.tags !== "string") return undefined;
  if (typeof draft.visibility !== "string" || !["public", "gm_only", "specific_players", "specific_characters"].includes(draft.visibility)) return undefined;
  if (draft.expectedUpdatedAt !== undefined && typeof draft.expectedUpdatedAt !== "string") return undefined;
  if (draft.parentId !== undefined && typeof draft.parentId !== "string") return undefined;
  if (!Array.isArray(draft.visibleToUserIds) || !draft.visibleToUserIds.every((id) => typeof id === "string")) return undefined;
  if (!Array.isArray(draft.visibleToActorIds) || !draft.visibleToActorIds.every((id) => typeof id === "string")) return undefined;
  if (!Array.isArray(draft.links) || !draft.links.every((link) => link && typeof link === "object" && typeof (link as JournalEntityLink).id === "string" && typeof (link as JournalEntityLink).targetId === "string" && typeof (link as JournalEntityLink).targetType === "string"
    && (link.label === undefined || typeof link.label === "string"))) return undefined;
  return draft as JournalDraft;
}

export function journalRevisionStateKey(journal: Pick<JournalEntry, "canonStatus" | "updatedAt">): string {
  return `${journal.updatedAt}:${journal.canonStatus ?? "draft"}`;
}

export function journalLinkDisplay(link: JournalEntityLink, targets: readonly JournalLinkTargetOption[]): { type: JournalEntityType; target: string; relationship?: string } {
  const target = targets.find((candidate) => candidate.type === link.targetType && candidate.id === link.targetId);
  return { type: link.targetType, target: target?.label ?? link.targetId, ...(link.label ? { relationship: link.label } : {}) };
}

export function journalHierarchyRows(journals: readonly JournalEntry[]): Array<{ journal: JournalEntry; depth: number }> {
  const byParent = new Map<string | undefined, JournalEntry[]>();
  const ids = new Set(journals.map((journal) => journal.id));
  for (const journal of journals) {
    const parentId = journal.parentId && ids.has(journal.parentId) ? journal.parentId : undefined;
    byParent.set(parentId, [...(byParent.get(parentId) ?? []), journal]);
  }
  for (const children of byParent.values()) {
    children.sort((left, right) => {
      const kindOrder = (left.kind ?? "entry") === (right.kind ?? "entry") ? 0 : (left.kind ?? "entry") === "folder" ? -1 : 1;
      return kindOrder || left.title.localeCompare(right.title);
    });
  }
  const rows: Array<{ journal: JournalEntry; depth: number }> = [];
  const visited = new Set<string>();
  const visit = (parentId: string | undefined, depth: number) => {
    for (const journal of byParent.get(parentId) ?? []) {
      if (visited.has(journal.id)) continue;
      visited.add(journal.id);
      rows.push({ journal, depth });
      visit(journal.id, depth + 1);
    }
  };
  visit(undefined, 0);
  for (const journal of journals) if (!visited.has(journal.id)) rows.push({ journal, depth: 0 });
  return rows;
}

/** Only inspect records in this seat's snapshot. Preserve ancestor folders as context. */
export function journalSearch(rows: ReturnType<typeof journalHierarchyRows>, query: string) {
  const term = searchKey(query.trim());
  if (!term) return undefined;
  const visible = new Set<string>();
  const path: string[] = [];
  for (const { journal, depth } of rows) {
    path.length = depth;
    path.push(journal.id);
    if ([journal.title, journal.body, ...journal.tags].some(field => searchKey(field).includes(term))) {
      for (const id of path) visible.add(id);
    }
  }
  return visible;
}

export function journalSummary(records: number, folders: number) {
  return {
    records: records === 1 ? t("1 record") : t("{0} records", formatNumber(records)),
    folders: folders === 1 ? t("1 folder") : t("{0} folders", formatNumber(folders)),
  };
}

function requestKey(prefix: string): string {
  const randomId = browserUuid();
  return `${prefix}:${randomId}`;
}

function toggleTarget(values: string[], value: string, checked: boolean): string[] {
  return checked ? [...new Set([...values, value])] : values.filter((candidate) => candidate !== value);
}

interface JournalPanelProps {
  campaignId: string;
  notebook?: NotebookContext;
  notebookNeedsRefresh?: boolean;
  activeJournalId?: string;
  onOpenJournal?(id: string): void;
  currentUserId: string;
  journals: JournalEntry[];
  members: Snapshot["members"];
  actors: Actor[];
  sessions?: CampaignSessionInfo[];
  recapSource?: SessionRecapSnapshot;
  linkTargets: JournalLinkTargetOption[];
  onCreate(options: JournalCreateOptions, onNotice?: (message: string) => void): Promise<void>;
  onUpdate(journal: JournalEntry, input: JournalDraft, onNotice?: (message: string) => void): Promise<void>;
  onDelete(journal: JournalEntry, idempotencyKey: string): Promise<void>;
  onGenerateRecap(visibility: Visibility, idempotencyKey: string, sessionId?: string): Promise<void>;
  onCanonReview(journal: JournalEntry, status: JournalCanonStatus, note: string, idempotencyKey: string): Promise<void>;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  canReadHistory: boolean;
  canCanonReview: boolean;
}

export function JournalPanel(props: JournalPanelProps) {
  const [openSession, setOpenSession] = useState<Map<string, string>>();
  const seat = props.notebook && props.members.find((row) => row.campaignId === props.campaignId
    && row.userId === props.currentUserId && canUseNotebook(row));
  const notebookButton = useRef<HTMLButtonElement>(null);
  const writerView = { actors: props.recapSource?.actors ?? props.actors, hasNotes: Boolean(seat && props.onOpenJournal) };
  function openNotebook() {
    // Give the native dialog a return target, including after a palette jump.
    notebookButton.current?.focus();
    setOpenSession(props.notebook?.session);
  }
  usePaletteTarget("my-notes", Boolean(seat && props.notebook && props.onOpenJournal), openNotebook);
  const viewer = props.canCanonReview ? loreSeat(props.members, props.campaignId, props.currentUserId, "campaign.update") : undefined;
  const reviewer = viewer?.permissions.includes("journal.read") ? viewer : undefined;
  const byId = useMemo(() => new Map(props.journals.map((journal) => [journal.id, journal])), [props.journals]);
  const publicCount = props.journals.filter((journal) => journal.visibility === "public").length;
  const gmOnlyCount = props.journals.filter((journal) => journal.visibility === "gm_only").length;
  const folders = props.journals.filter((journal) => (journal.kind ?? "entry") === "folder");
  const recapSessions = useMemo(() => [...(props.sessions ?? [])]
    .filter((session) => session.status !== "planned" && Boolean(session.startedAt))
    .sort((left, right) => (right.endedAt ?? right.startedAt ?? right.createdAt).localeCompare(left.endedAt ?? left.startedAt ?? left.createdAt)), [props.sessions]);
  const [creating, setCreating] = useState(false);
  const creator = props.canCreate ? loreSeat(props.members, props.campaignId, props.currentUserId, "journal.create") : undefined;
  const creation = useLoreDraft<JournalCreateDraft>({
    subject: "Journal", member: creator, busy: creating,
    legacyKey: localDraftKey("journal-create", props.campaignId, props.currentUserId),
    migrate: (draft) => ({ ...draft, pendingKey: requestKey("journal-create") }),
    initial: { kind: "entry", title: "", body: "", visibility: "gm_only", tags: "prep", visibleToUserIds: [], visibleToActorIds: [], links: [] },
    read(value) {
      const draft = storedJournalDraft(value);
      return draft?.expectedUpdatedAt === undefined ? draft : undefined;
    },
  });
  const { title, body, visibility, tags, visibleToUserIds, visibleToActorIds, kind, parentId = "", links } = creation.draft;
  const editCreation = (patch: Partial<JournalCreateDraft>) => {
    creation.update((current) => ({ ...current, ...patch, pendingKey: requestKey("journal-create") }));
    setCreateStatus("");
  };
  const [createDrawerOpen, setCreateDrawerOpen] = useState(creation.showEditor);
  const editorId = useId();
  const [query, setQuery] = useState("");
  const [searchTarget, setSearchTarget] = useState(props.activeJournalId);
  const [notebookVisit, setNotebookVisit] = useState(0);
  function followNotebookLink(id: string) {
    // The same record can still be selected while hidden by a search.
    setQuery("");
    setNotebookVisit(visit => visit + 1);
    props.onOpenJournal?.(id);
  }
  // Reset before the target card mounts or receives its one focus/scroll effect.
  // Filtering within the current record must keep focus in the search field.
  if (searchTarget !== props.activeJournalId) {
    setSearchTarget(props.activeJournalId);
    setQuery("");
  }
  const rows = useMemo(() => journalHierarchyRows(props.journals), [props.journals]);
  const found = useMemo(() => journalSearch(rows, query), [rows, query]);
  const summary = journalSummary(props.journals.length, folders.length);
  const [createError, setCreateError] = useState("");
  const [createStatus, setCreateStatus] = useState("");
  // A change of audience can unmount the edited card before the save returns.
  const [editNotice, setEditNotice] = useState("");
  const [recapBusy, setRecapBusy] = useState(false);
  const [recapError, setRecapError] = useState("");
  const [recapSessionId, setRecapSessionId] = useState(() => recapSessions[0]?.id ?? "");
  const [reviewingRecap, setReviewingRecap] = useState<string>();
  const createAttemptRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const recapAttemptRef = useRef<string | null>(null);
  const targetsValid = journalVisibilityHasTargets(visibility, visibleToUserIds, visibleToActorIds);
  const recapSession = recapSessions.find((session) => session.id === recapSessionId);

  useEffect(() => {
    if (recapSessionId && !recapSessions.some((session) => session.id === recapSessionId)) setRecapSessionId(recapSessions[0]?.id ?? "");
  }, [recapSessionId, recapSessions]);

  useEffect(() => {
    recapAttemptRef.current = null;
  }, [recapSessionId]);

  async function createEntry() {
    if (creating || !props.canCreate || !title.trim() || !targetsValid) return;
    const fingerprint = JSON.stringify({ kind, parentId, title: title.trim(), body: body.trim(), visibility, visibleToUserIds, visibleToActorIds, tags, links });
    if (createAttemptRef.current?.fingerprint !== fingerprint) {
      const pending = creation.draft.pendingKey;
      const key = typeof pending === "string" && /^journal-create:[a-z0-9-]{1,80}$/.test(pending) ? pending : requestKey("journal-create");
      createAttemptRef.current = { fingerprint, key };
    }
    setCreating(true);
    setCreateError("");
    setCreateStatus("");
    setEditNotice("");
    try {
      let confirmation = kind === "folder" ? "Folder created." : "Entry created and queued for canon review.";
      await props.onCreate({
        kind,
        parentId: parentId || undefined,
        title,
        body,
        visibility,
        visibleToUserIds: visibility === "specific_players" ? visibleToUserIds : [],
        visibleToActorIds: visibility === "specific_characters" ? visibleToActorIds : [],
        tags,
        links,
        idempotencyKey: createAttemptRef.current.key,
      }, (message) => { confirmation = message; });
      creation.reset();
      createAttemptRef.current = null;
      setCreateStatus(confirmation);
    } catch (createFailure) {
      setCreateError(errorMessage(createFailure));
    } finally {
      setCreating(false);
    }
  }

  function discardCreateDraft() {
    if (!creation.discard()) return;
    createAttemptRef.current = null;
    setCreateError("");
    setCreateStatus("Draft discarded.");
  }

  async function generateRecap() {
    if (recapBusy) return;
    if (props.recapSource) return setReviewingRecap(recapSessionId);
    recapAttemptRef.current ??= requestKey("journal-recap");
    setRecapBusy(true);
    setRecapError("");
    try {
      await props.onGenerateRecap(props.canReadHistory ? "gm_only" : "public", recapAttemptRef.current, recapSessionId || undefined);
      recapAttemptRef.current = null;
    } catch (failure) {
      setRecapError(errorMessage(failure));
    } finally {
      setRecapBusy(false);
    }
  }

  return (
    <div className="panel-stack journal-panel">
      <LibraryHeader title={t("Campaign journal")} query={query} onQuery={setQuery}
        searchLabel={t("Search journal")} placeholder={t("Search title, text, or tags")}>
        {seat && props.notebook && props.onOpenJournal && <button type="button" className="ghost-button" aria-haspopup="dialog"
          ref={notebookButton} onClick={openNotebook}><NotebookPen size={16} aria-hidden="true" /> {t("My notes")}</button>}
        {props.canCreate && <button type="button" className="primary-button" aria-expanded={createDrawerOpen} aria-controls={editorId}
          onClick={() => setCreateDrawerOpen(open => !open)}>
          {createDrawerOpen ? <X size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />} {t("New journal record")}
        </button>}
      </LibraryHeader>
      {props.canCreate && (
        <div className="journal-create" id={editorId} hidden={!createDrawerOpen}>
          <form className="operator-section content-import-form create-drawer-form" onSubmit={(event) => { event.preventDefault(); void createEntry(); }}>
            {creation.notice}
            <label><span>Type</span><select aria-label="Journal record type" value={kind} disabled={creating} onChange={(event) => editCreation({ kind: event.target.value as "folder" | "entry" })}><option value="entry">Entry</option><option value="folder">Folder</option></select></label>
            <label><span>Parent folder</span><select aria-label="Journal parent folder" value={parentId} disabled={creating} onChange={(event) => editCreation({ parentId: event.target.value })}><option value="">Top level</option>{folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.title}</option>)}</select></label>
            <label><span>Title</span><input aria-label="Journal title" value={title} disabled={creating} placeholder={kind === "folder" ? "Lore" : "Session note"} onChange={(event) => editCreation({ title: event.target.value })} /></label>
            <label><span>Visibility</span><select aria-label="Journal visibility" value={visibility} disabled={creating} onChange={(event) => editCreation({ visibility: event.target.value as Visibility })}><option value="gm_only">{visibilityLabel("gm_only")}</option><option value="public">{visibilityLabel("public")}</option><option value="specific_players">{visibilityLabel("specific_players")}</option><option value="specific_characters">{visibilityLabel("specific_characters")}</option></select></label>
            <JournalAudienceFields visibility={visibility} members={props.members} actors={props.actors} visibleToUserIds={visibleToUserIds} visibleToActorIds={visibleToActorIds} setVisibleToUserIds={(value) => editCreation({ visibleToUserIds: value })} setVisibleToActorIds={(value) => editCreation({ visibleToActorIds: value })} disabled={creating} />
            {targetsValid && journalWriterNotice(creation.draft, creator, writerView)}
            <label><span>Tags</span><input aria-label="Journal tags" value={tags} disabled={creating} placeholder="prep, clue" onChange={(event) => editCreation({ tags: event.target.value })} /></label>
            <label><span>Body</span><textarea aria-label="Journal body" value={body} disabled={creating} onChange={(event) => editCreation({ body: event.target.value })} /></label>
            <JournalLinksEditor links={links} setLinks={(value) => editCreation({ links: value })} targets={props.linkTargets} disabled={creating} />
            {createError && <p className="creator-error" role="alert">Journal creation failed: {createError}</p>}
            {createStatus && <p className="panel-success" role="status">{createStatus}</p>}
            <button className="primary-button wide" type="submit" disabled={!title.trim() || !targetsValid || creating}><Plus size={16} /> {creating ? "Creating..." : `Create ${kind}`}</button>
            {creation.touched && <button className="ghost-button wide" type="button" disabled={creating} onClick={discardCreateDraft}><Trash2 size={14} /> Discard journal draft</button>}
          </form>
        </div>
      )}
      {props.notebookNeedsRefresh && <p className="account-summary" role="status">
        Your session changed in another tab. Temporary notes were cleared.{" "}
        <button type="button" className="ghost-button" onClick={() => window.location.reload()}>Refresh for My notes</button>
      </p>}
      {seat && props.notebook && props.onOpenJournal && props.notebook.session === openSession &&
        <DeferredPanel label="personal notebook">
          <PersonalNotebook key={JSON.stringify([seat.id, seat.role, seat.createdAt])} seat={seat} context={props.notebook}
            actors={props.actors} journals={props.journals} onJournal={followNotebookLink} close={() => setOpenSession(undefined)} />
        </DeferredPanel>}
      {props.canCreate && (
        <div className="button-row wrap journal-recap">
          <label><span>Recap scope</span><select aria-label="Recap scope" value={recapSessionId} disabled={recapBusy} onChange={(event) => setRecapSessionId(event.target.value)}><option value="">Campaign activity</option>{recapSessions.map((session) => <option key={session.id} value={session.id}>Session {session.number}: {session.title}</option>)}</select></label>
          <button className="ghost-button" type="button" aria-haspopup={props.recapSource && "dialog"} disabled={recapBusy} onClick={() => void generateRecap()}>
            <ScrollText size={15} /> {recapBusy ? "Generating recap..." : recapSession ? `Generate Session ${recapSession.number} recap` : "Generate campaign activity recap"}
          </button>
        </div>
      )}
      {recapError && <p className="creator-error" role="alert">Recap failed: {recapError}</p>}
      {props.canCreate && props.recapSource && reviewingRecap !== undefined && (!reviewingRecap || recapSessions.some((item) => item.id === reviewingRecap)) &&
        <DeferredPanel label="session highlights">
          <LazySessionReplayEditor campaignId={props.campaignId} seat={seat} sessionId={reviewingRecap || undefined} source={props.recapSource}
            canReadPrivate={props.canReadHistory} onCreate={props.onCreate} onClose={() => setReviewingRecap(undefined)} />
        </DeferredPanel>}
      <p className="panel-status-line" aria-label={t("Journal summary")}>
        <span>{summary.records}</span>
        <span>{summary.folders}</span>
        <span>{publicCount === 1 ? t("1 public") : t("{0} public", formatNumber(publicCount))}</span>
        <span>{t("{0} GM only", formatNumber(gmOnlyCount))}</span>
      </p>
      {editNotice && <p className="panel-success" role="status">{editNotice}</p>}
      <section className="journal-list" aria-label="Journal hierarchy">
        {props.journals.length === 0 && <EmptyState icon={<ScrollText size={22} />}
          text={props.canCreate ? t("Use the journal for notes, clues and session recaps.") : t("Journal records shared with you will appear here.")} />}
        {props.journals.length > 0 && found?.size === 0 && <EmptyState icon={<ScrollText size={22} />}
          text={t("No records match this search.")} action={{ label: t("Clear filters"), run: () => setQuery("") }} />}
        {rows.map(({ journal, depth }) => (
          <JournalEntryCard
            hidden={found && !found.has(journal.id)}
            key={journal.id}
            campaignId={props.campaignId}
            currentVisit={props.activeJournalId === journal.id ? notebookVisit : undefined}
            onOpenJournal={props.onOpenJournal}
            currentUserId={props.currentUserId}
            journal={journal}
            depth={depth}
            folders={folders}
            members={props.members}
            actors={props.actors}
            writerView={writerView}
            linkTargets={props.linkTargets}
            canUpdate={props.canUpdate}
            canDelete={props.canDelete}
            canReadHistory={props.canReadHistory}
            canCanonReview={props.canCanonReview}
            readableEntries={byId}
            reviewKey={journal.campaignId === props.campaignId ? localDraftKeyForSeat("journal-review", reviewer, journal.id) : undefined}
            onUpdate={(input) => {
              setEditNotice("");
              return props.onUpdate(journal, input, setEditNotice);
            }}
            onDelete={(key) => props.onDelete(journal, key)}
            onCanonReview={(status, note, key) => props.onCanonReview(journal, status, note, key)}
          />
        ))}
      </section>
    </div>
  );
}

interface JournalWriterView {
  actors: Actor[];
  hasNotes: boolean;
}

function journalWriterNotice(draft: JournalDraft, seat: Snapshot["members"][number] | undefined, view: JournalWriterView) {
  const access = journalWriterAccess(draft, seat, view.actors);
  if (access === "readable") return null;
  const reason = access === "gm_only" ? "This record goes to GMs." :
    access === "specific_players" ? "You haven’t selected yourself." :
    access === "specific_characters" ? "You don’t own any of the selected characters." : "Your seat cannot read the journal.";
  return <p className="account-summary" role="status">
    {reason} You won’t see it in your journal after saving.
    {view.hasNotes && <> For private writing, use <strong>My notes</strong>.</>}
  </p>;
}

interface JournalAudienceFieldsProps {
  visibility: Visibility;
  members: Snapshot["members"];
  actors: Actor[];
  visibleToUserIds: string[];
  visibleToActorIds: string[];
  setVisibleToUserIds(value: string[]): void;
  setVisibleToActorIds(value: string[]): void;
  disabled?: boolean;
}

function JournalAudienceFields({ visibility, members, actors, visibleToUserIds, visibleToActorIds, setVisibleToUserIds, setVisibleToActorIds, disabled = false }: JournalAudienceFieldsProps) {
  if (visibility === "specific_players") return <fieldset className="inline-options" disabled={disabled}><legend>Visible players</legend>{members.map((member) => <label className="inline-check" key={member.user.id}><input type="checkbox" checked={visibleToUserIds.includes(member.user.id)} onChange={(event) => setVisibleToUserIds(toggleTarget(visibleToUserIds, member.user.id, event.target.checked))} /><span>{member.user.displayName || member.user.email || member.role}</span></label>)}</fieldset>;
  if (visibility === "specific_characters") return <fieldset className="inline-options" disabled={disabled}><legend>Visible characters</legend>{actors.map((actor) => <label className="inline-check" key={actor.id}><input type="checkbox" checked={visibleToActorIds.includes(actor.id)} onChange={(event) => setVisibleToActorIds(toggleTarget(visibleToActorIds, actor.id, event.target.checked))} /><span>{actor.name}</span></label>)}</fieldset>;
  return null;
}

interface JournalLinksEditorProps {
  links: JournalEntityLink[];
  setLinks(value: JournalEntityLink[]): void;
  targets: JournalLinkTargetOption[];
  disabled?: boolean;
}

function JournalLinksEditor({ links, setLinks, targets, disabled = false }: JournalLinksEditorProps) {
  const [targetValue, setTargetValue] = useState("");
  const [label, setLabel] = useState("");
  const available = targets.filter((target) => !links.some((link) => link.targetType === target.type && link.targetId === target.id));
  function addLink() {
    const target = available.find((candidate) => `${candidate.type}:${candidate.id}` === targetValue);
    if (!target) return;
    setLinks([...links, { id: requestKey("journal-link"), targetType: target.type, targetId: target.id, ...(label.trim() ? { label: label.trim() } : {}) }]);
    setTargetValue("");
    setLabel("");
  }
  return (
    <fieldset className="operator-section journal-links-editor" disabled={disabled}>
      <legend>{t("Related records")}</legend>
      {links.length > 0 && <ul className="plain-list">{links.map((link) => <li key={link.id}><span>{link.label || journalLinkDisplay(link, targets).target}</span><button className="ghost-button" type="button" aria-label={`Remove link ${link.label || link.targetId}`} onClick={() => setLinks(links.filter((candidate) => candidate.id !== link.id))}><X size={13} /> Remove</button></li>)}</ul>}
      <label><span>Linked record</span><select aria-label="Linked journal entity" value={targetValue} onChange={(event) => setTargetValue(event.target.value)}><option value="">Select a visible campaign record</option>{available.map((target) => <option key={`${target.type}:${target.id}`} value={`${target.type}:${target.id}`}>{target.type}: {target.label}</option>)}</select></label>
      <label><span>Link label</span><input aria-label="Journal link label" value={label} maxLength={120} placeholder="Optional relationship" onChange={(event) => setLabel(event.target.value)} /></label>
      <button className="ghost-button" type="button" disabled={disabled || !targetValue} onClick={addLink}><Link2 size={14} /> Add link</button>
    </fieldset>
  );
}

/** A loaded backlink loses its label and title as soon as the source is no longer shared. */
export function currentJournalBacklinks(entries: ReadonlyMap<string, JournalEntry>, target: JournalEntry, fetched: JournalBacklink[]) {
  return fetched.flatMap((backlink) => {
    const source = entries.get(backlink.sourceEntryId);
    if (!source || source.campaignId !== target.campaignId) return [];
    const link = source.links?.find((item) => item.id === backlink.link.id && item.targetType === "journal" && item.targetId === target.id);
    return link ? [{ sourceEntryId: source.id, sourceTitle: source.title, link }] : [];
  });
}

interface JournalEntryCardProps {
  writerView: JournalWriterView;
  readableEntries: ReadonlyMap<string, JournalEntry>;
  reviewKey?: string;
  campaignId: string;
  currentVisit?: number;
  hidden?: boolean;
  onOpenJournal?(id: string): void;
  currentUserId: string;
  journal: JournalEntry;
  depth: number;
  folders: JournalEntry[];
  members: Snapshot["members"];
  actors: Actor[];
  linkTargets: JournalLinkTargetOption[];
  canUpdate: boolean;
  canDelete: boolean;
  canReadHistory: boolean;
  canCanonReview: boolean;
  onUpdate(input: JournalDraft): Promise<void>;
  onDelete(idempotencyKey: string): Promise<void>;
  onCanonReview(status: JournalCanonStatus, note: string, idempotencyKey: string): Promise<void>;
}

function JournalEntryCard(props: JournalEntryCardProps) {
  const article = useRef<HTMLElement>(null);
  const [replaying, setReplaying] = useState(false);
  const replay = props.journal.kind !== "folder" && props.journal.tags.includes("session-highlights");
  const path = workspaceSharePath(props.campaignId, "journal", props.journal.id);
  const current = props.currentVisit !== undefined;
  useEffect(() => {
    if (props.currentVisit === undefined) return;
    article.current?.focus({ preventScroll: true });
    article.current?.scrollIntoView({ block: "start", inline: "nearest" });
  }, [props.currentVisit]);
  const [editing, setEditing] = useState(false);
  const deletion = useDeleteConfirmation(props.canDelete ? props.journal : undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [fetched, setBacklinks] = useState<JournalBacklink[] | null>(null);
  const backlinks = fetched && currentJournalBacklinks(props.readableEntries, props.journal, fetched);
  const [history, setHistory] = useState<JournalEntryRevision[] | null>(null);
  const deleteKeyRef = useRef<string | null>(null);
  const reviewAttemptRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const kind = props.journal.kind ?? "entry";
  const revisionStateKey = journalRevisionStateKey(props.journal);
  const availableLinkTargets = props.linkTargets.filter((target) => !(target.type === "journal" && target.id === props.journal.id));
  const outgoingLinks = (props.journal.links ?? []).map((link) => ({ link, display: journalLinkDisplay(link, props.linkTargets) }));

  useEffect(() => {
    setBacklinks(null);
    setHistory(null);
    setError("");
    setSuccess("");
    deleteKeyRef.current = null;
    reviewAttemptRef.current = null;
  }, [revisionStateKey]);

  async function run(action: () => Promise<void>, successMessage: string): Promise<boolean> {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await action();
      setSuccess(successMessage);
      return true;
    } catch (failure) {
      setError(errorMessage(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function save(input: JournalDraft): Promise<boolean> {
    return run(() => props.onUpdate(input), "Journal changes saved and queued for canon review.");
  }

  async function remove() {
    if (!deletion.armed || busy) return;
    deleteKeyRef.current ??= requestKey("journal-delete");
    await run(() => props.onDelete(deleteKeyRef.current!), "Journal record deleted.");
  }

  async function loadBacklinks() {
    await run(async () => {
      const result = await apiGet<JournalBacklinksResponse>(`/api/v1/journal/${props.journal.id}/backlinks`);
      setBacklinks(result.backlinks);
    }, "Backlinks loaded.");
  }

  async function loadHistory() {
    await run(async () => {
      const result = await apiGet<JournalHistoryResponse>(`/api/v1/journal/${props.journal.id}/history`);
      setHistory(result.revisions);
    }, "Revision history loaded.");
  }

  async function reviewCanon(reviewStatus: JournalCanonStatus, reviewNote: string) {
    const fingerprint = JSON.stringify({ updatedAt: props.journal.updatedAt, status: reviewStatus, note: reviewNote.trim() });
    if (reviewAttemptRef.current?.fingerprint !== fingerprint) reviewAttemptRef.current = { fingerprint, key: requestKey("journal-canon-review") };
    return run(async () => {
      await props.onCanonReview(reviewStatus, reviewNote, reviewAttemptRef.current!.key);
      reviewAttemptRef.current = null;
    }, `Canon review set to ${reviewStatus.replace("_", " ")}.`);
  }

  return (
    <article ref={article} hidden={props.hidden} data-current={current || undefined} draggable={props.canUpdate && kind !== "folder" && !editing} onDragStart={(event) => writePinDrag(event.dataTransfer, { targetType: "journal", targetId: props.journal.id })} id={campaignSearchAnchorId("journal", props.journal.id)} className="journal-entry" data-depth={Math.min(props.depth, 6)} aria-label={`Journal ${kind} ${props.journal.title}`} tabIndex={-1}>
      <div className="operator-heading"><span>{kind === "folder" ? <><Folder size={14} aria-hidden="true" /> {t("Folder")} · {visibilityLabel(props.journal.visibility)}</> : visibilityLabel(props.journal.visibility)}</span><strong>{(props.journal.canonStatus ?? "draft").replace("_", " ")}</strong></div>
      <h3>{props.onOpenJournal && path ? (
        <a href={path} draggable={false} aria-current={current ? "location" : undefined} onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          props.onOpenJournal?.(props.journal.id);
        }}>{props.journal.title}</a>
      ) : props.journal.title}</h3>
      {replay ? <>
        <button type="button" className="ghost-button" aria-haspopup="dialog" onClick={() => setReplaying(true)}>
          <Film size={15} aria-hidden="true" /> Replay highlights
        </button>
        <details><summary>Read transcript</summary><p style={{ whiteSpace: "pre-wrap" }}>{props.journal.body}</p></details>
        {replaying && <DeferredPanel label="session replay">
          <LazySessionReplayViewer key={props.journal.updatedAt} journal={props.journal} onClose={() => setReplaying(false)} />
        </DeferredPanel>}
      </> : props.journal.body && <p>{props.journal.body}</p>}
      {outgoingLinks.length > 0 && (
        <section className="journal-knowledge-graph" aria-label={`Knowledge graph links from ${props.journal.title}`}>
          <h4>Knowledge graph</h4>
          <ul className="plain-list" aria-label="Outgoing journal links">
            {outgoingLinks.map(({ link, display }) => <li key={link.id}><Link2 size={13} /><span className="journal-entity-type">{display.type}</span><strong>{display.target}</strong>{display.relationship && <span>{display.relationship}</span>}</li>)}
          </ul>
        </section>
      )}
      <p className="muted-copy">Revision {formatNumber(props.journal.revision ?? 1)} · Updated {formatDateTime(props.journal.updatedAt)}</p>
      <div className="button-row wrap journal-entry-actions">
        <WorkspaceLinkButton campaignId={props.journal.campaignId} kind="journal" id={props.journal.id} label={`Copy journal link for ${props.journal.title}`} />
        <button className="ghost-button" type="button" disabled={busy} aria-expanded={backlinks !== null} onClick={() => backlinks === null ? void loadBacklinks() : setBacklinks(null)}><Link2 size={14} /> {backlinks === null ? "Backlinks" : "Hide backlinks"}</button>
        {props.canReadHistory && <button className="ghost-button" type="button" disabled={busy} aria-expanded={history !== null} onClick={() => history === null ? void loadHistory() : setHistory(null)}><History size={14} /> {history === null ? "History" : "Hide history"}</button>}
        {props.canUpdate && <button className="ghost-button" type="button" disabled={busy} onClick={() => { setEditing((open) => !open); deletion.cancel(); }}><PencilLine size={14} /> {editing ? "Close edit" : "Edit"}</button>}
        {props.canDelete && <DeleteAction confirmation={deletion} keep={kind === "folder" ? "Keep folder" : "Keep entry"}
          busy={busy} onRequest={() => setEditing(false)} onConfirm={remove} />}
      </div>
      {backlinks !== null && <section className="operator-section journal-knowledge-graph" aria-label={`Backlinks for ${props.journal.title}`}><h4>Incoming graph links</h4>{backlinks.length === 0 ? <p>No visible journal entries link here.</p> : <ul className="plain-list">{backlinks.map((backlink) => <li key={`${backlink.sourceEntryId}:${backlink.link.id}`}><Link2 size={13} /><span className="journal-entity-type">journal</span><strong>{backlink.sourceTitle}</strong></li>)}</ul>}</section>}
      {props.canReadHistory && history !== null && <section className="operator-section" aria-label={`Revision history for ${props.journal.title}`}><h4>Revision history</h4><ol className="plain-list">{history.map((revision) => <li key={revision.id}><strong>Revision {revision.revision}</strong> · {formatDateTime(revision.createdAt)} · {revision.canonStatus.replace("_", " ")}<p>{revision.body || "No body."}</p></li>)}</ol></section>}
      {props.canCanonReview && kind === "entry" && <JournalCanonReview key={props.reviewKey} storageKey={props.reviewKey}
        revision={revisionStateKey} journal={props.journal} busy={busy} onApply={reviewCanon} />}
      {error && <p className="creator-error" role="alert">{error}</p>}
      {success && <p className="panel-success" role="status">{success}</p>}
      {editing && props.canUpdate && <JournalEntryEditor key={props.journal.id} campaignId={props.campaignId} currentUserId={props.currentUserId} journal={props.journal} folders={props.folders} members={props.members} actors={props.actors} writerView={props.writerView} linkTargets={availableLinkTargets} busy={busy} onSave={save} onSaved={() => setEditing(false)} onCancel={() => setEditing(false)} />}
    </article>
  );
}

interface JournalEntryEditorProps {
  writerView?: JournalWriterView;
  campaignId: string;
  currentUserId: string;
  journal: JournalEntry;
  folders: JournalEntry[];
  members: Snapshot["members"];
  actors: Actor[];
  linkTargets: JournalLinkTargetOption[];
  busy: boolean;
  onSave(input: JournalDraft): Promise<boolean>;
  onSaved(): void;
  onCancel(): void;
}

/** Keep the recoverable browser draft unless the server confirmed the update. */
export async function clearJournalDraftAfterConfirmedSave<T>(
  draft: T,
  onSave: (value: T) => Promise<boolean>,
  clearDraft: () => void
): Promise<boolean> {
  const saved = await onSave(draft);
  if (saved) clearDraft();
  return saved;
}

export function JournalEntryEditor({ campaignId, currentUserId, journal, folders, members, actors, writerView, linkTargets, busy, onSave, onSaved, onCancel }: JournalEntryEditorProps) {
  const initialDraft: JournalDraft = {
    expectedUpdatedAt: journal.updatedAt,
    kind: journal.kind ?? "entry",
    parentId: journal.parentId,
    title: journal.title,
    body: journal.body,
    visibility: journal.visibility,
    visibleToUserIds: journal.visibility === "specific_players" ? journal.visibleToUserIds : [],
    visibleToActorIds: journal.visibility === "specific_characters" ? journal.visibleToActorIds : [],
    tags: journal.tags.join(", "),
    links: (journal.links ?? []).map((link) => ({ ...link })),
  };
  const member = journal.campaignId === campaignId ? loreSeat(members, campaignId, currentUserId, "journal.update") : undefined;
  const editor = useLoreDraft({
    member,
    subject: "Journal edit", recordId: journal.id, initial: initialDraft, busy, read: storedJournalDraft,
    legacyKey: localDraftKey("journal-edit", campaignId, currentUserId, journal.id),
  });
  const { draft, update: updateDraft } = editor;
  const targetsValid = journalVisibilityHasTargets(draft.visibility, draft.visibleToUserIds, draft.visibleToActorIds);
  const stale = draft.expectedUpdatedAt !== journal.updatedAt;
  const saveDraft = async () => {
    if (busy || stale || !targetsValid || !draft.title.trim()) return;
    const saved = await clearJournalDraftAfterConfirmedSave(draft, onSave, editor.reset);
    if (saved) onSaved();
  };
  const discardDraft = () => {
    if (editor.discard()) onCancel();
  };
  return (
    <form className="operator-section content-import-form journal-edit-form" aria-label={`Edit journal ${journal.title}`} onSubmit={(event) => { event.preventDefault(); void saveDraft(); }}>
      {editor.notice}
      {stale && <div className="lore-load-state error editor-conflict" role="alert">
        <p>This journal changed elsewhere. Review the latest version before discarding your edits.</p>
        <details>
          <summary>Review latest saved journal</summary>
          <strong>{journal.title}</strong>
          <p>{journal.body}</p>
          <p>Tags · {journal.tags.join(", ") || "None"}</p>
        </details>
        <button className="ghost-button small" type="button" disabled={busy} onClick={editor.discard}>Discard draft and load latest</button>
      </div>}
      <label><span>Type</span><select aria-label="Edit journal record type" value={draft.kind} disabled={busy} onChange={(event) => updateDraft((current) => ({ ...current, kind: event.target.value as "folder" | "entry" }))}><option value="entry">Entry</option><option value="folder">Folder</option></select></label>
      <label><span>Parent folder</span><select aria-label="Edit journal parent folder" value={draft.parentId ?? ""} disabled={busy} onChange={(event) => updateDraft((current) => ({ ...current, parentId: event.target.value || undefined }))}><option value="">Top level</option>{folders.filter((folder) => folder.id !== journal.id).map((folder) => <option key={folder.id} value={folder.id}>{folder.title}</option>)}</select></label>
      <label><span>Title</span><input aria-label="Edit journal title" value={draft.title} required disabled={busy} onChange={(event) => updateDraft((current) => ({ ...current, title: event.target.value }))} /></label>
      <label><span>Visibility</span><select aria-label="Edit journal visibility" value={draft.visibility} disabled={busy} onChange={(event) => updateDraft((current) => ({ ...current, visibility: event.target.value as Visibility }))}><option value="gm_only">{visibilityLabel("gm_only")}</option><option value="public">{visibilityLabel("public")}</option><option value="specific_players">{visibilityLabel("specific_players")}</option><option value="specific_characters">{visibilityLabel("specific_characters")}</option></select></label>
      {journal.tags.includes("recap") && journal.visibility === "gm_only" && draft.visibility !== "gm_only" &&
        <label className="inline-check"><input type="checkbox" required disabled={busy} /><span>I reviewed the title and transcript for private rolls and GM notes before sharing.</span></label>}
      <JournalAudienceFields visibility={draft.visibility} members={members} actors={actors} visibleToUserIds={draft.visibleToUserIds} visibleToActorIds={draft.visibleToActorIds} setVisibleToUserIds={(value) => updateDraft((current) => ({ ...current, visibleToUserIds: value }))} setVisibleToActorIds={(value) => updateDraft((current) => ({ ...current, visibleToActorIds: value }))} disabled={busy} />
      {targetsValid && journalWriterNotice(draft, member, writerView ?? { actors, hasNotes: false })}
      <label><span>Tags</span><input aria-label="Edit journal tags" value={draft.tags} disabled={busy} onChange={(event) => updateDraft((current) => ({ ...current, tags: event.target.value }))} /></label>
      <label><span>Body</span><textarea aria-label="Edit journal body" value={draft.body} rows={5} disabled={busy} onChange={(event) => updateDraft((current) => ({ ...current, body: event.target.value }))} /></label>
      <JournalLinksEditor links={draft.links} setLinks={(links) => updateDraft((current) => ({ ...current, links }))} targets={linkTargets} disabled={busy} />
      <div className="button-row wrap"><button className="primary-button" type="submit" disabled={busy || stale || !draft.title.trim() || !targetsValid}><Save size={14} /> Save changes</button><button className="ghost-button" type="button" disabled={busy} onClick={onCancel}><X size={14} /> Close and keep draft</button>{editor.touched && <button className="ghost-button" type="button" disabled={busy} onClick={discardDraft}><Trash2 size={14} /> Discard draft</button>}</div>
    </form>
  );
}
