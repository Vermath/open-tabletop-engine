import type { Token } from "@open-tabletop/core";
import { useEffect, useId, useRef, useState } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import type { UpdateInspector } from "./token-inspector-state.js";
import { DeviceDraftNotice, keepSavedDraft, useDeviceDraft } from "./use-device-draft.js";

const sharedLimit = 2_000;
const draftLimit = 20_000;
interface NoteDraft {
  text: string;
  revision: string;
  // Compare unrelated movement without saving a second copy of the shared note.
  original?: string;
}

export function tokenNotesKey(seat: CampaignMemberInfo | undefined, token: Token) {
  if (!seat?.updatedAt || !seat.permissions.includes("token.read") || !seat.permissions.includes("token.update") ||
      !token.id || !token.sceneId || !token.createdAt) return;
  return localDraftKeyForSeat("token-notes", seat, seat.updatedAt, token.sceneId, token.id, token.createdAt);
}

export function validTokenNotes(value: unknown): value is NoteDraft {
  return !!value && typeof value === "object" && Object.keys(value).length === 2 &&
    "text" in value && typeof value.text === "string" && value.text.length <= draftLimit &&
    "revision" in value && typeof value.revision === "string" && value.revision.length > 0 && value.revision.length <= 64;
}

export function storeTokenNotes(draft?: NoteDraft) {
  if (!draft) return;
  return draft.text.length > draftLimit ? keepSavedDraft : { text: draft.text, revision: draft.revision };
}

interface Props {
  token: Token;
  canEdit: boolean;
  seat?: CampaignMemberInfo;
  demo: boolean;
  update: UpdateInspector;
}

export function TokenNotesEditor({ token, canEdit, seat, demo, update }: Props) {
  const key = canEdit && !demo ? tokenNotesKey(seat, token) : undefined;
  const [draft, setDraft, device] = useDeviceDraft<NoteDraft | undefined>(key, undefined, validTokenNotes, storeTokenNotes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const hint = useId();
  const shared = token.notes ?? "";
  const text = draft?.text ?? shared;
  const over = text.trim().length - sharedLimit;
  const matches = text.trim() === shared;
  const stale = draft && !matches && draft.revision !== token.updatedAt && draft.original !== shared;
  const unsaved = !!draft && (device.status === "conflict" || device.status === "failed");
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  function edit(value: string, reviewed = false) {
    setError("");
    const base = !reviewed && draft ? draft : { revision: token.updatedAt, original: shared };
    setDraft(value === shared ? undefined : { ...base, text: value });
  }

  async function save() {
    if (busy || !canEdit || !draft || matches || stale || over > 0) return;
    setBusy(true);
    setError("");
    try {
      if (!await update({ notes: text.trim() })) {
        setError("Token notes were not saved. Check the table and try again.");
        return;
      }
      device.reset(undefined);
      input.current?.focus();
    } catch {
      setError("Token notes were not saved. Check the table and try again.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="sheet-row token-notes" aria-label="Notes on this token">
    <label htmlFor={hint + "-input"}>{demo ? "Token notes" : "Shared token notes"}</label>
    <textarea id={hint + "-input"} aria-label="Token notes" aria-describedby={hint} rows={3} ref={input}
      disabled={!canEdit} readOnly={busy} value={text} onChange={event => edit(event.target.value)} />
    <small id={hint}>{demo ? "Only in this demo tab." : "Anyone who can see the token can read its saved notes. For private writing, use Journal → My notes."}</small>
    {canEdit && <>
      <DeviceDraftNotice status={device.status} />
      {over > 0 && <small role="alert" className="creator-error">Shorten by {over.toLocaleString()} to save on the token. The limit is 2,000 characters.</small>}
      {error && <small role="alert" className="creator-error">{error}</small>}
      {draft && stale && <div className="token-note-review">
        <strong role="alert">The token changed. Review its current notes.</strong>
        <p>{shared || "No notes on the token."}</p>
      </div>}
      {draft && <div className="button-row">
        {stale ? <button type="button" className="ghost-button" disabled={busy}
          onClick={() => { edit(text, true); input.current?.focus(); }}>Keep my draft</button>
          : !matches && <button type="button" className="primary-button" disabled={busy || over > 0}
            onClick={() => void save()}>{busy ? "Saving…" : text.trim() ? "Save token notes" : "Clear token notes"}</button>}
        <button type="button" className="ghost-button" disabled={busy}
          onClick={() => { device.reset(undefined); setError(""); input.current?.focus(); }}>
          {stale ? "Use current notes" : "Discard draft"}
        </button>
      </div>}
    </>}
  </section>;
}
