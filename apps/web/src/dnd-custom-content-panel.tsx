import { browserUuid } from "./browser-uuid.js";
import type { CompendiumCatalogEntry, ContentImportLicense, Item } from "@open-tabletop/core";
import { useEffect, useId, useRef, useState } from "react";

import { ApiError, apiDelete, apiGet, apiPatch, apiPost, type CampaignMemberInfo } from "./api.js";
import { builderDraftKey, formatList, formatNamed, monsterSizes } from "./dnd-builder-inputs.js";
import {
  abilityNames, blankCustomInput, dndCustomContentKinds, featCategories, itemCategories,
  prepareCustomContent, progressions, schools, stackingRules, storedCustomInput, validCustomInput,
  type CustomInput, type DndCustomContentDraft, type DndCustomContentIssue, type DndCustomContentKind
} from "./dnd-custom-content-draft.js";
import { DndMonsterVariantPanel } from "./dnd-monster-variant-panel.js";
import { DeviceDraftNotice, useDeviceDraft } from "./use-device-draft.js";
import { useDraftDiscard } from "./editor-draft-discard.js";

export { parseNamedFeatures as parseCustomNamedRows } from "./dnd-builder-inputs.js";
export {
  defaultDndCustomContentDraft, dndCustomContentKinds, parseCustomFeatureRows,
  type DndCustomContentDraft, type DndCustomContentIssue, type DndCustomContentKind
} from "./dnd-custom-content-draft.js";

export interface DndCustomContentRecord {
  item: Item;
  entry: CompendiumCatalogEntry;
  draft: DndCustomContentDraft;
  warnings?: DndCustomContentIssue[];
  campaignUpdatedAt?: string;
}

interface DndCustomContentPanelProps {
  campaignId: string;
  campaignUpdatedAt: string;
  seat?: CampaignMemberInfo;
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

export function DndCustomContentPanel(props: DndCustomContentPanelProps) {
  const draftKey = builderDraftKey("dnd-custom-content", props.campaignId, props.seat);
  return <CustomContentEditor key={draftKey ?? props.campaignId} {...props} draftKey={draftKey} />;
}

function CustomContentEditor({ campaignId, campaignUpdatedAt, onMutation, onStatus, seat, draftKey }: DndCustomContentPanelProps & { draftKey?: string }) {
  const headingId = useId();
  const [records, setRecords] = useState<DndCustomContentRecord[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState("");
  const [reloadVersion, setReloadVersion] = useState(0);
  const [baseline, setBaseline] = useState(() => blankCustomInput("monster"));
  const [newDraft, setNewDraft, device] = useDeviceDraft(draftKey, baseline, validCustomInput, storedCustomInput);
  const [editing, setEditing] = useState<{ itemId: string; input: CustomInput }>();
  const [discardTo, setDiscardTo] = useState<DndCustomContentKind>();
  const replacement = discardTo && blankCustomInput(discardTo);
  const removal = useDraftDiscard(device, newDraft, replacement ?? baseline);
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

  useEffect(() => {
    const controller = new AbortController();
    setLoadState("loading");
    setLoadError("");
    void apiGet<DndCustomContentRecord[]>(customContentPath(campaignId), { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setRecords(result);
        setLoadState("ready");
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoadState("error");
        setLoadError(error instanceof Error ? error.message : "Could not load custom content.");
      });
    return () => controller.abort();
  }, [campaignId, reloadVersion]);

  const draft = editing?.input ?? newDraft;
  const editingItemId = editing?.itemId;
  const hasNewWork = newDraft !== baseline;
  const expectedUpdatedAt = editingItemId ? records.find((record) => record.item.id === editingItemId)?.item.updatedAt : campaignUpdatedAt;
  const preview = review?.input === draft && review.expectedUpdatedAt === expectedUpdatedAt ? review : undefined;

  function clearReview(): void {
    changes.current++;
    setReview(undefined);
    setIssues([]);
    setDiscardTo(undefined);
    setConfirmDeleteId("");
  }

  function replaceDraft(next: CustomInput): void {
    if (editing) setEditing({ ...editing, input: next });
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
    setEditing({ itemId: record.item.id, input: record.draft });
    clearReview();
  }

  function returnToDraft(): void {
    setEditing(undefined);
    clearReview();
  }

  function startNew(kind: DndCustomContentKind): void {
    const next = replacement ?? blankCustomInput(kind);
    if (replacement) {
      if (!removal.discard()) return;
    } else device.reset(next);
    setBaseline(next);
    clearReview();
  }

  function changeLicenseUrl(url: string): void {
    replaceDraft({ ...draft, missingLicenseUrl: undefined, license: { ...draft.license, url: url || undefined } });
  }

  async function validatePreview(): Promise<void> {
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
      onStatus(`${result.item.name} ${editingItemId ? "updated" : "created"}.`);
      if (submitted !== changes.current) return;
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
          <p>Build private or user-licensed D&amp;D content with typed fields. Preview is required; homebrew is never labeled as official SRD content.</p>
        </div>
      </div>

      {loadState === "loading" && <p role="status">Loading campaign custom content…</p>}
      {loadState === "error" && (
        <div className="inline-error" role="alert">
          <p>{loadError}</p>
          <button className="ghost-button" type="button" onClick={() => setReloadVersion((value) => value + 1)}>Retry</button>
        </div>
      )}
      {loadState === "ready" && records.length === 0 && <p className="empty-state compact">No D&amp;D custom content yet.</p>}
      {records.length > 0 && (
        <div className="custom-content-list" role="list" aria-label="Campaign custom content">
          {records.map((record) => {
            const immutableVariant = isDndMonsterVariantRecord(record);
            return <article className="operator-row" role="listitem" key={record.item.id}>
              <div>
                <strong>{record.item.name}</strong>
                <p>{record.entry.type} · version {record.entry.provenance.contentVersion} · {record.entry.provenance.license.name}</p>
              </div>
              <div className="row-actions">
                <button className="ghost-button small" type="button" onClick={() => editRecord(record)} disabled={Boolean(pending) || immutableVariant} title={immutableVariant ? "Create another variant from this campaign monster in the Monster workshop." : undefined}>{immutableVariant ? "Variant snapshot" : "Edit"}</button>
                <button className={confirmDeleteId === record.item.id ? "danger-button small" : "ghost-button small"} type="button" onClick={() => void deleteRecord(record)} disabled={Boolean(pending)}>
                  {confirmDeleteId === record.item.id ? "Confirm delete" : "Delete"}
                </button>
              </div>
            </article>;
          })}
        </div>
      )}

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

      <form className="custom-content-form" onSubmit={(event) => { event.preventDefault(); void validatePreview(); }}>
        {editing ? (
          <div className="row-actions">
            <small>Edits to existing content stay in this editor until saved.</small>
            <button className="ghost-button small" type="button" onClick={returnToDraft} disabled={Boolean(pending)}>{hasNewWork ? "Return to draft" : "New"}</button>
          </div>
        ) : (
          <div className="row-actions">
            {removal.notice ?? <DeviceDraftNotice status={device.status} />}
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
        <div className="form-grid two-column">
          <SelectField label="Content type" value={draft.kind} disabled={Boolean(editing || pending)}
            onChange={(value) => hasNewWork ? setDiscardTo(value as DndCustomContentKind) : startNew(value as DndCustomContentKind)}
            options={dndCustomContentKinds.map((kind) => ({ value: kind, label: title(kind) }))} />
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

        <KindFields kind={draft.kind} data={draft.data} setData={setData} />

        <TextAreaField label="Manual adjudication notes" value={text(draft.data.manualAdjudication)} onChange={(value) => setData("manualAdjudication", value)} rows={3} />

        {review && !preview && <small role="alert">Campaign content changed. Preview the current fields again before saving.</small>}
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
          <button className="ghost-button" type="submit" disabled={Boolean(pending)}>{pending === "preview" ? "Previewing…" : "Preview"}</button>
          <button className="primary-button" type="button" onClick={() => void saveReviewed()} disabled={Boolean(pending) || !preview}>
            {pending === "save" ? "Saving…" : editingItemId ? "Save reviewed update" : "Create reviewed content"}
          </button>
        </div>
      </form>
    </section>
  );
}

function KindFields({ kind, data, setData }: { kind: DndCustomContentKind; data: Record<string, unknown>; setData(key: string, value: unknown): void }) {
  const abilities = object(data.abilities);
  const components = object(data.components);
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
  if (kind === "spell") return (
    <fieldset><legend>Spell rules</legend><div className="form-grid two-column">
      <NumberField label="Spell level (0 for cantrip)" value={numberValue(data.level, 0)} onChange={(value) => setData("level", value)} min={0} max={9} />
      <SelectField label="School" value={text(data.school)} onChange={(value) => setData("school", value)} options={choices(...schools)} />
      <TextField label="Casting time" value={text(data.castingTime)} onChange={(value) => setData("castingTime", value)} required />
      <TextField label="Range" value={text(data.range)} onChange={(value) => setData("range", value)} required />
      <TextField label="Duration" value={text(data.duration)} onChange={(value) => setData("duration", value)} required />
      <TextField label="Classes (comma separated)" value={formatList(data.classes)} onChange={(value) => setData("classes", value)} />
      <CheckboxField label="Verbal component" checked={components.verbal === true} onChange={(value) => setData("components", { ...components, verbal: value })} />
      <CheckboxField label="Somatic component" checked={components.somatic === true} onChange={(value) => setData("components", { ...components, somatic: value })} />
      <TextField label="Material component" value={text(components.material)} onChange={(value) => setData("components", { ...components, material: value })} />
      <CheckboxField label="Concentration" checked={data.concentration === true} onChange={(value) => setData("concentration", value)} />
      <CheckboxField label="Ritual" checked={data.ritual === true} onChange={(value) => setData("ritual", value)} />
      <TextField label="Damage formula" value={text(data.damageFormula)} onChange={(value) => setData("damageFormula", value)} />
      <TextAreaField label="Description" value={text(data.description)} onChange={(value) => setData("description", value)} rows={6} required />
      <TextAreaField label="At higher levels" value={text(data.higherLevels)} onChange={(value) => setData("higherLevels", value)} rows={3} />
    </div></fieldset>
  );
  if (kind === "item") return (
    <fieldset><legend>Item rules</legend><div className="form-grid two-column">
      <SelectField label="Category" value={text(data.category)} onChange={(value) => setData("category", value)} options={choices(...itemCategories)} />
      <NumberField label="Cost (gp)" value={numberValue(data.costGp, 0)} onChange={(value) => setData("costGp", value)} min={0} step="0.01" />
      <NumberField label="Weight (lb)" value={numberValue(data.weightLb, 0)} onChange={(value) => setData("weightLb", value)} min={0} step="0.01" />
      <TextField label="Properties (comma separated)" value={formatList(data.properties)} onChange={(value) => setData("properties", value)} />
      <TextField label="Damage formula" value={text(data.damageFormula)} onChange={(value) => setData("damageFormula", value)} />
      <TextField label="Damage type" value={text(data.damageType)} onChange={(value) => setData("damageType", value)} />
      <TextField label="Ammunition type" value={text(data.ammunitionType)} onChange={(value) => setData("ammunitionType", value)} />
      <CheckboxField label="Requires attunement" checked={data.requiresAttunement === true} onChange={(value) => setData("requiresAttunement", value)} />
      <CheckboxField label="Consumable" checked={data.consumable === true} onChange={(value) => setData("consumable", value)} />
      <TextAreaField label="Description" value={text(data.description)} onChange={(value) => setData("description", value)} rows={5} required />
    </div></fieldset>
  );
  if (kind === "feat") return (
    <fieldset><legend>Feat rules</legend><div className="form-grid two-column">
      <SelectField label="Feat category" value={text(data.category)} onChange={(value) => setData("category", value)} options={choices(...featCategories)} />
      <CheckboxField label="Repeatable" checked={data.repeatable === true} onChange={(value) => setData("repeatable", value)} />
      <TextField label="Prerequisites (comma separated)" value={formatList(data.prerequisites)} onChange={(value) => setData("prerequisites", value)} />
      <TextAreaField label="Benefits (one per line: Name: Description)" value={formatNamed(data.benefits)} onChange={(value) => setData("benefits", value)} rows={4} />
      <TextAreaField label="Description" value={text(data.description)} onChange={(value) => setData("description", value)} rows={5} required />
    </div></fieldset>
  );
  if (kind === "species") return (
    <fieldset><legend>Species rules</legend><div className="form-grid two-column">
      <TextField label="Creature type" value={text(data.creatureType)} onChange={(value) => setData("creatureType", value)} required />
      <TextField label="Size options (comma separated)" value={formatList(data.sizeOptions)} onChange={(value) => setData("sizeOptions", value)} />
      <NumberField label="Walking speed (feet)" value={numberValue(object(data.speed).walk, 30)} onChange={(value) => setData("speed", { ...object(data.speed), walk: value })} min={0} />
      <TextField label="Languages (comma separated)" value={formatList(data.languages)} onChange={(value) => setData("languages", value)} />
      <TextAreaField label="Traits (one per line: Name: Description)" value={formatNamed(data.traits)} onChange={(value) => setData("traits", value)} rows={5} />
      <TextAreaField label="Description" value={text(data.description)} onChange={(value) => setData("description", value)} rows={5} required />
    </div></fieldset>
  );
  if (kind === "background") return (
    <fieldset><legend>Background rules</legend><div className="form-grid two-column">
      <TextField label="Ability score options (exactly 3, comma separated)" value={formatList(data.abilityScoreOptions)} onChange={(value) => setData("abilityScoreOptions", value)} />
      <TextField label="Skill proficiencies (exactly 2, comma separated)" value={formatList(data.skillProficiencies)} onChange={(value) => setData("skillProficiencies", value)} />
      <TextField label="Origin feat" value={text(data.originFeat)} onChange={(value) => setData("originFeat", value)} required />
      <TextField label="Tool proficiency" value={text(data.toolProficiency)} onChange={(value) => setData("toolProficiency", value)} />
      <TextField label="Starting equipment (comma separated)" value={formatList(data.startingEquipment)} onChange={(value) => setData("startingEquipment", value)} />
      <NumberField label="Starting gp" value={numberValue(data.startingGp, 0)} onChange={(value) => setData("startingGp", value)} min={0} />
      <TextAreaField label="Description" value={text(data.description)} onChange={(value) => setData("description", value)} rows={5} required />
    </div></fieldset>
  );
  if (kind === "subclass") return (
    <fieldset><legend>Subclass rules</legend><div className="form-grid two-column">
      <TextField label="Parent class" value={text(data.parentClass)} onChange={(value) => setData("parentClass", value)} required />
      <NumberField label="Subclass selection level" value={numberValue(data.selectionLevel, 3)} onChange={(value) => setData("selectionLevel", value)} min={1} max={20} />
      <SelectField label="Spellcasting progression" value={text(data.spellcastingProgression)} onChange={(value) => setData("spellcastingProgression", value)} options={choices(...progressions)} />
      <TextAreaField label="Features (one per line: Level | Name | Description)" value={formatFeatures(data.features)} onChange={(value) => setData("features", value)} rows={6} />
      <TextAreaField label="Description" value={text(data.description)} onChange={(value) => setData("description", value)} rows={5} required />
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

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function isDndMonsterVariantRecord(record: Pick<DndCustomContentRecord, "draft" | "entry">): boolean {
  return record.draft.kind === "monster" && object(record.entry.data).monsterVariant !== undefined;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function numberValue(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function formatFeatures(value: unknown): string {
  if (typeof value === "string") return value;
  return Array.isArray(value) ? value.map((item) => {
    const feature = object(item);
    return `${numberValue(feature.level, 1)} | ${text(feature.name)} | ${text(feature.description)}`;
  }).join("\n") : "";
}

function title(value: string): string {
  return value.replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function choices(...values: string[]): Array<{ value: string; label: string }> {
  return values.map((value) => ({ value, label: title(value) }));
}

function TextField({ label, value, onChange, required = false, type = "text" }: { label: string; value: string; onChange(value: string): void; required?: boolean; type?: "text" | "url" }) {
  return <label className="compact-field"><span>{label}</span><input type={type} value={value} required={required} onChange={(event) => onChange(event.target.value)} /></label>;
}

function NumberField({ label, value, onChange, min, max, step = "1" }: { label: string; value: number; onChange(value: number): void; min?: number; max?: number; step?: string }) {
  return <label className="compact-field"><span>{label}</span><input type="number" value={value} min={min} max={max} step={step} onChange={(event) => onChange(Number(event.target.value))} /></label>;
}

function SelectField({ label, value, onChange, options, disabled }: { label: string; value: string; onChange(value: string): void; options: Array<{ value: string; label: string }>; disabled?: boolean }) {
  return <label className="compact-field"><span>{label}</span><select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>{options.map((option) => <option key={option.value || "none"} value={option.value}>{option.label}</option>)}</select></label>;
}

function CheckboxField({ label, checked, onChange }: { label: string; checked: boolean; onChange(value: boolean): void }) {
  return <label className="check-row"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><span>{label}</span></label>;
}

function TextAreaField({ label, value, onChange, rows, required = false }: { label: string; value: string; onChange(value: string): void; rows: number; required?: boolean }) {
  return <label className="compact-field"><span>{label}</span><textarea value={value} rows={rows} required={required} onChange={(event) => onChange(event.target.value)} /></label>;
}
