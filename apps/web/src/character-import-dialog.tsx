import { ArrowLeft, ArrowRight, Check, Download, FileJson, FileSpreadsheet, ShieldCheck, Upload, UserPlus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Actor } from "@open-tabletop/core";
import type { CharacterImportDraft, CharacterImportPreview } from "@open-tabletop/api-contracts";
import { ApiError, apiPost, type Snapshot } from "./api.js";
import { characterImportHasDuplicateName } from "./character-import.js";
import { characterCsvExample, downloadCharacterFile, maxCharacterFileBytes, parseCharacterFile, type CharacterFileSource } from "./character-file.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { errorMessage } from "./sheet-format.js";
import "./character-portability.css";

export interface CharacterImportOutcome {
  actor: Actor;
  warnings: string[];
  importedItemCount: number;
}

interface Review extends CharacterFileSource {
  preview: CharacterImportPreview;
}

function Comparison({ fields }: Pick<CharacterImportPreview, "fields">) {
  return (
    <table className="character-comparison">
      <thead><tr><th>Field</th><th>In file</th><th>At this table</th></tr></thead>
      <tbody>{fields.map(({ label, source, result }, i) => (
        <tr key={i}>
          <th scope="row">{label}</th>
          <td>{source ?? "—"}</td>
          <td>{result ?? "Left out"}</td>
        </tr>
      ))}</tbody>
    </table>
  );
}

function plural(n: number, singular: string) {
  return `${n} ${singular}${n === 1 ? "" : "s"}`;
}

export function CharacterImportDialog(props: {
  campaignId: string;
  systemId: string;
  systemName: string;
  members: Snapshot["members"];
  actorNames: string[];
  currentUserId: string;
  onClose(): void;
  onOpenActor(actorId: string): void;
  onImport(input: CharacterImportDraft & { ownerUserId: string; reviewHash: string }): Promise<CharacterImportOutcome>;
}) {
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [review, setReview] = useState<Review>();
  const [ownerUserId, setOwnerUserId] = useState(props.currentUserId);
  const [duplicateConfirmed, setDuplicateConfirmed] = useState(false);
  const [changesConfirmed, setChangesConfirmed] = useState(false);
  const [lawful, setLawful] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState<CharacterImportOutcome>();
  const [downloaded, setDownloaded] = useState(false);
  const controller = useRef<AbortController | undefined>(undefined);
  const body = useRef<HTMLDivElement>(null);
  const closeDialog = () => { if (!busy) props.onClose(); };
  const dialogRef = useModalAccessibility<HTMLDivElement>(closeDialog);
  const canCreate = props.members.find((member) => member.userId === props.currentUserId)?.permissions.includes("actor.create");
  const duplicate = review && canCreate && !retry && characterImportHasDuplicateName(review.draft.name, props.actorNames);
  const fields = review?.preview.fields ?? [];
  const changed = fields.filter((field) => field.source !== undefined && field.source !== field.result);
  const matching = fields.filter((field) => field.source === field.result);
  const defaults = fields.filter((field) => field.source === undefined);
  const needsReview = changed.length > 0 || Boolean(review?.warnings.length);
  const ready = !busy && lawful && (!duplicate || duplicateConfirmed) && (!needsReview || changesConfirmed)
    && (!canCreate || props.members.some((member) => member.userId === ownerUserId));
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
    if (outcome || review) body.current?.focus();
  }, [review, outcome, error]);

  function edit(source: string, name = "") {
    setText(source);
    setFileName(name);
    setLawful(false);
    setError("");
    setDownloaded(false);
    setRetry(false);
    setReview(undefined);
    setDuplicateConfirmed(false);
    setChangesConfirmed(false);
  }

  async function loadFile(file: File) {
    if (busy) return;
    if (file.size > maxCharacterFileBytes) {
      setError("Choose a character file of 2 MB or less.");
      return;
    }
    setBusy(true);
    try { edit(await file.text(), file.name); }
    catch { setError("Could not read that file. Choose it again or paste the contents below."); }
    finally { setBusy(false); }
  }

  async function preview() {
    if (!text.trim() || busy || !lawful) return;
    setBusy(true);
    setError("");
    const request = new AbortController();
    controller.current = request;
    try {
      const source = parseCharacterFile(text, props.systemId);
      const result = await apiPost<CharacterImportPreview>(
        `/api/v1/campaigns/${encodeURIComponent(props.campaignId)}/systems/${encodeURIComponent(props.systemId)}/characters/import/preview`,
        source.draft, { signal: request.signal }
      );
      if (!request.signal.aborted) setReview({ ...source, preview: result, warnings: [...source.warnings, ...result.warnings] });
    } catch (error) {
      if (!request.signal.aborted) setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!review || !ready) return;
    setError("");
    if (!canCreate) {
      downloadCharacterFile(review.preview.file);
      setDownloaded(true);
      return;
    }
    setBusy(true);
    try {
      setOutcome(await props.onImport({ ...review.draft, ownerUserId, reviewHash: review.preview.reviewHash }));
    } catch (error) {
      const uncertain = !(error instanceof ApiError) || error.status >= 500;
      setRetry(uncertain);
      setError(uncertain ? "Couldn’t confirm the import. Retry the same request to recover it safely." : errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <div ref={dialogRef} className="modal-dialog character-importer" role="dialog" aria-modal="true" aria-labelledby="character-import-title" aria-describedby="character-import-guidance" tabIndex={-1}>
        <header className="creator-header">
          <div>
            <h2 id="character-import-title">Import a character</h2>
            <p id="character-import-guidance">{props.systemName} · {outcome ? "Complete" : review ? "2 of 2 · Check the sheet" : "1 of 2 · Choose your file"}</p>
          </div>
          <button className="icon-button" type="button" aria-label="Close character import" disabled={busy} onClick={closeDialog}><X size={16} /></button>
        </header>

        <div className="creator-body character-import-body" ref={body} tabIndex={-1}>
          {error && <p className="creator-error" role="alert">{error}</p>}
          {!review && (
            <section className="character-import-source" aria-label="Character file">
              {!canCreate && <p className="character-import-note">Review your sheet here, then give the checked file to your GM to add to the party.</p>}
              <label className="character-import-file" onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
                event.preventDefault();
                const file = event.dataTransfer.files[0];
                if (file) void loadFile(file);
              }}>
                <span>{!fileName ? <Upload size={20} /> : /\.csv$/i.test(fileName) ? <FileSpreadsheet size={20} /> : <FileJson size={20} />} {fileName || "Choose a file or drop it here"}</span>
                <small>Portable character, JSON sheet, attribute list or single-row CSV · 2 MB max</small>
                <input
                  aria-label="Choose character file"
                  type="file"
                  accept=".json,.csv,application/json,text/csv"
                  disabled={busy}
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    if (file) void loadFile(file);
                    event.currentTarget.value = "";
                  }}
                />
              </label>
              <div className="operator-heading">
                <label htmlFor="character-import-text">Or paste JSON or CSV</label>
                <button type="button" className="ghost-button small" disabled={busy || Boolean(text.trim())} onClick={() => edit(characterCsvExample(props.systemId))}>
                  <FileSpreadsheet size={14} /> Try a CSV example
                </button>
              </div>
              <textarea
                id="character-import-text"
                value={text}
                rows={7}
                spellCheck={false}
                disabled={busy}
                placeholder={'{\n  "name": "Rowan",\n  "data": { "' + (props.systemId === "mystic-noir" || props.systemId === "stellar-frontiers" ? "rank" : "level") + '": 1 }\n}'}
                onChange={(event) => edit(event.target.value)}
              />
              <p className="character-import-note">Review sends supported fields to this table for a rules check. The original file stays on your device. Leave out passwords, private notes and published text.</p>
              <label className="inline-check character-import-license">
                <input aria-label="Confirm lawful character content" type="checkbox" checked={lawful} disabled={busy || !text.trim()} onChange={(event) => setLawful(event.target.checked)} />
                <span><ShieldCheck size={15} /> I have permission to use the character data in this file.</span>
              </label>
            </section>
          )}

          {review && !outcome && (
            <section className="character-import-check" aria-label="Character import review">
              <div className="character-import-review">
                <div>
                  <div className="section-title">{review.format}</div>
                  <h3>{review.draft.name}</h3>
                </div>
                <div className="character-review-counts">
                  <span>{plural(review.preview.file.items.length, "item")}</span>
                  <span>{plural(review.preview.file.conditions.length, "condition")}</span>
                  <span>{plural(changed.length, "change")}</span>
                </div>
              </div>
              {review.warnings.length > 0 && (
                <div className="character-import-result-warnings">
                  <strong>Check before continuing</strong>
                  <ul>{review.warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul>
                </div>
              )}
              {changed.length > 0 && (
                <div><h4>What changes</h4><Comparison fields={changed} /></div>
              )}
              {matching.length > 0 && <details><summary>{plural(matching.length, "matching field")}</summary><Comparison fields={matching} /></details>}
              {defaults.length > 0 && <details><summary>{plural(defaults.length, "default or calculated value")}</summary><Comparison fields={defaults} /></details>}
              {needsReview && (
                <label className="inline-check character-import-warning">
                  <input aria-label="Accept sheet changes" type="checkbox" checked={changesConfirmed} disabled={busy || retry} onChange={(event) => setChangesConfirmed(event.target.checked)} />
                  <span>I accept the changes and omissions listed above.</span>
                </label>
              )}
              {canCreate ? (
                <>
                  <label className="character-owner">
                    <span>Character owner</span>
                    <select aria-label="Imported character owner" value={ownerUserId} disabled={busy || retry} onChange={(event) => setOwnerUserId(event.target.value)}>
                      {props.members.map((member) => <option key={member.userId} value={member.userId}>{member.user.displayName || member.user.email} · {member.role}</option>)}
                    </select>
                  </label>
                  {duplicate ? (
                    <label className="inline-check character-import-warning">
                      <input aria-label="Confirm duplicate character name" type="checkbox" checked={duplicateConfirmed} disabled={busy} onChange={(event) => setDuplicateConfirmed(event.target.checked)} />
                      <span>{review.draft.name} is already here. Create a separate copy.</span>
                    </label>
                  ) : <p className="character-import-note">This adds a new character. Existing sheets stay intact.</p>}
                </>
              ) : <p className="character-import-note" role="status">{downloaded ? "Download started. Give this file privately to your GM. They can choose you as the owner when importing it." : "Download a checked copy for your GM. It contains your character’s private stats."}</p>}
            </section>
          )}
          {outcome && (
            <section className="character-import-review" aria-label="Character import result" role="status">
              <div className="section-title"><Check size={15} /> Import complete</div>
              <h3>{outcome.actor.name}</h3>
              <p className="character-import-note">{plural(outcome.importedItemCount, "item")} added. Check gear and spells on the new sheet before play.</p>
            </section>
          )}
        </div>
        <footer className="creator-footer">
          {outcome ? (
            <>
              <button className="ghost-button" type="button" onClick={closeDialog}>Done</button>
              <button className="primary-button" type="button" onClick={() => { props.onClose(); props.onOpenActor(outcome.actor.id); }}>Open character <ArrowRight size={15} /></button>
            </>
          ) : review ? (
            <>
              <button className="ghost-button" type="button" disabled={busy} onClick={() => edit(text, fileName)}><ArrowLeft size={15} /> Edit file</button>
              <button className="primary-button" type="button" disabled={!ready} onClick={() => void submit()}>
                {canCreate ? <><UserPlus size={15} /> {busy ? "Importing…" : retry ? "Retry import" : "Import character"}</> : <><Download size={15} /> Download for GM</>}
              </button>
            </>
          ) : (
            <>
              <button className="ghost-button" type="button" disabled={busy} onClick={closeDialog}>Cancel</button>
              <button className="primary-button" type="button" disabled={!text.trim() || busy || !lawful} onClick={() => void preview()}>{busy ? "Reading…" : "Review character"} <ArrowRight size={15} /></button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
