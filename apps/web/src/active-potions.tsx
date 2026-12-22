import { dnd5ePotionEffect, type Dnd5eEndPotionEffect } from "@open-tabletop/api-contracts/dnd-gear";
import { dndSpellBoostSummary, dndSpellEffect } from "@open-tabletop/api-contracts/dnd-spell-effects";
import type { Actor, Combat } from "@open-tabletop/core";
import { useEffect, useRef, useState } from "react";
import { apiGet, apiPatch } from "./api.js";
import { errorMessage, recordValue } from "./sheet-format.js";
import { isStaleWriteError, mutationReceipt, opaqueMutationKey } from "./shared-mutation.js";
import "./consumable-controls.css";

interface Props {
  actor: Actor;
  userId: string;
  combat?: Combat;
  canUpdate: boolean;
  onUpdated?(actor: Actor): void;
  onTrackerChange?(): Promise<unknown>;
}

/** A recipient keeps their effect even when the giver uses up the stack.
 * Spells stay on the sheet of the creature they help or hinder. */
export function ActivePotions({ actor, userId, combat, canUpdate, onUpdated, onTrackerChange }: Props) {
  const [reviewing, review] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => pending.current?.abort(), []);

  const rows = recordValue(actor.data.rulesEngine).activeEffects;
  const potions = Array.isArray(rows) ? rows.map(dnd5ePotionEffect).filter(effect => !!effect) : [];
  const spells = Array.isArray(rows) ? rows.map(dndSpellEffect).filter(effect => !!effect) : [];
  if (actor.systemId !== "dnd-5e-srd" || !potions.length && !spells.length) return null;
  const effects = [
    ...potions.map(potion => ({ ...potion, concentration: false })),
    ...spells.map(spell => ({ ...spell, benefit: dndSpellBoostSummary(spell), combatId: combat?.id })),
  ];
  const title = !spells.length ? "Active potions" : potions.length ? "Active effects" : "Active spells";

  async function end(id: string) {
    if (pending.current || !canUpdate || !onUpdated || reviewing !== id) return;
    const controller = pending.current = new AbortController();
    const { signal } = controller;
    const path = "/api/v1/actors/" + encodeURIComponent(actor.id);
    const drink = potions.find(row => row.id === id);
    const endPotionEffect: Dnd5eEndPotionEffect = {
      id, expectedUserId: userId, confirm: true,
      ...(drink?.srdPotionId === "potion-of-invisibility" && combat?.active && combat.id === drink.combatId &&
        { expectedCombatUpdatedAt: combat.updatedAt }),
    };
    const body = { endPotionEffect, expectedUpdatedAt: actor.updatedAt };
    setBusy(true);
    setError("");
    try {
      const receipt = await mutationReceipt(onReplay => apiPatch<Actor>(path, body, {
        signal, onReplay, idempotencyKey: opaqueMutationKey("end-potion", [actor.campaignId, actor.id, body]),
      }));
      const next = receipt.replayed ? await apiGet<Actor>(path, { signal }) : receipt.value;
      if (!signal.aborted && next.campaignId === actor.campaignId && next.id === actor.id) {
        onUpdated(next);
        if (endPotionEffect.expectedCombatUpdatedAt) await onTrackerChange?.();
      }
    } catch (cause) {
      if (signal.aborted) return;
      if (isStaleWriteError(cause)) {
        review(undefined);
        setError("The sheet changed. Refresh before ending this effect.");
        const next = await apiGet<Actor>(path, { signal }).catch(() => undefined);
        if (!signal.aborted && next?.campaignId === actor.campaignId && next.id === actor.id) onUpdated(next);
      } else setError(errorMessage(cause));
    } finally {
      if (!signal.aborted) setBusy(false);
      pending.current = undefined;
    }
  }

  return <section className="dose-controls" aria-label={title} aria-busy={busy}>
    <strong>{title}</strong>
    {effects.map(({ id, name, benefit, duration, expiresAtRound, combatId, concentration }) => (
      <div key={id} className="dose-active">
        <span>{name}</span>
        <small>{[benefit, concentration && "Concentration", duration].filter(Boolean).join(" · ")}{combat?.active && combat.id === combatId && expiresAtRound ? " · Until round " + expiresAtRound : ""}</small>
        {concentration ? <small>Ends when the caster stops concentrating.</small> : canUpdate && onUpdated && (reviewing === id ? <>
          <span>{potions.some(potion => potion.id === id) ? "End this effect now? The dose and action stay spent."
            : "End this spell now? The spell slot stays spent."}</span>
          <div className="button-row">
            <button className="ghost-button small" type="button" disabled={busy} onClick={() => { review(undefined); setError(""); }}>Keep effect</button>
            <button className="primary-button small" type="button" disabled={busy} onClick={() => void end(id)}>Confirm end</button>
          </div>
        </> : <button className="ghost-button small" type="button" disabled={busy} aria-label={"End effect of " + name + " · " + benefit}
          onClick={() => { setError(""); review(id); }}>End effect</button>)}
      </div>
    ))}
    <small>{potions.length ? "Potions end on a rest. " : "Spells of 8 hours or less end on a long rest. "}{canUpdate && onUpdated ? "End it here if time has passed or a rule ends it early." : "Ask the owner or GM to end it early."}</small>
    {error && <small role="alert">{error}</small>}
  </section>;
}
