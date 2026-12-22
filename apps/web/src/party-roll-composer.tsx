import { browserUuid } from "./browser-uuid.js";
import type { PartyRollChallenge, PartyRollChoice, PartyRollCreate } from "@open-tabletop/api-contracts";
import { RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { apiGet } from "./api.js";
import { emptyPartyRoll, partyRollDraft, partyRules, reviewedRecipient, reviewPartyRoll, type PartyRollDraft } from "./party-roll-state.js";
import { errorMessage } from "./sheet-format.js";
import { useDeviceDraft } from "./use-device-draft.js";
import { t } from "./i18n.js";

interface Props {
  draftKey?: string;
  path: string;
  busy: boolean;
  onSend(input: PartyRollCreate, key: string, onAccepted: () => void): void;
}

export function PartyRollComposer({ draftKey, path, busy, onSend }: Props) {
  const [draft, setDraft, device] = useDeviceDraft<PartyRollDraft>(draftKey, emptyPartyRoll, partyRollDraft);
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

  const { rollId, checks, eligible, selected, stale, difficultyValid, command } = reviewPartyRoll(draft, choices);
  const all = !stale && selected.length === eligible.length;
  const update = (patch: Partial<PartyRollDraft>) => setDraft({ ...draft, rollId, ...patch, key: browserUuid() });

  return <form onSubmit={(event) => {
    event.preventDefault();
    if (!busy && command && draft.key) onSend(command, draft.key, () => device.reset(emptyPartyRoll(rollId)));
  }}>
    <div className="party-roll-grid">
      <label>{t("Skill check or save")}<select value={rollId} disabled={busy || !checks.length}
        onChange={(event) => update({ rollId: event.target.value, recipients: [] })}>
        {checks.map((check) => <option key={check.id} value={check.id}>{check.label}</option>)}
      </select></label>
      <label>{t("DC (optional)")}<input type="number" inputMode="numeric" value={draft.dc} min={1} max={100} disabled={busy}
        placeholder={t("None")} onChange={(event) => update({ dc: event.target.value, audience: event.target.value ? draft.audience : "gm_only" })} /></label>
    </div>
    {draft.dc !== "" && <div className="party-roll-grid">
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
          onClick={() => setRead((i) => i + 1)}><RefreshCw size={14} aria-hidden="true" /></button>
      </div>
      {!choices && !failure && <span>{t("Loading characters…")}</span>}
      {failure && <small role="alert">{failure}</small>}
      {choices && !eligible.length && <span>{t("No player characters have an available check.")}</span>}
      {stale && <p role="alert">{t("A selected character or player changed. Clear the selection and review who should receive this request.")}</p>}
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
    <div className="party-roll-actions">
      <button type="submit" className="primary-button" disabled={busy || !command}>{t("Request roll")}</button>
      {draft.key && <button type="button" className="ghost-button small" disabled={busy}
        onClick={() => device.discard(emptyPartyRoll())}>{t("Discard draft")}</button>}
    </div>
    {device.notice}
  </form>;
}
