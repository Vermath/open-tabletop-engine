import { browserUuid } from "./browser-uuid.js";
import type { Campaign, CampaignRulesProfile } from "@open-tabletop/core";
import { Check, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, apiPatch } from "./api.js";
import { errorMessage, titleCaseLabel } from "./sheet-format.js";
import { isStaleWriteError, staleDraftPreservedMessage } from "./shared-mutation.js";
import "./campaign-rules-profile.css";

export interface CampaignRuleToggleDefinition {
  key: string;
  label: string;
  description: string;
  support: "automated" | "table_ruling";
}

export const campaignRuleToggleDefinitions: CampaignRuleToggleDefinition[] = [
  { key: "initiative.surprise", label: "Surprise initiative", description: "Surprised combatants roll initiative with disadvantage. Totals you type in stay as they are.", support: "automated" },
  { key: "combat.flanking", label: "Flanking grants Advantage", description: "Your table gives advantage for flanking. Apply it yourself when an attack is reviewed.", support: "table_ruling" },
  { key: "rest.gritty", label: "Gritty recovery pacing", description: "Your table uses longer rests. The rest buttons still work as usual.", support: "table_ruling" },
  { key: "advancement.milestone", label: "Milestone advancement", description: "Characters level up at story moments. XP is still recorded.", support: "table_ruling" },
  { key: "death.hidden-saves", label: "Hidden death saves", description: "Your table keeps death saves private. This is a reminder and does not hide rolls.", support: "table_ruling" }
];

export const defaultCampaignRulesProfile: CampaignRulesProfile = {
  profileId: "dnd-5e-2024-standard",
  rulesVersion: "SRD 5.2.1",
  toggles: Object.fromEntries(campaignRuleToggleDefinitions.map((definition) => [definition.key, definition.key === "initiative.surprise"]))
};

export function resolvedCampaignRulesProfile(campaign: Pick<Campaign, "rulesProfile">): CampaignRulesProfile {
  return campaign.rulesProfile
    ? { ...campaign.rulesProfile, toggles: { ...defaultCampaignRulesProfile.toggles, ...campaign.rulesProfile.toggles } }
    : { ...defaultCampaignRulesProfile, toggles: { ...defaultCampaignRulesProfile.toggles } };
}

export function campaignRulesSaveError(failure: unknown): string {
  if (failure instanceof ApiError && failure.status === 403) return "You no longer have permission to change campaign rules. Ask a campaign manager to review this profile.";
  if (failure instanceof ApiError && failure.status === 409) return `${failure.message} The latest campaign state is being kept; reload and review before retrying.`;
  return errorMessage(failure);
}

export function saveCampaignRulesProfile(campaign: Campaign, rulesProfile: CampaignRulesProfile, idempotencyKey: string): Promise<Campaign> {
  return apiPatch<Campaign>(`/api/v1/campaigns/${campaign.id}`, {
    expectedUpdatedAt: campaign.updatedAt,
    rulesProfile
  }, { idempotencyKey });
}

export function CampaignRulesProfilePanel(props: { campaign: Campaign; onSaved(campaign: Campaign): void; onRefresh(): Promise<void> }) {
  const [draft, setDraft] = useState<CampaignRulesProfile>(() => resolvedCampaignRulesProfile(props.campaign));
  const [customKey, setCustomKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [savedRevision, setSavedRevision] = useState<{ id: string; updatedAt: string }>();
  const showSaved = savedRevision?.id === props.campaign.id && savedRevision.updatedAt === props.campaign.updatedAt;
  const attemptRef = useRef<{ fingerprint: string; idempotencyKey: string } | undefined>(undefined);
  const preserveDraftAcrossRevisionRef = useRef(false);
  const campaignIdRef = useRef(props.campaign.id);
  const knownKeys = useMemo(() => new Set(campaignRuleToggleDefinitions.map((definition) => definition.key)), []);
  const customEntries = Object.entries(draft.toggles).filter(([key]) => !knownKeys.has(key)).sort(([left], [right]) => left.localeCompare(right));

  useEffect(() => {
    if (campaignIdRef.current !== props.campaign.id) {
      campaignIdRef.current = props.campaign.id;
      preserveDraftAcrossRevisionRef.current = false;
    } else if (preserveDraftAcrossRevisionRef.current) {
      preserveDraftAcrossRevisionRef.current = false;
      attemptRef.current = undefined;
      return;
    }
    setDraft(resolvedCampaignRulesProfile(props.campaign));
    setFailure("");
    setSavedRevision((revision) => revision?.id === props.campaign.id && revision.updatedAt === props.campaign.updatedAt ? revision : undefined);
    attemptRef.current = undefined;
  }, [props.campaign.id, props.campaign.updatedAt]);

  const editDraft = (change: (current: CampaignRulesProfile) => CampaignRulesProfile) => {
    setDraft(change);
    setFailure("");
    setSavedRevision(undefined);
  };

  const setToggle = (key: string, enabled: boolean) =>
    editDraft((current) => ({ ...current, toggles: { ...current.toggles, [key]: enabled } }));

  const addCustomToggle = () => {
    const key = customKey.trim();
    if (!/^[a-z0-9][a-z0-9_.-]{0,79}$/i.test(key)) {
      setFailure("Custom rule keys must be 1-80 letters, numbers, dots, underscores, or hyphens.");
      return;
    }
    setToggle(key, true);
    setCustomKey("");
  };

  async function save() {
    const fingerprint = JSON.stringify({ campaignUpdatedAt: props.campaign.updatedAt, draft });
    if (attemptRef.current?.fingerprint !== fingerprint) {
      attemptRef.current = { fingerprint, idempotencyKey: `campaign-rules:${props.campaign.id}:${browserUuid()}` };
    }
    setBusy(true);
    setFailure("");
    setSavedRevision(undefined);
    try {
      const updated = await saveCampaignRulesProfile(props.campaign, draft, attemptRef.current.idempotencyKey);
      attemptRef.current = undefined;
      props.onSaved(updated);
      setSavedRevision({ id: updated.id, updatedAt: updated.updatedAt });
    } catch (error) {
      if (isStaleWriteError(error)) {
        preserveDraftAcrossRevisionRef.current = true;
        await props.onRefresh();
        setFailure(staleDraftPreservedMessage);
      } else {
        setFailure(campaignRulesSaveError(error));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="account-box campaign-rules-profile" aria-labelledby="campaign-rules-title" aria-busy={busy}>
      <h3 id="campaign-rules-title">Table rules</h3>
      <p className="account-summary">House rules for this campaign. The app applies the ones marked Automatic. The rest are reminders.</p>
      <div className="campaign-rule-list">
        {campaignRuleToggleDefinitions.map((definition) => (
          <label className="campaign-rule-row" key={definition.key}>
            <input type="checkbox" checked={draft.toggles[definition.key] === true} disabled={busy} onChange={(event) => setToggle(definition.key, event.target.checked)} />
            <span><strong>{definition.label}</strong><small>{definition.description}</small></span>
            <em className={definition.support === "automated" ? "status-pill active" : "status-pill"}>{definition.support === "automated" ? "Automatic" : "Reminder"}</em>
          </label>
        ))}
        {customEntries.map(([key, enabled]) => (
          <div className="campaign-rule-row custom" key={key}>
            <label className="inline-check"><input type="checkbox" checked={enabled} disabled={busy} onChange={(event) => setToggle(key, event.target.checked)} /><span><strong>{titleCaseLabel(key)}</strong><small>Your own reminder</small></span></label>
            <button className="icon-button" type="button" disabled={busy} aria-label={`Remove custom rule ${key}`} onClick={() => editDraft((current) => {
              const toggles = { ...current.toggles };
              delete toggles[key];
              return { ...current, toggles };
            })}><Trash2 size={14} /></button>
          </div>
        ))}
      </div>
      <div className="campaign-custom-rule">
        <input aria-label="Custom campaign rule key" placeholder="Add your own, such as no-flanking" value={customKey} disabled={busy} onChange={(event) => setCustomKey(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addCustomToggle(); } }} />
        <button className="ghost-button small" type="button" disabled={busy || !customKey.trim()} onClick={addCustomToggle}><Plus size={14} /> Add</button>
      </div>
      <details className="campaign-rules-version">
        <summary>Rulebook version</summary>
        <label><span>Rule set</span><input aria-label="Campaign rules profile name" value={draft.profileId} disabled={busy} onChange={(event) => editDraft((current) => ({ ...current, profileId: event.target.value }))} /></label>
        <label><span>Version</span><input aria-label="Campaign rules version" value={draft.rulesVersion} disabled={busy} onChange={(event) => editDraft((current) => ({ ...current, rulesVersion: event.target.value }))} /></label>
      </details>
      {failure && <div className="inline-error" role="alert"><strong>Rules were not saved.</strong><span>{failure}</span><button className="ghost-button small" type="button" disabled={busy} onClick={() => void save()}><RefreshCw size={13} /> Retry</button></div>}
      {showSaved && <p className="panel-success" role="status">Campaign rules profile saved.</p>}
      <button className="primary-button" type="button" disabled={busy || !draft.profileId.trim() || !draft.rulesVersion.trim()} onClick={() => void save()}>{busy ? <RefreshCw className="spin" size={15} /> : <Check size={15} />} {busy ? "Saving rules..." : "Save table rules"}</button>
    </section>
  );
}
