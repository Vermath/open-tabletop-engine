import { Download, RefreshCw, Upload, X } from "lucide-react";
import type { ReactNode } from "react";
import type { ArchiveImportScope } from "./content-import-data.js";
import { formatNumber } from "./sheet-format.js";
import { archiveExportCollectionOptions, archiveImportCollectionOptions, archiveExportMinimumRecordCount, type ArchiveExportCollection, type ArchiveExportEstimateInput, type ArchiveExportScope } from "./archive-export-estimate.js";
import type { ArchiveExportVersion, ArchiveImportMode, ArchiveRedactionMode } from "./workspace-types.js";
import type { useArchiveImport } from "./use-archive-import.js";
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
    <section className="account-box archive-import-wizard" aria-label="Archive import wizard">
      <div className="section-title">{firstCampaign ? "Bring an existing campaign" : "Archive Import"}</div>
      {!firstCampaign && (
        <label>
          Destination
          <select aria-label="Archive import mode" disabled={locked} value={mode} onChange={(event) => onModeChange(event.target.value as ArchiveImportMode)}>
            <option value="upsert">Apply to matching campaign</option>
            <option value="copy">New independent campaign</option>
            <option value="reject_conflicts">Reject conflicts</option>
            <option value="skip_conflicts">Skip conflicts</option>
            <option value="dry_run">Dry run validation</option>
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
          Records
          <select aria-label="Archive import scope" disabled={locked} value={scope} onChange={(event) => onScopeChange(event.target.value as ArchiveImportScope)}>
            <option value="all">All records</option>
            <option value="assets_only">Assets only</option>
            <option value="selected_collections">Selected records</option>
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
        {mode === "copy" ? "Choose a full .ottx or .ottx.json archive. You’ll own the new campaign."
          : mode === "dry_run" ? "Validate a .ottx or .ottx.json file without making changes."
          : "The file identifies the destination. Review it before applying any changes."}
      </p>
      <button className="ghost-button wide" type="button" onClick={() => document.getElementById("import-file")?.click()} disabled={locked} aria-describedby="import-status" title="Import a streamed .ottx archive or legacy .ottx.json archive">
        {importing ? <RefreshCw size={16} /> : <Upload size={16} />} {mode === "dry_run" ? "Validate Archive" : "Choose archive to review"}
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
      <div id="import-status" className="import-status" role="status" aria-live="polite" hidden={firstCampaign && status === "No archive imported this session"}>
        <strong>Import</strong>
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
  version: ArchiveExportVersion;
  redaction: ArchiveRedactionMode;
  status: string;
  busy: boolean;
  onScopeChange(scope: ArchiveExportScope): void;
  onWorldChange(worldId: string): void;
  onCollectionChange(collection: ArchiveExportCollection, checked: boolean): void;
  onVersionChange(version: ArchiveExportVersion): void;
  onRedactionChange(redaction: ArchiveRedactionMode): void;
  onStreamExport(): void;
  onJsonExport(): void;
}

export function ArchiveExportWizard(props: ArchiveExportWizardProps) {
  const { scope, worldId, worlds, collections, version, redaction, status, busy,
    onScopeChange, onWorldChange, onCollectionChange, onVersionChange, onRedactionChange, onStreamExport, onJsonExport } = props;
  const recordCount = archiveExportMinimumRecordCount(props);
  const exportDisabled = busy || (scope === "world" && !worldId);
  const notes = [
    scope === "campaign"
      ? "Exports the selected campaign and all related portable tabletop records."
      : scope === "world"
        ? "Exports one world with dependency-closed scenes, actors, content, assets, sessions, and audit records."
        : "Exports the campaign identity shell plus the selected record collections and referenced dependency records; dependency warnings are embedded in the archive.",
    "The displayed count is a conservative minimum because the server can include dependencies and history unavailable in the browser snapshot.",
    "Archive 0.2.0 is accepted by the current v0.3/v1-compatible importer.",
    ...(props.snapshot.cardDecks?.length ? ["Decks keep their cards and settings. The archive omits live hands and pile order. Public plays stay in exported chat."] : []),
    ...(props.snapshot.tokenFaceSets?.length ? ["Exported tokens include every face, even images the table has never seen, and their private GM labels."] : []),
    ...(props.snapshot.tableRules?.rules.length && (scope === "campaign" || scope === "selected_collections" && collections.includes("tableRules"))
      ? ["Table rules include private GM reminders. They arrive paused and disabled, with no history or pending decisions."] : []),
    "Portable redaction strips account secrets, sessions, MFA, SCIM sources, plugin reviews, idempotency records, jobs, and organization records while preserving playable content."
  ];

  function changeScope(nextScope: ArchiveExportScope) {
    onScopeChange(nextScope);
    if (nextScope === "world" && !worldId) onWorldChange(worlds[0]?.id ?? "");
  }

  return (
    <section className="account-box" aria-label="Archive export wizard">
      <div className="section-title">Archive Export</div>
      <select aria-label="Archive export scope" value={scope} onChange={(event) => changeScope(event.target.value as ArchiveExportScope)}>
        <option value="campaign">Current campaign</option>
        <option value="world">One world</option>
        <option value="selected_collections">Selected record collections</option>
      </select>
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
      <select aria-label="Archive export version" value={version} onChange={(event) => onVersionChange(event.target.value as ArchiveExportVersion)}>
        <option value="0.2.0">Archive 0.2.0</option>
      </select>
      <select aria-label="Archive redaction mode" value={redaction} onChange={(event) => onRedactionChange(event.target.value as ArchiveRedactionMode)}>
        <option value="portable">Portable table archive</option>
      </select>
      <div className="asset-pressure-list" aria-label="Archive compatibility notes">
        <div className="operator-row tool-call-row">
          <span>Scope</span>
          <strong>{recordCount === undefined ? "Select a world to estimate" : `At least ${formatNumber(recordCount)} records`}</strong>
        </div>
        {notes.map((note) => (
          <div className="operator-row tool-call-row" key={note}>
            <span>Note</span>
            <strong>{note}</strong>
          </div>
        ))}
      </div>
      <p className="account-summary">{status}</p>
      <button className="ghost-button wide" type="button" disabled={exportDisabled} onClick={onStreamExport} title="Stream a large .ottx archive directly to disk">
        <Download size={16} /> Export Large Archive (.ottx)
      </button>
      <button className="ghost-button wide" type="button" disabled={exportDisabled} onClick={onJsonExport} title="Materialize a legacy JSON archive for small campaigns and older tooling">
        <Download size={16} /> Export JSON (small archives)
      </button>
    </section>
  );
}
