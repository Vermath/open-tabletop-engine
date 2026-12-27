import { LibraryHeader } from "./library-header.js";
import { EmptyState } from "./workspace-states.js";
import { searchKey } from "./player-text.js";
import { validRunSteps } from "@open-tabletop/api-contracts";
import { t } from "./i18n.js";
import { SessionRunner, type RunTools } from "./session-runner.js";
import { resumeSession, runKey, type SessionRun } from "./session-run.js";
import { SessionStepEditor, type SessionPlanResources } from "./session-step-editor.js";
import { browserUuid } from "./browser-uuid.js";
import type { Encounter, JournalEntry, Scene } from "@open-tabletop/core";
import { CalendarDays, CheckCircle2, ClipboardCheck, ClipboardList, Clock3, Film, Play, Plus, Save, X } from "lucide-react";
import { DeleteAction, useDeleteConfirmation } from "./delete-confirmation.js";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ApiError, apiDelete, apiGet, apiPatch, apiPost, type CampaignMemberInfo, type CampaignSessionInfo } from "./api.js";
import type { ReceivedTableTools, TableToolsUpdate } from "./table-tools-state.js";
import type { SessionRecapSnapshot } from "./session-recap.js";
import type { SessionCheckContext } from "./session-check-navigation.js";
import type { JournalCreateOptions } from "./journal-panel.js";
import { DeferredPanel, LazySessionCheckPanel, LazySessionReplayEditor, LazyTableSchedulePlanner } from "./deferred-panels.js";
import { prepareSessionReportAttempt, type SessionReportAttempt } from "./session-report.js";
import { mutationReceipt } from "./shared-mutation.js";
import { usePlanEditor, type LivePlan } from "./session-plan-draft.js";
import { deviceTimeZone } from "./table-schedule-time.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import { errorMessage, formatDateTime, formatNumber } from "./sheet-format.js";

export { sessionReportAllowed } from "./session-report.js";

function toggleId(values: string[], id: string, checked: boolean): string[] {
  return checked ? [...new Set([...values, id])] : values.filter((value) => value !== id);
}

function reviewSessionLinks(ids: string[], choices: { id: string; name: string }[], saved: string[] = []) {
  if (!ids.length) return { missing: [], keep: ids, names: "None" };
  const names = new Map(choices.map(({ id, name }) => [id, name]));
  // A saved link can be outside the current seat's picker. Only offer to
  // remove draft additions that no longer have an available record.
  const keep: string[] = [];
  const missing: string[] = [];
  for (const id of ids) {
    if (names.has(id) || saved.includes(id)) keep.push(id);
    else missing.push(id);
  }
  return { missing, keep, names: keep.map((id) => names.get(id) ?? "Saved link").join(", ") || "None" };
}

function localDateTimeValue(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export function sessionScheduledForIso(value: string, savedTime?: string): string | null {
  const normalized = value.trim();
  if (!normalized) return null;
  // A datetime-local field cannot distinguish the two occurrences of a repeated hour.
  if (savedTime && localDateTimeValue(savedTime) === normalized) return savedTime;
  const timestamp = Date.parse(normalized);
  if (!Number.isFinite(timestamp)) throw new Error("Choose a valid date and time for this session.");
  const iso = new Date(timestamp).toISOString();
  if (normalized.length === 16 && localDateTimeValue(iso) !== normalized) {
    throw new Error("Choose a valid date and time in your time zone. The clocks may skip this hour.");
  }
  return iso;
}

export function campaignSessionScheduleMatchesDraft(input: Pick<SessionDraft, "scheduledFor" | "savedTime">, session: Pick<CampaignSessionInfo, "scheduledFor">): boolean {
  const requested = sessionScheduledForIso(input.scheduledFor, input.savedTime);
  if (requested === null) return !session.scheduledFor;
  return typeof session.scheduledFor === "string" && Date.parse(session.scheduledFor) === Date.parse(requested);
}

export type CampaignSessionCompletionResult = "completed" | "cancelled" | "in_flight";

export async function completeCampaignSessionOnce(
  inFlightSessionIds: Set<string>,
  session: Pick<CampaignSessionInfo, "id" | "title">,
  complete: () => Promise<void>,
  confirm: (message: string) => boolean = (message) => window.confirm(message)
): Promise<CampaignSessionCompletionResult> {
  if (inFlightSessionIds.has(session.id)) return "in_flight";
  if (!confirm(`Complete ${session.title}? This closes the live session and cannot be undone.`)) return "cancelled";
  inFlightSessionIds.add(session.id);
  try {
    await complete();
    return "completed";
  } finally {
    inFlightSessionIds.delete(session.id);
  }
}

export function campaignSessionSort(sessions: CampaignSessionInfo[]): CampaignSessionInfo[] {
  const rank = { live: 0, planned: 1, completed: 2 } as const;
  return [...sessions].sort((left, right) => rank[left.status] - rank[right.status] || right.number - left.number);
}

export interface SessionDraft {
  id?: string;
  expectedUpdatedAt?: string;
  title: string;
  agenda: string;
  runSteps?: CampaignSessionInfo["runSteps"];
  notes: string;
  scheduledFor: string;
  savedTime?: string;
  sceneIds: string[];
  encounterIds: string[];
}

interface SessionSaveAttempt {
  key: string;
  acknowledged?(): void;
}

export function sessionDraftFromSession(session?: CampaignSessionInfo, nextNumber = 1): SessionDraft {
  return {
    id: session?.id,
    expectedUpdatedAt: session?.updatedAt,
    title: session?.title ?? `Session ${nextNumber}`,
    agenda: session?.agenda ?? "",
    ...(session?.runSteps && { runSteps: session.runSteps }),
    notes: session?.notes ?? "",
    scheduledFor: localDateTimeValue(session?.scheduledFor),
    savedTime: session?.scheduledFor,
    sceneIds: session?.sceneIds ?? [],
    encounterIds: session?.encounterIds ?? []
  };
}

export function sessionDraftPayload(input: SessionDraft) {
  return {
    title: input.title.trim(),
    agenda: input.agenda.trim(),
    ...(input.runSteps && { runSteps: input.runSteps }),
    notes: input.notes.trim(),
    scheduledFor: sessionScheduledForIso(input.scheduledFor, input.savedTime),
    sceneIds: input.sceneIds,
    encounterIds: input.encounterIds
  };
}

export function campaignSessionMutationKey(operation: string, sessionId = "new"): string {
  return `campaign-session:${operation}:${sessionId}:${browserUuid()}`;
}

export function persistCampaignSession(campaignId: string, input: SessionDraft, expectedUpdatedAt = input.expectedUpdatedAt, idempotencyKey = campaignSessionMutationKey(input.id ? "update" : "create", input.id), onReplay?: () => void): Promise<CampaignSessionInfo> {
  if (input.id && !expectedUpdatedAt) return Promise.reject(new Error("The session revision is unavailable. Reload the latest session before saving."));
  const payload = sessionDraftPayload(input);
  return input.id
    ? apiPatch<CampaignSessionInfo>(`/api/v1/campaign-sessions/${input.id}`, { ...payload, expectedUpdatedAt }, { idempotencyKey })
    : apiPost<CampaignSessionInfo>(`/api/v1/campaigns/${campaignId}/sessions`, payload, { idempotencyKey, onReplay });
}

export function startCampaignSession(sessionId: string, activateSceneId: string, expectedUpdatedAt: string, idempotencyKey = campaignSessionMutationKey("start", sessionId), onReplay?: () => void): Promise<CampaignSessionInfo> {
  return apiPost<CampaignSessionInfo>(`/api/v1/campaign-sessions/${sessionId}/start`, { expectedUpdatedAt, ...(activateSceneId ? { activateSceneId } : {}) }, { idempotencyKey, onReplay });
}

export function completeCampaignSession(sessionId: string, notes: string, expectedUpdatedAt: string, idempotencyKey = campaignSessionMutationKey("complete", sessionId), onReplay?: () => void): Promise<CampaignSessionInfo> {
  return apiPost<CampaignSessionInfo>(`/api/v1/campaign-sessions/${sessionId}/complete`, { notes, expectedUpdatedAt }, { idempotencyKey, onReplay });
}

export function deleteCampaignSession(sessionId: string, expectedUpdatedAt: string, idempotencyKey = campaignSessionMutationKey("delete", sessionId)): Promise<unknown> {
  return apiDelete<unknown>(`/api/v1/campaign-sessions/${sessionId}?expectedUpdatedAt=${encodeURIComponent(expectedUpdatedAt)}`, { idempotencyKey });
}

export function staleCampaignSession(error: unknown): CampaignSessionInfo | undefined {
  if (!(error instanceof ApiError) || error.status !== 409 || typeof error.body !== "object" || error.body === null) return undefined;
  const current = (error.body as { current?: unknown }).current;
  if (typeof current !== "object" || current === null) return undefined;
  const candidate = current as Partial<CampaignSessionInfo>;
  return typeof candidate.id === "string" && typeof candidate.updatedAt === "string" && typeof candidate.title === "string" ? candidate as CampaignSessionInfo : undefined;
}

async function refreshStaleCampaignSession(error: unknown, sessionId: string): Promise<CampaignSessionInfo | undefined> {
  if (!(error instanceof ApiError) || error.status !== 409) return undefined;
  try {
    return await apiGet<CampaignSessionInfo>(`/api/v1/campaign-sessions/${sessionId}`);
  } catch {
    return staleCampaignSession(error);
  }
}

const noPlanChanges = () => () => {};

export function LiveSessionBanner(props: {
  session: CampaignSessionInfo;
  livePlan?: LivePlan;
  sceneName?: string;
  canComplete: boolean;
  tools?: RunTools;
  canOpen: boolean;
  onOpen(): void;
  onComplete(): void | Promise<void>;
}) {
  const completionRequestsRef = useRef(new Set<string>());
  const hasDraft = () => !!props.livePlan?.snapshot().value;
  const dirty = useSyncExternalStore(props.livePlan?.subscribe ?? noPlanChanges, hasDraft, hasDraft);
  const planWarning = dirty ? t("Save or discard your changes in Full plan before adding notes or completing the session.") : undefined;
  const complete = () => {
    if (!props.canComplete || hasDraft()) return;
    void completeCampaignSessionOnce(completionRequestsRef.current, props.session, async () => { await props.onComplete(); });
  };
  const { session, tools } = props;
  if (tools?.run && tools.run.key === runKey(tools.member, session)) {
    return <SessionRunner key={tools.run.key} session={session} tools={tools} run={tools.run} planWarning={planWarning} onOpen={props.canOpen ? props.onOpen : undefined} onComplete={complete} />;
  }
  return (
    <section className="live-session-banner" aria-label={`Live session ${props.session.title}`}>
      <span className="live-session-pulse" aria-hidden="true" />
      <div>
        <strong>Session {formatNumber(props.session.number)} · {props.session.title}</strong>
        <span>{props.sceneName ? `${props.sceneName} is live` : "Table session in progress"}{props.session.startedAt ? ` · started ${formatDateTime(props.session.startedAt)}` : ""}</span>
      </div>
      {tools && <button className="primary-button small run-start" type="button" onClick={() => resumeSession(tools.member, session, tools.onRun)}>
        <Play size={13} /> {t("Run session")}</button>}
      {props.canOpen && <button className="ghost-button small" type="button" onClick={props.onOpen}>{dirty ? t("Full plan") : t("Open desk")}</button>}
      {props.canComplete && <button className="ghost-button small session-complete" type="button" disabled={dirty} onClick={complete}><CheckCircle2 size={13} /> {t("Complete")}</button>}
      {planWarning && <small className="session-plan-warning" role="status">{planWarning}</small>}
    </section>
  );
}

export function SessionDeskPanel(props: SessionPlanResources & {
  focus?: { sessionId: string };
  livePlan?: LivePlan;
  onRun?(run: SessionRun): void;
  currentUserId?: string;
  sessions: CampaignSessionInfo[];
  tools?: ReceivedTableTools;
  members?: CampaignMemberInfo[];
  onToolsUpdate?(update: TableToolsUpdate): void;
  canManage: boolean;
  canStart: boolean;
  canCreateReport?: boolean;
  recapSource?: SessionRecapSnapshot;
  tableCheck?: SessionCheckContext;
  onCreateRecap?(options: JournalCreateOptions): Promise<void>;
  onSessionsChange(sessions: CampaignSessionInfo[]): void;
  onSceneActivated(sceneId: string): void;
  onJournalCreated?(journal: JournalEntry): void;
  onRefreshSharedState?(): Promise<void>;
  onStatus(message: string): void;
}) {
  const [selectedId, setSelectedId] = useState(props.focus?.sessionId ?? "");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retryAction, setRetryAction] = useState<{ label: string; run(): Promise<void> }>();
  const completionRequestsRef = useRef(new Set<string>());
  const editorRef = useRef<HTMLDivElement>(null);
  const selected = props.sessions.find((session) => session.id === selectedId);
  const seat = props.canManage ? props.members?.find((member) => member.campaignId === props.campaignId
    && member.userId === props.currentUserId && member.permissions.includes("campaign.update")) : undefined;
  const planKey = localDraftKeyForSeat("session-plan", seat, selected?.id ?? "new");
  const sessions = campaignSessionSort(props.sessions);
  const [query, setQuery] = useState("");
  const term = searchKey(query.trim());
  const matches = term ? sessions.filter(session => searchKey(session.number + " " + session.title).includes(term)) : sessions;
  const [schedulingId, setSchedulingId] = useState("");
  const [recapId, setRecapId] = useState("");
  const [checking, setChecking] = useState<{ preferredSceneId?: string; unsaved: boolean }>();
  const canRecap = selected && selected.status !== "planned" && selected.startedAt && props.canManage
    && props.canCreateReport && !!props.recapSource && !!props.onCreateRecap;
  const sharedDates = selected && props.tools?.schedules.find((plan) => plan.sessionId === selected.id);
  const canSchedule = props.canManage && props.tools?.campaignId === props.campaignId && !!props.onToolsUpdate;
  const sessionsRef = useRef(props.sessions);
  sessionsRef.current = props.sessions;

  useEffect(() => {
    if (props.focus) {
      setCreating(false);
      setSelectedId(props.focus.sessionId);
    }
  }, [props.focus]);

  useEffect(() => {
    if (selectedId && !props.sessions.some((session) => session.id === selectedId)) setSelectedId("");
  }, [props.sessions, selectedId]);

  useEffect(() => {
    if (!creating && !selectedId) return;
    const editor = editorRef.current;
    if (!editor) return;
    editor.scrollIntoView({ block: "nearest" });
    const title = editor.querySelector<HTMLInputElement>('input[aria-label="Session title"]');
    if (title && !title.disabled) title.focus();
    else editor.focus();
  }, [creating, selectedId]);

  function replaceSession(updated: CampaignSessionInfo, created = false): CampaignSessionInfo {
    const current = sessionsRef.current;
    const existing = current.find((session) => session.id === updated.id);
    const newest = existing && existing.updatedAt > updated.updatedAt ? existing : updated;
    const next = existing ? current.map((session) => session.id === updated.id ? newest : session) : created ? [...current, newest] : current;
    sessionsRef.current = next;
    props.onSessionsChange(next);
    return newest;
  }

  async function confirmReplay(action: string) {
    setRetryAction(undefined);
    props.onStatus(action + " confirmed. Check the current table.");
    try { await props.onRefreshSharedState?.(); }
    catch { props.onStatus(action + " confirmed. Refresh the campaign to see the latest changes."); }
  }

  async function saveSession(input: SessionDraft, attempt: SessionSaveAttempt = { key: campaignSessionMutationKey(input.id ? "update" : "create", input.id) }) {
    if (!input.title.trim() || busy) return;
    setBusy(true);
    try {
      const { value: updated, replayed } = await mutationReceipt((onReplay) =>
        persistCampaignSession(props.campaignId, input, input.expectedUpdatedAt, attempt.key, onReplay));
      if (replayed) {
        if (updated.campaignId === props.campaignId && campaignSessionScheduleMatchesDraft(input, updated)) {
          attempt.acknowledged?.();
          setCreating(false);
        }
        await confirmReplay("Session save");
        return;
      }
      const newest = replaceSession(updated, !input.id);
      setSelectedId(updated.id);
      setCreating(false);
      if (!campaignSessionScheduleMatchesDraft(input, updated)) {
        setRetryAction(undefined);
        props.onStatus(`${updated.title} saved, but its requested schedule (${input.scheduledFor ? formatDateTime(sessionScheduledForIso(input.scheduledFor)!) : "unscheduled"}) was not confirmed. Review the latest saved session before editing again.`);
        return;
      }
      attempt.acknowledged?.();
      setRetryAction(undefined);
      props.onStatus(`${updated.title} ${input.id ? "updated" : "planned"}${updated.scheduledFor ? ` for ${formatDateTime(updated.scheduledFor)}` : " as unscheduled"}`);
      return newest;
    } catch (error) {
      const latest = input.id ? await refreshStaleCampaignSession(error, input.id) : undefined;
      if (latest) replaceSession(latest);
      const conflict = error instanceof ApiError && error.status === 409;
      setRetryAction(conflict ? undefined : { label: "Retry session save", run: async () => { await saveSession(input, attempt); } });
      props.onStatus(conflict ? "Session changed elsewhere. Your draft is preserved. Review the latest saved session before editing again." : `Session save failed: ${errorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function startSession(session: CampaignSessionInfo, activateSceneId: string, expectedUpdatedAt = session.updatedAt, idempotencyKey = campaignSessionMutationKey("start", session.id)) {
    if (busy) return;
    setBusy(true);
    try {
      const { value: updated, replayed } = await mutationReceipt((onReplay) =>
        startCampaignSession(session.id, activateSceneId, expectedUpdatedAt, idempotencyKey, onReplay));
      if (replayed) return await confirmReplay("Session start");
      if (activateSceneId) props.onSceneActivated(activateSceneId);
      replaceSession(updated);
      setRetryAction(undefined);
      props.onStatus(`${updated.title} is live`);
    } catch (error) {
      const latest = await refreshStaleCampaignSession(error, session.id);
      if (latest) replaceSession(latest);
      setRetryAction(error instanceof ApiError && error.status === 409 ? undefined : { label: "Retry session start", run: () => startSession(session, activateSceneId, expectedUpdatedAt, idempotencyKey) });
      props.onStatus(latest ? "Session changed elsewhere. The latest revision is loaded; review and retry." : `Session start failed: ${errorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function completeSession(session: CampaignSessionInfo, notes: string, expectedUpdatedAt = session.updatedAt, idempotencyKey = campaignSessionMutationKey("complete", session.id)) {
    if (busy) return;
    setBusy(true);
    try {
      const { value: updated, replayed } = await mutationReceipt((onReplay) =>
        completeCampaignSession(session.id, notes, expectedUpdatedAt, idempotencyKey, onReplay));
      if (replayed) return await confirmReplay("Session completion");
      replaceSession(updated);
      setRetryAction(undefined);
      props.onStatus(`${updated.title} completed`);
    } catch (error) {
      const latest = await refreshStaleCampaignSession(error, session.id);
      if (latest) replaceSession(latest);
      setRetryAction(error instanceof ApiError && error.status === 409 ? undefined : { label: "Retry session completion", run: () => completeSession(session, notes, expectedUpdatedAt, idempotencyKey) });
      props.onStatus(latest ? "Session changed elsewhere. The latest revision is loaded; review and retry." : `Session completion failed: ${errorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function requestSessionCompletion(session: CampaignSessionInfo, notes: string) {
    await completeCampaignSessionOnce(
      completionRequestsRef.current,
      session,
      () => completeSession(session, notes)
    );
  }

  async function deleteSession(session: CampaignSessionInfo, expectedUpdatedAt = session.updatedAt, idempotencyKey = campaignSessionMutationKey("delete", session.id)) {
    if (busy) return;
    setBusy(true);
    try {
      await deleteCampaignSession(session.id, expectedUpdatedAt, idempotencyKey);
      const remaining = sessionsRef.current.filter((item) => item.id !== session.id);
      sessionsRef.current = remaining;
      props.onSessionsChange(remaining);
      setSelectedId("");
      setRetryAction(undefined);
      props.onStatus(`${session.title} deleted`);
    } catch (error) {
      const latest = await refreshStaleCampaignSession(error, session.id);
      if (latest) replaceSession(latest);
      setRetryAction(error instanceof ApiError && error.status === 409 ? undefined : { label: "Retry session deletion", run: () => deleteSession(session, expectedUpdatedAt, idempotencyKey) });
      props.onStatus(latest ? "Session changed elsewhere. The latest revision is loaded; review and retry." : `Session deletion failed: ${errorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function reportSession(session: CampaignSessionInfo, attempt: SessionReportAttempt = prepareSessionReportAttempt(props.campaignId, session)) {
    if (busy || !props.canManage || !props.canCreateReport || !props.onJournalCreated) return;
    setBusy(true);
    try {
      const { value: journal, replayed } = await mutationReceipt(attempt.run);
      if (replayed) return await confirmReplay("Session report");
      props.onJournalCreated(journal);
      setRetryAction(undefined);
      props.onStatus(`GM-only session report created for ${session.title}`);
    } catch (error) {
      setRetryAction({ label: "Retry session report", run: () => reportSession(session, attempt) });
      props.onStatus(`Session report failed: ${errorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel-stack lore-panel session-desk-panel" aria-label="Session Desk">
      <LibraryHeader title={t("Session plans")} query={query} onQuery={setQuery}
        searchLabel={t("Search sessions")} placeholder={t("Search by session title or number")}>
        {props.canManage && <>
          {props.tableCheck && !selected && !creating && <button type="button" className="ghost-button" aria-haspopup="dialog"
            onClick={() => setChecking({ unsaved: false })}><ClipboardCheck size={16} aria-hidden="true" /> {t("Check table")}</button>}
          <button className="primary-button" type="button" aria-label={t("Plan session")} title={t("Plan session")}
            onClick={() => { setCreating(true); setSelectedId(""); }}><Plus size={16} aria-hidden="true" /> {t("Plan session")}</button>
        </>}
      </LibraryHeader>
      {retryAction && <div className="lore-load-state error" role="alert"><span>The last session action was not confirmed.</span><button className="ghost-button small" type="button" disabled={busy} onClick={() => void retryAction.run()}>{retryAction.label}</button></div>}
      <div className="session-workspace" data-empty={sessions.length === 0 || undefined}>
        <div className="session-navigation">
          <div className="lore-list-heading">
            <span>Campaign sessions</span>
            <strong>{formatNumber(matches.length)}</strong>
          </div>
          <div className="session-desk-list" role="list" aria-label="Campaign sessions">
            {matches.length === 0 ? (
              <div className="lore-empty-state">
                <EmptyState icon={<CalendarDays size={22} />} text={sessions.length > 0 ? t("No sessions match this search.")
                  : props.canManage ? t("Plan your first session. You can add a date later.") : t("No sessions planned yet")}
                  action={sessions.length ? { label: t("Clear filters"), run: () => setQuery("") } : undefined} />
              </div>
            ) : matches.map((session) => (
              <div role="listitem" key={session.id}>
                <button className={selectedId === session.id ? `session-desk-row status-${session.status} active` : `session-desk-row status-${session.status}`} type="button" onClick={() => { setSelectedId(session.id); setCreating(false); }}>
                  <span className="session-number">{session.number}</span>
                  <span><strong>{session.title}</strong><small>{session.scheduledFor ? formatDateTime(session.scheduledFor) : "Unscheduled"} · {session.status}</small></span>
                  {session.status === "live" ? <Play size={14} aria-label="Live" /> : <Clock3 size={14} aria-hidden="true" />}
                </button>
                {props.canManage && props.canCreateReport && props.onJournalCreated && (
                  <button className="ghost-button small session-report-button" type="button" disabled={busy} aria-label={`Create GM-only session report for ${session.title}`} title="Create a GM-only session report" onClick={() => void reportSession(session)}>
                    <ClipboardList size={14} aria-hidden="true" /> Session report
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
        {(creating || selected) && (
          <div className="session-content" ref={editorRef} tabIndex={-1}>
            <SessionEditor
              key={planKey ?? selected?.id ?? "new-session"}
              draftKey={planKey}
              livePlan={props.livePlan}
              onDraftChange={() => { if (retryAction?.label === "Retry session save") setRetryAction(undefined); }}
              session={selected}
              stepResources={{ campaignId: props.campaignId, scenes: props.scenes, encounters: props.encounters,
                handouts: props.handouts, canRequestRoll: props.canRequestRoll }}
              onRun={seat && props.onRun && selected?.status === "live" ? (stepId) => resumeSession(seat, selected, props.onRun!, stepId) : undefined}
              onRecap={canRecap && selected ? () => setRecapId(selected.id) : undefined}
              onCheck={props.canManage && props.tableCheck ? (preferredSceneId, unsaved) => setChecking({
                preferredSceneId: preferredSceneId || props.scenes.find((scene) => scene.active)?.id, unsaved,
              }) : undefined}
              dates={canSchedule && selected?.status === "planned" ? {
                shared: !!sharedDates, label: !sharedDates ? "Plan with the table" : sharedDates.times.length === 1 ? "Manage RSVPs" : "Review availability",
                open: () => setSchedulingId(selected.id),
              } : undefined}
              nextNumber={Math.max(0, ...props.sessions.map((session) => session.number)) + 1}
              scenes={props.scenes}
              encounters={props.encounters}
              canManage={props.canManage}
              canStart={props.canStart}
              busy={busy}
              onSave={saveSession}
              onStart={(sceneId) => selected && startSession(selected, sceneId)}
              onComplete={(notes) => selected && requestSessionCompletion(selected, notes)}
              onDelete={() => selected && deleteSession(selected)}
              onCancel={() => { setCreating(false); if (!selected) setSelectedId(""); }}
            />
          </div>
        )}
        {!creating && !selected && matches.length > 0 && (
          <div className="session-content empty-state compact lore-empty-state">
            <CalendarDays size={26} aria-hidden="true" />
            <strong>Choose a session to open its plan</strong>
            <p>Review the agenda, linked scenes, and notes in one place.</p>
          </div>
        )}
      </div>
      {checking && props.canManage && props.tableCheck && <DeferredPanel label="table check">
        <LazySessionCheckPanel campaignId={props.campaignId} context={props.tableCheck} session={selected}
          {...checking} onClose={() => setChecking(undefined)} />
      </DeferredPanel>}
      {canRecap && props.recapSource && props.onCreateRecap && selected?.id === recapId &&
        <DeferredPanel label="session highlights">
          <LazySessionReplayEditor campaignId={props.campaignId} seat={seat} source={props.recapSource} sessionId={recapId} canReadPrivate
            onCreate={props.onCreateRecap} onClose={() => setRecapId("")} />
        </DeferredPanel>}
      {canSchedule && props.tools && props.onToolsUpdate && selected?.status === "planned" && schedulingId === selected.id &&
        <DeferredPanel label="session dates">
          <LazyTableSchedulePlanner session={selected} tools={props.tools} members={props.members ?? []} onUpdate={props.onToolsUpdate}
            draftKey={localDraftKeyForSeat("session-dates", seat, selected.id)}
            onSessionChange={replaceSession} onClose={() => setSchedulingId("")} />
        </DeferredPanel>}
    </section>
  );
}

export function SessionEditor(props: {
  session?: CampaignSessionInfo;
  livePlan?: LivePlan;
  stepResources?: SessionPlanResources;
  onRun?(stepId?: string): void;
  draftKey?: string;
  onDraftChange?(): void;
  dates?: { shared: boolean; label: string; open(): void };
  onRecap?(): void;
  onCheck?(preferredSceneId: string, unsaved: boolean): void;
  nextNumber: number;
  scenes: Scene[];
  encounters: Encounter[];
  canManage: boolean;
  canStart: boolean;
  busy: boolean;
  onSave(input: SessionDraft, attempt?: SessionSaveAttempt): Promise<CampaignSessionInfo | void>;
  onStart(sceneId: string): Promise<void> | false | undefined;
  onComplete(notes: string): Promise<void> | false | undefined;
  onDelete(): Promise<void> | false | undefined;
  onCancel(): void;
}) {
  const [baseline, setBaseline] = useState(() => sessionDraftFromSession(props.session, props.nextNumber));
  const [local, setLocal, device] = usePlanEditor(props.canManage ? props.draftKey : undefined, props.session, props.livePlan);
  const draft = local?.draft ?? baseline;
  const timeZone = deviceTimeZone();
  const zoneChanged = !!local && !!draft.scheduledFor && local.timeZone !== timeZone;
  function setDraft(change: (current: SessionDraft) => SessionDraft, confirmZone = false) {
    props.onDraftChange?.();
    const next = change(draft);
    if (JSON.stringify(next) === JSON.stringify(baseline)) device.reset(undefined);
    else setLocal({ draft: next, requestKey: browserUuid(), timeZone: zoneChanged && !confirmZone ? local.timeZone : timeZone });
  }
  const [activateSceneId, setActivateSceneId] = useState(props.session?.sceneIds[0] ?? "");
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  const stale = Boolean(props.session && props.session.updatedAt !== draft.expectedUpdatedAt);
  const scenes = reviewSessionLinks(draft.sceneIds, props.scenes, props.session?.sceneIds);
  const encounters = reviewSessionLinks(draft.encounterIds, props.encounters, props.session?.encounterIds);
  const invalidSteps = draft.runSteps !== undefined && !validRunSteps(draft.runSteps);
  const missingLinks = props.canManage && !stale && (scenes.missing.length > 0 || encounters.missing.length > 0);
  const deletion = useDeleteConfirmation(props.canManage && props.session?.status === "planned" && !stale ? props.session : undefined);
  const persistedScenes = props.scenes.filter((scene) => props.session?.sceneIds.includes(scene.id));
  const validActivateSceneId = persistedScenes.some((scene) => scene.id === activateSceneId) ? activateSceneId : "";

  useEffect(() => {
    if (!props.session || (props.session.updatedAt === baseline.expectedUpdatedAt && !stale)) return;
    const latest = sessionDraftFromSession(props.session, props.nextNumber);
    if (dirty) {
      // A retry from the desk can confirm this exact draft without going through
      // saveDraft. Only acknowledge it when every submitted field matches.
      try {
        if (JSON.stringify(sessionDraftPayload(draft)) !== JSON.stringify(sessionDraftPayload(latest))) return;
      } catch {
        return;
      }
    }
    if (local) device.reset(undefined);
    setBaseline(latest);
  }, [dirty, draft, props.session, props.nextNumber, baseline.expectedUpdatedAt, stale, local, device]);
  useEffect(() => {
    if (activateSceneId !== validActivateSceneId) setActivateSceneId(validActivateSceneId);
  }, [activateSceneId, validActivateSceneId]);

  async function saveDraft() {
    if (props.busy || stale || zoneChanged || invalidSteps || missingLinks || !props.canManage || !draft.title.trim()) return;
    const saved = local && props.draftKey ? await props.onSave(draft, {
      key: "session-plan:" + local.requestKey, acknowledged: () => device.reset(undefined),
    }) : await props.onSave(draft);
    if (!saved) return;
    const latest = sessionDraftFromSession(saved, props.nextNumber);
    if (local) device.reset(undefined);
    setBaseline(latest);
  }

  function reloadDraft() {
    if (props.busy || !device.discard(undefined)) return;
    props.onDraftChange?.();
    setBaseline(sessionDraftFromSession(props.session, props.nextNumber));
  }
  return (
    <form className="lore-editor session-editor" aria-label={props.session ? `Edit session ${props.session.title}` : "Plan campaign session"} onSubmit={(event) => { event.preventDefault(); void saveDraft(); }}>
      <div className="lore-editor-title">
        <strong>{props.session ? `Session ${props.session.number}` : `Session ${props.nextNumber}`}</strong>
        {props.session && <span className={`session-status status-${props.session.status}`}>{props.session.status}</span>}
        {props.onCheck && <button type="button" className="ghost-button" aria-haspopup="dialog" disabled={props.busy}
          onClick={() => props.onCheck?.(validActivateSceneId, dirty)}><ClipboardCheck size={15} aria-hidden="true" /> Check table</button>}
      </div>
      {device.notice}
      {zoneChanged && <div className="lore-load-state error editor-conflict" role="alert">
        <span>This draft used {local.timeZone}. Review the time before saving in {timeZone}.</span>
        <button className="ghost-button small" type="button" disabled={props.busy} onClick={() => setDraft((current) => current, true)}>
          Use {timeZone} for this time
        </button>
      </div>}
      {stale && dirty && props.session && (
        <div className="lore-load-state error editor-conflict" role="alert">
          <span>This session changed elsewhere. Review the latest version before discarding your edits.</span>
          <details>
            <summary>Review latest saved session</summary>
            <p><strong>{props.session.title}</strong></p>
            <p>Scheduled: {props.session.scheduledFor ? formatDateTime(props.session.scheduledFor) : "Unscheduled"}</p>
            <p>Agenda: {props.session.agenda || "None"}</p>
            {props.session.runSteps?.length ? <ol>{props.session.runSteps.map((step) => <li key={step.id}><strong>{step.title}</strong> {step.note}</li>)}</ol> : null}
            <p>Notes: {props.session.notes || "None"}</p>
            <p>Scenes: {persistedScenes.map((scene) => scene.name).join(", ") || "None"}</p>
            <p>Encounters: {props.encounters.filter((encounter) => props.session?.encounterIds.includes(encounter.id)).map((encounter) => encounter.name).join(", ") || "None"}</p>
          </details>
          <button className="ghost-button small" type="button" disabled={props.busy} onClick={reloadDraft}>Discard draft and load latest</button>
        </div>
      )}
      <label><span>Title</span><input aria-label="Session title" maxLength={160} value={draft.title} required disabled={!props.canManage || props.busy} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} /></label>
      <label><span>Scheduled for</span><input aria-label="Session scheduled time" type="datetime-local" value={draft.scheduledFor} disabled={!props.canManage || props.busy || props.dates?.shared} onChange={(event) => setDraft((current) => ({ ...current, scheduledFor: event.target.value }), true)} /></label>
      {props.onRecap && <div className="button-row wrap">
        <button type="button" className="ghost-button" aria-haspopup="dialog" onClick={props.onRecap} disabled={props.busy}>
          <Film size={15} aria-hidden="true" /> Session highlights
        </button>
        <small className="account-summary">Edit a recap and replay it from the journal.</small>
      </div>}
      {props.dates && <div className="button-row wrap">
        <button type="button" className="ghost-button" aria-haspopup="dialog" onClick={props.dates.open} disabled={props.busy || stale || dirty}>
          <CalendarDays size={15} aria-hidden="true" /> {props.dates.label}
        </button>
        <small className="account-summary">{dirty ? "Save changes to plan dates." : props.dates.shared
          ? "Shared in Table tools." : "Poll availability or collect RSVPs."}</small>
      </div>}
      <label><span>Agenda</span><textarea aria-label="Session agenda" maxLength={20000} value={draft.agenda} rows={4} disabled={!props.canManage || props.busy} placeholder="Opening beat, scenes, encounters, close" onChange={(event) => setDraft((current) => ({ ...current, agenda: event.target.value }))} /></label>
      {props.canManage && props.stepResources && <SessionStepEditor {...props.stepResources} busy={props.busy} agenda={draft.agenda}
        steps={draft.runSteps ?? []} onRun={!stale && !dirty ? props.onRun : undefined}
        onChange={(runSteps) => setDraft((current) => ({ ...current, runSteps }))} />}
      {invalidSteps && <small role="alert">{t("Give each step a title and check any DC before saving.")}</small>}
      <label><span>Notes</span><textarea aria-label="Session notes" maxLength={20000} value={draft.notes} rows={4} disabled={!props.canManage || props.busy} placeholder="Live notes and follow-ups" onChange={(event) => setDraft((current) => ({ ...current, notes: event.target.value }))} /></label>
      {missingLinks && <div className="lore-load-state error editor-conflict" role="alert">
        <span>Some links in this draft are unavailable. Review them before saving.</span>
        <details key={JSON.stringify([scenes.missing, encounters.missing])}>
          <summary>Review unavailable links</summary>
          <p>Unavailable scenes · {formatNumber(scenes.missing.length)}</p>
          <p>Unavailable encounters · {formatNumber(encounters.missing.length)}</p>
          <p>Scenes to keep · {scenes.names}</p>
          <p>Encounters to keep · {encounters.names}</p>
          <p>This changes only the links in your draft. Your writing stays intact.</p>
          <button type="button" className="ghost-button small" disabled={props.busy}
            onClick={() => setDraft((current) => ({ ...current, sceneIds: scenes.keep, encounterIds: encounters.keep }))}>
            Remove unavailable links
          </button>
        </details>
      </div>}
      <details className="lore-link-drawer" open={!props.session}>
        <summary>Linked scenes <span>{formatNumber(draft.sceneIds.length)}</span></summary>
        <div className="lore-target-grid">
          {props.scenes.length === 0 ? <span className="account-summary">No prep scenes yet.</span> : props.scenes.map((scene) => <label key={scene.id}><input type="checkbox" checked={draft.sceneIds.includes(scene.id)} disabled={!props.canManage || props.busy || draft.sceneIds.length >= 100 && !draft.sceneIds.includes(scene.id)} onChange={(event) => setDraft((current) => ({ ...current, sceneIds: toggleId(current.sceneIds, scene.id, event.target.checked) }))} /><span>{scene.name}</span></label>)}
        </div>
      </details>
      <details className="lore-link-drawer" open={!props.session || (props.session.encounterIds.length === 0 && props.encounters.length > 0)}>
        <summary>Linked encounters <span>{formatNumber(draft.encounterIds.length)} selected · {formatNumber(props.encounters.length)} available</span></summary>
        <div className="lore-target-grid">
          {props.encounters.length === 0 ? <span className="account-summary">No saved encounters.</span> : props.encounters.map((encounter) => <label key={encounter.id}><input type="checkbox" checked={draft.encounterIds.includes(encounter.id)} disabled={!props.canManage || props.busy || draft.encounterIds.length >= 100 && !draft.encounterIds.includes(encounter.id)} onChange={(event) => setDraft((current) => ({ ...current, encounterIds: toggleId(current.encounterIds, encounter.id, event.target.checked) }))} /><span>{encounter.name}</span></label>)}
        </div>
      </details>
      {props.session?.status === "planned" && props.canStart && (
        <div className="session-start-row">
          <label><span>Activate on start</span><select aria-label="Scene to activate when session starts" value={validActivateSceneId} disabled={props.busy || dirty || stale} onChange={(event) => setActivateSceneId(event.target.value)}><option value="">Keep current scene</option>{persistedScenes.map((scene) => <option key={scene.id} value={scene.id}>{scene.name}</option>)}</select></label>
          <button className="primary-button" type="button" disabled={props.busy || dirty || stale} onClick={() => { if (!dirty && !stale && !props.busy) void props.onStart(validActivateSceneId); }}><Play size={14} /> Start session</button>
        </div>
      )}
      {dirty && props.session?.status !== "completed" && <p className="account-summary">Save your changes before starting or completing this session.</p>}
      {props.onRun && <button className="primary-button" type="button" disabled={props.busy || dirty || stale}
        onClick={() => props.onRun?.()}><Play size={14} /> {t("Run session")}</button>}
      {props.session?.status === "live" && props.canManage && <button className="primary-button" type="button" disabled={props.busy || dirty || stale} onClick={() => { if (!dirty && !stale && !props.busy) void props.onComplete(draft.notes); }}><CheckCircle2 size={14} /> Complete session</button>}
      {props.canManage && <div className="button-row wrap">
        <button className="ghost-button" type="submit" disabled={props.busy || stale || zoneChanged || invalidSteps || missingLinks || !draft.title.trim()}><Save size={14} /> Save</button>
        {local && !stale && <button className="ghost-button" type="button" disabled={props.busy} onClick={reloadDraft}>Discard draft</button>}
        {!props.session && <button className="ghost-button" type="button" disabled={props.busy} onClick={props.onCancel}><X size={14} /> Cancel</button>}
        {props.session?.status === "planned" && <DeleteAction confirmation={deletion} keep="Keep session"
          busy={props.busy} onConfirm={props.onDelete} />}
      </div>}
    </form>
  );
}
