import type { Actor } from "@open-tabletop/core";
import { useEffect, useRef, useState } from "react";
import { t } from "./i18n.js";
import { apiGet, apiPatch } from "./api.js";
import { errorMessage, recordValue } from "./sheet-format.js";
import { mutationReceipt, opaqueMutationKey } from "./shared-mutation.js";

interface Props {
  actor: Actor;
  userId: string;
  update: unknown;
  onUpdated(actor: Actor): void;
}

function names(values: unknown) {
  return Array.isArray(values) ? values.filter(value => typeof value === "string").join(", ") : "";
}

/** The server computes the replacement again against the reviewed revision. */
export function MonsterDefenseReview({ actor, userId, update, onUpdated }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => pending.current?.abort(), []);
  const proposal = recordValue(update);
  const defenses = recordValue(proposal.damageDefenses);
  const changes = [
    [t("Condition immunities"), names(proposal.conditionImmunities)],
    [t("Damage immunities"), names(defenses.immunity)],
    [t("Resistances"), names(defenses.resistance)],
    [t("Vulnerabilities"), names(defenses.vulnerability)],
  ].filter(([, values]) => values);
  if (!changes.length) return null;

  async function apply() {
    if (pending.current) return;
    const { signal } = pending.current = new AbortController();
    const path = "/api/v1/actors/" + encodeURIComponent(actor.id);
    const body = { expectedUpdatedAt: actor.updatedAt, refreshMonsterDefenses: { expectedUserId: userId, confirm: true } };
    setBusy(true);
    setError("");
    try {
      const receipt = await mutationReceipt(onReplay => apiPatch<Actor>(path, body, {
        signal, onReplay, idempotencyKey: opaqueMutationKey("monster-defenses", [actor.campaignId, actor.id, body]),
      }));
      const next = receipt.replayed ? await apiGet<Actor>(path, { signal }) : receipt.value;
      if (!signal.aborted && next.campaignId === actor.campaignId && next.id === actor.id) onUpdated(next);
    } catch (cause) {
      if (!signal.aborted) setError(errorMessage(cause));
    } finally {
      if (!signal.aborted) setBusy(false);
      pending.current = undefined;
    }
  }

  return <details className="actor-maintenance-disclosure">
    <summary>{t("Review SRD defenses")}</summary>
    <div className="actor-maintenance-body" aria-busy={busy}>
      <span>{t("Replace the stock defenses for {0} with these SRD 5.2.1 values. Current HP, conditions, equipment and other edits stay in place.", actor.name)}</span>
      {changes.map(([label, values]) => <div key={label}><strong>{label}</strong> · {values}</div>)}
      <button type="button" className="primary-button small" disabled={busy} onClick={() => void apply()}>
        {busy ? t("Updating…") : t("Update defenses")}
      </button>
      {error && <small role="alert">{error}</small>}
    </div>
  </details>;
}
