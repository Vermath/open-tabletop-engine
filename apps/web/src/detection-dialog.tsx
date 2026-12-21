import type { DetectionCommand, DetectionReview } from "@open-tabletop/api-contracts";
import { RefreshCw, X } from "lucide-react";
import { useEffect, useId, useMemo, useReducer, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ApiError, apiGet, apiPost } from "./api.js";
import { errorMessage } from "./browser-output.js";
import { browserUuid } from "./browser-uuid.js";
import { DetectionChecks } from "./detection-checks.js";
import type { DetectionToolsProps } from "./detection-tools.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import "./character-workspace.css";
import "./detection-dialog.css";

type Props = DetectionToolsProps & { onClose(): void };
type Submission = { body: DetectionCommand; key: string };

export default function DetectionDialog({ seat, scene, token, actors, items, tokens, combat, updateToken, onCharacterChange, onClose }: Props) {
  const title = useId();
  const dialog = useModalAccessibility<HTMLDivElement>(onClose);
  const path = "/api/v1/campaigns/" + encodeURIComponent(seat.campaignId) + "/tokens/" + encodeURIComponent(token.id) + "/detection";
  const [refresh, requestReview] = useReducer(value => value + 1, 0);
  const [review, setReview] = useState<DetectionReview>();
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState<Submission>();
  const [issue, setIssue] = useState("");
  const saving = useRef(false);
  const live = useRef(false);

  // Only an open GM review follows the other creatures on the map.
  const context = useMemo(() => {
    const frame = seat.role === "player" ? [token] : tokens.filter(row => row.sceneId === scene.id);
    const linked = new Set(frame.map(piece => piece.actorId));
    const version = (row: { id: string; updatedAt: string }) => [row.id, row.updatedAt];
    return JSON.stringify([scene.updatedAt, frame.map(version), actors.filter(row => linked.has(row.id)).map(version),
      items.filter(row => row.actorId && linked.has(row.actorId)).map(version)]);
  }, [seat.role, token, tokens, scene.id, scene.updatedAt, actors, items]);

  useEffect(() => {
    live.current = true;
    const changed = (event: Event) => {
      if ((event as CustomEvent).detail === seat.campaignId && !saving.current) requestReview();
    };
    window.addEventListener("otte:detection", changed);
    return () => { live.current = false; window.removeEventListener("otte:detection", changed); };
  }, [seat.campaignId]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    apiGet<DetectionReview>(path, { signal: controller.signal }).then(value => {
      if (controller.signal.aborted) return;
      setReview(value);
      setIssue("");
      setLoading(false);
    }, cause => {
      if (controller.signal.aborted) return;
      setReview(undefined);
      setIssue(errorMessage(cause));
      setLoading(false);
    });
    return () => controller.abort();
  }, [path, refresh, context, combat?.id, combat?.updatedAt]);

  async function submit(command: Submission) {
    if (saving.current) return;
    saving.current = true;
    setPending(true);
    setError("");
    setRetry(undefined);
    try {
      await apiPost(path, command.body, { idempotencyKey: command.key });
      if (live.current && "spend" in command.body && command.body.spend) {
        try { await onCharacterChange?.(); }
        catch { if (live.current) setError("Action spent. Refresh the table to see the updated turn."); }
      }
    } catch (cause) {
      if (!live.current) return;
      if (!(cause instanceof ApiError) || cause.status >= 500) setRetry(command);
      setError(errorMessage(cause));
    } finally {
      saving.current = false;
      if (live.current) {
        setPending(false);
        setLoading(true);
        requestReview();
      }
    }
  }

  return createPortal(
    <div className="modal-backdrop character-workspace">
      <div className="modal-dialog detection-dialog" ref={dialog} role="dialog" aria-modal="true" aria-labelledby={title} tabIndex={-1}>
        <header className="character-commands">
          <div><h2 id={title}>Hide &amp; Search</h2><p>{token.name}</p></div>
          <button type="button" className="icon-button" onClick={requestReview} aria-label="Refresh checks" disabled={loading || pending}>
            <RefreshCw size={17} />
          </button>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close private checks"><X size={18} /></button>
        </header>
        <div className="character-contents" aria-busy={pending || loading}>
          {issue && <p role="alert">{issue}</p>}
          {error && <div className="detection-error">
            <p role="alert">{error}</p>
            {retry && <><p>The host may have received that check. Confirm it before rolling again.</p>
              <button className="ghost-button" type="button" disabled={pending} onClick={() => void submit(retry)}>Retry same request</button>
            </>}
          </div>}
          {!review && loading && <p role="status">Reading private checks…</p>}
          {review && <DetectionChecks
            review={review} token={token} updateToken={updateToken}
            disabled={pending || loading || !!retry}
            onCommand={body => void submit({ body, key: browserUuid() })} />}
        </div>
      </div>
    </div>,
    document.body,
  );
}
