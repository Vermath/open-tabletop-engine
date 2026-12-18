import { useLayoutEffect, useState, type RefObject } from "react";
import { ApiError, apiPost, baseUrl, getSessionToken } from "./api.js";
import { approvedArchiveImport, archiveImportOptions, archiveImportQuery, importKey, prepareArchiveFile, reviewArchive, type ReviewedArchive } from "./archive-import-plan.js";
import { ArchiveStreamClientError, isArchiveTransferAbort, isCampaignArchiveStreamFile, uploadCampaignArchiveStream } from "./archive-stream-client.js";
import type { ArchiveTransferState } from "./archive-transfer-progress.js";
import { summarizeImport, type ArchiveImportCollection, type ArchiveImportScope, type CampaignImportResult } from "./content-import-data.js";
import type { ArchiveImportAttempt, ArchiveImportMode, FailedArchiveImport } from "./workspace-types.js";

interface ImportOptions {
  workspace: object;
  firstCampaign: boolean;
  selectedName?: string;
  selectedId: string;
  active(): boolean;
  controller: RefObject<AbortController | null>;
  setStatus(text: string): void;
  transfer(value?: ArchiveTransferState): void;
  committed(result: CampaignImportResult, targetId?: string): Promise<void>;
}

export function useArchiveImport(options: ImportOptions) {
  const { workspace, firstCampaign, active, controller, setStatus, transfer } = options;
  const [mode, setMode] = useState<ArchiveImportMode>(firstCampaign ? "copy" : "upsert");
  const [scope, setScope] = useState<ArchiveImportScope>("all");
  const [collections, setCollections] = useState<ArchiveImportCollection[]>(["assets"]);
  const [copyName, setCopyName] = useState("");
  const [status, setImportStatus] = useState("No archive imported this session");
  const [report, setReport] = useState<CampaignImportResult>();
  const [reportFileName, setReportFileName] = useState("");
  const [review, setReview] = useState<ReviewedArchive>();
  const [failure, setFailure] = useState<FailedArchiveImport>();
  const [importing, setImporting] = useState(false);

  useLayoutEffect(() => {
    setMode(firstCampaign ? "copy" : "upsert");
    setScope("all");
    setCollections(["assets"]);
    setCopyName("");
    setImportStatus("No archive imported this session");
    setReport(undefined);
    setReportFileName("");
    setReview(undefined);
    setFailure(undefined);
    setImporting(false);
  }, [workspace, firstCampaign]);

  function selectMode(next: ArchiveImportMode) {
    setMode(next);
    if (next === "copy") setScope("all");
  }

  function start(file: File, nextMode = mode, name = copyName) {
    return run(file, {
      idempotencyKey: importKey(), mode: nextMode, scope: nextMode === "copy" ? "all" : scope,
      collections: [...collections], transport: isCampaignArchiveStreamFile(file) ? "stream" : "json",
      copyName: nextMode === "copy" ? name : undefined,
    });
  }

  async function run(file: File, requested: ArchiveImportAttempt) {
    if (controller.current || !active()) return;
    const operation = new AbortController();
    controller.current = operation;
    const current = () => controller.current === operation && active();
    const { signal } = operation;
    const stream = requested.transport === "stream";
    const applying = Boolean(requested.expectedReviewFingerprint);
    const direction = "import";
    const fileName = file.name;
    const totalBytes = file.size;
    const heading = applying ? "Importing" : "Checking";
    setImporting(true);
    setImportStatus(heading + " " + fileName);
    setStatus(heading + " archive");
    setFailure(undefined);
    setReview(undefined);
    setReport(undefined);
    let attempt = requested;
    let accepted = false;
    let loadedBytes = 0;
    transfer(stream ? { direction, phase: "preparing", fileName, loadedBytes, totalBytes } : undefined);
    try {
      const prepared = await prepareArchiveFile(file, requested);
      if (!current()) return;
      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
      attempt = prepared.attempt;
      if (attempt.mode === "copy") {
        selectMode("copy");
        setCopyName(attempt.copyName ?? "");
      }
      const result = stream
        ? await uploadCampaignArchiveStream<CampaignImportResult>({
            url: baseUrl + "/api/v1/import/campaign/stream?" + archiveImportQuery(attempt),
            file, token: getSessionToken(), idempotencyKey: attempt.idempotencyKey, signal,
            onProgress: (progress) => {
              if (!current() || signal.aborted) return;
              loadedBytes = progress.loadedBytes;
              transfer({ direction, phase: progress.phase, fileName, loadedBytes, totalBytes });
            },
          })
        : await apiPost<CampaignImportResult>("/api/v1/import/campaign",
            { archive: prepared.archive, ...archiveImportOptions(attempt) }, { signal, idempotencyKey: attempt.idempotencyKey });
      if (!current()) return;
      if (stream) transfer({ direction, phase: "complete", fileName, loadedBytes: totalBytes, totalBytes });
      if (!applying && !result.dryRun) throw new Error("The server did not return a validation report.");
      if (applying && result.dryRun) throw new Error("The server returned a dry run. Review again.");
      if (!applying && attempt.mode !== "dry_run") {
        const plan = reviewArchive(file, prepared.source, attempt, result);
        setReview(plan);
        setImportStatus(plan.blocked ?? "Review the destination and changes before importing.");
        setStatus(plan.blocked ?? "Archive review ready");
        return;
      }
      setReport(result);
      setReportFileName(fileName);
      const conflicts = result.conflicts.length + (result.conflicts.length === 1 ? " conflict" : " conflicts");
      if (result.dryRun) {
        setImportStatus(fileName + " · Dry run · " + summarizeImport(result) + " · " + conflicts);
        setStatus(result.conflicts.length > 0 ? "Archive dry run found " + conflicts : "Archive dry run passed");
        return;
      }
      accepted = true;
      const skipped = result.skippedConflicts?.length ?? 0;
      const outcome = skipped ? `Imported non-conflicting records · skipped ${skipped} ${skipped === 1 ? "conflict" : "conflicts"}`
        : result.conflicts.length > 0 ? "Imported with " + conflicts : "Archive imported";
      setImportStatus(`${fileName} · ${summarizeImport(result)} · ${outcome}`);
      setStatus(outcome);
      await options.committed(result, attempt.expectedCampaignId);
    } catch (error) {
      if (!current()) return;
      const cancelled = isArchiveTransferAbort(error);
      const detail = error instanceof Error ? error.message : String(error);
      const message = cancelled ? "Import cancelled. Retry to check the result with the same key."
        : accepted ? "Import committed. Refresh the workspace to load the result. " + detail : detail;
      if (!accepted) {
        const code = error instanceof ApiError || error instanceof ArchiveStreamClientError ? error.status : undefined;
        // A rejected confirmation cannot be submitted again as an approved
        // write. Review the same file with a fresh key and current revisions.
        if (applying && code && code >= 400 && code < 500 && code !== 408 && code !== 429) {
          attempt = { ...attempt, idempotencyKey: importKey(), expectedCampaignId: undefined, expectedUpdatedAt: undefined, expectedReviewFingerprint: undefined };
        }
        if (code !== 401 && code !== 403) setFailure({ file, message, attempt });
      }
      setImportStatus(fileName + " · " + message);
      setStatus(accepted ? "Archive imported. Refresh the workspace." : cancelled ? "Archive import cancelled" : "Archive import failed");
      if (stream) transfer({ direction, phase: accepted ? "complete" : cancelled ? "cancelled" : "failed",
        fileName, loadedBytes: accepted ? totalBytes : loadedBytes, totalBytes, ...(!cancelled && !accepted ? { error: detail } : {}) });
    } finally {
      if (current()) {
        controller.current = null;
        setImporting(false);
      }
    }
  }

  return {
    mode, scope, collections, copyName, importing, firstCampaign, selectedName: options.selectedName, selectedId: options.selectedId,
    status, report, reportFileName, failure, review, onModeChange: selectMode, onScopeChange: setScope, onCopyNameChange: setCopyName,
    onCollectionChange(collection: ArchiveImportCollection, checked: boolean) {
      setCollections((current) => {
        const next = checked ? [...new Set([...current, collection])] : current.filter((item) => item !== collection);
        return next.length ? next : current;
      });
    },
    onImport(file: File, input: HTMLInputElement) {
      input.value = "";
      return start(file, firstCampaign ? "copy" : mode);
    },
    onRetry() { if (failure) void run(failure.file, failure.attempt); },
    onDismissFailure() {
      setFailure(undefined);
      setImportStatus("Archive import failure dismissed");
    },
    onConfirm() {
      if (review && !review.blocked) void run(review.file, approvedArchiveImport(review, importKey()));
    },
    onReviewAsCopy(name: string) { if (review) void start(review.file, "copy", name); },
    onDismissReview() {
      setReview(undefined);
      setImportStatus("Review closed. No records changed.");
    },
  };
}
