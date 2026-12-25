import { dnd5eStandardArray } from "@open-tabletop/api-contracts/domain-types";
import type { DndHomebrewInput, DndHomebrewPreview, DndHomebrewReceipt } from "@open-tabletop/api-contracts";
import { useEffect, useRef, useState } from "react";
import { ApiError, apiPost, type CampaignMemberInfo } from "./api.js";
import { browserUuid } from "./browser-uuid.js";
import { swapCreatorScore } from "./character-score-state.js";
import { builderDraftKey } from "./dnd-builder-inputs.js";
import { abilityNames } from "./dnd-custom-content-draft.js";
import type { DndCustomContentRecord } from "./dnd-custom-content-panel.js";
import {
  assemblyChoices, assemblyKinds, blankAssembly, homebrewRequest, validAssembly, type Assembly, type Workshop
} from "./dnd-homebrew-assembly.js";
import { CheckboxField, Choices, SelectField, choices, title } from "./dnd-homebrew-controls.js";
import type { HomebrewOrigins } from "./dnd-homebrew-options.js";
import { useDeviceDraft } from "./use-device-draft.js";

type Props = {
  campaignId: string;
  campaignUpdatedAt: string;
  records: DndCustomContentRecord[];
  seat: CampaignMemberInfo;
  tools: Workshop;
  origin?: HomebrewOrigins;
  open: boolean;
  setOpen(value: boolean): void;
  ready: boolean;
  reload(): void;
  onStatus(message: string): void;
};
type Review = { request: DndHomebrewInput; preview: DndHomebrewPreview; key: string };

const matchesSearch = (row: DndCustomContentRecord, search: string) =>
  (row.entry.name + " " + row.entry.type + " " + (row.book?.name ?? "")).toLowerCase().includes(search.trim().toLowerCase());

export function characterWorkshopAllowed(seat?: CampaignMemberInfo) {
  return !!seat?.active && seat.permissions.includes("campaign.read") && seat.permissions.includes("campaign.update") && seat.permissions.includes("actor.read") &&
    seat.permissions.includes("actor.readPrivate") && (seat.permissions.includes("actor.create") || seat.permissions.includes("actor.update"));
}

export function DndHomebrewGrant({ campaignId, campaignUpdatedAt, records, seat, tools, origin, open, setOpen, ready, reload, onStatus }: Props) {
  const [baseline] = useState(() => blankAssembly(seat));
  const [draft, setDraft, device] = useDeviceDraft(builderDraftKey("dnd-character-workshop", campaignId, seat), baseline, validAssembly);
  const [review, setReview] = useState<Review>();
  const [done, setDone] = useState<DndHomebrewReceipt>();
  const [pending, setPending] = useState<"confirm" | "review">();
  const [message, setMessage] = useState("");
  const [discard, setDiscard] = useState(false);
  const [search, setSearch] = useState("");
  const live = useRef(true);
  const confirmation = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open && done) confirmation.current?.focus();
  }, [open, done]);
  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  const changed = draft !== baseline;
  if (!open) return <button className="ghost-button" type="button" onClick={() => setOpen(true)}>
    {changed ? "Resume character workshop" : "Build or update a character"}
  </button>;

  const canCreate = seat.permissions.includes("actor.create");
  const canGrant = seat.permissions.includes("actor.update");
  const actors = tools.actors.filter((row) => row.campaignId === campaignId && row.systemId === "dnd-5e-srd" && row.type === "character");
  const members = tools.members.filter((row) => row.active && row.campaignId === campaignId &&
    ["owner", "gm", "assistant_gm", "player"].includes(row.role) && row.permissions.includes("actor.read"));
  const selected = assemblyChoices(records, draft, origin);
  const create = draft.mode === "create";
  const request = (create ? canCreate : canGrant)
    ? homebrewRequest(campaignUpdatedAt, draft, selected, actors, members) : "Choose an available action for your seat.";
  const valid = ready && review && typeof request !== "string" && JSON.stringify(request) === JSON.stringify(review.request) ? review : undefined;
  const saved = actors.find((row) => row.id === done?.actorId);
  const ownerId = create ? draft.ownerUserId : actors.find((row) => row.id === draft.actorId)?.ownerUserId;
  const ownerLabel = members.find((row) => row.userId === ownerId)?.user.displayName;
  const endpoint = "/api/v1/campaigns/" + encodeURIComponent(campaignId) + "/dnd/custom-content/characters/";

  function resetReview() {
    setReview(undefined);
    setDone(undefined);
    setDiscard(false);
    setMessage("");
  }
  function edit(changes: Partial<Assembly>) {
    setDraft({ ...draft, ...changes });
    resetReview();
  }
  function choose(itemId: string, type: string) {
    const selected = draft.selected.includes(itemId) ? draft.selected.filter((id) => id !== itemId) : [...draft.selected, itemId];
    edit({ selected, ...(type === "class" ? { classSkills: [] } : {}), ...(type === "species" ? { size: "" } : {}) });
  }
  function handleError(error: unknown) {
    if (!live.current) return;
    if (error instanceof ApiError && [400, 403, 404, 409].includes(error.status)) setReview(undefined);
    setMessage(error instanceof Error ? error.message : "Could not reach the table. Check the character before retrying.");
  }
  async function preview() {
    resetReview();
    if (typeof request === "string") return setMessage(request);
    if (!ready || pending) return;
    setPending("review");
    try {
      const preview = await apiPost<DndHomebrewPreview>(endpoint + "preview", request);
      if (live.current) setReview({ preview, request, key: "dnd-homebrew-" + browserUuid() });
    } catch (error) {
      handleError(error);
    } finally {
      if (live.current) setPending(undefined);
    }
  }
  async function apply() {
    if (!valid || pending) return;
    setPending("confirm");
    setMessage("");
    try {
      const result = await apiPost<DndHomebrewReceipt>(endpoint + "apply", {
        ...valid.request, reviewHash: valid.preview.reviewHash,
      }, { idempotencyKey: valid.key });
      device.reset(baseline);
      if (!live.current) return;
      setDone(result);
      setReview(undefined);
      onStatus(valid.preview.name + (create ? " created." : " updated."));
      tools.refresh();
    } catch (error) {
      handleError(error);
    } finally {
      if (live.current) setPending(undefined);
    }
  }

  return <section className="homebrew-workshop" aria-label="Character workshop">
    <div className="row-actions">
      <h4>Character workshop</h4>
      <button type="button" className="ghost-button small" disabled={!!pending} onClick={() => setOpen(false)}>Close workshop</button>
    </div>
    {device.notice}
    {done && <div className="proposal-card" role="status" ref={confirmation} tabIndex={-1}>
      <strong>{saved ? saved.name + " saved." : "Character saved. Waiting for the current sheet."}</strong>
      {saved ? <button className="primary-button" type="button" onClick={() => tools.openActor(saved.id)}>Open character sheet</button>
        : <button className="ghost-button" type="button" onClick={tools.refresh}>Refresh characters</button>}
    </div>}
    <fieldset disabled={!!pending}>
      <legend>Character</legend>
      <SelectField label="Action" value={draft.mode} onChange={(value) => edit({ mode: value === "create" ? "create" : "grant" })}
        options={[
          ...(canCreate ? [{ value: "create", label: "Create at level 1" }] : []),
          ...(canGrant ? [{ value: "grant", label: "Add to existing character" }] : []),
        ]} />
      {create ? <>
        <label className="compact-field">
          <span>Character name</span>
          <input type="text" value={draft.name} maxLength={120} onChange={({ target }) => edit({ name: target.value })} />
        </label>
        <SelectField label="Character owner" value={draft.ownerUserId} onChange={(ownerUserId) => edit({ ownerUserId })}
          options={[{ value: "", label: "Choose owner" }, ...members.map((row) => ({ value: row.userId, label: row.user.displayName }))]} />
      </> : <>
        <SelectField label="Character to update" value={draft.actorId} onChange={(actorId) => edit({ actorId })}
          options={[{ value: "", label: "Choose character" }, ...actors.map((row) => {
            const owner = members.find((seat) => seat.userId === row.ownerUserId);
            return { value: row.id, label: row.name + (owner ? " · " + owner.user.displayName : "") };
          })]} />
        <small>A class adds a multiclass option. Species and backgrounds fill empty choices only. Existing levels stay put.</small>
      </>}
      <fieldset>
        <legend>Campaign entries · {draft.selected.length} of 24</legend>
        <small>The sheet keeps a copy. Editing or deleting the library original leaves that character’s rules intact.</small>
        {ready && !selected.choices.length && <p>Create a class, subclass, species, background, feat, spell or item in Campaign builders first.</p>}
        {selected.choices.length > 20 && <label className="compact-field"><span>Find an entry</span>
          <input type="search" value={search} placeholder={"Search " + selected.choices.length + " entries"} onChange={({ target }) => setSearch(target.value)} /></label>}
        {assemblyKinds.map((kind) => selected.choices.filter((row) => row.entry.type === kind && (draft.selected.includes(row.item.id) || matchesSearch(row, search))).map((row) => {
          const checked = draft.selected.includes(row.item.id);
          const disable = !checked && (draft.selected.length >= 24 ||
            (["class", "species", "background"].includes(kind) && selected.selected.some((item) => item.entry.type === kind)));
          return <label key={row.item.id} className="check-row">
            <input type="checkbox" checked={checked} disabled={disable} onChange={() => choose(row.item.id, kind)} />
            <span>{row.entry.name}<small> · {kind} · v{row.entry.provenance.contentVersion}</small></span>
          </label>;
        }))}
        {ready && draft.selected.filter((id) => !selected.selected.some((row) => row.item.id === id)).map((id) =>
          <button type="button" key={id} className="ghost-button small" onClick={() => choose(id, "")}>Remove unavailable entry</button>)}
        {selected.sizes.length > 1 && <SelectField label="Character size" value={draft.size} onChange={(size) => edit({ size })}
          options={[{ value: "", label: "Choose size" }, ...choices(...selected.sizes)]} />}
        {selected.general && <CheckboxField label="Offer General feats at level-up instead of granting them now"
          checked={draft.featsForAdvancement} onChange={(featsForAdvancement) => edit({ featsForAdvancement })} />}
      </fieldset>
      {create && <>
        {selected.custom ? <strong>Starting class · {selected.custom.name}</strong> : <>
          <SelectField label="Starter class" value={draft.templateId} onChange={(templateId) => edit({ templateId, classSkills: [] })}
            options={[{ value: "", label: "Choose a class" }, ...(origin?.classSkillChoices.map((row) => ({ value: row.templateId, label: row.className })) ?? [])]} />
          <small>Choose a starter class here or check a campaign class above. Gear, spells and origin choices are separate.</small>
        </>}
        <fieldset>
          <legend>Standard array</legend>
          <small>Choosing another score swaps it with the old one.</small>
          <div className="form-grid">
            {abilityNames.map((ability) => <SelectField key={ability} label={title(ability)}
              value={String(draft.standardArrayAssignment[ability])} options={choices(...dnd5eStandardArray.map(String))}
              onChange={(score) => edit({ standardArrayAssignment: swapCreatorScore(draft.standardArrayAssignment, ability, Number(score)) })} />)}
          </div>
        </fieldset>
        {selected.className && <Choices label={"Class skills · choose " + selected.count} max={selected.count}
          options={selected.eligible} selected={draft.classSkills} unavailable={selected.blocked} change={(classSkills) => edit({ classSkills })} />}
      </>}
      {message && <div className="inline-error" role="alert">{message}</div>}
      {review && !valid && <small role="alert">The character or library changed. Preview again.</small>}
      {valid && <CharacterReview preview={valid.preview} ownerLabel={ownerLabel} />}
      <div className="row-actions">
        {valid ? <button type="button" className="primary-button" onClick={() => void apply()}>
          {pending === "confirm" ? "Saving…" : create ? "Create reviewed character" : "Apply reviewed grants"}
        </button> : <button type="button" className="primary-button" disabled={!ready} onClick={() => void preview()}>
          {pending === "review" ? "Reviewing…" : "Preview character"}
        </button>}
        {message && <button type="button" className="ghost-button" onClick={() => { resetReview(); reload(); }}>Reload choices</button>}
        {changed && !discard && <button type="button" className="ghost-button" onClick={() => setDiscard(true)}>Discard selections</button>}
        {discard && <>
          <button type="button" className="danger-button" onClick={() => { if (device.discard(baseline)) resetReview(); }}>Confirm discard</button>
          <button type="button" className="ghost-button" onClick={() => setDiscard(false)}>Keep selections</button>
        </>}
      </div>
    </fieldset>
  </section>;
}

function CharacterReview({ preview, ownerLabel }: { preview: DndHomebrewPreview; ownerLabel?: string }) {
  return <article className="proposal-card" aria-label="Character review">
    <strong>{preview.name} · {preview.className} {preview.level}</strong>
    {ownerLabel && <span>Owner · {ownerLabel}</span>}
    <small>Everyone with access to this private sheet can read these entries, including the manual notes and source details.</small>
    <span>{preview.maxHp} maximum HP · {preview.hitDie} hit die</span>
    <span>Saves · {preview.saves.join(", ") || "—"}</span>
    <span>Skills · {preview.skills.join(", ") || "—"}</span>
    {!!preview.features.length && <span>Features · {preview.features.join(", ")}</span>}
    <ul>{preview.changes.map((change, i) => <li key={i}>{change}</li>)}</ul>
    {preview.rolls.map(({ label, formula }, i) => <span key={i}>{label} · {formula}</span>)}
    {preview.warnings.map((warning, i) => <small key={i}>{warning}</small>)}
  </article>;
}
