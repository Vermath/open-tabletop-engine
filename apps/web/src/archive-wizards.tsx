import { Check, Download, LockKeyhole, RefreshCw, Upload, X } from "lucide-react";
import type { ReactNode } from "react";
import type { ArchiveImportScope } from "./content-import-data.js";
import { formatNumber } from "./sheet-format.js";
import { archiveExportCollectionOptions, archiveImportCollectionOptions, archiveExportMinimumRecordCount, type ArchiveExportCollection, type ArchiveExportEstimateInput, type ArchiveExportScope } from "./archive-export-estimate.js";
import type { ArchiveImportMode } from "./workspace-types.js";
import type { useArchiveImport } from "./use-archive-import.js";
import "./archive-wizards.css";
import { ArchiveImportReport, ArchiveImportReview } from "./archive-import-review.js";

type ArchiveImportWizardProps = ReturnType<typeof useArchiveImport> & { transferBusy: boolean; children: ReactNode };

export function ArchiveImportWizard({
  mode, scope, collections, importing, transferBusy, report, reportFileName, status, failure,
  firstCampaign, copyName, review, selectedId, selectedName, onModeChange, onScopeChange, onCopyNameChange,
  onCollectionChange, onImport, onRetry, onDismissFailure, onConfirm, onReviewAsCopy, onDismissReview, children,
}: ArchiveImportWizardProps) {
  const busy = importing || transferBusy;
  const locked = busy || Boolean(review);
  return (
    <section className="account-box archive-card archive-import-wizard" aria-label="Archive import wizard">
      <h3>{firstCampaign ? "Bring an existing campaign" : "Bring in a campaign"}</h3>
      {!firstCampaign && <p className="account-summary">Open a file saved from this app, on this server or another one.</p>}
      {!firstCampaign && (
        <label>
          What should happen?
          <select aria-label="Archive import mode" disabled={locked} value={mode} onChange={(event) => onModeChange(event.target.value as ArchiveImportMode)}>
            <option value="upsert">Update the campaign it came from</option>
            <option value="copy">Start a new campaign from it</option>
            <option value="reject_conflicts">Add it only if nothing clashes</option>
            <option value="skip_conflicts">Add what is new, keep what is here</option>
            <option value="dry_run">Only check the file</option>
          </select>
        </label>
      )}
      {firstCampaign ? null : mode === "copy" ? (
        <label>
          New campaign name
          <input disabled={locked} maxLength={160} value={copyName} placeholder="Use a name from the file" onChange={(event) => onCopyNameChange(event.target.value)} />
        </label>
      ) : (
        <label>
          What to bring in
          <select aria-label="Archive import scope" disabled={locked} value={scope} onChange={(event) => onScopeChange(event.target.value as ArchiveImportScope)}>
            <option value="all">Everything</option>
            <option value="assets_only">Only maps, art and sound</option>
            <option value="selected_collections">Let me choose</option>
          </select>
        </label>
      )}
      {scope === "selected_collections" && (
        <div className="asset-pressure-list archive-export-collections" aria-label="Archive import collection selection">
          {archiveImportCollectionOptions.map((option) => (
            <label className="operator-row tool-call-row" key={option.id}>
              <span>{option.label}</span>
              <input
                type="checkbox"
                aria-label={`Import ${option.label}`}
                disabled={locked || (collections.length === 1 && collections.includes(option.id))}
                checked={collections.includes(option.id)}
                onChange={(event) => onCollectionChange(option.id, event.target.checked)}
              />
            </label>
          ))}
        </div>
      )}
      <p className="account-summary">
        {mode === "copy" ? "You will own the new campaign. The original stays as it is."
          : mode === "dry_run" ? "Nothing will change. You will see what is in the file and whether it is valid."
          : "You will see exactly what changes before anything happens."}
      </p>
      <button className="primary-button" type="button" onClick={() => document.getElementById("import-file")?.click()} disabled={locked} aria-describedby="import-status" title="Opens .ottx and .ottx.json files">
        {importing ? <RefreshCw size={16} /> : <Upload size={16} />} {mode === "dry_run" ? "Check a file" : "Choose a file"}
      </button>
      <input
        id="import-file"
        type="file"
        disabled={locked}
        accept=".ottx,.ottx.json,application/vnd.open-tabletop.ottx-stream,application/json"
        aria-label="Import campaign archive"
        hidden
        onChange={async (event) => {
          const file = event.target.files?.[0];
          if (file) await onImport(file, event.currentTarget);
        }}
      />
      <div id="import-status" className="import-status" role="status" aria-live="polite" hidden={status === "No archive imported this session"}>
        <span>{status}</span>
      </div>
      {failure && (
        <div className="archive-import-failure" aria-label="Archive import recovery">
          <span>{failure.file.name} failed. {failure.message}</span>
          <small>{failure.attempt.expectedReviewFingerprint ? "Retry checks the same confirmed import." : "Retry validates this file again with the original options."}</small>
          <div className="admin-actions">
            <button className="ghost-button" type="button" disabled={locked} onClick={onRetry}>
              <RefreshCw size={16} /> Retry import
            </button>
            <button className="ghost-button" type="button" disabled={locked} onClick={onDismissFailure}>
              <X size={16} /> Dismiss
            </button>
          </div>
        </div>
      )}
      {report && <ArchiveImportReport report={report} fileName={reportFileName} />}
      {review && <ArchiveImportReview plan={review} selectedId={selectedId} selectedName={selectedName}
        onConfirm={onConfirm} onReviewAsCopy={onReviewAsCopy} onClose={onDismissReview} busy={busy} />}
      {children}
    </section>
  );
}

interface ArchiveExportWizardProps extends ArchiveExportEstimateInput {
  status: string;
  busy: boolean;
  onScopeChange(scope: ArchiveExportScope): void;
  onWorldChange(worldId: string): void;
  onCollectionChange(collection: ArchiveExportCollection, checked: boolean): void;
  onStreamExport(): void;
  onJsonExport(): void;
}

export function ArchiveExportWizard(props: ArchiveExportWizardProps) {
  const { scope, worldId, worlds, collections, status, busy,
    onScopeChange, onWorldChange, onCollectionChange, onStreamExport, onJsonExport } = props;
  const recordCount = archiveExportMinimumRecordCount(props);
  const exportDisabled = busy || (scope === "world" && !worldId);
  const notes = [
    ...(props.snapshot.cardDecks?.length ? ["Card decks keep their cards and settings. Hands and the order of the pile are left out."] : []),
    ...(props.snapshot.tokenFaceSets?.length ? ["Tokens bring every face, even ones players have never seen, with their private GM labels."] : []),
    ...(props.snapshot.tableRules?.rules.length && (scope === "campaign" || scope === "selected_collections" && collections.includes("tableRules"))
      ? ["Table rules include private GM reminders. They arrive switched off."] : [])
  ];

  function changeScope(nextScope: ArchiveExportScope) {
    onScopeChange(nextScope);
    if (nextScope === "world" && !worldId) onWorldChange(worlds[0]?.id ?? "");
  }

  return (
    <section className="account-box archive-card" aria-label="Archive export wizard">
      <h3>Save a copy</h3>
      <p className="account-summary">Keep your campaign safe, or move it to another server. Anyone with the file can read its GM secrets.</p>
      <label>
        What to save
      <select aria-label="Archive export scope" value={scope} onChange={(event) => changeScope(event.target.value as ArchiveExportScope)}>
        <option value="campaign">The whole campaign</option>
        <option value="world">One world</option>
        <option value="selected_collections">Let me choose</option>
      </select>
      </label>
      {scope === "world" && (
        <label>
          <span>World</span>
          <select aria-label="Archive export world" value={worldId} onChange={(event) => onWorldChange(event.target.value)}>
            <option value="">Select a world</option>
            {worlds.map((world) => <option key={world.id} value={world.id}>{world.name}</option>)}
          </select>
        </label>
      )}
      {scope === "selected_collections" && (
        <div className="asset-pressure-list archive-export-collections" aria-label="Archive export collection selection">
          {archiveExportCollectionOptions.map((option) => (
            <label className="operator-row tool-call-row" key={option.id}>
              <span>{option.label}</span>
              <input
                type="checkbox"
                aria-label={`Export ${option.label}`}
                checked={collections.includes(option.id)}
                onChange={(event) => onCollectionChange(option.id, event.target.checked)}
              />
            </label>
          ))}
        </div>
      )}
      <ul className="archive-contents" aria-label="What the file holds">
        <li><Check size={16} aria-hidden="true" /><span>{recordCount === undefined ? "Choose a world to see what it holds."
          : scope === "campaign" ? `Maps, characters, journals, chat and everything else: more than ${formatNumber(Math.max(0, recordCount - 1))} items.`
          : scope === "world" ? `The world and everything it uses: at least ${formatNumber(recordCount)} items.`
          : `What you chose and everything it needs: at least ${formatNumber(recordCount)} items.`}</span></li>
        {notes.map((note) => <li key={note}><Check size={16} aria-hidden="true" /><span>{note}</span></li>)}
        <li><LockKeyhole size={16} aria-hidden="true" /><span>Passwords, sign-ins and server settings are never included.</span></li>
      </ul>
      <div className="admin-actions">
        <button className="primary-button" type="button" disabled={exportDisabled} onClick={onStreamExport} title="Saves a .ottx file, whatever the size of the campaign">
          <Download size={16} /> Save campaign file
        </button>
        <button className="ghost-button" type="button" disabled={exportDisabled} onClick={onJsonExport} title="For small campaigns, older tools, and browsers that cannot save large files">
          Save as JSON
        </button>
      </div>
      {status !== "No archive exported this session" && <p className="account-summary" role="status">{status}</p>}
    </section>
  );
}
