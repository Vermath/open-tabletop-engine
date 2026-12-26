import { browserUuid } from "./browser-uuid.js";
import type { PartyRollChallenge, PartyRollChoice, PartyRollCreate } from "@open-tabletop/api-contracts";
import { RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { apiGet } from "./api.js";
import { emptyPartyRoll, partyRollDraft, partyRules, reviewedRecipient, reviewPartyRoll, submittedPartyRoll, type PartyRollDraft } from "./party-roll-state.js";
import { errorMessage } from "./sheet-format.js";
import { createDeviceDraft, useDraftEditor } from "./use-device-draft.js";
import type { plannedRollEditor } from "./session-run.js";
import { t } from "./i18n.js";

interface Props {
  draftKey?: string;
  planned?: ReturnType<typeof plannedRollEditor>;
  path: string;
  busy: boolean;
  onSend(input: PartyRollCreate, key: string, onAccepted: () => void, onRejected: () => void): void;
}

export function PartyRollComposer({ draftKey, planned, path, busy, onSend }: Props) {
  const editor = useMemo(() => planned?.editor ?? createDeviceDraft<PartyRollDraft>(draftKey, emptyPartyRoll, partyRollDraft),
    [draftKey, planned?.editor]);
  const [draft, setDraft, device] = useDraftEditor(editor);
  const roster = usePartyRollRoster(path, draft, Boolean(planned));
  const retry = planned?.key === draft.key;
  const command = retry ? submittedPartyRoll(draft) : roster.command;
  const key = planned?.key ?? draft.key;

  return <form onSubmit={(event) => {
    event.preventDefault();
    if (busy || !command || !key) return;
    if (planned) {
      if (!editor.review(editor.snapshot())) return;
      // Save exactly what was approved before sending. A lost response must
      // replay the same recipients, challenge and instructions with this key.
      if (!retry) setDraft({ ...draft, key, rollId: command.rollId, recipients: command.expectedRecipients ?? draft.recipients });
      if (editor.snapshot().status === "conflict") return;
    }
    const submitted = editor.snapshot();
    onSend(command, key, () => editor.reset(emptyPartyRoll(command.rollId), submitted), () => {
      // A definitive validation rejection permits a fresh roster review.
      if (planned && submitted === editor.snapshot()) setDraft({ ...submitted.value, key: browserUuid() });
    });
  }}>
    {retry && !busy && <small role="status">{t("The roll request is unconfirmed. Retry to recover the result without asking players twice.")}</small>}
    <PartyRollFields draft={draft} setDraft={setDraft} busy={busy || retry} retry={retry} roster={roster} />
    <div className="party-roll-actions">
      <button type="submit" className="primary-button" disabled={busy || !command || (!!planned && device.status === "conflict")}>
        {retry ? t("Retry roll request") : t("Request roll")}
      </button>
      {!planned && draft.key && <button type="button" className="ghost-button small" disabled={busy}
        onClick={() => device.discard(emptyPartyRoll())}>{t("Discard draft")}</button>}
    </div>
    {(!planned || device.status === "failed" || device.status === "conflict") && device.notice}
  </form>;
}

export function usePartyRollRoster(path: string, draft: PartyRollDraft, keepSelection: boolean) {
  const [choices, setChoices] = useState<PartyRollChoice[]>();
  const [failure, setFailure] = useState("");
  const [read, setRead] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setChoices(undefined);
    setFailure("");
    apiGet<PartyRollChoice[]>(path + "/choices", { signal: controller.signal })
      .then((next) => { if (!controller.signal.aborted) setChoices(next); })
      .catch((cause) => { if (!controller.signal.aborted) setFailure(errorMessage(cause)); });
    return () => controller.abort();
  }, [path, read]);

  const review = reviewPartyRoll(draft, choices);
  const unavailable = keepSelection && review.rollId !== draft.rollId;
  return {
    ...review, choices, failure, unavailable, refresh: () => setRead((i) => i + 1),
    ...(unavailable && { rollId: draft.rollId, eligible: [], selected: [], command: undefined }),
  };
}

export function PartyRollFields({ draft, setDraft, roster, busy, planning, retry }: {
  draft: PartyRollDraft;
  setDraft(draft: PartyRollDraft): void;
  roster: ReturnType<typeof usePartyRollRoster>;
  busy: boolean;
  planning?: boolean;
  retry?: boolean;
}) {
  const { rollId, checks, eligible, selected, stale, difficultyValid, choices, failure, unavailable, refresh } = roster;
  const all = !stale && selected.length === eligible.length;
  const update = (patch: Partial<PartyRollDraft>) => setDraft({ ...draft, rollId, ...patch, key: browserUuid() });

  return <>
    <div className="party-roll-grid">
      <label>{t("Skill check or save")}<select value={rollId} disabled={busy || !checks.length}
        onChange={(event) => update({ rollId: event.target.value, recipients: [] })}>
        {unavailable && <option value={draft.rollId} disabled>{draft.rollId === "skill-perception" ? t("Perception") : draft.rollId}</option>}
        {checks.map((check) => <option key={check.id} value={check.id}>{check.label}</option>)}
      </select></label>
      <label>{t("DC (optional)")}<input type="number" inputMode="numeric" value={draft.dc} min={1} max={100} disabled={busy}
        placeholder={t("None")} onChange={(event) => update({ dc: event.target.value, audience: event.target.value ? draft.audience : "gm_only" })} /></label>
    </div>
    {!planning && draft.dc !== "" && <div className="party-roll-grid">
      <label>{t("Required successes")}<select value={draft.rule} disabled={busy}
        onChange={(event) => update({ rule: event.target.value as PartyRollChallenge["rule"] })}>
        {Object.entries(partyRules).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
      </select></label>
      <label>{t("Show DC to")}<select value={draft.audience} disabled={busy}
        onChange={(event) => update({ audience: event.target.value as PartyRollChallenge["audience"] })}>
        <option value="gm_only">{t("GMs only")}</option>
        <option value="recipients">{t("GMs + selected players")}</option>
      </select></label>
    </div>}
    {!retry && unavailable && !!choices?.length && <small role="alert">{t("This check is unavailable. Choose another check or refresh the roster.")}</small>}
    {!difficultyValid && <small role="alert">{t("Use a whole number from 1 to 100.")}</small>}
    <label>{t("Instructions for selected players")}<input value={draft.instruction} maxLength={180} placeholder={t("What should they look for?")}
      disabled={busy} onChange={(event) => update({ instruction: event.target.value })} /></label>
    <fieldset disabled={busy}>
      <legend>{t("Player characters")}</legend>
      <div className="party-roll-actions">
        <span>{t("{0} selected", selected.length)}</span>
        {(!!eligible.length || stale) && <button className="ghost-button small" type="button" disabled={!all && !stale && eligible.length > 100}
          onClick={() => update({ recipients: all || stale ? [] : eligible.map(reviewedRecipient) })}>
          {all || stale ? t("Clear selection") : t("Select all")}
        </button>}
        <button className="icon-button" type="button" aria-label={t("Refresh roster")} title={t("Refresh roster")}
          onClick={refresh}><RefreshCw size={14} aria-hidden="true" /></button>
      </div>
      {!choices && !failure && <span>{t("Loading characters…")}</span>}
      {failure && <small role="alert">{failure}</small>}
      {choices && !eligible.length && <span>{t("No player characters have an available check.")}</span>}
      {stale && <p role="alert">{retry
          ? t("The roster changed. Retry checks the original selection.")
          : t("A selected character or player changed. Clear the selection and review who should receive this request.")}</p>}
      {eligible.length > 100 && <small>{t("Choose up to 100 characters.")}</small>}
      <div className="party-roll-options">
        {eligible.map((choice) => {
          const checked = selected.includes(choice);
          return <label key={choice.actorId} className="inline-check">
            <input type="checkbox" aria-label={choice.actorName} checked={checked} disabled={stale || (!checked && selected.length >= 100)}
              onChange={() => update({ recipients: checked
                ? draft.recipients.filter((row) => row.actorId !== choice.actorId)
                : [...draft.recipients, reviewedRecipient(choice)] })} />
            <span>{choice.actorName} <small>· {choice.playerName}</small></span>
          </label>;
        })}
      </div>
    </fieldset>
    <small>{t("Players see their own rolls. GMs see the group result. Chat moderators can read private rolls.")}</small>
  </>;
}
