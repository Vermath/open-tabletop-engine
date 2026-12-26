import "./dnd-homebrew.css";
import { browserUuid } from "./browser-uuid.js";
import type { CompendiumCatalogEntry, ContentImportLicense, Item } from "@open-tabletop/core";
import { useEffect, useId, useRef, useState } from "react";

import type { AiSignIn } from "./ai-sign-in.js";
import { ApiError, apiDelete, apiGet, apiPatch, apiPost, type CampaignMemberInfo } from "./api.js";
import { builderDraftKey, formatList, formatNamed, monsterSizes } from "./dnd-builder-inputs.js";
import {
  abilityNames, blankCustomInput, dndCustomContentKinds, prepareCustomContent, stackingRules, storedCustomInput, validCustomInput,
  type CustomInput, type DndCustomContentDraft, type DndCustomContentIssue, type DndCustomContentKind
} from "./dnd-custom-content-draft.js";
import { NumberField, SelectField, TextAreaField, TextField, choices, numberValue, object, text, title } from "./dnd-homebrew-controls.js";
import { homebrewExample } from "./dnd-homebrew-examples.js";
import { DndHomebrewFields } from "./dnd-homebrew-fields.js";
import { DndHomebrewGrant, characterWorkshopAllowed } from "./dnd-homebrew-grant.js";
import { useHomebrewOrigins } from "./dnd-homebrew-options.js";
import type { Workshop } from "./dnd-homebrew-assembly.js";
import { DndRulebooks } from "./dnd-rulebooks.js";
import { DndMonsterVariantPanel } from "./dnd-monster-variant-panel.js";
import { useDeviceDraft } from "./use-device-draft.js";

export { parseNamedFeatures as parseCustomNamedRows } from "./dnd-builder-inputs.js";
export {
  defaultDndCustomContentDraft, dndCustomContentKinds, parseCustomFeatureRows,
  type DndCustomContentDraft, type DndCustomContentIssue, type DndCustomContentKind
} from "./dnd-custom-content-draft.js";

export interface DndCustomContentRecord {
  item: Item;
  entry: CompendiumCatalogEntry;
  draft: DndCustomContentDraft;
  /** The saved book it came from. */
  book?: { id: string; name: string; edited: boolean };
  warnings?: DndCustomContentIssue[];
  campaignUpdatedAt?: string;
}

interface DndCustomContentPanelProps {
  campaignId: string;
  campaignUpdatedAt: string;
  seat?: CampaignMemberInfo;
  workshop?: Workshop;
  aiSignIn?: Pick<AiSignIn, "open">;
  onMutation(result: { item?: Item; deletedItemId?: string; campaignUpdatedAt?: string }): void;
  onStatus(message: string): void;
}

interface PreviewResponse {
  preview: true;
  entry: CompendiumCatalogEntry;
  warnings: DndCustomContentIssue[];
}

interface Review extends PreviewResponse {
  input: CustomInput;
  payload: DndCustomContentDraft;
  expectedUpdatedAt?: string;
  idempotencyKey: string;
}

/** A whole book can hold hundreds of entries. */
const listLimit = 20;

type ContentEdit = { itemId: string; input: CustomInput; updatedAt: string; dirty: boolean };

function savedEdit({ item, draft }: DndCustomContentRecord): ContentEdit {
  return { itemId: item.id, input: draft, updatedAt: item.updatedAt, dirty: false };
}

export function DndCustomContentPanel(props: DndCustomContentPanelProps) {
  const draftKey = builderDraftKey("dnd-custom-content", props.campaignId, props.seat);
  return <CustomContentEditor key={draftKey ?? props.campaignId} {...props} draftKey={draftKey} />;
}

function CustomContentEditor({ campaignId, campaignUpdatedAt, onMutation, onStatus, seat, draftKey, workshop, aiSignIn }: DndCustomContentPanelProps & { draftKey?: string }) {
  const headingId = useId();
  const [search, setSearch] = useState("");
  const [booksVersion, setBooksVersion] = useState(0);
  const [pendingBook, setPendingBook] = useState("");
  const [records, setRecords] = useState<DndCustomContentRecord[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState("");
  const [reloadVersion, setReloadVersion] = useState(0);
  const [baseline, setBaseline] = useState(() => blankCustomInput("monster"));
  const [newDraft, setNewDraft, device] = useDeviceDraft(draftKey, baseline, validCustomInput, storedCustomInput);
  const [editing, setEditing] = useState<ContentEdit>();
  const [workshopOpen, setWorkshopOpen] = useState(false);
  const [discardTo, setDiscardTo] = useState<DndCustomContentKind>();
  const replacement = discardTo && blankCustomInput(discardTo);
  const [review, setReview] = useState<Review>();
  const active = useRef(true);
  const changes = useRef(0);
  const [issues, setIssues] = useState<DndCustomContentIssue[]>([]);
  const [pending, setPending] = useState<"preview" | "save" | "delete" | "">("");
  const [confirmDeleteId, setConfirmDeleteId] = useState("");

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  function reloadEntries(): void {
    // Keep the editor locked between a book write and the effect fetching its entries.
    setLoadState("loading");
    setLoadError("");
    setConfirmDeleteId("");
    setReloadVersion((version) => version + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    void apiGet<DndCustomContentRecord[]>(customContentPath(campaignId), { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setRecords(result);
        // Untouched forms follow the saved entry. Keep unsaved fields bound to
        // their original revision so an update can never silently overwrite it.
        setEditing((current) => {
          if (!current || current.dirty) return current;
          const latest = result.find((record) => record.item.id === current.itemId);
          return latest && latest.item.updatedAt !== current.updatedAt ? savedEdit(latest) : current;
        });
        setLoadState("ready");
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoadState("error");
        setLoadError(error instanceof Error ? error.message : "Could not load custom content.");
      });
    return () => controller.abort();
  }, [campaignId, reloadVersion]);

  const wanted = records.length > listLimit ? search.trim().toLowerCase() : "";
  const matches = wanted ? records.filter((record) => (record.item.name + " " + record.entry.type + " " + (record.book?.name ?? "")).toLowerCase().includes(wanted)) : records;
  const shown = matches.slice(0, listLimit);
  const draft = editing?.input ?? newDraft;
  const editingItemId = editing?.itemId;
  const saved = editing && records.find((record) => record.item.id === editing.itemId);
  const staleEdit = !!editing && editing.updatedAt !== saved?.item.updatedAt;
  const entriesReady = loadState === "ready" && !pendingBook;
  const busy = !entriesReady || !!pending;
  const hasNewWork = newDraft !== baseline;
  const example = !editing && !hasNewWork && homebrewExample(draft.kind);
  const expectedUpdatedAt = editing?.updatedAt ?? campaignUpdatedAt;
  const canBuild = seat && workshop && characterWorkshopAllowed(seat);
  const { origin, notice } = useHomebrewOrigins(campaignId, !!seat?.permissions.includes("actor.read") &&
    ((!!canBuild && workshopOpen) || ["class", "subclass", "feat", "background", "spell"].includes(draft.kind)));
  const preview = entriesReady && !staleEdit && review?.input === draft && review.expectedUpdatedAt === expectedUpdatedAt ? review : undefined;

  function clearReview(): void {
    changes.current++;
    setReview(undefined);
    setIssues([]);
    setDiscardTo(undefined);
    setConfirmDeleteId("");
  }

  function replaceDraft(next: CustomInput): void {
    if (editing) setEditing({ ...editing, input: next, dirty: true });
    else setNewDraft(next);
    clearReview();
  }

  function setCommon<K extends keyof DndCustomContentDraft>(key: K, value: DndCustomContentDraft[K]): void {
    replaceDraft({ ...draft, [key]: value });
  }

  function setData(key: string, value: unknown): void {
    replaceDraft({ ...draft, data: { ...draft.data, [key]: value } });
  }

  function editRecord(record: DndCustomContentRecord): void {
    setEditing(savedEdit(record));
    clearReview();
  }

  function returnToDraft(): void {
    setEditing(undefined);
    clearReview();
  }

  function startNew(kind: DndCustomContentKind): void {
    const next = replacement ?? blankCustomInput(kind);
    if (replacement) {
      if (!device.discard(replacement ?? baseline)) return;
    } else device.reset(next);
    setBaseline(next);
    clearReview();
  }

  function changeLicenseUrl(url: string): void {
    replaceDraft({ ...draft, missingLicenseUrl: undefined, license: { ...draft.license, url: url || undefined } });
  }

  async function validatePreview(): Promise<void> {
    if (busy || staleEdit) return;
    clearReview();
    const submitted = changes.current;
    const prepared = prepareCustomContent(draft);
    if (prepared.issues.length) {
      setIssues(prepared.issues);
      return;
    }
    setPending("preview");
    try {
      const result = await apiPost<PreviewResponse>(`${customContentPath(campaignId)}/preview`, prepared.payload);
      if (!active.current || submitted !== changes.current) return;
      const idempotencyKey = customContentIdempotencyKey(editingItemId ? "update" : "create");
      setReview({ ...result, input: draft, payload: prepared.payload, expectedUpdatedAt, idempotencyKey });
      setIssues(result.warnings);
      onStatus(`${draft.name || "Custom content"} preview is ready for review.`);
    } catch (error) {
      if (!active.current || submitted !== changes.current) return;
      setIssues(customContentIssues(error));
      onStatus(error instanceof Error ? error.message : "Custom content preview failed.");
    } finally {
      setPending("");
    }
  }

  async function saveReviewed(): Promise<void> {
    if (busy || staleEdit) return;
    if (!preview) {
      setIssues([{ path: "preview", code: "required", message: "Preview the current fields before saving." }]);
      return;
    }
    if (!expectedUpdatedAt) {
      setIssues([{ path: "expectedUpdatedAt", code: "missing_revision", message: "Reload the campaign before saving." }]);
      return;
    }
    setPending("save");
    const submitted = changes.current;
    try {
      const body = { ...preview.payload, expectedUpdatedAt };
      const { idempotencyKey } = preview;
      const result = editingItemId
        ? await apiPatch<DndCustomContentRecord>(`${customContentPath(campaignId)}/${encodeURIComponent(editingItemId)}`, body, { idempotencyKey })
        : await apiPost<DndCustomContentRecord>(customContentPath(campaignId), body, { idempotencyKey });
      // A successful create consumes only the exact new draft that was sent.
      if (!editingItemId) device.reset(baseline);
      if (!active.current) return;
      setRecords((current) => current.some((record) => record.item.id === result.item.id)
        ? current.map((record) => record.item.id === result.item.id ? result : record)
        : [...current, result].sort((left, right) => left.item.name.localeCompare(right.item.name)));
      onMutation({ item: result.item, campaignUpdatedAt: result.campaignUpdatedAt });
      setBooksVersion((version) => version + 1);
      onStatus(`${result.item.name} ${editingItemId ? "updated" : "created"}.`);
      if (submitted !== changes.current) {
        // Typing during a save already cleared the preview. Keep those fields
        // and advance only the exact revision this editor just replaced.
        if (editingItemId === result.item.id) {
          setEditing((current) => current?.dirty && current.itemId === editingItemId && current.updatedAt === expectedUpdatedAt
            ? { ...current, updatedAt: result.item.updatedAt }
            : current);
        }
        return;
      }
      editRecord(result);
      setIssues(result.warnings ?? []);
    } catch (error) {
      if (!active.current || submitted !== changes.current) return;
      setIssues(customContentIssues(error));
      onStatus(error instanceof Error ? error.message : "Custom content save failed.");
    } finally {
      setPending("");
    }
  }

  async function deleteRecord(record: DndCustomContentRecord): Promise<void> {
    if (confirmDeleteId !== record.item.id) {
      setConfirmDeleteId(record.item.id);
      return;
    }
    setPending("delete");
    try {
      const result = await apiDelete<{ deleted: true; itemId: string; campaignUpdatedAt?: string }>(
        `${customContentPath(campaignId)}/${encodeURIComponent(record.item.id)}`,
        { idempotencyKey: customContentIdempotencyKey("delete"), body: { expectedUpdatedAt: record.item.updatedAt } }
      );
      if (!active.current) return;
      setRecords((current) => current.filter((candidate) => candidate.item.id !== result.itemId));
      onMutation({ deletedItemId: result.itemId, campaignUpdatedAt: result.campaignUpdatedAt });
      setBooksVersion((version) => version + 1);
      onStatus(`${record.item.name} deleted.`);
      if (editingItemId === result.itemId) returnToDraft();
    } catch (error) {
      if (!active.current) return;
      setIssues(customContentIssues(error));
      onStatus(error instanceof Error ? error.message : "Custom content deletion failed.");
    } finally {
      setPending("");
      setConfirmDeleteId("");
    }
  }

  return (
    <section className="operator-section dnd-custom-content" aria-labelledby={headingId}>
      <div className="operator-heading">
        <div>
          <div className="section-title">D&amp;D custom content</div>
          <h3 id={headingId}>Campaign builders</h3>
          <p>Build private or user-licensed D&amp;D content. Preview is required. Homebrew is never labeled as official SRD content.</p>
        </div>
      </div>

      {notice}
      {canBuild && workshop && seat && <DndHomebrewGrant
        campaignId={campaignId} campaignUpdatedAt={campaignUpdatedAt} records={records} origin={origin}
        seat={seat} tools={workshop} ready={entriesReady} onStatus={onStatus}
        open={workshopOpen} setOpen={setWorkshopOpen}
        reload={() => { reloadEntries(); workshop.refresh(); }}
      />}
      {loadState === "loading" && <p role="status">Loading campaign custom content…</p>}
      {loadState === "error" && (
        <div className="inline-error" role="alert">
          <p>{loadError}</p>
          <button className="ghost-button" type="button" onClick={reloadEntries}>Retry</button>
        </div>
      )}
      {loadState !== "error" && <DndRulebooks key={booksVersion} campaignId={campaignId} records={records} onStatus={onStatus}
        aiSignIn={seat?.permissions.includes("ai.proposeChanges") ? aiSignIn : undefined}
        pending={pendingBook} setPending={setPendingBook} disabled={busy}
        reload={reloadEntries} onCampaign={(updatedAt) => onMutation({ campaignUpdatedAt: updatedAt })} />}
      {loadState === "ready" && records.length === 0 && <p className="empty-state compact">No D&amp;D custom content yet.</p>}
      {records.length > listLimit && <label className="compact-field"><span>Find an entry</span>
        <input type="search" value={search} placeholder={"Search " + records.length + " entries"} onChange={({ target }) => setSearch(target.value)} /></label>}
      {records.length > 0 && (
        <div className="custom-content-list" role="list" aria-label="Campaign custom content">
          {shown.map((record) => {
            const immutableVariant = isDndMonsterVariantRecord(record);
            return <article className="operator-row" role="listitem" key={record.item.id}>
              <div>
                <strong>{record.item.name}</strong>
                <p>{record.entry.type} · version {record.entry.provenance.contentVersion} · {record.entry.provenance.license.name}</p>
                {record.book && <p>{record.book.name}{record.book.edited && " · changed here"}</p>}
              </div>
              <div className="row-actions">
                <button className="ghost-button small" type="button" onClick={() => editRecord(record)} disabled={busy || immutableVariant} title={immutableVariant ? "Create another variant from this campaign monster in the Monster workshop." : undefined}>{immutableVariant ? "Variant snapshot" : "Edit"}</button>
                <button className={confirmDeleteId === record.item.id ? "danger-button small" : "ghost-button small"} type="button" onClick={() => void deleteRecord(record)} disabled={busy}>
                  {confirmDeleteId === record.item.id ? "Confirm delete" : "Delete"}
                </button>
              </div>
            </article>;
          })}
          {matches.length > shown.length && <small>Showing {shown.length} of {matches.length}. Search to find the rest.</small>}
          {!matches.length && <small role="status">Nothing matches that search.</small>}
        </div>
      )}

      <form className="custom-content-form" onSubmit={(event) => { event.preventDefault(); void validatePreview(); }}>
        {editing ? (
          <div className="row-actions">
            <small>Edits to existing content stay in this editor until saved.</small>
            <button className="ghost-button small" type="button" onClick={returnToDraft} disabled={Boolean(pending)}>{hasNewWork ? "Return to draft" : "New"}</button>
          </div>
        ) : (
          <div className="row-actions">
            {device.notice}
            {hasNewWork && device.status === "idle" && (
              <small role="alert">{draftKey ? "Links or oversized fields keep this draft in the editor only." : "This draft is only in this editor."}</small>
            )}
            {hasNewWork && !discardTo && <button className="ghost-button small" type="button" disabled={Boolean(pending)} onClick={() => setDiscardTo(draft.kind)}>Discard draft</button>}
            {discardTo && <>
              <small role="status">{discardTo === draft.kind ? "Discard this draft?" : `Discard this draft and start a new ${discardTo}?`}</small>
              <button className="danger-button small" type="button" disabled={Boolean(pending)} onClick={() => startNew(discardTo)}>Confirm discard</button>
              <button className="ghost-button small" type="button" onClick={() => setDiscardTo(undefined)}>Keep draft</button>
            </>}
          </div>
        )}
        {example && <button type="button" className="ghost-button small" disabled={Boolean(pending)} onClick={() => replaceDraft(example)}>
          Try example · {example.name}
        </button>}
        <div className="form-grid two-column">
          <SelectField label="Content type" value={draft.kind} disabled={Boolean(editing || pending)}
            onChange={(value) => hasNewWork ? setDiscardTo(value as DndCustomContentKind) : startNew(value as DndCustomContentKind)}
            options={dndCustomContentKinds.map((kind) => ({ value: kind, label: kind === "species" ? "Species (race)" : title(kind) }))} />
          <TextField label="Name" value={draft.name} onChange={(value) => setCommon("name", value)} required />
          <TextField label="Summary" value={draft.summary} onChange={(value) => setCommon("summary", value)} required />
          <TextField label="Source name" value={draft.sourceName} onChange={(value) => setCommon("sourceName", value)} required />
          <TextField label="Source version" value={draft.sourceVersion} onChange={(value) => setCommon("sourceVersion", value)} required />
          <TextField label="Content version" value={draft.contentVersion} onChange={(value) => setCommon("contentVersion", value)} required />
          <SelectField label="Usage declaration" value={draft.license.usage} onChange={(value) => setCommon("license", { ...draft.license, usage: value as ContentImportLicense["usage"] })} options={[
            { value: "private_home_game", label: "Private home game" },
            { value: "user_provided", label: "User provided" },
            { value: "open", label: "Openly licensed" }
          ]} />
          <TextField label="License name" value={draft.license.name} onChange={(value) => setCommon("license", { ...draft.license, name: value })} required />
          <TextField label="License URL" value={draft.license.url ?? ""} onChange={changeLicenseUrl} type="url" />
          <TextField label="Attribution" value={draft.license.attribution ?? ""} onChange={(value) => setCommon("license", { ...draft.license, attribution: value || undefined })} />
        </div>

        {!editing && draft.license.url && <small>The license URL is excluded from the device draft.</small>}
        {draft.missingLicenseUrl && <div className="row-actions">
          <small role="alert">The license URL stayed in the original editor. Re-enter it before previewing.</small>
          <button className="ghost-button small" type="button" onClick={() => changeLicenseUrl("")}>Continue without a URL</button>
        </div>}

        {draft.kind === "monster" || draft.kind === "condition" || draft.kind === "rule"
          ? <KindFields kind={draft.kind} data={draft.data} setData={setData} />
          : <DndHomebrewFields key={editingItemId ?? draft.kind} kind={draft.kind} data={draft.data} records={records} setData={setData} replaceData={(data) => replaceDraft({ ...draft, data })} origin={origin} />}

        <TextAreaField label="Manual adjudication notes" value={text(draft.data.manualAdjudication)} onChange={(value) => setData("manualAdjudication", value)} rows={3} />

        {staleEdit && <div className="inline-error" role="alert">
          <p>{saved
            ? "This entry changed. Copy any edits you want to keep before loading the latest version and previewing again."
            : "This entry is no longer in the campaign. Copy any edits you want to keep before leaving this form."}</p>
          {saved && !isDndMonsterVariantRecord(saved) &&
            <button className="ghost-button small" type="button" disabled={busy} onClick={() => editRecord(saved)}>Discard edits and load latest version</button>}
        </div>}
        {entriesReady && !staleEdit && review && !preview && <small role="alert">Campaign content changed. Preview the current fields again before saving.</small>}
        {(!review || preview) && issues.length > 0 && (
          <div className="inline-error" role="alert">
            <strong>Review these fields</strong>
            <ul>{issues.map((issue, index) => <li key={`${issue.path}:${issue.code}:${index}`}><code>{issue.path}</code>: {issue.message}</li>)}</ul>
          </div>
        )}

        {preview && (
          <article className="proposal-card" aria-label="Custom content preview">
            <strong>{preview.entry.name}</strong>
            <p>{preview.entry.summary}</p>
            <span>{preview.entry.type} · {preview.entry.provenance.sourceName} {preview.entry.provenance.contentVersion}</span>
            <span>{preview.entry.provenance.license.name} ({preview.entry.provenance.license.usage.replaceAll("_", " ")})</span>
            {preview.warnings.length > 0 && <p>{preview.warnings.length} manual-review warning{preview.warnings.length === 1 ? "" : "s"}</p>}
          </article>
        )}

        <div className="row-actions">
          <button className="ghost-button" type="submit" disabled={busy || staleEdit}>{pending === "preview" ? "Previewing…" : "Preview"}</button>
          <button className="primary-button" type="button" onClick={() => void saveReviewed()} disabled={busy || !preview}>
            {pending === "save" ? "Saving…" : editingItemId ? "Save reviewed update" : "Create reviewed content"}
          </button>
        </div>
      </form>

      <DndMonsterVariantPanel
        campaignId={campaignId}
        campaignUpdatedAt={campaignUpdatedAt}
        seat={seat}
        onCampaignMutation={onMutation}
        onStatus={onStatus}
        onVariantCreated={(result) => {
          const record: DndCustomContentRecord = { item: result.item, entry: result.entry, draft: result.draft, warnings: result.warnings, campaignUpdatedAt: result.campaignUpdatedAt };
          setRecords((current) => [...current.filter((candidate) => candidate.item.id !== result.item.id), record].sort((left, right) => left.item.name.localeCompare(right.item.name)));
        }}
      />
    </section>
  );
}

function KindFields({ kind, data, setData }: { kind: DndCustomContentKind; data: Record<string, unknown>; setData(key: string, value: unknown): void }) {
  const abilities = object(data.abilities);
  if (kind === "monster") return (
    <fieldset><legend>Monster stat block</legend><div className="form-grid two-column">
      <SelectField label="Size" value={text(data.size)} onChange={(value) => setData("size", value)} options={choices(...monsterSizes)} />
      <TextField label="Creature type" value={text(data.creatureType)} onChange={(value) => setData("creatureType", value)} required />
      <NumberField label="Armor Class" value={numberValue(data.armorClass, 10)} onChange={(value) => setData("armorClass", value)} min={1} max={40} />
      <NumberField label="Hit Points" value={numberValue(data.hitPoints, 1)} onChange={(value) => setData("hitPoints", value)} min={1} />
      <TextField label="Hit Dice" value={text(data.hitDice)} onChange={(value) => setData("hitDice", value)} required />
      <TextField label="Challenge Rating" value={text(data.challengeRating)} onChange={(value) => setData("challengeRating", value)} required />
      <NumberField label="Proficiency Bonus" value={numberValue(data.proficiencyBonus, 2)} onChange={(value) => setData("proficiencyBonus", value)} min={2} max={9} />
      <NumberField label="Walking speed (feet)" value={numberValue(object(data.speed).walk, 30)} onChange={(value) => setData("speed", { ...object(data.speed), walk: value })} min={0} />
      {abilityNames.map((ability) => <NumberField key={ability} label={title(ability)} value={numberValue(abilities[ability], 10)} onChange={(value) => setData("abilities", { ...abilities, [ability]: value })} min={1} max={30} />)}
      <TextAreaField label="Actions (one per line: Name: Description)" value={formatNamed(data.actions)} onChange={(value) => setData("actions", value)} rows={4} />
      <TextAreaField label="Traits (one per line: Name: Description)" value={formatNamed(data.traits)} onChange={(value) => setData("traits", value)} rows={4} />
      <TextField label="Senses (comma separated)" value={formatList(data.senses)} onChange={(value) => setData("senses", value)} />
      <TextField label="Languages (comma separated)" value={formatList(data.languages)} onChange={(value) => setData("languages", value)} />
    </div></fieldset>
  );
  if (kind === "rule") return (
    <fieldset><legend>Rule</legend><div className="form-grid two-column">
      <TextField label="Topic" value={text(data.topic)} onChange={(value) => setData("topic", value)} />
      <TextAreaField label="Description" value={text(data.description)} onChange={(value) => setData("description", value)} rows={8} required />
    </div></fieldset>
  );
  return (
    <fieldset><legend>Condition rules</legend><div className="form-grid two-column">
      <SelectField label="Stacking" value={text(data.stacking)} onChange={(value) => setData("stacking", value)} options={choices(...stackingRules)} />
      <TextField label="Default duration" value={text(data.defaultDuration)} onChange={(value) => setData("defaultDuration", value)} />
      <SelectField label="End-save ability" value={text(data.endSaveAbility)} onChange={(value) => setData("endSaveAbility", value)} options={[{ value: "", label: "None" }, ...choices(...abilityNames)]} />
      <TextAreaField label="Effects (one per line: Name: Description)" value={formatNamed(data.effects)} onChange={(value) => setData("effects", value)} rows={4} />
      <TextAreaField label="Description" value={text(data.description)} onChange={(value) => setData("description", value)} rows={5} required />
    </div></fieldset>
  );
}

export function customContentPath(campaignId: string): string {
  return `/api/v1/campaigns/${encodeURIComponent(campaignId)}/dnd/custom-content`;
}

function customContentIdempotencyKey(operation: string): string {
  const nonce = browserUuid();
  return `dnd-custom-${operation}-${nonce}`;
}

function customContentIssues(error: unknown): DndCustomContentIssue[] {
  if (error instanceof ApiError && object(error.body).issues && Array.isArray(object(error.body).issues)) {
    return (object(error.body).issues as unknown[]).flatMap((value) => {
      const issue = object(value);
      return typeof issue.path === "string" && typeof issue.code === "string" && typeof issue.message === "string"
        ? [{ path: issue.path, code: issue.code, message: issue.message }]
        : [];
    });
  }
  return [{ path: "request", code: "request_failed", message: error instanceof Error ? error.message : "Request failed." }];
}

export function isDndMonsterVariantRecord(record: Pick<DndCustomContentRecord, "draft" | "entry">): boolean {
  return record.draft.kind === "monster" && object(record.entry.data).monsterVariant !== undefined;
}
