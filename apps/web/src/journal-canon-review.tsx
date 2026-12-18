import type { JournalCanonStatus, JournalEntry } from "@open-tabletop/core";
import { BookOpenCheck } from "lucide-react";
import { useState } from "react";
import { useDraftDiscard } from "./editor-draft-discard.js";
import { DeviceDraftNotice, useDeviceDraft } from "./use-device-draft.js";

interface ReviewDraft {
  revision: string;
  note: string;
}

function isReviewDraft(value: unknown): value is ReviewDraft {
  if (!value || typeof value !== "object") return false;
  const { revision, note } = value as Partial<ReviewDraft>;
  return typeof revision === "string" && revision.length > 0 && revision.length < 128
    && typeof note === "string" && note.length <= 500;
}

interface CanonReviewProps {
  storageKey?: string;
  revision: string;
  journal: JournalEntry;
  busy: boolean;
  onApply(status: JournalCanonStatus, note: string): Promise<boolean>;
}

/** Keep the private text on this device. A decision always belongs to the current review. */
export function JournalCanonReview({ storageKey, revision, journal, busy, onApply }: CanonReviewProps) {
  const [draft, setDraft, device] = useDeviceDraft<ReviewDraft | undefined>(storageKey, undefined, isReviewDraft);
  const removal = useDraftDiscard(device, draft, undefined);
  const [choice, setChoice] = useState<{ revision: string; status: JournalCanonStatus }>();
  const status = choice?.revision === revision ? choice.status : journal.canonStatus ?? "draft";
  const stale = draft && draft.revision !== revision;
  const saved = journal.canonReviewNote ?? "";
  const note = draft?.note ?? saved;
  async function apply() {
    if (!stale && !busy && await onApply(status, note)) {
      setChoice(undefined);
      if (draft) device.reset(undefined);
    }
  }
  return (
    <fieldset className="operator-section" disabled={busy}>
      <legend><BookOpenCheck size={14} /> Campaign canon review</legend>
      <label>
        <span>Review state</span>
        <select aria-label={`Canon status for ${journal.title}`} disabled={stale} value={status}
          onChange={(event) => setChoice({ revision, status: event.target.value as JournalCanonStatus })}>
          <option value="draft">Draft</option>
          <option value="in_review">In review</option>
          <option value="canonical">Canonical</option>
          <option value="rejected">Rejected</option>
        </select>
      </label>
      <label>
        <span>Review note · campaign managers only</span>
        <input aria-label={`Canon review note for ${journal.title}`} value={note} readOnly={stale} maxLength={500}
          onChange={(event) => {
            if (event.target.value === saved) device.reset(undefined);
            else setDraft({ revision, note: event.target.value });
          }} />
      </label>
      {removal.notice ?? <DeviceDraftNotice status={device.status} />}
      {stale && <p role="alert">This entry changed. Copy any text you want to keep before loading the latest review.</p>}
      {stale && <p className="muted-copy">{saved ? "Saved note · " + saved : "The latest review has no note."}</p>}
      <div className="button-row wrap">
        <button className="primary-button" type="button" disabled={stale} onClick={() => void apply()}>
          <BookOpenCheck size={14} /> Apply review
        </button>
        {draft && <button className="ghost-button" type="button" onClick={removal.discard}>
          {stale ? "Discard draft and load latest review" : "Discard review draft"}
        </button>}
      </div>
    </fieldset>
  );
}
