import type { WorldRecord, WorldRecordKind, WorldRelation, WorldRelationType } from "@open-tabletop/core";
import type { ReactNode } from "react";
import { titleCaseLabel } from "./sheet-format.js";
import { validWorldFields, type WorldFields } from "./world-device-draft.js";

const kinds: WorldRecordKind[] = ["npc", "location", "quest", "faction"];
const relations: WorldRelationType[] = ["located_in", "member_of", "allied_with", "opposed_to", "serves", "leads", "involved_in", "related_to"];
type Audience = "gm_only" | "public";

interface RecordFields extends WorldFields {
  kind: WorldRecordKind;
  summary: string;
  visibility: Audience;
  tags: string;
}

interface RelationFields {
  sourceId: string;
  targetId: string;
  type: WorldRelationType;
  label: string;
  notes: string;
  visibility: Audience;
}

export function recordFields(item?: WorldRecord): RecordFields {
  return {
    name: item?.name ?? "", description: item?.description ?? "", kind: item?.kind ?? "npc",
    summary: item?.summary ?? "", tags: item?.tags.join(", ") ?? "",
    visibility: item?.visibility === "public" ? "public" : "gm_only",
  };
}

export function relationFields(item?: WorldRelation, source = "", target = ""): RelationFields {
  return {
    sourceId: item?.sourceRecordId ?? source, targetId: item?.targetRecordId ?? target,
    label: item?.label ?? "", notes: item?.notes ?? "", type: item?.type ?? "related_to",
    visibility: item?.visibility === "public" ? "public" : "gm_only",
  };
}

const text = (value: unknown, limit: number) => typeof value === "string" && value.length <= limit;
const audience = (value: unknown) => value === "public" || value === "gm_only";

export function validRecordFields(value: unknown): value is RecordFields {
  if (!validWorldFields(value)) return false;
  const { kind, summary, visibility, tags } = value as RecordFields;
  return kinds.includes(kind) && text(summary, 500) && audience(visibility) && text(tags, 4000);
}

export function validRelationFields(value: unknown): value is RelationFields {
  if (!value || typeof value !== "object") return false;
  const { sourceId, targetId, type, label, notes, visibility } = value as RelationFields;
  return text(sourceId, 160) && text(targetId, 160) && relations.includes(type)
    && text(label, 160) && text(notes, 2000) && audience(visibility);
}

export function recordPayload({ kind, name, summary, description, visibility, tags }: RecordFields) {
  return { kind, name: name.trim(), summary: summary.trim(), description: description.trim(), visibility,
    tags: [...new Set(tags.split(",").map((tag) => tag.trim()).filter(Boolean))] };
}

export function relationPayload({ type, label, notes, visibility }: RelationFields) {
  // Empty strings explicitly clear these fields on PATCH. Omitted fields are left alone.
  return { type, label: label.trim(), notes: notes.trim(), visibility };
}

interface InputProps<T> {
  fields: T;
  update(change: Partial<T>): void;
  disabled: boolean;
}

function AudienceField({ value, disabled, change }: { value: Audience; disabled: boolean; change(value: Audience): void }) {
  return <label><span>Visibility</span>
    <select value={value} disabled={disabled} onChange={(event) => change(event.target.value === "public" ? "public" : "gm_only")}>
      <option value="gm_only">GM only</option><option value="public">Players</option>
    </select>
  </label>;
}

export function RecordInputs({ fields, update, disabled, children }: InputProps<RecordFields> & { children?: ReactNode }) {
  return <>
    <div className="world-graph-editor-row">
      <label><span>Kind</span>
        <select value={fields.kind} disabled={disabled} onChange={(event) => update({ kind: event.target.value as WorldRecordKind })}>
          {kinds.map((kind) => <option key={kind} value={kind}>{titleCaseLabel(kind)}</option>)}
        </select>
      </label>
      {children}
      <AudienceField value={fields.visibility} disabled={disabled} change={(visibility) => update({ visibility })} />
    </div>
    <label><span>Name</span><input value={fields.name} readOnly={disabled} required maxLength={160} onChange={(event) => update({ name: event.target.value })} /></label>
    <label><span>Summary</span><input value={fields.summary} readOnly={disabled} maxLength={500} onChange={(event) => update({ summary: event.target.value })} /></label>
    <label><span>Description</span><textarea value={fields.description} readOnly={disabled} rows={4} maxLength={20000} onChange={(event) => update({ description: event.target.value })} /></label>
    <label><span>Tags</span><input value={fields.tags} readOnly={disabled} maxLength={4000} placeholder="ally, harbor, chapter 2" onChange={(event) => update({ tags: event.target.value })} /></label>
  </>;
}

export function relationEndpoints(fields: RelationFields, records: WorldRecord[]) {
  const source = records.find((item) => item.id === fields.sourceId);
  const target = records.find((item) => item.id === fields.targetId && item.id !== fields.sourceId);
  return { source, target, available: !!source && !!target };
}

export function RelationInputs({ fields, update, disabled, records, creating }: InputProps<RelationFields> & {
  records: WorldRecord[]; creating?: boolean;
}) {
  const { source, target } = relationEndpoints(fields, records);
  return <>
    <div className="world-graph-editor-row">
      {creating && <label><span>From</span>
        <select value={source?.id ?? ""} disabled={disabled} required onChange={(event) => {
          const sourceId = event.target.value;
          update({ sourceId, targetId: sourceId === fields.targetId ? "" : fields.targetId });
        }}>
          {!source && <option value="">Choose a record</option>}
          {records.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      </label>}
      <label><span>{creating ? "Relation" : "Type"}</span>
        <select value={fields.type} disabled={disabled} onChange={(event) => update({ type: event.target.value as WorldRelationType })}>
          {relations.map((type) => <option key={type} value={type}>{titleCaseLabel(type)}</option>)}
        </select>
      </label>
      {creating && <label><span>To</span>
        <select value={target?.id ?? ""} disabled={disabled} required onChange={(event) => update({ targetId: event.target.value })}>
          {!target && <option value="">Choose another record</option>}
          {records.filter((row) => row.id !== fields.sourceId).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      </label>}
      <AudienceField value={fields.visibility} disabled={disabled} change={(visibility) => update({ visibility })} />
    </div>
    <label><span>Label</span><input value={fields.label} disabled={disabled} maxLength={160} placeholder="Optional display label" onChange={(event) => update({ label: event.target.value })} /></label>
    <label><span>Notes</span><textarea value={fields.notes} disabled={disabled} rows={3} maxLength={2000} onChange={(event) => update({ notes: event.target.value })} /></label>
    {creating && (!source || !target) && <p role="alert">Choose two available records before connecting them.</p>}
    {fields.visibility === "public" && source && target && (source.visibility !== "public" || target.visibility !== "public") &&
      <p className="account-summary">Players will see this connection and its notes when both records are public.</p>}
  </>;
}
