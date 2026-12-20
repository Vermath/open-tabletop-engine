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
import { BookOpenCheck, Film, Folder, History, Link2, PencilLine, Plus, Save, ScrollText, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiDelete, apiGet, apiPatch, type CampaignSessionInfo, type Snapshot } from "./api.js";
import { campaignSearchAnchorId } from "./campaign-search-panel.js";
import { WorkspaceLinkButton } from "./workspace-link.js";
import { workspaceSharePath } from "./workspace-route.js";
import { DraftPersistenceNotice, draftPersistenceStatus, type DraftPersistenceStatus } from "./draft-persistence-notice.js";
import { localDraftKey, readLocalDraft, removeLocalDraft, writeLocalDraft } from "./local-draft-storage.js";
import { errorMessage, formatDateTime, formatNumber } from "./sheet-format.js";
import type { SessionRecapSnapshot } from "./session-recap.js";
import { DeferredPanel, LazySessionReplayEditor, LazySessionReplayViewer } from "./deferred-panels.js";

export interface JournalLinkTargetOption {
  type: JournalEntityType;
  id: string;
  label: string;
}

export interface JournalDraft {
  expectedUpdatedAt?: string;
  kind: "folder" | "entry";
  parentId?: string;
  title: string;
  body: string;
  visibility: Visibility;
  visibleToUserIds: string[];
  visibleToActorIds: string[];
  tags: string;
  links: JournalEntityLink[];
}

export interface JournalCreateOptions {
  kind: "folder" | "entry";
  parentId?: string;
  title: string;
  body: string;
  visibility: Visibility;
  visibleToUserIds: string[];
  visibleToActorIds: string[];
  tags: string;
  links: JournalEntityLink[];
  idempotencyKey: string;
}

interface JournalCreateDraft extends Omit<JournalDraft, "expectedUpdatedAt"> {}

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

export function journalDraftPayload(input: JournalDraft) {
  return {
    ...(input.expectedUpdatedAt ? { expectedUpdatedAt: input.expectedUpdatedAt } : {}),
    kind: input.kind,
    parentId: input.parentId ?? null,
    title: input.title.trim(),
    body: input.body.trim(),
    visibility: input.visibility,
    visibleToUserIds: input.visibility === "specific_players" ? [...new Set(input.visibleToUserIds)] : [],
    visibleToActorIds: input.visibility === "specific_characters" ? [...new Set(input.visibleToActorIds)] : [],
    tags: [...new Set(input.tags.split(",").map((tag) => tag.trim()).filter(Boolean))],
    links: input.links.map((link) => ({ ...link })),
  };
}

export function storedJournalDraft(value: unknown): JournalDraft | undefined {
  if (!value || typeof value !== "object") return undefined;
  const draft = value as Partial<JournalDraft>;
  if ((draft.kind !== "entry" && draft.kind !== "folder") || typeof draft.title !== "string" || typeof draft.body !== "string" || typeof draft.tags !== "string") return undefined;
  if (!["public", "gm_only", "specific_players", "specific_characters"].includes(String(draft.visibility))) return undefined;
  if (!Array.isArray(draft.visibleToUserIds) || !draft.visibleToUserIds.every((id) => typeof id === "string")) return undefined;
  if (!Array.isArray(draft.visibleToActorIds) || !draft.visibleToActorIds.every((id) => typeof id === "string")) return undefined;
  if (!Array.isArray(draft.links) || !draft.links.every((link) => link && typeof link === "object" && typeof (link as JournalEntityLink).id === "string" && typeof (link as JournalEntityLink).targetId === "string" && typeof (link as JournalEntityLink).targetType === "string")) return undefined;
  return draft as JournalDraft;
}

function opaqueJournalPayloadFingerprint(value: unknown): string {
  const text = JSON.stringify(value);
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193) >>> 0;
    second = Math.imul(second ^ (code + index), 0x85ebca6b) >>> 0;
  }
  return `${first.toString(16).padStart(8, "0")}${second.toString(16).padStart(8, "0")}`;
}

export function journalUpdateIdempotencyKey(entryId: string, input: JournalDraft): string {
  const expectedUpdatedAt = input.expectedUpdatedAt;
  if (!expectedUpdatedAt) throw new Error("Reload the journal entry before saving changes.");
  return `journal-update:${entryId}:${expectedUpdatedAt}:${opaqueJournalPayloadFingerprint(journalDraftPayload(input))}`;
}

export function journalRevisionStateKey(journal: Pick<JournalEntry, "canonStatus" | "updatedAt">): string {
  return `${journal.updatedAt}:${journal.canonStatus ?? "draft"}`;
}

export function journalLinkDisplay(link: JournalEntityLink, targets: readonly JournalLinkTargetOption[]): { type: JournalEntityType; target: string; relationship?: string } {
  const target = targets.find((candidate) => candidate.type === link.targetType && candidate.id === link.targetId);
  return { type: link.targetType, target: target?.label ?? link.targetId, ...(link.label ? { relationship: link.label } : {}) };
}

export function updateJournalEntry(entryId: string, input: JournalDraft): Promise<JournalEntry> {
  const expectedUpdatedAt = input.expectedUpdatedAt;
  if (!expectedUpdatedAt) return Promise.reject(new Error("Reload the journal entry before saving changes."));
  return apiPatch<JournalEntry>(`/api/v1/journal/${entryId}`, journalDraftPayload(input), {
    idempotencyKey: journalUpdateIdempotencyKey(entryId, input),
  });
}

export function deleteJournalEntry(entryId: string, expectedUpdatedAt: string, idempotencyKey: string): Promise<JournalEntry> {
  return apiDelete<JournalEntry>(`/api/v1/journal/${entryId}?expectedUpdatedAt=${encodeURIComponent(expectedUpdatedAt)}`, { idempotencyKey });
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

function requestKey(prefix: string): string {
  const randomId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}:${randomId}`;
}

function toggleTarget(values: string[], value: string, checked: boolean): string[] {
  return checked ? [...new Set([...values, value])] : values.filter((candidate) => candidate !== value);
}

interface JournalPanelProps {
  campaignId: string;
  activeJournalId?: string;
  onOpenJournal?(id: string): void;
  currentUserId: string;
  journals: JournalEntry[];
  members: Snapshot["members"];
  actors: Actor[];
  sessions?: CampaignSessionInfo[];
  recapSource?: SessionRecapSnapshot;
  linkTargets: JournalLinkTargetOption[];
  onCreate(options: JournalCreateOptions): Promise<void>;
  onUpdate(journal: JournalEntry, input: JournalDraft): Promise<void>;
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
  const publicCount = props.journals.filter((journal) => journal.visibility === "public").length;
  const gmOnlyCount = props.journals.filter((journal) => journal.visibility === "gm_only").length;
  const folderCount = props.journals.filter((journal) => (journal.kind ?? "entry") === "folder").length;
  const folders = props.journals.filter((journal) => (journal.kind ?? "entry") === "folder");
  const recapSessions = useMemo(() => [...(props.sessions ?? [])]
    .filter((session) => session.status !== "planned" && Boolean(session.startedAt))
    .sort((left, right) => (right.endedAt ?? right.startedAt ?? right.createdAt).localeCompare(left.endedAt ?? left.startedAt ?? left.createdAt)), [props.sessions]);
  const createDraftKey = localDraftKey("journal-create", props.campaignId, props.currentUserId);
  const [recoveredCreateDraft] = useState(() => storedJournalDraft(readLocalDraft<unknown>(createDraftKey)) as JournalCreateDraft | undefined);
  const [title, setTitle] = useState(recoveredCreateDraft?.title ?? "");
  const [body, setBody] = useState(recoveredCreateDraft?.body ?? "");
  const [visibility, setVisibility] = useState<Visibility>(recoveredCreateDraft?.visibility ?? "gm_only");
  const [tags, setTags] = useState(recoveredCreateDraft?.tags ?? "prep");
  const [visibleToUserIds, setVisibleToUserIds] = useState<string[]>(recoveredCreateDraft?.visibleToUserIds ?? []);
  const [visibleToActorIds, setVisibleToActorIds] = useState<string[]>(recoveredCreateDraft?.visibleToActorIds ?? []);
  const [kind, setKind] = useState<"folder" | "entry">(recoveredCreateDraft?.kind ?? "entry");
  const [parentId, setParentId] = useState(recoveredCreateDraft?.parentId ?? "");
  const [links, setLinks] = useState<JournalEntityLink[]>(recoveredCreateDraft?.links ?? []);
  const [draftTouched, setDraftTouched] = useState(Boolean(recoveredCreateDraft));
  const [createDrawerOpen, setCreateDrawerOpen] = useState(Boolean(recoveredCreateDraft));
  const [draftPersistence, setDraftPersistence] = useState<DraftPersistenceStatus>(recoveredCreateDraft ? "saved" : "idle");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [createStatus, setCreateStatus] = useState("");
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

  useEffect(() => {
    if (!draftTouched) return;
    setDraftPersistence(draftPersistenceStatus(writeLocalDraft(createDraftKey, {
      kind,
      parentId: parentId || undefined,
      title,
      body,
      visibility,
      visibleToUserIds,
      visibleToActorIds,
      tags,
      links
    } satisfies JournalCreateDraft)));
  }, [body, createDraftKey, draftTouched, kind, links, parentId, tags, title, visibility, visibleToActorIds, visibleToUserIds]);

  async function createEntry() {
    if (creating || !targetsValid) return;
    const fingerprint = JSON.stringify({ kind, parentId, title: title.trim(), body: body.trim(), visibility, visibleToUserIds, visibleToActorIds, tags, links });
    if (createAttemptRef.current?.fingerprint !== fingerprint) {
      createAttemptRef.current = { fingerprint, key: requestKey("journal-create") };
    }
    setCreating(true);
    setCreateError("");
    setCreateStatus("");
    try {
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
      });
      removeLocalDraft(createDraftKey);
      setDraftTouched(false);
      setDraftPersistence("idle");
      createAttemptRef.current = null;
      setTitle("");
      setBody("");
      setVisibility("gm_only");
      setTags("prep");
      setVisibleToUserIds([]);
      setVisibleToActorIds([]);
      setLinks([]);
      setCreateStatus(kind === "folder" ? "Folder created." : "Entry created and queued for canon review.");
    } catch (createFailure) {
      setCreateError(errorMessage(createFailure));
    } finally {
      setCreating(false);
    }
  }

  function discardCreateDraft() {
    removeLocalDraft(createDraftKey);
    setVisibleToUserIds([]);
    setVisibleToActorIds([]);
    setKind("entry");
    setParentId("");
    setLinks([]);
    setTitle("");
    setBody("");
    setVisibility("gm_only");
    setTags("prep");
    setDraftTouched(false);
    setDraftPersistence("idle");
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
    <div className="panel-stack">
      <header className="panel-hero">
        <div><div className="section-title">Journal</div><h2>Campaign Knowledge</h2></div>
      </header>
      {props.canCreate && (
        <div className="button-row wrap">
          <label><span>Recap scope</span><select aria-label="Recap scope" value={recapSessionId} disabled={recapBusy} onChange={(event) => setRecapSessionId(event.target.value)}><option value="">Campaign activity</option>{recapSessions.map((session) => <option key={session.id} value={session.id}>Session {session.number}: {session.title}</option>)}</select></label>
          <button className="ghost-button" type="button" aria-haspopup={props.recapSource && "dialog"} disabled={recapBusy} onClick={() => void generateRecap()}>
            <ScrollText size={15} /> {recapBusy ? "Generating recap..." : recapSession ? `Generate Session ${recapSession.number} recap` : "Generate campaign activity recap"}
          </button>
        </div>
      )}
      {recapError && <p className="creator-error" role="alert">Recap failed: {recapError}</p>}
      {props.canCreate && props.recapSource && reviewingRecap !== undefined && (!reviewingRecap || recapSessions.some((item) => item.id === reviewingRecap)) &&
        <DeferredPanel label="session highlights">
          <LazySessionReplayEditor campaignId={props.campaignId} sessionId={reviewingRecap || undefined} source={props.recapSource}
            canReadPrivate={props.canReadHistory} onCreate={props.onCreate} onClose={() => setReviewingRecap(undefined)} />
        </DeferredPanel>}
      <p className="panel-status-line" aria-label="Journal summary">
        <span>{formatNumber(props.journals.length)} records</span>
        <span>{formatNumber(folderCount)} folders</span>
        <span>{formatNumber(publicCount)} public</span>
        <span>{formatNumber(gmOnlyCount)} GM only</span>
      </p>
      {props.canCreate && (
        <details
          className="create-drawer"
          open={createDrawerOpen}
          onToggle={(event) => setCreateDrawerOpen(event.currentTarget.open)}
        >
          <summary><Plus size={15} /> New journal record</summary>
          <form className="operator-section content-import-form create-drawer-form" onSubmit={(event) => { event.preventDefault(); void createEntry(); }}>
            <DraftPersistenceNotice subject="Journal" status={draftPersistence} />
            <label><span>Type</span><select aria-label="Journal record type" value={kind} disabled={creating} onChange={(event) => { setDraftTouched(true); setKind(event.target.value as "folder" | "entry"); }}><option value="entry">Entry</option><option value="folder">Folder</option></select></label>
            <label><span>Parent folder</span><select aria-label="Journal parent folder" value={parentId} disabled={creating} onChange={(event) => { setDraftTouched(true); setParentId(event.target.value); }}><option value="">Top level</option>{folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.title}</option>)}</select></label>
            <label><span>Title</span><input aria-label="Journal title" value={title} disabled={creating} placeholder={kind === "folder" ? "Lore" : "Session note"} onChange={(event) => { setDraftTouched(true); setTitle(event.target.value); }} /></label>
            <label><span>Visibility</span><select aria-label="Journal visibility" value={visibility} disabled={creating} onChange={(event) => { setDraftTouched(true); setVisibility(event.target.value as Visibility); }}><option value="gm_only">GM only</option><option value="public">Public</option><option value="specific_players">Specific players</option><option value="specific_characters">Specific characters</option></select></label>
            <JournalAudienceFields visibility={visibility} members={props.members} actors={props.actors} visibleToUserIds={visibleToUserIds} visibleToActorIds={visibleToActorIds} setVisibleToUserIds={(value) => { setDraftTouched(true); setVisibleToUserIds(value); }} setVisibleToActorIds={(value) => { setDraftTouched(true); setVisibleToActorIds(value); }} disabled={creating} />
            <label><span>Tags</span><input aria-label="Journal tags" value={tags} disabled={creating} placeholder="prep, clue" onChange={(event) => { setDraftTouched(true); setTags(event.target.value); }} /></label>
            <label><span>Body</span><textarea aria-label="Journal body" value={body} disabled={creating} onChange={(event) => { setDraftTouched(true); setBody(event.target.value); }} /></label>
            <JournalLinksEditor links={links} setLinks={(value) => { setDraftTouched(true); setLinks(value); }} targets={props.linkTargets} disabled={creating} />
            {createError && <p className="creator-error" role="alert">Journal creation failed: {createError}</p>}
            {createStatus && <p className="panel-success" role="status">{createStatus}</p>}
            <button className="primary-button wide" type="submit" disabled={!title.trim() || !targetsValid || creating}><Plus size={16} /> {creating ? "Creating..." : `Create ${kind}`}</button>
            {draftTouched && <button className="ghost-button wide" type="button" disabled={creating} onClick={discardCreateDraft}><Trash2 size={14} /> Discard journal draft</button>}
          </form>
        </details>
      )}
      <section className="journal-list" aria-label="Journal hierarchy">
        {props.journals.length === 0 ? <EmptyState icon={<ScrollText size={17} />} text="The session Recap is ready after play." action={props.canCreate ? { label: "Write the first record", run: () => setCreateDrawerOpen(true) } : undefined} /> : journalHierarchyRows(props.journals).map(({ journal, depth }) => (
          <JournalEntryCard
            key={journal.id}
            campaignId={props.campaignId}
            current={props.activeJournalId === journal.id}
            onOpenJournal={props.onOpenJournal}
            currentUserId={props.currentUserId}
            journal={journal}
            depth={depth}
            folders={folders}
            members={props.members}
            actors={props.actors}
            linkTargets={props.linkTargets}
            canUpdate={props.canUpdate}
            canDelete={props.canDelete}
            canReadHistory={props.canReadHistory}
            canCanonReview={props.canCanonReview}
            onUpdate={(input) => props.onUpdate(journal, input)}
            onDelete={(key) => props.onDelete(journal, key)}
            onCanonReview={(status, note, key) => props.onCanonReview(journal, status, note, key)}
          />
        ))}
      </section>
    </div>
  );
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
      <legend>Typed entity links</legend>
      {links.length > 0 && <ul className="plain-list">{links.map((link) => <li key={link.id}><span>{link.label || `${link.targetType}: ${link.targetId}`}</span><button className="ghost-button" type="button" aria-label={`Remove link ${link.label || link.targetId}`} onClick={() => setLinks(links.filter((candidate) => candidate.id !== link.id))}><X size={13} /> Remove</button></li>)}</ul>}
      <label><span>Linked record</span><select aria-label="Linked journal entity" value={targetValue} onChange={(event) => setTargetValue(event.target.value)}><option value="">Select a visible campaign record</option>{available.map((target) => <option key={`${target.type}:${target.id}`} value={`${target.type}:${target.id}`}>{target.type}: {target.label}</option>)}</select></label>
      <label><span>Link label</span><input aria-label="Journal link label" value={label} maxLength={120} placeholder="Optional relationship" onChange={(event) => setLabel(event.target.value)} /></label>
      <button className="ghost-button" type="button" disabled={disabled || !targetValue} onClick={addLink}><Link2 size={14} /> Add link</button>
    </fieldset>
  );
}

interface JournalEntryCardProps {
  campaignId: string;
  current: boolean;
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
  useEffect(() => {
    if (!props.current) return;
    article.current?.focus({ preventScroll: true });
    article.current?.scrollIntoView({ block: "start", inline: "nearest" });
  }, [props.current]);
  const [editing, setEditing] = useState(false);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [backlinks, setBacklinks] = useState<JournalBacklink[] | null>(null);
  const [history, setHistory] = useState<JournalEntryRevision[] | null>(null);
  const [reviewStatus, setReviewStatus] = useState<JournalCanonStatus>(props.journal.canonStatus ?? "draft");
  const [reviewNote, setReviewNote] = useState("");
  const deleteKeyRef = useRef<string | null>(null);
  const reviewAttemptRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const kind = props.journal.kind ?? "entry";
  const revisionStateKey = journalRevisionStateKey(props.journal);
  const availableLinkTargets = props.linkTargets.filter((target) => !(target.type === "journal" && target.id === props.journal.id));
  const outgoingLinks = (props.journal.links ?? []).map((link) => ({ link, display: journalLinkDisplay(link, props.linkTargets) }));

  useEffect(() => {
    setReviewStatus(props.journal.canonStatus ?? "draft");
    setReviewNote("");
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

  async function reviewCanon() {
    const fingerprint = JSON.stringify({ updatedAt: props.journal.updatedAt, status: reviewStatus, note: reviewNote.trim() });
    if (reviewAttemptRef.current?.fingerprint !== fingerprint) reviewAttemptRef.current = { fingerprint, key: requestKey("journal-canon-review") };
    await run(async () => {
      await props.onCanonReview(reviewStatus, reviewNote, reviewAttemptRef.current!.key);
      reviewAttemptRef.current = null;
    }, `Canon review set to ${reviewStatus.replace("_", " ")}.`);
  }

  return (
    <article ref={article} data-current={props.current || undefined} draggable={props.canUpdate && kind !== "folder" && !editing} onDragStart={(event) => writePinDrag(event.dataTransfer, { targetType: "journal", targetId: props.journal.id })} id={campaignSearchAnchorId("journal", props.journal.id)} className="journal-entry" data-depth={Math.min(props.depth, 6)} aria-label={`Journal ${kind} ${props.journal.title}`} tabIndex={-1}>
      <div className="operator-heading"><span>{kind === "folder" ? <><Folder size={14} /> Folder</> : props.journal.visibility}</span><strong>{(props.journal.canonStatus ?? "draft").replace("_", " ")}</strong></div>
      <h3>{props.onOpenJournal && path ? (
        <a href={path} draggable={false} aria-current={props.current ? "location" : undefined} onClick={(event) => {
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
        {props.canUpdate && <button className="ghost-button" type="button" disabled={busy} onClick={() => { setEditing((open) => !open); setDeleteArmed(false); }}><PencilLine size={14} /> {editing ? "Close edit" : "Edit"}</button>}
        {props.canDelete && (deleteArmed ? <button className="danger-button" type="button" disabled={busy} onClick={() => void remove()}><Trash2 size={14} /> Confirm delete</button> : <button className="ghost-button" type="button" disabled={busy} onClick={() => { setDeleteArmed(true); setEditing(false); }}><Trash2 size={14} /> Delete</button>)}
      </div>
      {backlinks !== null && <section className="operator-section journal-knowledge-graph" aria-label={`Backlinks for ${props.journal.title}`}><h4>Incoming graph links</h4>{backlinks.length === 0 ? <p>No visible journal entries link here.</p> : <ul className="plain-list">{backlinks.map((backlink) => <li key={`${backlink.sourceEntryId}:${backlink.link.id}`}><Link2 size={13} /><span className="journal-entity-type">journal</span><strong>{backlink.sourceTitle}</strong></li>)}</ul>}</section>}
      {history !== null && <section className="operator-section" aria-label={`Revision history for ${props.journal.title}`}><h4>Revision history</h4><ol className="plain-list">{history.map((revision) => <li key={revision.id}><strong>Revision {revision.revision}</strong> · {formatDateTime(revision.createdAt)} · {revision.canonStatus.replace("_", " ")}<p>{revision.body || "No body."}</p></li>)}</ol></section>}
      {props.canCanonReview && kind === "entry" && <fieldset className="operator-section"><legend><BookOpenCheck size={14} /> Campaign canon review</legend><label><span>Review state</span><select aria-label={`Canon status for ${props.journal.title}`} value={reviewStatus} onChange={(event) => setReviewStatus(event.target.value as JournalCanonStatus)}><option value="draft">Draft</option><option value="in_review">In review</option><option value="canonical">Canonical</option><option value="rejected">Rejected</option></select></label><label><span>Review note</span><input aria-label={`Canon review note for ${props.journal.title}`} value={reviewNote} maxLength={500} onChange={(event) => setReviewNote(event.target.value)} /></label><button className="primary-button" type="button" disabled={busy} onClick={() => void reviewCanon()}><BookOpenCheck size={14} /> Apply review</button></fieldset>}
      {error && <p className="creator-error" role="alert">{error}</p>}
      {success && <p className="panel-success" role="status">{success}</p>}
      {editing && <JournalEntryEditor key={revisionStateKey} campaignId={props.campaignId} currentUserId={props.currentUserId} journal={props.journal} folders={props.folders} members={props.members} actors={props.actors} linkTargets={availableLinkTargets} busy={busy} onSave={save} onSaved={() => setEditing(false)} onCancel={() => setEditing(false)} />}
    </article>
  );
}

interface JournalEntryEditorProps {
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

export function JournalEntryEditor({ campaignId, currentUserId, journal, folders, members, actors, linkTargets, busy, onSave, onSaved, onCancel }: JournalEntryEditorProps) {
  const draftStorageKey = localDraftKey("journal-edit", campaignId, currentUserId, journal.id);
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
  const recoveredDraft = storedJournalDraft(readLocalDraft<unknown>(draftStorageKey));
  const [draft, setDraft] = useState<JournalDraft>(() => recoveredDraft ? { ...recoveredDraft, expectedUpdatedAt: journal.updatedAt } : initialDraft);
  const [draftTouched, setDraftTouched] = useState(Boolean(recoveredDraft));
  const [draftPersistence, setDraftPersistence] = useState<DraftPersistenceStatus>(recoveredDraft ? "saved" : "idle");
  useEffect(() => {
    if (draftTouched) setDraftPersistence(draftPersistenceStatus(writeLocalDraft(draftStorageKey, draft)));
  }, [draft, draftStorageKey, draftTouched]);
  const targetsValid = journalVisibilityHasTargets(draft.visibility, draft.visibleToUserIds, draft.visibleToActorIds);
  const updateDraft = (update: (current: JournalDraft) => JournalDraft) => {
    if (busy) return;
    setDraftTouched(true);
    setDraft(update);
  };
  const saveDraft = async () => {
    if (busy) return;
    const saved = await clearJournalDraftAfterConfirmedSave(draft, onSave, () => removeLocalDraft(draftStorageKey));
    if (!saved) return;
    setDraftTouched(false);
    setDraftPersistence("idle");
    onSaved();
  };
  const discardDraft = () => {
    removeLocalDraft(draftStorageKey);
    setDraftPersistence("idle");
    onCancel();
  };
  return (
    <form className="operator-section content-import-form journal-edit-form" aria-label={`Edit journal ${journal.title}`} onSubmit={(event) => { event.preventDefault(); void saveDraft(); }}>
      <DraftPersistenceNotice subject="Journal edit" status={draftPersistence} />
      <label><span>Type</span><select aria-label="Edit journal record type" value={draft.kind} disabled={busy} onChange={(event) => updateDraft((current) => ({ ...current, kind: event.target.value as "folder" | "entry" }))}><option value="entry">Entry</option><option value="folder">Folder</option></select></label>
      <label><span>Parent folder</span><select aria-label="Edit journal parent folder" value={draft.parentId ?? ""} disabled={busy} onChange={(event) => updateDraft((current) => ({ ...current, parentId: event.target.value || undefined }))}><option value="">Top level</option>{folders.filter((folder) => folder.id !== journal.id).map((folder) => <option key={folder.id} value={folder.id}>{folder.title}</option>)}</select></label>
      <label><span>Title</span><input aria-label="Edit journal title" value={draft.title} required disabled={busy} onChange={(event) => updateDraft((current) => ({ ...current, title: event.target.value }))} /></label>
      <label><span>Visibility</span><select aria-label="Edit journal visibility" value={draft.visibility} disabled={busy} onChange={(event) => updateDraft((current) => ({ ...current, visibility: event.target.value as Visibility }))}><option value="gm_only">GM only</option><option value="public">Public</option><option value="specific_players">Specific players</option><option value="specific_characters">Specific characters</option></select></label>
      {journal.tags.includes("recap") && journal.visibility === "gm_only" && draft.visibility !== "gm_only" &&
        <label className="inline-check"><input type="checkbox" required disabled={busy} /><span>I reviewed the title and transcript for private rolls and GM notes before sharing.</span></label>}
      <JournalAudienceFields visibility={draft.visibility} members={members} actors={actors} visibleToUserIds={draft.visibleToUserIds} visibleToActorIds={draft.visibleToActorIds} setVisibleToUserIds={(value) => updateDraft((current) => ({ ...current, visibleToUserIds: value }))} setVisibleToActorIds={(value) => updateDraft((current) => ({ ...current, visibleToActorIds: value }))} disabled={busy} />
      <label><span>Tags</span><input aria-label="Edit journal tags" value={draft.tags} disabled={busy} onChange={(event) => updateDraft((current) => ({ ...current, tags: event.target.value }))} /></label>
      <label><span>Body</span><textarea aria-label="Edit journal body" value={draft.body} rows={5} disabled={busy} onChange={(event) => updateDraft((current) => ({ ...current, body: event.target.value }))} /></label>
      <JournalLinksEditor links={draft.links} setLinks={(links) => updateDraft((current) => ({ ...current, links }))} targets={linkTargets} disabled={busy} />
      <div className="button-row wrap"><button className="primary-button" type="submit" disabled={busy || !draft.title.trim() || !targetsValid}><Save size={14} /> Save changes</button><button className="ghost-button" type="button" disabled={busy} onClick={onCancel}><X size={14} /> Close and keep draft</button>{draftTouched && <button className="ghost-button" type="button" disabled={busy} onClick={discardDraft}><Trash2 size={14} /> Discard draft</button>}</div>
    </form>
  );
}
