import { Download, FileUp, Mail, X } from "lucide-react";
import { useRef, useState } from "react";
import type { CharacterPlan, CharacterPlanChoices } from "@open-tabletop/api-contracts/character-plans";
import type { CampaignMemberInfo, CharacterTemplateInfo } from "./api.js";
import { downloadPlan, parseCharacterPlan, planFileLimit, type CharacterPlanAccess } from "./character-plan.js";
import { scoreLabels } from "./character-score-state.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { errorMessage } from "./sheet-format.js";
import { useFocusAfterRender } from "./use-focus-after-render.js";
import { t } from "./i18n.js";

function playerName(members: CampaignMemberInfo[], plan: CharacterPlan) {
  return members.find((member) => member.userId === plan.userId)?.user.displayName ?? "Player";
}

export function CharacterPlanInbox({ access, members, templates, onClose, onOpen }: {
  access: CharacterPlanAccess;
  members: CampaignMemberInfo[];
  templates: CharacterTemplateInfo[];
  onClose(): void;
  onOpen(plan: CharacterPlan): void;
}) {
  const [target, setTarget] = useState<CharacterPlan>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ref = useModalAccessibility<HTMLDivElement>(() => target ? cancel() : onClose(), { closeOnEscape: !busy });
  const focus = useFocusAfterRender();
  const back = useRef<HTMLButtonElement>(null);
  const ask = useRef<HTMLButtonElement>(null);
  const { gm, plans } = access;
  const rows = [...plans].sort((a, b) => Number(b.status === "sent") - Number(a.status === "sent") || b.updatedAt.localeCompare(a.updatedAt));

  function cancel() {
    setTarget(undefined);
    focus(() => ask.current);
  }

  async function withdraw(plan: CharacterPlan) {
    setBusy(true);
    setError("");
    try {
      await access.update({ action: "withdraw", id: plan.id, expectedUpdatedAt: plan.updatedAt });
      onClose();
    } catch (reason) {
      setError(errorMessage(reason));
      setBusy(false);
    }
  }

  return <div className="modal-backdrop creator-backdrop" role="presentation">
    <div ref={ref} className="modal-dialog character-creator plan-inbox" role="dialog"
      aria-modal="true" aria-labelledby="plan-inbox-heading" tabIndex={-1}>
      <header className="creator-header">
        <div>
          <h2 id="plan-inbox-heading">{gm ? t("Character plans") : t("Your character plan")}</h2>
          <p>{gm ? t("Review each player’s choices before creating a character for them.") : t("Shared with the GMs at this table.")}</p>
        </div>
        <button className="icon-button" type="button" aria-label={t("Close character plans")} disabled={busy} onClick={onClose}><X size={16} /></button>
      </header>
      <div className="creator-body">
        {rows.length === 0 && <p role="status">{t("No plans are waiting for review.")}</p>}
        {rows.map((plan) => {
          const { choices, status, feedback } = plan;
          const template = templates.find((item) => item.id === choices.templateId);
          const confirming = target?.id === plan.id && target.updatedAt === plan.updatedAt;
          return <section className="creator-plan" key={plan.id} aria-label={choices.name}>
            <div>
              <p>{gm && <>{playerName(members, plan)} · </>}{status === "returned" ? t("Changes requested") : t("Sent for review")}</p>
              <h3>{choices.name}</h3>
              <p>{template?.name ?? t("Class unavailable")} · {scoreLabels[choices.abilityScoreMethod ?? "standard-array"]} · <time dateTime={plan.updatedAt}>{new Date(plan.updatedAt).toLocaleString()}</time></p>
            </div>
            {feedback && <p className="creator-feedback">{feedback}</p>}
            {!confirming && <div className="inline-actions">
              {template && (!gm || status === "sent") && <button type="button" className="primary-button" disabled={busy}
                onClick={() => onOpen(plan)}>{gm ? "Review " + choices.name : t("Edit plan")}</button>}
              {!gm && <button type="button" className="ghost-button" disabled={busy} ref={ask}
                onClick={() => { setTarget(plan); focus(() => back.current); }}>{t("Withdraw plan")}</button>}
            </div>}
            {!gm && <DownloadPlan choices={choices} />}
            {confirming && <>
              <p>{t("Remove your submitted plan and any feedback from this table? Download a copy first if you need it. This leaves local drafts alone.")}</p>
              <div className="inline-actions">
                <button ref={back} type="button" className="ghost-button" disabled={busy} onClick={cancel}>{t("Keep plan")}</button>
                <button type="button" className="ghost-button" disabled={busy} onClick={() => void withdraw(plan)}>{t("Confirm withdrawal")}</button>
              </div>
            </>}
          </section>;
        })}
        {error && <p role="alert">{error}</p>}
      </div>
    </div>
  </div>;
}

export function CharacterPlanUnavailable({ onClose }: { onClose(): void }) {
  const ref = useModalAccessibility<HTMLDivElement>(onClose);
  return <div className="modal-backdrop creator-backdrop" role="presentation">
    <div ref={ref} className="modal-dialog confirm-dialog" role="dialog" aria-modal="true" aria-label={t("Plan changed")} tabIndex={-1}>
      <h2>{t("Plan changed")}</h2>
      <p>{t("This version is no longer available. Reopen character plans for the latest choices.")}</p>
      <button type="button" className="ghost-button" onClick={onClose}>{t("Close review")}</button>
    </div>
  </div>;
}

export function LoadPlan({ onRead }: { onRead(choices: CharacterPlanChoices): void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  async function load(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    setError("");
    try {
      const plan = file.size <= planFileLimit && parseCharacterPlan(await file.text());
      if (!input.isConnected) return;
      if (!plan) setError("Choose a character-plan.json file. Use Import character for a full sheet.");
      else onRead(plan);
    } catch { if (input.isConnected) setError("Couldn’t open that plan. Choose the file again."); }
  }
  return <div className="creator-plan-file">
    <input ref={ref} hidden aria-label={t("Character plan file")} type="file" accept=".json,application/json"
      onChange={(event) => { event.stopPropagation(); void load(event.currentTarget); }} />
    <button type="button" className="ghost-button" onClick={() => ref.current?.click()}><FileUp size={15} aria-hidden="true" /> {t("Load plan")}</button>
    {error && <span role="alert">{error}</span>}
  </div>;
}

export function DownloadPlan({ choices }: { choices: CharacterPlanChoices }) {
  const [error, setError] = useState(false);
  return <div className="creator-plan-file">
    <button type="button" className="ghost-button" onClick={() => {
      try { downloadPlan(choices); setError(false); } catch { setError(true); }
    }}><Download size={15} aria-hidden="true" /> {t("Download plan")}</button>
    <span>Includes the name and choices only.{choices.scoreRoll && t(" Rolled scores become manual in the file.")}</span>
    {error && <span role="alert">{t("This browser couldn’t download the plan.")}</span>}
  </div>;
}

export function PlanFeedback({ message, onChange, onSend }: {
  message: string;
  onChange(value: string): void;
  onSend(): void;
}) {
  const [open, setOpen] = useState(!!message);
  return <details className="creator-plan-feedback" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>{t("Request changes")}</summary>
    <p>{t("The player gets this note with the original plan. Your edits here will be discarded.")}</p>
    <label>
      <span>{t("Note for the player")}</span>
      <textarea rows={3} maxLength={300} value={message} onChange={(event) => onChange(event.currentTarget.value)} />
    </label>
    <button className="ghost-button" type="button" disabled={!message.trim()} onClick={onSend}>
      <Mail size={15} aria-hidden="true" /> {t("Send feedback")}
    </button>
  </details>;
}
