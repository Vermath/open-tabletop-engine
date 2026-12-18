import { browserUuid } from "./browser-uuid.js";
import type { CompendiumCatalogEntry, CompendiumProvenance, ContentImportLicense, Item } from "@open-tabletop/core";
import { useEffect, useMemo, useRef, useState } from "react";

import { ApiError, apiDelete, apiGet, apiPatch, apiPost, type CampaignMemberInfo } from "./api.js";
import { builderDraftKey, formatList, formatNamed, monsterSizes, parseList, parseNamedFeatures, unparsedLines } from "./dnd-builder-inputs.js";
import {
  baseReference, emptyTemplate, emptyVariant, monsterChoices, overrideKinds, validTemplateInput, validVariantInput,
  type OverrideFields, type TemplateInput, type VariantIdentity, type VariantInput,
} from "./dnd-monster-draft.js";
import { DeviceDraftNotice, useDeviceDraft } from "./use-device-draft.js";
import { useDraftDiscard } from "./editor-draft-discard.js";

export { parseNamedFeatures };

export interface DndMonsterIssue {
  path: string;
  code: string;
  message: string;
}

export interface DndMonsterNamedFeature {
  name: string;
  description: string;
}

export interface DndMonsterActionOverride extends DndMonsterNamedFeature {
  kind?: "action" | "bonusAction" | "reaction";
  attackBonus?: number;
  range?: string;
  damageFormula?: string;
  damageType?: string;
  save?: { ability: string; dc: number; success?: string };
  condition?: string;
  effects?: string[];
  recharge?: string;
}

export interface DndMonsterOverrides {
  size?: string;
  creatureType?: string;
  alignment?: string;
  armorClass?: number;
  initiative?: number;
  hitPoints?: number;
  hitDice?: string;
  challengeRating?: string;
  xp?: number;
  proficiencyBonus?: number;
  speed?: Record<string, number>;
  abilities?: Record<string, number>;
  actions?: DndMonsterActionOverride[];
  savingThrows?: Record<string, number>;
  skills?: Record<string, number>;
  senses?: string[];
  languages?: string[];
  gear?: string[];
  traits?: DndMonsterNamedFeature[];
  reactions?: DndMonsterNamedFeature[];
  legendaryActions?: DndMonsterNamedFeature[];
  manualAdjudication?: string;
}

interface DndMonsterTemplate {
  id: string;
  version: string;
  name: string;
  description: string;
  overrides: DndMonsterOverrides;
}

interface TemplateResponse {
  item: Item;
  template: DndMonsterTemplate;
  warnings?: DndMonsterIssue[];
  campaignUpdatedAt?: string;
}

interface DndMonsterBase {
  kind: "bundled" | "campaign";
  id: string;
  version: string;
  name: string;
  provenance: CompendiumProvenance;
  data: Record<string, unknown>;
}

interface DndMonsterVariantDraft {
  name: string;
  summary: string;
  sourceName: string;
  sourceVersion: string;
  contentVersion: string;
  license: ContentImportLicense;
  base: { kind: "bundled" | "campaign"; id: string; version: string };
  template?: { id: string; version: string };
  overrides: DndMonsterOverrides;
}

interface VariantDiff {
  path: string;
  before?: unknown;
  after?: unknown;
}

interface VariantResponse {
  preview?: true;
  item?: Item;
  entry: CompendiumCatalogEntry;
  draft?: CreatedVariantDraft;
  variant: {
    base: DndMonsterBase;
    template?: { id: string; version: string; name: string; overrides: DndMonsterOverrides };
    overrides: DndMonsterOverrides;
    appliedOverrides: DndMonsterOverrides;
  };
  diff: VariantDiff[];
  warnings: DndMonsterIssue[];
  campaignUpdatedAt?: string;
}

interface DndMonsterVariantPanelProps {
  campaignId: string;
  campaignUpdatedAt: string;
  seat?: CampaignMemberInfo;
  onVariantCreated(result: { item: Item; entry: CompendiumCatalogEntry; draft: CreatedVariantDraft; warnings?: DndMonsterIssue[]; campaignUpdatedAt?: string }): void;
  onCampaignMutation(result: { item?: Item; deletedItemId?: string; campaignUpdatedAt?: string }): void;
  onStatus(message: string): void;
}

interface CreatedVariantDraft {
  kind: "monster";
  name: string;
  summary: string;
  sourceName: string;
  sourceVersion: string;
  contentVersion: string;
  license: ContentImportLicense;
  data: Record<string, unknown>;
}

function templateEditor(source: DndMonsterTemplate) {
  const input: TemplateInput = { name: source.name, description: source.description, overrides: {} };
  return { source, input };
}

type Review<T, D> = { input: T; revision: string; draft: D; idempotencyKey: string };
type TemplateReview = Review<TemplateInput, Omit<DndMonsterTemplate, "id" | "version">>;
type VariantReviewState = Review<VariantInput, DndMonsterVariantDraft> & { result: VariantResponse };

export function DndMonsterVariantPanel(props: DndMonsterVariantPanelProps) {
  const templateKey = builderDraftKey("dnd-monster-template", props.campaignId, props.seat);
  const variantKey = builderDraftKey("dnd-monster-variant", props.campaignId, props.seat);
  return <MonsterWorkshop key={templateKey ?? props.campaignId} {...props} templateKey={templateKey} variantKey={variantKey} />;
}

function MonsterWorkshop({
  campaignId, campaignUpdatedAt, onVariantCreated, onCampaignMutation, onStatus, templateKey, variantKey,
}: DndMonsterVariantPanelProps & { templateKey?: string; variantKey?: string }) {
  const [view, setView] = useState<"variant" | "template">("variant");
  const [templates, setTemplates] = useState<TemplateResponse[]>([]);
  const [bases, setBases] = useState<DndMonsterBase[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);
  const [campaignRevision, setCampaignRevision] = useState(campaignUpdatedAt);
  const [newTemplate, setNewTemplate, templateDevice] = useDeviceDraft<TemplateInput | undefined>(
    templateKey, undefined, validTemplateInput, (value) => validTemplateInput(value) ? value : undefined);
  const [newVariant, setNewVariant, variantDevice] = useDeviceDraft<VariantInput | undefined>(
    variantKey, undefined, validVariantInput, (value) => validVariantInput(value) ? value : undefined);
  const templateRemoval = useDraftDiscard(templateDevice, newTemplate, undefined);
  const variantRemoval = useDraftDiscard(variantDevice, newVariant, undefined);
  // Editing campaign records never writes their contents into the personal draft.
  const [editing, setEditing] = useState<ReturnType<typeof templateEditor>>();
  const templateDraft = editing?.input ?? newTemplate ?? emptyTemplate;
  const variant = newVariant ?? emptyVariant;
  const { identity } = variant;
  const [templatePreview, setTemplatePreview] = useState<TemplateReview>();
  const [baseQuery, setBaseQuery] = useState("");
  const [variantPreview, setVariantPreview] = useState<VariantReviewState>();
  const [issues, setIssues] = useState<DndMonsterIssue[]>([]);
  const [pending, setPending] = useState<"template-preview" | "template-save" | "template-delete" | "variant-preview" | "variant-save" | "">("");
  const [confirmDelete, setConfirmDelete] = useState<DndMonsterTemplate>();
  const lifetime = useRef<AbortSignal>(undefined);
  const changes = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller.signal;
    return () => controller.abort();
  }, []);

  useEffect(() => setCampaignRevision(campaignUpdatedAt), [campaignUpdatedAt]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    void Promise.all([
      apiGet<TemplateResponse[]>(monsterTemplatePath(campaignId), { signal: controller.signal }),
      apiGet<DndMonsterBase[]>(monsterBasePath(campaignId), { signal: controller.signal })
    ]).then(([nextTemplates, nextBases]) => {
      if (controller.signal.aborted) return;
      setTemplates(nextTemplates);
      setBases(nextBases);
      setLoading(false);
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      setLoadError(error instanceof Error ? error.message : "Could not load the monster workshop.");
      setLoading(false);
    });
    return () => controller.abort();
  }, [campaignId, campaignUpdatedAt, reload]);

  const { base: selectedBase, template: selectedTemplate, missingBase, missingTemplate } =
    monsterChoices(newVariant, bases, templates.map((row) => row.template));
  const visibleBases = useMemo(() => {
    const query = baseQuery.trim().toLowerCase();
    const matching = query ? bases.filter((base) => `${base.name} ${base.kind} ${String(base.data.challengeRating ?? "")}`.toLowerCase().includes(query)) : bases;
    const limited = matching.slice(0, 75);
    return selectedBase && !limited.some((base) => monsterBaseKey(base) === monsterBaseKey(selectedBase)) ? [selectedBase, ...limited] : limited;
  }, [baseQuery, bases, selectedBase]);

  const templateRevision = editing?.source.version ?? campaignRevision;
  const staleTemplate = editing && !templates.some(({ template }) => template.id === editing.source.id && template.version === editing.source.version);
  const reviewedVariant = selectedBase && !missingTemplate && variantPreview?.input === variant &&
    variantPreview.revision === campaignRevision ? variantPreview : undefined;
  const reviewedTemplate = !staleTemplate && templatePreview?.input === templateDraft &&
    templatePreview.revision === templateRevision ? templatePreview : undefined;

  function clearReview() {
    changes.current++;
    if (view === "template") setTemplatePreview(undefined);
    else setVariantPreview(undefined);
    setIssues([]);
    setConfirmDelete(undefined);
  }

  function changeTemplateDraft(next: TemplateInput): void {
    if (editing) setEditing({ ...editing, input: next });
    else setNewTemplate(next);
    clearReview();
  }

  function changeVariant(patch: Partial<VariantInput>): void {
    setNewVariant({ ...variant, base: variant.base ?? (selectedBase && baseReference(selectedBase)), ...patch });
    clearReview();
  }

  function setIdentity(identity: VariantIdentity) {
    changeVariant({ identity });
  }

  function editTemplate(record?: TemplateResponse): void {
    setEditing(record && templateEditor(record.template));
    clearReview();
  }

  async function previewTemplate(): Promise<void> {
    if (staleTemplate) return;
    clearReview();
    const submitted = changes.current;
    const { overrides, issues } = reviewedOverrides(templateDraft.overrides, editing?.source.overrides);
    if (issues.length) return setIssues(issues);
    const draft = { ...templateDraft, overrides };
    setPending("template-preview");
    try {
      const result = await apiPost<{ preview: true; template: DndMonsterTemplate; warnings: DndMonsterIssue[] }>(`${monsterTemplatePath(campaignId)}/preview`, draft, { signal: lifetime.current });
      if (lifetime.current?.aborted || submitted !== changes.current) return;
      setTemplatePreview({ input: templateDraft, revision: templateRevision, draft,
        idempotencyKey: monsterIdempotencyKey(editing ? "template-update" : "template-create") });
      setIssues(result.warnings);
      onStatus(`${result.template.name} template preview is ready.`);
    } catch (error) {
      if (lifetime.current?.aborted || submitted !== changes.current) return;
      setIssues(monsterIssues(error));
      onStatus(error instanceof Error ? error.message : "Monster template preview failed.");
    } finally {
      setPending("");
    }
  }

  async function saveTemplate(): Promise<void> {
    if (!reviewedTemplate) {
      setIssues([{ path: "preview", code: "required", message: "Preview the current template fields before saving." }]);
      return;
    }
    const { draft, idempotencyKey, revision } = reviewedTemplate;
    setPending("template-save");
    try {
      const result = editing
        ? await apiPatch<TemplateResponse>(`${monsterTemplatePath(campaignId)}/${encodeURIComponent(editing.source.id)}`, { ...draft, expectedUpdatedAt: revision }, { idempotencyKey })
        : await apiPost<TemplateResponse>(monsterTemplatePath(campaignId), { ...draft, expectedCampaignUpdatedAt: revision }, { idempotencyKey });
      if (!editing) templateDevice.reset(undefined);
      if (lifetime.current?.aborted) return;
      setTemplates((current) => [...current.filter((candidate) => candidate.template.id !== result.template.id), result].sort((left, right) => left.template.name.localeCompare(right.template.name)));
      if (editing) setEditing((current) => current === editing ? templateEditor(result.template) :
        current && { ...current, source: result.template });
      setTemplatePreview(undefined);
      if (result.campaignUpdatedAt) setCampaignRevision(result.campaignUpdatedAt);
      onCampaignMutation({ item: result.item, campaignUpdatedAt: result.campaignUpdatedAt });
      onStatus(`${result.template.name} template ${editing ? "updated" : "created"}.`);
    } catch (error) {
      if (lifetime.current?.aborted) return;
      setIssues(monsterIssues(error));
      onStatus(error instanceof Error ? error.message : "Monster template save failed.");
    } finally {
      setPending("");
    }
  }

  async function deleteTemplate(record: TemplateResponse): Promise<void> {
    if (confirmDelete !== record.template) {
      setConfirmDelete(record.template);
      return;
    }
    setPending("template-delete");
    try {
      const result = await apiDelete<{ deleted: true; templateId: string; campaignUpdatedAt?: string }>(
        `${monsterTemplatePath(campaignId)}/${encodeURIComponent(record.template.id)}?expectedUpdatedAt=${encodeURIComponent(record.template.version)}`,
        { idempotencyKey: monsterIdempotencyKey("template-delete") }
      );
      if (lifetime.current?.aborted) return;
      setTemplates((current) => current.filter((candidate) => candidate.template.id !== result.templateId));
      if (result.campaignUpdatedAt) setCampaignRevision(result.campaignUpdatedAt);
      onCampaignMutation({ deletedItemId: result.templateId, campaignUpdatedAt: result.campaignUpdatedAt });
      onStatus(`${record.template.name} template deleted.`);
      if (editing?.source.id === result.templateId) editTemplate();
    } catch (error) {
      if (lifetime.current?.aborted) return;
      setIssues(monsterIssues(error));
      onStatus(error instanceof Error ? error.message : "Monster template deletion failed.");
    } finally {
      setPending("");
      setConfirmDelete(undefined);
    }
  }

  async function previewVariant(): Promise<void> {
    if (!selectedBase || missingTemplate) return;
    clearReview();
    const submitted = changes.current;
    const { overrides, issues } = reviewedOverrides(variant.overrides);
    if (issues.length) return setIssues(issues);
    const draft = buildVariantDraft(identity, selectedBase, selectedTemplate, overrides);
    setPending("variant-preview");
    try {
      const result = await apiPost<VariantResponse>(`${monsterVariantPath(campaignId)}/preview`, draft, { signal: lifetime.current });
      if (lifetime.current?.aborted || submitted !== changes.current) return;
      setVariantPreview({ input: variant, revision: campaignRevision, draft, result, idempotencyKey: monsterIdempotencyKey("variant-create") });
      setIssues(result.warnings);
      onStatus(`${result.entry.name} variant preview is ready with ${result.diff.length} exact change${result.diff.length === 1 ? "" : "s"}.`);
    } catch (error) {
      if (lifetime.current?.aborted || submitted !== changes.current) return;
      setIssues(monsterIssues(error));
      onStatus(error instanceof Error ? error.message : "Monster variant preview failed.");
    } finally {
      setPending("");
    }
  }

  async function createVariant(): Promise<void> {
    if (!reviewedVariant) {
      setIssues([{ path: "preview", code: "required", message: "Preview the current base, template, identity, and overrides before creating the variant." }]);
      return;
    }
    setPending("variant-save");
    try {
      const { draft, idempotencyKey, revision } = reviewedVariant;
      const result = await apiPost<VariantResponse>(monsterVariantPath(campaignId), { ...draft, expectedCampaignUpdatedAt: revision }, { idempotencyKey });
      if (!result.item || !result.draft) throw new Error("The variant was created without its campaign item payload.");
      variantDevice.reset(undefined);
      if (lifetime.current?.aborted) return;
      if (result.campaignUpdatedAt) setCampaignRevision(result.campaignUpdatedAt);
      onVariantCreated({ item: result.item, entry: result.entry, draft: result.draft, warnings: result.warnings, campaignUpdatedAt: result.campaignUpdatedAt });
      onCampaignMutation({ item: result.item, campaignUpdatedAt: result.campaignUpdatedAt });
      onStatus(`${result.entry.name} variant created. The reviewed base remains unchanged.`);
      setVariantPreview(undefined);
      setReload((value) => value + 1);
    } catch (error) {
      if (lifetime.current?.aborted) return;
      setIssues(monsterIssues(error));
      onStatus(error instanceof Error ? error.message : "Monster variant creation failed.");
    } finally {
      setPending("");
    }
  }

  return (
    <section className="proposal-card monster-workshop" aria-label="Monster variant workshop">
      <div className="operator-heading">
        <div>
          <div className="section-title">Monster workshop</div>
          <h4>Variants, scaling, and templates</h4>
          <p>Review each change to a copy of a bundled or campaign monster. All combat changes require explicit CR and XP.</p>
        </div>
        <div className="row-actions" role="group" aria-label="Monster workshop view">
          <button className={view === "variant" ? "primary-button small" : "ghost-button small"} type="button" disabled={Boolean(pending)} onClick={() => { setView("variant"); setIssues([]); }}>Create variant</button>
          <button className={view === "template" ? "primary-button small" : "ghost-button small"} type="button" disabled={Boolean(pending)} onClick={() => { setView("template"); setIssues([]); }}>Manage templates</button>
        </div>
      </div>

      {loading && <p role="status">Loading monster bases and templates…</p>}
      {loadError && <div className="inline-error" role="alert"><p>{loadError}</p><button className="ghost-button small" type="button" onClick={() => setReload((value) => value + 1)}>Retry</button></div>}

      {!loading && !loadError && view === "template" && (
        <div className="custom-content-form">
          {templates.length === 0 ? <p className="empty-state compact">No reusable monster templates yet.</p> : (
            <div className="custom-content-list" role="list" aria-label="Monster templates">
              {templates.map((record) => <article className="operator-row" role="listitem" key={record.template.id}>
                <div><strong>{record.template.name}</strong><p>{record.template.description} · {Object.keys(record.template.overrides).length} override fields</p></div>
                <div className="row-actions">
                  <button className="ghost-button small" type="button" disabled={Boolean(pending)} onClick={() => editTemplate(record)}>Edit</button>
                  <button className={confirmDelete === record.template ? "danger-button small" : "ghost-button small"} type="button" disabled={Boolean(pending)} onClick={() => void deleteTemplate(record)}>{confirmDelete === record.template ? "Confirm delete" : "Delete"}</button>
                </div>
              </article>)}
            </div>
          )}
          {editing ? <small>Editing a campaign template. Unsent changes stay in this tab.</small>
            : templateDevice.status === "idle" && templateKey && newTemplate && !validTemplateInput(newTemplate)
              ? <small role="status">Autosave paused. Use plain text without links and keep each field at 32,768 characters or fewer.</small>
              : templateRemoval.notice ?? <DeviceDraftNotice status={templateDevice.status} />}
          {staleTemplate && <p role="alert">This template changed or was removed. Choose a current template before saving.</p>}
          <div className="form-grid two-column">
            <TextInput label="Template name" value={templateDraft.name} onChange={(name) => changeTemplateDraft({ ...templateDraft, name })} required />
            <TextInput label="Purpose" value={templateDraft.description} onChange={(description) => changeTemplateDraft({ ...templateDraft, description })} required />
          </div>
          <MonsterOverrideEditor legend="Reusable typed overrides" source={editing?.source.overrides} value={templateDraft.overrides} onChange={(overrides) => changeTemplateDraft({ ...templateDraft, overrides })} />
          <IssueList issues={issues} />
          <div className="row-actions">
            {editing ? <button className="ghost-button" type="button" disabled={Boolean(pending)} onClick={() => editTemplate()}>{newTemplate ? "Return to template draft" : "New template"}</button>
              : newTemplate && <button className="ghost-button" type="button" disabled={Boolean(pending)} onClick={() => { if (templateRemoval.discard()) editTemplate(); }}>Discard template draft</button>}
            <button className="ghost-button" type="button" disabled={Boolean(pending || staleTemplate)} onClick={() => void previewTemplate()}>{pending === "template-preview" ? "Previewing…" : "Preview template"}</button>
            <button className="primary-button" type="button" disabled={Boolean(pending) || !reviewedTemplate} onClick={() => void saveTemplate()}>{pending === "template-save" ? "Saving…" : editing ? "Save reviewed template" : "Create reviewed template"}</button>
          </div>
        </div>
      )}

      {!loading && !loadError && view === "variant" && (
        <div className="custom-content-form">
          {variantDevice.status === "idle" && variantKey && newVariant && !validVariantInput(newVariant)
            ? <small role="status">Autosave paused. Use plain text without links and keep each field at 32,768 characters or fewer.</small>
            : variantRemoval.notice ?? <DeviceDraftNotice status={variantDevice.status} />}
          {missingBase && <p role="alert">The saved base changed or was removed. Choose an available monster.</p>}
          {missingTemplate && <p role="alert">The saved template changed or was removed. Choose a current template or No template.</p>}
          <div className="form-grid two-column">
            <TextInput label="Find a base monster" value={baseQuery} onChange={setBaseQuery} placeholder="Name, source, or CR" />
            <SelectInput label="Immutable base" value={monsterBaseKey(selectedBase)} missing={missingBase} onChange={(value) => {
              const base = bases.find((row) => monsterBaseKey(row) === value);
              if (base) changeVariant({ base: baseReference(base) });
            }} options={visibleBases.map((base) => ({ value: monsterBaseKey(base), label: `${base.name} · ${base.kind} · CR ${String(base.data.challengeRating ?? "—")}` }))} />
            <SelectInput label="Scaling template (optional)" value={selectedTemplate?.id ?? ""} missing={missingTemplate} onChange={(value) => {
              const template = templates.find((row) => row.template.id === value)?.template;
              changeVariant({ template: template && { id: template.id, version: template.version } });
            }} options={[{ value: "", label: "No template" }, ...templates.map((record) => ({ value: record.template.id, label: `${record.template.name} · ${Object.keys(record.template.overrides).length} fields` }))]} />
            <TextInput label="Variant name" value={identity.name} onChange={(name) => setIdentity({ ...identity, name })} required />
            <TextInput label="Summary" value={identity.summary} onChange={(summary) => setIdentity({ ...identity, summary })} required />
            <TextInput label="Source name" value={identity.sourceName} onChange={(sourceName) => setIdentity({ ...identity, sourceName })} required />
            <TextInput label="Source version" value={identity.sourceVersion} onChange={(sourceVersion) => setIdentity({ ...identity, sourceVersion })} required />
            <TextInput label="Content version" value={identity.contentVersion} onChange={(contentVersion) => setIdentity({ ...identity, contentVersion })} required />
            <SelectInput label="Usage declaration" value={identity.license.usage} onChange={(usage) => setIdentity({ ...identity, license: { ...identity.license, usage: usage as ContentImportLicense["usage"] } })} options={[{ value: "private_home_game", label: "Private home game" }, { value: "user_provided", label: "User provided" }, { value: "open", label: "Openly licensed" }]} />
            <TextInput label="License name" value={identity.license.name} onChange={(name) => setIdentity({ ...identity, license: { ...identity.license, name } })} required />
          </div>
          {selectedBase && <p className="empty-state compact">Base snapshot: <strong>{selectedBase.name}</strong> · {selectedBase.provenance.sourceName} {selectedBase.version}. Creating a variant never edits this record.</p>}
          <MonsterOverrideEditor legend="Variant-only typed overrides" value={variant.overrides} onChange={(overrides) => changeVariant({ overrides })} />
          <IssueList issues={issues} />
          {reviewedVariant && <VariantReview preview={reviewedVariant.result} />}
          <div className="row-actions">
            {newVariant && <button className="ghost-button" type="button" disabled={Boolean(pending)} onClick={() => {
              if (!variantRemoval.discard()) return;
              clearReview();
              setBaseQuery("");
            }}>Discard variant draft</button>}
            <button className="ghost-button" type="button" disabled={Boolean(pending) || !selectedBase || missingTemplate} onClick={() => void previewVariant()}>{pending === "variant-preview" ? "Previewing…" : "Preview exact changes"}</button>
            <button className="primary-button" type="button" disabled={Boolean(pending) || !reviewedVariant} onClick={() => void createVariant()}>{pending === "variant-save" ? "Creating…" : "Create reviewed variant"}</button>
          </div>
        </div>
      )}
    </section>
  );
}

function MonsterOverrideEditor({ legend, source = {}, value, onChange }: {
  legend: string; source?: DndMonsterOverrides; value: OverrideFields; onChange(input: OverrideFields): void;
}) {
  const field = (key: keyof OverrideFields, formatted?: string) => ({
    value: value[key] ?? formatted ?? String(source[key] ?? ""),
    onChange: (next: string) => onChange({ ...value, [key]: next }),
  });
  return <fieldset><legend>{legend}</legend><div className="form-grid two-column">
    <SelectInput label="Size override" {...field("size")} options={[{ value: "", label: "Keep base" }, ...monsterSizes.map((entry) => ({ value: entry, label: title(entry) }))]} />
    <TextInput label="Creature type override" {...field("creatureType")} placeholder="Keep base" />
    <TextInput label="Alignment override" {...field("alignment")} placeholder="Keep base" />
    <OptionalNumber label="Armor Class override" {...field("armorClass")} min={1} />
    <OptionalNumber label="Initiative override" {...field("initiative")} />
    <OptionalNumber label="Hit Points override" {...field("hitPoints")} min={1} />
    <TextInput label="Hit Dice override" {...field("hitDice")} placeholder="Keep base" />
    <TextInput label="Challenge Rating override" {...field("challengeRating")} placeholder="Required with combat changes" />
    <OptionalNumber label="XP override" {...field("xp")} min={0} placeholder="Required with combat changes" />
    <OptionalNumber label="Proficiency Bonus override" {...field("proficiencyBonus")} min={1} />
    <TextAreaInput label="Speed map (one per line: mode: feet)" {...field("speed", formatNumberMap(source.speed))} rows={3} />
    <TextAreaInput label="Ability scores (one per line: ability: score)" {...field("abilities", formatNumberMap(source.abilities))} rows={6} />
    <TextAreaInput label="Saving throws (one per line: ability: bonus)" {...field("savingThrows", formatNumberMap(source.savingThrows))} rows={4} />
    <TextAreaInput label="Skills (one per line: skill: bonus)" {...field("skills", formatNumberMap(source.skills))} rows={4} />
    <TextAreaInput label="Senses (comma or line separated)" {...field("senses", formatList(source.senses))} rows={3} />
    <TextAreaInput label="Languages (comma or line separated)" {...field("languages", formatList(source.languages))} rows={3} />
    <TextAreaInput label="Gear (comma or line separated)" {...field("gear", formatList(source.gear))} rows={3} />
    <TextAreaInput label="Traits (one per line: Name: Description)" {...field("traits", formatNamed(source.traits))} rows={4} />
    <TextAreaInput label="Reactions (one per line: Name: Description)" {...field("reactions", formatNamed(source.reactions))} rows={4} />
    <TextAreaInput label="Legendary actions (one per line: Name: Description)" {...field("legendaryActions", formatNamed(source.legendaryActions))} rows={4} />
    <TextAreaInput label="Actions (pipe-delimited typed rows)" {...field("actions", formatMonsterActions(source.actions))} rows={6} help="Name | kind | attack | damage | type | range | recharge | condition | save ability | save DC | save result | summary | effects" />
    <TextAreaInput label="Manual adjudication notes" {...field("manualAdjudication")} rows={4} />
  </div></fieldset>;
}

function VariantReview({ preview }: { preview: VariantResponse }) {
  return <article className="proposal-card" aria-label="Monster variant exact diff">
    <strong>{preview.entry.name}: reviewed change set</strong>
    <p>{preview.diff.length} exact field change{preview.diff.length === 1 ? "" : "s"}. CR and XP are never inferred.</p>
    {preview.diff.length === 0 ? <p>No fields differ from the selected base.</p> : <div className="table-wrap"><table><thead><tr><th>Field</th><th>Base</th><th>Variant</th></tr></thead><tbody>{preview.diff.map((change) => <tr key={change.path}><td><code>{change.path}</code></td><td>{displayValue(change.before)}</td><td>{displayValue(change.after)}</td></tr>)}</tbody></table></div>}
    {preview.warnings.length > 0 && <ul>{preview.warnings.map((warning, index) => <li key={`${warning.code}:${index}`}>{warning.message}</li>)}</ul>}
  </article>;
}

function IssueList({ issues }: { issues: DndMonsterIssue[] }) {
  return issues.length > 0 ? <div className="inline-error" role="alert"><strong>Review these fields</strong><ul>{issues.map((entry, index) => <li key={`${entry.path}:${entry.code}:${index}`}><code>{entry.path}</code>: {entry.message}</li>)}</ul></div> : null;
}

function TextInput({ label, value, onChange, required = false, placeholder }: { label: string; value: string; onChange(value: string): void; required?: boolean; placeholder?: string }) {
  return <label className="compact-field"><span>{label}</span><input value={value} required={required} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} /></label>;
}

function OptionalNumber({ label, value, onChange, min, placeholder }: { label: string; value: string; onChange(value: string): void; min?: number; placeholder?: string }) {
  return <label className="compact-field"><span>{label}</span><input type="number" value={value ?? ""} min={min} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} /></label>;
}

function SelectInput({ label, value, onChange, options, missing }: { missing?: boolean; label: string; value: string; onChange(value: string): void; options: Array<{ value: string; label: string }> }) {
  return <label className="compact-field"><span>{label}</span><select value={missing ? "__missing" : value} onChange={(event) => onChange(event.target.value)}>
    {missing && <option value="__missing" disabled>Choose again</option>}
    {options.map((option) => <option key={option.value || "none"} value={option.value}>{option.label}</option>)}</select></label>;
}

function TextAreaInput({ label, value, onChange, rows, help }: { label: string; value: string; onChange(value: string): void; rows: number; help?: string }) {
  return <label className="compact-field"><span>{label}</span>{help && <small>{help}</small>}<textarea value={value} rows={rows} onChange={(event) => onChange(event.target.value)} /></label>;
}

function buildVariantDraft(identity: VariantIdentity, base: DndMonsterBase, template: DndMonsterTemplate | undefined, overrides: DndMonsterOverrides): DndMonsterVariantDraft {
  return {
    ...identity,
    license: { ...identity.license },
    base: { kind: base.kind, id: base.id, version: base.version },
    ...(template ? { template: { id: template.id, version: template.version } } : {}),
    overrides: structuredClone(overrides)
  };
}

export function monsterTemplatePath(campaignId: string): string {
  return `/api/v1/campaigns/${encodeURIComponent(campaignId)}/dnd/monster-templates`;
}

export function monsterBasePath(campaignId: string): string {
  return `/api/v1/campaigns/${encodeURIComponent(campaignId)}/dnd/monster-bases`;
}

export function monsterVariantPath(campaignId: string): string {
  return `/api/v1/campaigns/${encodeURIComponent(campaignId)}/dnd/monster-variants`;
}

/** Only reparse fields that the user touched. Preserve all other typed
 * values, including server actions whose descriptions contain delimiters. */
export function reviewedOverrides(input: OverrideFields, source?: DndMonsterOverrides) {
  const overrides = { ...source };
  const issues: DndMonsterIssue[] = [];
  for (const key of Object.keys(input) as Array<keyof OverrideFields>) {
    const value = input[key]!;
    if (!value.trim()) {
      delete overrides[key];
      continue;
    }
    const kind = overrideKinds[key];
    let parsed: unknown = value;
    let invalid: number[] = [];
    if (kind === "actions" || kind === "named") {
      const parse = kind === "actions" ? parseMonsterActions : parseNamedFeatures;
      invalid = unparsedLines(value, parse);
      parsed = parse(value);
    } else if (kind === "map") {
      invalid = unparsedLines(value, (line) => {
        const entries = Object.keys(parseNumberMap(line));
        return entries.length === line.split(",").filter((item) => item.trim()).length ? entries : [];
      });
      parsed = parseNumberMap(value);
    } else if (kind === "number") parsed = Number(value);
    else if (kind === "list") parsed = parseList(value);
    if (invalid.length) issues.push({ path: key, code: "incomplete", message: `Check line${invalid.length === 1 ? "" : "s"} ${invalid.join(", ")} before previewing.` });
    else Object.assign(overrides, { [key]: parsed });
  }
  return { overrides, issues };
}

export function parseNumberMap(value: string): Record<string, number> {
  return Object.fromEntries(value.split(/\r?\n|,/).flatMap((line) => {
    const separator = line.lastIndexOf(":");
    if (separator < 1) return [];
    const key = line.slice(0, separator).trim().toLowerCase().replaceAll(" ", "-");
    const numeric = line.slice(separator + 1).trim();
    if (!numeric) return [];
    const number = Number(numeric);
    return key && Number.isFinite(number) ? [[key, number] as const] : [];
  }));
}

export function parseMonsterActions(value: string): DndMonsterActionOverride[] {
  return value.split(/\r?\n/).flatMap((line) => {
    const [name, rawKind, rawAttack, damageFormula, damageType, range, recharge, condition, saveAbility, rawSaveDc, saveSuccess, description, rawEffects, ...extra] = line.split("|").map((part) => part.trim());
    if (!name || !description || extra.some(Boolean) || (rawKind && !["action", "bonusAction", "reaction"].includes(rawKind))) return [];
    if ((rawAttack && !Number.isFinite(Number(rawAttack))) || (rawSaveDc && !Number.isFinite(Number(rawSaveDc))) ||
        Boolean(saveAbility) !== Boolean(rawSaveDc) || (saveSuccess && !saveAbility)) return [];
    const attackBonus = rawAttack === "" ? undefined : Number(rawAttack);
    const saveDc = rawSaveDc === "" ? undefined : Number(rawSaveDc);
    const kind = rawKind === "bonusAction" || rawKind === "reaction" ? rawKind : "action";
    return [{
      name,
      description,
      kind,
      ...(attackBonus !== undefined && Number.isFinite(attackBonus) ? { attackBonus } : {}),
      ...(damageFormula ? { damageFormula } : {}),
      ...(damageType ? { damageType } : {}),
      ...(range ? { range } : {}),
      ...(recharge ? { recharge } : {}),
      ...(condition ? { condition } : {}),
      ...(saveAbility && saveDc !== undefined && Number.isFinite(saveDc) ? { save: { ability: saveAbility, dc: saveDc, ...(saveSuccess ? { success: saveSuccess } : {}) } } : {}),
      ...(rawEffects ? { effects: parseList(rawEffects) } : {})
    }];
  });
}

function formatMonsterActions(value: DndMonsterActionOverride[] | undefined): string {
  return (value ?? []).map((action) => [action.name, action.kind ?? "action", action.attackBonus ?? "", action.damageFormula ?? "", action.damageType ?? "", action.range ?? "", action.recharge ?? "", action.condition ?? "", action.save?.ability ?? "", action.save?.dc ?? "", action.save?.success ?? "", action.description, (action.effects ?? []).join(", ")].join(" | ")).join("\n");
}

function formatNumberMap(value: Record<string, number> | undefined): string {
  return Object.entries(value ?? {}).map(([key, number]) => `${key}: ${number}`).join("\n");
}

function monsterBaseKey(base: Pick<DndMonsterBase, "kind" | "id"> | undefined): string {
  return base ? `${base.kind}:${base.id}` : "";
}

function monsterIdempotencyKey(operation: string): string {
  const nonce = browserUuid();
  return `dnd-monster-${operation}-${nonce}`;
}

function monsterIssues(error: unknown): DndMonsterIssue[] {
  if (error instanceof ApiError) {
    const body = isObject(error.body) ? error.body : {};
    if (!Array.isArray(body.issues)) return [{ path: "request", code: "request_failed", message: error.message }];
    return body.issues.flatMap((value) => {
      if (!isObject(value) || typeof value.path !== "string" || typeof value.code !== "string" || typeof value.message !== "string") return [];
      return [{ path: value.path, code: value.code, message: value.message }];
    });
  }
  return [{ path: "request", code: "request_failed", message: error instanceof Error ? error.message : "Request failed." }];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function title(value: string): string {
  return value.replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function displayValue(value: unknown): string {
  if (value === undefined) return "—";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}
