import { browserUuid } from "./browser-uuid.js";
import type { UniversalVttImportOptions } from "@open-tabletop/core";
import { AlertTriangle, FileJson, LoaderCircle, MapPinPlus, Upload, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, apiImportUniversalVtt, getSessionTransportEpoch, type UniversalVttImportInput, type UniversalVttImportResult } from "./api.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { errorMessage, formatNumber } from "./sheet-format.js";
import {
  previewUniversalVttLayout, reviewUniversalVttFile, universalVttRecovery,
  universalVttSceneName, type UniversalVttReview
} from "./universal-vtt-import.js";
import { UniversalVttPreview } from "./universal-vtt-preview.js";
import { UniversalVttSettings } from "./universal-vtt-settings.js";
import "./universal-vtt-import.css";

interface ImportAttempt {
  campaignId: string;
  contextKey: string;
  input: UniversalVttImportInput;
  idempotencyKey: string;
}

interface ImportOperation {
  controller: AbortController;
  contextKey: string;
}

export interface UniversalVttImportPanelProps {
  campaignId: string;
  campaignName?: string;
  campaignUpdatedAt: string;
  canImport: boolean;
  onClose(): void;
  onImported(result: UniversalVttImportResult): void;
}

export function UniversalVttImportPanel(props: UniversalVttImportPanelProps) {
  const [review, setReview] = useState<UniversalVttReview>();
  const [reviewContextKey, setReviewContextKey] = useState("");
  const [sourceFileName, setSourceFileName] = useState("");
  const [sceneName, setSceneName] = useState("");
  const [options, setOptions] = useState<UniversalVttImportOptions>({});
  const [reviewedAt, setReviewedAt] = useState("");
  const [serverCampaign, setServerCampaign] = useState<{ updatedAt: string; name?: string }>();
  const [phase, setPhase] = useState<"idle" | "reviewing" | "importing">("idle");
  const [error, setError] = useState("");
  const [recovery, setRecovery] = useState<"none" | "retry" | "applied">("none");
  const operationRef = useRef<ImportOperation | undefined>(undefined);
  const attemptRef = useRef<ImportAttempt | undefined>(undefined);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const contextKey = `${props.campaignId}:${getSessionTransportEpoch()}`;
  const contextRef = useRef({ key: contextKey, canImport: props.canImport });
  contextRef.current = { key: contextKey, canImport: props.canImport };
  const busy = phase !== "idle";
  const currentReview = props.canImport && reviewContextKey === contextKey ? review : undefined;
  const preview = useMemo(() => currentReview && previewUniversalVttLayout(currentReview.plan, options), [currentReview, options]);
  const layout = preview?.layout;
  const latest = serverCampaign && serverCampaign.updatedAt > props.campaignUpdatedAt
    ? serverCampaign : { updatedAt: props.campaignUpdatedAt, name: props.campaignName };
  const stale = currentReview && !busy && recovery === "none" && reviewedAt !== latest.updatedAt;
  const canChoose = props.canImport && !busy && recovery !== "retry";
  const canSubmit = props.canImport && !busy && recovery !== "applied" && !stale && Boolean(layout && sceneName.trim());

  function closeDialog() {
    if (phase === "importing") return;
    operationRef.current?.controller.abort();
    operationRef.current = undefined;
    props.onClose();
  }

  const dialogRef = useModalAccessibility<HTMLDivElement>(closeDialog, { initialFocusRef: fileInputRef });

  useEffect(() => {
    setReview(undefined);
    setReviewContextKey("");
    setSourceFileName("");
    setSceneName("");
    setOptions({});
    setServerCampaign(undefined);
    setPhase("idle");
    setError("");
    setRecovery("none");
    attemptRef.current = undefined;
    return () => {
      operationRef.current?.controller.abort();
      operationRef.current = undefined;
    };
  }, [contextKey, props.canImport]);

  useEffect(() => {
    if (currentReview && window.matchMedia("(min-width: 760px)").matches) nameInputRef.current?.focus({ preventScroll: true });
  }, [currentReview]);

  function isCurrent(operation: ImportOperation): boolean {
    return operationRef.current === operation
      && !operation.controller.signal.aborted
      && contextRef.current.canImport
      && contextRef.current.key === operation.contextKey
      && operation.contextKey === `${props.campaignId}:${getSessionTransportEpoch()}`;
  }

  async function chooseFile(file: File) {
    if (!canChoose || operationRef.current) return;
    const operation = { controller: new AbortController(), contextKey };
    operationRef.current = operation;
    attemptRef.current = undefined;
    setSourceFileName(file.name);
    setReview(undefined);
    setSceneName("");
    setOptions({});
    setRecovery("none");
    setError("");
    setPhase("reviewing");
    try {
      const nextReview = await reviewUniversalVttFile(file, operation.controller.signal);
      if (!isCurrent(operation)) return;
      setReview(nextReview);
      setReviewContextKey(contextKey);
      setReviewedAt(latest.updatedAt);
      setSceneName(universalVttSceneName(file.name));
    } catch (fileError) {
      if (isCurrent(operation)) setError(errorMessage(fileError));
    } finally {
      if (operationRef.current === operation) {
        operationRef.current = undefined;
        setPhase("idle");
      }
    }
  }

  function cancelRequest() {
    const operation = operationRef.current;
    if (!operation) return;
    operationRef.current = undefined;
    operation.controller.abort();
    setPhase("idle");
    if (phase === "importing") {
      setRecovery("retry");
      setError("Request stopped before confirmation.");
    } else {
      setError("Map review cancelled. Choose a file when you are ready.");
    }
  }

  async function importScene() {
    if (!canSubmit || operationRef.current || !currentReview) return;
    const existingAttempt = attemptRef.current;
    const attempt = existingAttempt && existingAttempt.contextKey === contextKey
      ? existingAttempt
      : {
        campaignId: props.campaignId,
        contextKey,
        input: {
          name: sceneName.trim(),
          sourceFileName: currentReview.sourceFileName,
          document: currentReview.document,
          options,
          expectedCampaignUpdatedAt: reviewedAt
        },
        idempotencyKey: `universal-vtt:${browserUuid()}`
      };
    attemptRef.current = attempt;
    const operation = { controller: new AbortController(), contextKey };
    operationRef.current = operation;
    setError("");
    setPhase("importing");
    try {
      const result = await apiImportUniversalVtt(attempt.campaignId, attempt.input, {
        idempotencyKey: attempt.idempotencyKey,
        signal: operation.controller.signal
      });
      if (!isCurrent(operation)) return;
      if (result.scene.campaignId !== attempt.campaignId || result.asset.campaignId !== attempt.campaignId) {
        throw new Error("The import response did not match this campaign. Refresh the campaign before trying again.");
      }
      operationRef.current = undefined;
      setPhase("idle");
      props.onImported(result);
    } catch (importError) {
      if (!isCurrent(operation)) return;
      const failure = importError instanceof ApiError ? importError : undefined;
      const result = universalVttRecovery(attempt.campaignId, failure?.status, failure?.body);
      if (result.action !== "retry") attemptRef.current = undefined;
      setRecovery(result.action === "retry" || result.action === "applied" ? result.action : "none");
      if (result.action === "review") setServerCampaign(result);
      else setError(errorMessage(importError));
    } finally {
      if (operationRef.current === operation) {
        operationRef.current = undefined;
        setPhase("idle");
      }
    }
  }


  const filePicker = <label className={currentReview ? "ghost-button universal-vtt-replace" : "universal-vtt-file"}>
    <input ref={fileInputRef} type="file" accept=".uvtt,.dd2vtt,.df2vtt" aria-label="Universal VTT map file"
      disabled={!canChoose} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void chooseFile(file);
      }} />
    <Upload size={currentReview ? 15 : 24} aria-hidden="true" />
    {currentReview ? "Replace file" : <>
      <strong>Choose or drop your map file</strong>
      <span>.uvtt, .dd2vtt or .df2vtt · up to 8 MiB</span>
      <span>Universal VTT 0.2 or 0.3 with an embedded PNG or WebP</span>
    </>}
  </label>;

  return (
    <div className="modal-backdrop universal-vtt-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) closeDialog();
    }}>
      <div ref={dialogRef} className="modal-dialog universal-vtt-import" data-review={Boolean(currentReview)} role="dialog"
        aria-modal="true" aria-labelledby="universal-vtt-title" aria-describedby="universal-vtt-guidance" tabIndex={-1}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = canChoose ? "copy" : "none";
        }}
        onDrop={(event) => {
          if (!event.dataTransfer.files.length) return;
          event.preventDefault();
          event.stopPropagation();
          if (!canChoose) return;
          if (event.dataTransfer.files.length > 1) setError("Choose one map at a time.");
          else void chooseFile(event.dataTransfer.files[0]!);
        }}
      >
        <header className="universal-vtt-header">
          <div>
            <h2 id="universal-vtt-title">{currentReview ? "Review map import" : "Bring your map to the table"}</h2>
            <p id="universal-vtt-guidance">Prepare a new scene{latest.name ? <> in <strong>{latest.name}</strong></> : ""}. Your active scene stays unchanged.</p>
          </div>
          <button className="icon-button" type="button" aria-label="Close map import" disabled={phase === "importing"} onClick={closeDialog}><X size={18} aria-hidden="true" /></button>
        </header>

        <div className="universal-vtt-body">
          {!props.canImport ? (
            <p role="status">You need permission to create scenes in this campaign.</p>
          ) : currentReview ? (
            <section className="universal-vtt-review" aria-label="Map import review">
              <div className="universal-vtt-inspect">
                <div className="universal-vtt-source">
                  <FileJson size={18} aria-hidden="true" />
                  <div>
                    <strong>{sourceFileName}</strong>
                    <small>UVTT {currentReview.plan.format} · {formatNumber(currentReview.plan.width)} × {formatNumber(currentReview.plan.height)} px · {formatNumber(currentReview.plan.gridSize)} px per cell</small>
                  </div>
                  {filePicker}
                </div>
                {layout ? <UniversalVttPreview key={layout.settings.rotation} review={currentReview} layout={layout} /> :
                  <p className="universal-vtt-paused">Adjust the map scale or included layers to resume the preview.</p>}
                {Boolean(layout?.warnings.length) && <div className="universal-vtt-warnings">
                  <strong><AlertTriangle size={15} aria-hidden="true" /> Import notes</strong>
                  <ul>{layout?.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
                </div>}
                {currentReview.plan.provenance.software && <p className="universal-vtt-provenance">Exported from {currentReview.plan.provenance.software}</p>}
              </div>
              <UniversalVttSettings name={sceneName} nameRef={nameInputRef} options={options} layout={layout} plan={currentReview.plan}
                disabled={busy || recovery !== "none"}
                onName={(name) => { setSceneName(name); setError(""); }}
                onChange={(value) => { setOptions(value); setError(""); }} />
            </section>
          ) : (
            <div className="universal-vtt-start">
              {filePicker}
              {sourceFileName && <strong>{sourceFileName}</strong>}
              <p>Choose an export you own or have permission to use. Review the image, walls, doors and lights on this device before uploading.</p>
            </div>
          )}
        </div>

        {props.canImport && (stale ? (
          <div className="universal-vtt-stale" role="alert">
            <span>The campaign changed. Check the destination and your settings before importing.</span>
            <button type="button" className="ghost-button" onClick={() => { setReviewedAt(latest.updatedAt); setError(""); }}>Use latest revision</button>
          </div>
        ) : (error || preview?.error) && <p className="universal-vtt-error" role="alert">
          {preview?.error || error}
          {recovery === "retry" && " Retry the same request to check for a completed import and avoid duplicates."}
        </p>)}

        <footer className="universal-vtt-footer">
          {busy ? (
            <button className="ghost-button" type="button" onClick={cancelRequest}>Cancel request</button>
          ) : (
            <button className="ghost-button" type="button" onClick={closeDialog}>{recovery === "applied" ? "Close" : "Cancel"}</button>
          )}
          {busy && <span className="universal-vtt-progress" role="status">
            <LoaderCircle size={16} aria-hidden="true" /> {phase === "reviewing" ? "Checking map…" : "Creating scene…"}
          </span>}
          {props.canImport && recovery !== "applied" && <button className="primary-button" type="button" disabled={!canSubmit} onClick={() => void importScene()}>
            <MapPinPlus size={17} aria-hidden="true" /> {phase === "importing" ? "Importing…" : recovery === "retry" ? "Retry import" : "Import as new scene"}
          </button>}
        </footer>
      </div>
    </div>
  );
}
