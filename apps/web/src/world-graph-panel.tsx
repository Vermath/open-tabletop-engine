import type { Visibility, WorldRecord, WorldRecordKind, WorldRecordLifecycle, WorldRelation, WorldRelationType } from "@open-tabletop/core";
import { Eye, Link2, Network, Plus, Save, Trash2 } from "lucide-react";
import { DeleteAction, useDeleteConfirmation } from "./delete-confirmation.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiDelete, apiPatch, apiPost } from "./api.js";
import { upsertNewestPrependedRealtimeRecord } from "./realtime-snapshot-delta.js";
import { sameWorldWorkspace, useWorldDraft, type WorldWorkspace } from "./world-device-draft.js";
import {
  RecordInputs, RelationInputs, recordFields, recordPayload, relationEndpoints, relationFields, relationPayload,
  validRecordFields, validRelationFields,
} from "./world-graph-fields.js";
import { formatNumber, titleCaseLabel } from "./sheet-format.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import { loreMutationFeedback } from "./lore-mutation-feedback.js";

const worldRecordLifecycles: WorldRecordLifecycle[] = ["draft", "active", "inactive", "resolved", "archived"];

export interface WorldRecordWriteInput {
  worldId?: string;
  kind: WorldRecordKind;
  name: string;
  summary: string;
  description: string;
  lifecycle?: WorldRecordLifecycle;
  visibility: Visibility;
  tags: string[];
  metadata?: Record<string, unknown>;
}

export interface WorldRelationWriteInput {
  worldId?: string;
  sourceRecordId: string;
  targetRecordId: string;
  type: WorldRelationType;
  label?: string;
  notes?: string;
  visibility: Visibility;
}

export function createWorldRecord(campaignId: string, input: WorldRecordWriteInput & { expectedCampaignUpdatedAt: string }, onReplay?: () => void): Promise<WorldRecord> {
  return apiPost<WorldRecord>(`/api/v1/campaigns/${campaignId}/world-records`, input, {
    idempotencyKey: sharedMutationIdempotencyKey(`world-record:create:${campaignId}`, input.expectedCampaignUpdatedAt, input), onReplay
  });
}

export function updateWorldRecord(recordId: string, input: Partial<WorldRecordWriteInput> & { expectedUpdatedAt: string }): Promise<WorldRecord> {
  return apiPatch<WorldRecord>(`/api/v1/world-records/${recordId}`, input, {
    idempotencyKey: sharedMutationIdempotencyKey(`world-record:update:${recordId}`, input.expectedUpdatedAt, input)
  });
}

export function changeWorldRecordLifecycle(recordId: string, lifecycle: WorldRecordLifecycle, expectedUpdatedAt: string): Promise<WorldRecord> {
  const input = { lifecycle, expectedUpdatedAt };
  return apiPost<WorldRecord>(`/api/v1/world-records/${recordId}/lifecycle`, input, {
    idempotencyKey: sharedMutationIdempotencyKey(`world-record:lifecycle:${recordId}`, expectedUpdatedAt, input)
  });
}

export function deleteWorldRecord(recordId: string, expectedUpdatedAt: string): Promise<{ record: WorldRecord; deletedRelationIds: string[] }> {
  return apiDelete<{ record: WorldRecord; deletedRelationIds: string[] }>(`/api/v1/world-records/${recordId}?expectedUpdatedAt=${encodeURIComponent(expectedUpdatedAt)}`, {
    idempotencyKey: sharedMutationIdempotencyKey(`world-record:delete:${recordId}`, expectedUpdatedAt, {})
  });
}

export function createWorldRelation(campaignId: string, input: WorldRelationWriteInput & { expectedCampaignUpdatedAt: string }, onReplay?: () => void): Promise<WorldRelation> {
  return apiPost<WorldRelation>(`/api/v1/campaigns/${campaignId}/world-relations`, input, {
    idempotencyKey: sharedMutationIdempotencyKey(`world-relation:create:${campaignId}`, input.expectedCampaignUpdatedAt, input), onReplay
  });
}

export function updateWorldRelation(relationId: string, input: Partial<WorldRelationWriteInput> & { expectedUpdatedAt: string }): Promise<WorldRelation> {
  return apiPatch<WorldRelation>(`/api/v1/world-relations/${relationId}`, input, {
    idempotencyKey: sharedMutationIdempotencyKey(`world-relation:update:${relationId}`, input.expectedUpdatedAt, input)
  });
}

export function deleteWorldRelation(relationId: string, expectedUpdatedAt: string): Promise<WorldRelation> {
  return apiDelete<WorldRelation>(`/api/v1/world-relations/${relationId}?expectedUpdatedAt=${encodeURIComponent(expectedUpdatedAt)}`, {
    idempotencyKey: sharedMutationIdempotencyKey(`world-relation:delete:${relationId}`, expectedUpdatedAt, {})
  });
}

export function readableWorldGraph(records: WorldRecord[], relations: WorldRelation[], canManage: boolean): { records: WorldRecord[]; relations: WorldRelation[] } {
  const readableRecords = canManage ? records : records.filter((record) => record.visibility === "public");
  const readableIds = new Set(readableRecords.map((record) => record.id));
  return {
    records: readableRecords,
    relations: relations.filter((relation) => (canManage || relation.visibility === "public") && readableIds.has(relation.sourceRecordId) && readableIds.has(relation.targetRecordId))
  };
}

function graphMatchesWorld(worldId: string | undefined, selectedWorldId: string): boolean {
  if (selectedWorldId === "all") return true;
  if (selectedWorldId === "unfiled") return !worldId;
  return worldId === selectedWorldId;
}

/** An edit response may arrive after a newer edit or a deletion. */
function replaceExisting<T extends { id: string; updatedAt: string }>(rows: T[], saved: T) {
  return rows.map((row) => row.id === saved.id && row.updatedAt <= saved.updatedAt ? saved : row);
}

export function WorldGraphPanel(props: WorldWorkspace & {
  campaignUpdatedAt: string;
  selectedWorldId: string;
  records: WorldRecord[];
  relations: WorldRelation[];
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  onRecordsChange(records: WorldRecord[]): void;
  onRelationsChange(relations: WorldRelation[]): void;
  onRefreshSharedState(): Promise<void>;
  onStatus(message: string): void;
}) {
  const [busy, setBusy] = useState(false);
  const [selectedRecordId, setSelectedRecordId] = useState("");
  const [selectedRelationId, setSelectedRelationId] = useState("");
  const [deleteRelation, setDeleteRelation] = useState<Pick<WorldRelation, "id" | "updatedAt">>();
  const latest = useRef(props);
  latest.current = props;
  const inFlight = useRef(false);
  const current = () => sameWorldWorkspace(props, latest.current);
  const { handleMutationError, refreshAfterSave } = loreMutationFeedback(props, current);

  const graph = useMemo(() => readableWorldGraph(
    props.records.filter((record) => record.campaignId === props.campaignId),
    props.relations.filter((relation) => relation.campaignId === props.campaignId),
    props.canUpdate,
  ), [props.canUpdate, props.campaignId, props.records, props.relations]);
  const records = graph.records.filter((record) => graphMatchesWorld(record.worldId, props.selectedWorldId));
  const recordIds = new Set(records.map((record) => record.id));
  const relations = graph.relations.filter((relation) => recordIds.has(relation.sourceRecordId) || recordIds.has(relation.targetRecordId));
  const selectedRecord = records.find((record) => record.id === selectedRecordId);
  const selectedRelation = relations.find((relation) => relation.id === selectedRelationId);
  const pendingRemoval = relations.find((relation) => relation.id === deleteRelation?.id && relation.updatedAt === deleteRelation.updatedAt);
  const recordName = (recordId: string) => graph.records.find((record) => record.id === recordId)?.name ?? "Unavailable record";
  const worldId = props.selectedWorldId === "all" || props.selectedWorldId === "unfiled" ? undefined : props.selectedWorldId;
  const context = { busy, campaignId: props.campaignId, seat: props.seat, worldId };
  const newRecord = useWorldDraft({ ...context, editor: "world-record", creating: true, allowed: props.canCreate,
    initial: recordFields(), valid: validRecordFields });
  const recordEdit = useWorldDraft({ ...context, editor: "world-record", source: selectedRecord, allowed: props.canUpdate,
    initial: recordFields(selectedRecord), valid: validRecordFields });
  const first = records[0]?.id;
  const other = graph.records.find((record) => record.id !== first)?.id;
  const newRelation = useWorldDraft({ ...context, editor: "world-relation", creating: true, allowed: props.canUpdate,
    initial: relationFields(undefined, first, other), valid: validRelationFields });
  const relationEdit = useWorldDraft({ ...context, editor: "world-relation", source: selectedRelation, allowed: props.canUpdate,
    initial: relationFields(selectedRelation), valid: validRelationFields });
  const endpoints = relationEndpoints(newRelation.fields, graph.records);

  const deletion = useDeleteConfirmation(props.canDelete && !recordEdit.stale ? selectedRecord : undefined);
  useEffect(() => { if (!pendingRemoval) setDeleteRelation(undefined); }, [pendingRemoval]);
  useEffect(() => {
    if (!selectedRecord) setSelectedRecordId("");
    if (!selectedRelation) setSelectedRelationId("");
  }, [selectedRecord, selectedRelation]);

  async function mutate(label: string, action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      await handleMutationError(label, error);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function createRecord() {
    if (!props.canCreate || !newRecord.fields.name.trim()) return;
    return mutate("World record creation failed", async () => {
      const attempt = newRecord.creation.begin(props.campaignUpdatedAt);
      if (!attempt) return;
      const record = await attempt.send((expectedCampaignUpdatedAt, onReplay) => createWorldRecord(props.campaignId, {
        ...recordPayload(newRecord.fields), worldId, lifecycle: "draft", metadata: {}, expectedCampaignUpdatedAt,
      }, onReplay));
      if (!current() || !latest.current.canCreate || record.campaignId !== props.campaignId) return;
      attempt.confirm();
      if (attempt.retry) props.onStatus("Record save confirmed. Check the current atlas.");
      else {
        props.onRecordsChange(upsertNewestPrependedRealtimeRecord(latest.current.records, record));
        if (latest.current.selectedWorldId === props.selectedWorldId) setSelectedRecordId(record.id);
        props.onStatus(record.name + " added to the world graph");
      }
      void refreshAfterSave("Record saved. Refresh to update the atlas.");
    });
  }

  function saveRecord() {
    const revision = recordEdit.revision;
    if (!props.canUpdate || !selectedRecord || !revision || recordEdit.stale || !recordEdit.fields.name.trim()) return;
    return mutate("World record update failed", async () => {
      const updated = await updateWorldRecord(selectedRecord.id, { ...recordPayload(recordEdit.fields), expectedUpdatedAt: revision });
      if (!current() || !latest.current.canUpdate || updated.id !== selectedRecord.id || updated.campaignId !== props.campaignId) return;
      recordEdit.reset();
      props.onRecordsChange(replaceExisting(latest.current.records, updated));
      props.onStatus(updated.name + " updated");
    });
  }

  function setLifecycle(lifecycle: WorldRecordLifecycle) {
    if (!props.canUpdate || !selectedRecord || recordEdit.touched || selectedRecord.lifecycle === lifecycle) return;
    return mutate("World record lifecycle change failed", async () => {
      const updated = await changeWorldRecordLifecycle(selectedRecord.id, lifecycle, selectedRecord.updatedAt);
      if (!current() || !latest.current.canUpdate || updated.id !== selectedRecord.id || updated.campaignId !== props.campaignId) return;
      props.onRecordsChange(replaceExisting(latest.current.records, updated));
      props.onStatus(updated.name + " marked " + titleCaseLabel(updated.lifecycle));
    });
  }

  function removeRecord() {
    if (!selectedRecord || !deletion.armed) return;
    return mutate("World record deletion failed", async () => {
      const deleted = await deleteWorldRecord(selectedRecord.id, selectedRecord.updatedAt);
      if (!current() || !latest.current.canDelete || deleted.record.id !== selectedRecord.id) return;
      recordEdit.reset();
      if (deleted.deletedRelationIds.includes(selectedRelationId)) relationEdit.reset();
      props.onRecordsChange(latest.current.records.filter((record) => record.id !== deleted.record.id));
      props.onRelationsChange(latest.current.relations.filter((relation) => !deleted.deletedRelationIds.includes(relation.id)));
      setSelectedRecordId("");
      props.onStatus(deleted.record.name + " and " + formatNumber(deleted.deletedRelationIds.length) + " attached relations removed");
    });
  }

  function createRelation() {
    if (!props.canUpdate || !endpoints.available) return;
    return mutate("World relation creation failed", async () => {
      const attempt = newRelation.creation.begin(props.campaignUpdatedAt);
      if (!attempt) return;
      const relation = await attempt.send((expectedCampaignUpdatedAt, onReplay) => createWorldRelation(props.campaignId, {
        ...relationPayload(newRelation.fields), worldId, sourceRecordId: newRelation.fields.sourceId,
        targetRecordId: newRelation.fields.targetId, expectedCampaignUpdatedAt,
      }, onReplay));
      if (!current() || !latest.current.canUpdate || relation.campaignId !== props.campaignId) return;
      attempt.confirm();
      if (attempt.retry) props.onStatus("Connection save confirmed. Check the current atlas.");
      else {
        props.onRelationsChange(upsertNewestPrependedRealtimeRecord(latest.current.relations, relation));
        if (latest.current.selectedWorldId === props.selectedWorldId) setSelectedRelationId(relation.id);
        props.onStatus("Connected " + recordName(relation.sourceRecordId) + " and " + recordName(relation.targetRecordId));
      }
      void refreshAfterSave("Connection saved. Refresh to update the atlas.");
    });
  }

  function saveRelation() {
    const revision = relationEdit.revision;
    if (!props.canUpdate || !selectedRelation || !revision || relationEdit.stale) return;
    return mutate("World relation update failed", async () => {
      const updated = await updateWorldRelation(selectedRelation.id, { ...relationPayload(relationEdit.fields), expectedUpdatedAt: revision });
      if (!current() || !latest.current.canUpdate || updated.id !== selectedRelation.id || updated.campaignId !== props.campaignId) return;
      relationEdit.reset();
      props.onRelationsChange(replaceExisting(latest.current.relations, updated));
      props.onStatus("World relation updated");
    });
  }

  function removeRelation(relation: WorldRelation) {
    if (!props.canUpdate || pendingRemoval !== relation || (selectedRelationId === relation.id && relationEdit.stale)) return;
    return mutate("World relation deletion failed", async () => {
      const deleted = await deleteWorldRelation(relation.id, relation.updatedAt);
      if (!current() || !latest.current.canUpdate || deleted.id !== relation.id) return;
      props.onRelationsChange(latest.current.relations.filter((candidate) => candidate.id !== deleted.id));
      if (selectedRelationId === deleted.id) {
        relationEdit.reset();
        setSelectedRelationId("");
      }
      setDeleteRelation(undefined);
      props.onStatus("World relation removed");
    });
  }

  return (
    <section className="world-graph-panel" aria-label="Typed world graph">
      <div className="lore-panel-heading">
        <div><span className="section-title">World graph</span><h3>People, places, quests &amp; factions</h3></div>
        <Network size={19} aria-hidden="true" />
      </div>
      <p className="account-summary">{props.canCreate ? "Add a person, place, quest or faction. Link records to show how they fit together."
        : "Choose a record to see its details and explore the connections shared with you."}</p>

      <div className="world-record-grid" aria-label="World records">
        {records.length === 0 ? <div className="empty-state compact">No graph records in this atlas view.</div> : records.map((record) => (
          <button className={selectedRecordId === record.id ? "world-record-card active" : "world-record-card"} type="button" disabled={busy} key={record.id} aria-pressed={selectedRecordId === record.id} onClick={() => setSelectedRecordId(record.id)}>
            <span>{titleCaseLabel(record.kind)}</span>
            <strong>{record.name}</strong>
            <small>{titleCaseLabel(record.lifecycle)} · {record.visibility === "public" ? "Players" : "GM only"}</small>
            {record.summary && <p>{record.summary}</p>}
          </button>
        ))}
      </div>

      {selectedRecord && (
        <form className="world-graph-editor" aria-label={"Edit world record " + selectedRecord.name} onSubmit={(event) => { event.preventDefault(); void saveRecord(); }}>
          {recordEdit.notice}
          {recordEdit.stale && <div className="lore-load-state error editor-conflict" role="alert">
            <span>This record changed elsewhere. Review the latest version before discarding your edits.</span>
            <details><summary>Review latest saved record</summary>
              <p>{selectedRecord.name} · {titleCaseLabel(selectedRecord.kind)} · {titleCaseLabel(selectedRecord.visibility)}</p>
              <p>{selectedRecord.summary}</p><p>{selectedRecord.description}</p><p>{selectedRecord.tags.join(", ")}</p>
            </details>
          </div>}
          <RecordInputs {...recordEdit} disabled={!props.canUpdate || busy}>
            <label><span>Lifecycle</span>
              <select value={selectedRecord.lifecycle} disabled={!props.canUpdate || busy || recordEdit.touched}
                onChange={(event) => void setLifecycle(event.target.value as WorldRecordLifecycle)}>
                {worldRecordLifecycles.map((value) => <option key={value} value={value}>{titleCaseLabel(value)}</option>)}
              </select>
            </label>
          </RecordInputs>
          {recordEdit.touched && <p className="account-summary">Save or discard these edits before changing the lifecycle.</p>}
          {props.canUpdate && <div className="button-row wrap">
            <button className="ghost-button" type="submit" disabled={busy || recordEdit.stale || !recordEdit.fields.name.trim()}><Save size={14} /> Save record</button>
            {recordEdit.discard}
            {props.canDelete && !recordEdit.stale && <DeleteAction confirmation={deletion} label="Delete record"
              keep="Keep record" busy={busy} onConfirm={removeRecord} />}
          </div>}
        </form>
      )}

      {props.canCreate && (
        <details className="lore-create-drawer" open={newRecord.touched}>
          <summary><Plus size={14} aria-hidden="true" /> Add graph record</summary>
          <form aria-label="New world record" onSubmit={(event) => { event.preventDefault(); void createRecord(); }}>
            {newRecord.notice}
            <RecordInputs {...newRecord} disabled={busy || newRecord.creation.pending} />
            <button className="primary-button" type="submit" disabled={busy || !newRecord.fields.name.trim()}>
              <Plus size={14} /> {newRecord.creation.pending ? "Retry record save" : "Create record"}
            </button>
            {newRecord.discard}
          </form>
        </details>
      )}

      <section className="world-relations" aria-label="Typed world relations">
        <div className="lore-list-heading"><span><Link2 size={14} aria-hidden="true" /> Typed relations</span><strong>{formatNumber(relations.length)}</strong></div>
        {relations.length === 0 ? <div className="empty-state compact">No typed relations in this view.</div> : relations.map((relation) => (
          <article className={selectedRelationId === relation.id ? "world-relation-row active" : "world-relation-row"} key={relation.id}>
            <button type="button" disabled={busy} aria-pressed={selectedRelationId === relation.id} onClick={() => setSelectedRelationId(relation.id)}>
              <strong>{recordName(relation.sourceRecordId)}</strong><span>{relation.label || titleCaseLabel(relation.type)}</span><strong>{recordName(relation.targetRecordId)}</strong>
              <small><Eye size={12} aria-hidden="true" /> {relation.visibility === "public" ? "Players" : "GM only"}</small>
            </button>
            {props.canUpdate && <button className="icon-button" type="button"
              aria-label={"Delete relation from " + recordName(relation.sourceRecordId) + " to " + recordName(relation.targetRecordId)}
              disabled={busy || (selectedRelationId === relation.id && relationEdit.stale)}
              onClick={() => setDeleteRelation({ id: relation.id, updatedAt: relation.updatedAt })}><Trash2 size={14} /></button>}
          </article>
        ))}
        {props.canUpdate && pendingRemoval && <div className="operator-section">
          <p>Remove the connection from {recordName(pendingRemoval.sourceRecordId)} to {recordName(pendingRemoval.targetRecordId)}?</p>
          <div className="button-row wrap">
            <button type="button" className="ghost-button small" disabled={busy} onClick={() => setDeleteRelation(undefined)}>Keep connection</button>
            <button type="button" className="danger-button small" disabled={busy} onClick={() => void removeRelation(pendingRemoval)}>Confirm removal</button>
          </div>
        </div>}
      </section>

      {selectedRelation && (props.canUpdate ? (
        <form className="world-graph-editor" aria-label="Edit selected world relation" onSubmit={(event) => { event.preventDefault(); void saveRelation(); }}>
          {relationEdit.notice}
          {relationEdit.stale && <div className="lore-load-state error editor-conflict" role="alert">
            <span>This connection changed elsewhere. Review the latest version before discarding your edits.</span>
            <details><summary>Review latest saved connection</summary>
              <p>{recordName(selectedRelation.sourceRecordId)} · {titleCaseLabel(selectedRelation.type)} · {recordName(selectedRelation.targetRecordId)}</p>
              <p>{selectedRelation.label} · {titleCaseLabel(selectedRelation.visibility)}</p><p>{selectedRelation.notes}</p>
            </details>
          </div>}
          <RelationInputs {...relationEdit} disabled={busy} records={graph.records} />
          <button className="ghost-button" type="submit" disabled={busy || relationEdit.stale}><Save size={14} /> Save relation</button>
          {relationEdit.discard}
        </form>
      ) : <p className="account-summary">{selectedRelation.notes || "No connection notes."}</p>)}

      {props.canUpdate && (graph.records.length >= 2 || newRelation.touched) && (
        <details className="lore-create-drawer" open={newRelation.touched}>
          <summary><Link2 size={14} aria-hidden="true" /> Connect records</summary>
          <form aria-label="New world relation" onSubmit={(event) => { event.preventDefault(); void createRelation(); }}>
            {newRelation.notice}
            <RelationInputs {...newRelation} disabled={busy || newRelation.creation.pending} records={graph.records} creating />
            <button className="primary-button" type="submit" disabled={busy || !endpoints.available}>
              <Link2 size={14} /> {newRelation.creation.pending ? "Retry connection save" : "Create relation"}
            </button>
            {newRelation.discard}
          </form>
        </details>
      )}
    </section>
  );
}
