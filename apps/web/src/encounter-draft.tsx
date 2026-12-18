import type { Encounter } from "@open-tabletop/core";
import { useMemo, useState } from "react";
import { plainBuilderText } from "./builder-device-draft.js";
import { loreCreateAttempt as recoverableCreateAttempt, validCreateRevision, type RecoverableCreate } from "./lore-create-attempt.js";
import { DeviceDraftNotice, useDeviceDraft } from "./use-device-draft.js";
import { useDraftDiscard } from "./editor-draft-discard.js";

export interface EncounterFields {
  name: string;
  partyActorIds: string[];
  threats: { id: string; count: number }[];
}
export type EncounterDraft = RecoverableCreate<EncounterFields>;

function validId(value: unknown): value is string {
  return typeof value === "string" && !!value && value === value.trim() && plainBuilderText(value, 160);
}

export function validEncounterDraft(value: unknown): value is EncounterDraft {
  if (!validCreateRevision(value) || !value || Array.isArray(value)
    || Object.keys(value).some((key) => !["name", "partyActorIds", "threats", "pendingCampaignRevision"].includes(key))) return false;
  const { name, partyActorIds, threats, pendingCampaignRevision } = value as EncounterDraft;
  return typeof name === "string" && plainBuilderText(name, 200)
    && Array.isArray(partyActorIds) && partyActorIds.length <= 100 && partyActorIds.every(validId)
    && new Set(partyActorIds).size === partyActorIds.length
    && Array.isArray(threats) && threats.length <= 100 && (!pendingCampaignRevision || threats.length > 0)
    && threats.every((entry) => entry && Object.keys(entry).length === 2 && validId(entry.id)
      && Number.isInteger(entry.count) && entry.count > 0 && entry.count <= 99)
    && new Set(threats.map(({ id }) => id)).size === threats.length;
}

/** Keep submitted order. A catalog refresh can reorder threats between
 * attempts, but a retry must send the exact previously reviewed request. */
export function availableEncounterChoices(fields: EncounterFields, actorIds: string[], catalog: { id: string }[]) {
  const byActor = new Set(actorIds);
  const byThreat = new Set(catalog.map(({ id }) => id));
  const partyActorIds = fields.partyActorIds.filter((id) => byActor.has(id));
  const threats = fields.threats.filter((entry) => byThreat.has(entry.id));
  return {
    missingActors: fields.partyActorIds.length - partyActorIds.length,
    missingThreats: fields.threats.length - threats.length,
    keep: { name: fields.name, partyActorIds, threats },
  };
}

/** Only a new composition is a personal draft. Changes to a saved plan are
 * held separately in memory and can never replace this device's new plan. */
export function useEncounterDraft(options: {
  draftKey?: string;
  actorIds: string[];
  threats: { id: string }[];
  catalogReady: boolean;
  saved?: Encounter;
  canSave: boolean;
  busy: boolean;
}) {
  const { draftKey, actorIds, threats, catalogReady, saved, busy, canSave } = options;
  const [local, setLocal, device] = useDeviceDraft<EncounterDraft | undefined>(draftKey, undefined, validEncounterDraft,
    (value) => validEncounterDraft(value) ? value : undefined);
  const removal = useDraftDiscard(device, local, undefined);
  const [reviewed, setReviewed] = useState(!local);
  const [confirming, setConfirming] = useState(false);
  const [edit, setEdit] = useState<EncounterFields>();
  const initial = useMemo<EncounterFields>(() => ({ name: "New Encounter", partyActorIds: actorIds, threats: [] }), [actorIds]);
  const fields = (saved ? edit : local) ?? initial;
  const creating = recoverableCreateAttempt<EncounterFields>(local, initial, setLocal, canSave && !saved, busy);
  const { missingActors, missingThreats, keep } = availableEncounterChoices(fields, actorIds, threats);
  const missing = !!(missingActors || (catalogReady && missingThreats));
  const review = (!reviewed && !!local && !saved || missing) && !creating.pending;
  const locked = busy || creating.pending || review || confirming;
  const exceeds = fields.threats.length > 100 || fields.partyActorIds.length > 100;
  function change(patch: Partial<EncounterFields>) {
    if (locked) return;
    const next = { ...fields, ...patch };
    if (saved) setEdit(next);
    else {
      setReviewed(true);
      setLocal(next);
    }
  }
  function open(encounter?: Encounter) {
    setConfirming(false);
    setReviewed(!local);
    setEdit(encounter && {
      name: encounter.name, threats: encounter.threats ?? [], partyActorIds: encounter.partyActorIds ?? actorIds,
    });
  }
  function resume() {
    if (busy || !catalogReady || !review) return;
    if (missing) {
      if (saved) setEdit(keep);
      else setLocal(keep);
    }
    setReviewed(true);
  }
  const unavailable = missing && catalogReady &&
    <span>Unavailable choices · {missingActors} party {missingActors === 1 ? "member" : "members"} and {missingThreats} threat {missingThreats === 1 ? "type" : "types"}. Check the roster before continuing.</span>;
  const recovery = confirming ? <div className="encounter-draft" role="group" aria-label="Discard encounter draft">
    <span>Discard this unsaved composition on this device? Saved encounters stay at the table.</span>
    {removal.notice}
    <button type="button" className="ghost-button small" onClick={() => setConfirming(false)}>Keep draft</button>
    <button type="button" className="danger-button small" disabled={busy} onClick={() => {
      if (!removal.discard()) return;
      setReviewed(true);
      setConfirming(false);
    }}>Confirm discard</button>
  </div> : creating.pending ? <>{unavailable}{creating.notice}</> : review && <div className="encounter-draft" role="group" aria-label="Review encounter choices">
    <span>{unavailable || "Draft restored from this device. Check the party and threats before calculating difficulty."}</span>
    <button type="button" className="ghost-button small" disabled={busy || !catalogReady} onClick={resume}>
      {missing ? "Use available choices" : "Resume draft"}
    </button>
  </div>;
  const discard = !saved && local && !creating.pending && <button className="ghost-button small" type="button"
    disabled={busy || confirming} onClick={() => setConfirming(true)}>Discard draft</button>;
  const notice = exceeds ? <small role="alert">Select up to 100 party members and 100 threat types.</small>
    : !saved && draftKey && !review && !confirming && (local && !validEncounterDraft(local)
      ? <small role="status">Autosave paused. Use plain text without links.</small>
      : <DeviceDraftNotice status={device.status} />);
  return { fields, locked, open, change, recovery, discard, notice, creating, hasLocal: !!local,
    ready: catalogReady && !confirming && !review && !missing && !exceeds };
}
