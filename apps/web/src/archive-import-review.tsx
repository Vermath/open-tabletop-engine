import { ArrowRight, CircleAlert, Files, FolderPlus, Upload, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { ReviewedArchive } from "./archive-import-plan.js";
import { archiveRecordLabel, type CampaignImportResult } from "./content-import-data.js";
import { formatDateTime, formatNumber, formatStorageBytes } from "./sheet-format.js";
import "./archive-import-review.css";

function ArchiveRows<T>({ label, rows, render }: { label: string; rows: T[]; render(value: T): ReactNode }) {
  const [page, setPage] = useState(0);
  if (!rows.length) return null;
  const start = page * 20;
  const end = Math.min(rows.length, start + 20);
  return <details className="archive-import-rows">
    <summary>{label} · {formatNumber(rows.length)}</summary>
    <ul>{rows.slice(start, end).map((row, index) => <li key={start + index}>{render(row)}</li>)}</ul>
    {rows.length > 20 && <div>
      <button className="ghost-button" type="button" onClick={() => setPage(page - 1)} disabled={page === 0}>Previous</button>
      <span aria-live="polite">{start + 1}–{end}</span>
      <button className="ghost-button" type="button" onClick={() => setPage(page + 1)} disabled={end === rows.length}>Next</button>
    </div>}
  </details>;
}

export function ArchiveImportReport({ report, fileName }: { report: CampaignImportResult; fileName?: string }) {
  const counts = Object.entries(report.counts).filter(([, value]) => value > 0);
  const scope = report.importScope === "assets_only" ? "Only maps, art and sound" : report.importScope === "selected_collections" ? "What you chose" : "Everything";
  const conflicts = report.conflicts;
  const warnings = report.importWarnings ?? [];
  const recordCount = counts.reduce((sum, [, value]) => sum + value, 0);
  return <div className="archive-impact" aria-label="Archive import validation">
    {fileName && <div><strong>{fileName}</strong> · {report.dryRun ? "checked, nothing changed" : "imported"}</div>}
    <div>{scope}{report.importScope === "selected_collections" && " · " + report.importCollections?.map((key) => archiveRecordLabel(key)).join(", ")}</div>
    <dl>
      <div><dt>{report.dryRun ? "Items" : "Imported"}</dt><dd>{formatNumber(recordCount)}</dd></div>
      <div><dt>Files</dt><dd>{formatNumber(report.assetFiles)}</dd></div>
      <div data-warning={Boolean(conflicts.length)}><dt>Already here</dt><dd>{formatNumber(conflicts.length)}</dd></div>
    </dl>
    {counts.length > 0 && <div className="archive-counts">{counts.map(([key, count]) => <span key={key}><b>{formatNumber(count)}</b> {archiveRecordLabel(key, count)}</span>)}</div>}
    {Boolean(report.counts.cardDecks) && <div>Imported decks start shuffled. Replacing a deck clears its hands, table and discards.</div>}
    {Boolean(report.counts.tableRules) && <div>Imported table rules start disabled. Review them before activation.</div>}
    <ArchiveRows label="Things to know" rows={warnings} render={(warning) => warning} />
    <ArchiveRows label="Already in this campaign" rows={conflicts} render={({ collection, id }) => <>{archiveRecordLabel(collection, 1)} · <code>{id}</code></>} />
    {report.skippedConflicts && <div>Skipped {formatNumber(report.skippedConflicts.length)} that {report.skippedConflicts.length === 1 ? "was" : "were"} already here.</div>}
  </div>;
}

interface Props {
  plan: ReviewedArchive;
  selectedId: string;
  selectedName?: string;
  busy: boolean;
  onConfirm(): void;
  onReviewAsCopy(name: string): void;
  onClose(): void;
}

export function ArchiveImportReview({ plan, selectedId, selectedName, busy, onConfirm, onReviewAsCopy, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { file, attempt, source, result, blocked } = plan;
  const [copyName, setCopyName] = useState(attempt.copyName ?? "");
  const target = result.review.targets[0];
  const independent = attempt.mode === "copy";
  const different = target && target.id !== selectedId;
  const rename = independent && copyName.trim() !== attempt.copyName;
  const destination = target?.name ?? attempt.copyName ?? source.name;
  const canCopy = !independent && source.fullCampaign;
  useLayoutEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(<dialog ref={dialog} className="archive-review" aria-label="Review archive import" aria-modal="true"
    onCancel={(event) => { event.preventDefault(); onClose(); }} onKeyDown={(event) => event.stopPropagation()}>
    <header>
      <div><span className="section-title">Check before importing</span><h2>{target ? "Update a campaign" : "Create a campaign"}</h2></div>
      <button type="button" className="ghost-button" aria-label="Close import review" onClick={onClose}><X size={17} /></button>
    </header>
    <div className="archive-review-content">
      <div className="archive-destination">
        <div>
          <small>From · {formatStorageBytes(file.size)}</small>
          <strong>{source.name}</strong>
          {source.demo ? <span>Local demo</span> : <code>{source.campaignId}</code>}
          <span>{file.name}</span>
          <span>OTTX {source.version}{source.systemId && " · " + source.systemId}</span>
          {source.exportedAt && <span>Exported {formatDateTime(source.exportedAt)}</span>}
        </div>
        <ArrowRight aria-hidden size={19} />
        <div>
          <small>{target ? "Will update" : independent ? "New independent campaign" : "New campaign"}</small>
          <strong>{destination}</strong>
          {independent ? <span>Private · You’ll be the owner and only member. Invite players after import.</span> : <code>{target?.id ?? source.campaignId}</code>}
          {target && <span>Updated {formatDateTime(target.updatedAt)}</span>}
          {independent && <label>New campaign name
            <input value={copyName} maxLength={160} onChange={(event) => setCopyName(event.target.value)} />
          </label>}
        </div>
      </div>
      {different && <div className="archive-review-alert"><CircleAlert aria-hidden size={16} />This updates {target.name}. Your current campaign is {selectedName ?? selectedId}.</div>}
      {blocked ? <div className="archive-review-alert" role="alert"><CircleAlert aria-hidden size={16} />{blocked}</div>
        : <div className="archive-policy">
          {independent ? "The source stays unchanged. This copy opens after import."
            : attempt.mode === "skip_conflicts" ? "Adds what is new. Anything already here stays as it is."
            : attempt.mode === "reject_conflicts" ? "Goes ahead only if everything in the file is new."
            : result.conflicts.length > 0 ? "Anything already here is replaced by the version in the file. The rest stays in place."
            : "Everything in the file is new to this campaign and will be added."}
          {target && " Players, permissions and plugin access stay as they are."}
          {independent && source.dnd && " Current sheets and inventories carry over. D&D undo history, pending level-ups and character reviews stay with the source campaign."}
          {independent && source.hasInstallations && " Install plugins again in the new table. Their grants, stored data and pending work stay with the source."}
          {!target && !independent && " This brings back the original campaign, players included. Choose a separate copy to start with only yourself."}
        </div>}
      <ArchiveImportReport report={result} />
      <small>Nothing has changed yet.</small>
    </div>
    <footer>
      <button className="ghost-button" type="button" onClick={onClose}>Cancel</button>
      {canCopy && <button className="ghost-button" type="button" disabled={busy} onClick={() => onReviewAsCopy("")}>
        <Files size={15} aria-hidden /> Make a separate copy
      </button>}
      {rename ? <button className="primary-button" type="button" disabled={busy || !copyName.trim()} onClick={() => onReviewAsCopy(copyName)}>
        <FolderPlus aria-hidden size={16} /> Review new name
      </button> : <button className="primary-button" type="button" disabled={busy || Boolean(blocked)} onClick={onConfirm}>
        <Upload aria-hidden size={16} /> Import
      </button>}
    </footer>
  </dialog>, document.body);
}
