import type {
  Actor, Combat, CombatLegendaryActionPrompt, Dnd5eSrdLegendaryActionUse, DndLegendaryTarget, Token,
} from "@open-tabletop/core";
import { useState } from "react";
import type { EndConcentration } from "./concentration-review.js";
import type { LegendaryChoices } from "./legendary-action-client.js";
import { recordValue } from "./sheet-format.js";
import { TypedDamageCard, type TypedDamageApplyResult } from "./typed-damage-card.js";

export function legendaryTargets(combat: Combat, sourceId: string, actors: Actor[]) {
  const ids = new Set(combat.combatants.filter((row) => !row.defeated).map((row) => row.actorId));
  return actors.filter((actor) => actor.id !== sourceId && actor.systemId === "dnd-5e-srd" &&
    actor.campaignId === combat.campaignId && ids.has(actor.id) && !("redacted" in actor && actor.redacted === true));
}

export function LegendaryChoicesEditor({ prompt, option, targets, choices, change, disabled }: {
  prompt: CombatLegendaryActionPrompt;
  option: string;
  targets: Actor[];
  choices: LegendaryChoices;
  change(value: LegendaryChoices): void;
  disabled: boolean;
}) {
  const strikes = prompt.strikes?.filter((strike) => strike.optionName === option) ?? [];
  const attack = choices.strike;
  const profile = strikes.find((strike) => strike.name === attack?.name);
  const target = targets.find((row) => row.id === attack?.targetActorId);
  return <>
    {prompt.inLairUses && <label className="check-row">
      <input type="checkbox" checked={!!choices.inLair} disabled={disabled}
        onChange={(event) => change({ ...choices, inLair: event.target.checked || undefined })} />
      <span>In lair · {prompt.inLairUses} uses per turn for this combat</span>
    </label>}
    {strikes.length > 0 && <label>
      <span>Resolve</span>
      <select disabled={disabled} value={attack?.name ?? ""} onChange={(event) => {
        const name = event.target.value;
        change({ ...choices, strike: name ? { name, mode: "normal", targetActorId: "", expectedTargetUpdatedAt: "" } : undefined });
      }}>
        <option value="">Record use only</option>
        {strikes.map((strike) => <option value={strike.name} key={strike.name}>Roll {strike.name} (+{strike.attackBonus})</option>)}
      </select>
    </label>}
    {attack && profile && <>
      <label>
        <span>Attack target</span>
        <select required disabled={disabled} value={target?.id ?? ""} onChange={(event) => {
          const selected = targets.find((row) => row.id === event.target.value);
          change({ ...choices, strike: { ...attack, targetActorId: selected?.id ?? "", expectedTargetUpdatedAt: selected?.updatedAt ?? "" } });
        }}>
          <option value="">Choose combatant</option>
          {targets.map((row) => <option key={row.id} value={row.id}>{row.name}
            {targets.some((other) => row.name === other.name && row.id !== other.id) ? " · " + row.id.slice(-6) : ""}
          </option>)}
        </select>
      </label>
      <label>
        <span>Attack roll</span>
        <select disabled={disabled} value={attack.mode}
          onChange={(event) => change({ ...choices, strike: { ...attack, mode: event.target.value as DndLegendaryTarget["mode"] } })}>
          <option value="normal">Normal</option>
          <option value="advantage">Advantage</option>
          <option value="disadvantage">Disadvantage</option>
        </select>
      </label>
      <small>{profile.range} · {profile.components.map((part) => part.formula + " " + part.damageType).join(" + ")}</small>
      <small>{profile.reminder} Check position, cover and conditions. This rolls against sheet AC for the GM. Review any damage separately.</small>
      {!!attack.targetActorId && target?.updatedAt !== attack.expectedTargetUpdatedAt &&
        <small role="alert">The target changed. Choose the combatant again.</small>}
    </>}
  </>;
}

export function LegendaryStrikeReview({ use, actors, viewerId, sceneId, tokens, canApply, onApplied, onEndConcentration, close }: {
  use: Dnd5eSrdLegendaryActionUse;
  actors: Actor[];
  viewerId: string;
  sceneId?: string;
  tokens: Token[];
  canApply: boolean;
  onApplied(value: TypedDamageApplyResult): void;
  onEndConcentration?: EndConcentration;
  close(): void;
}) {
  const [pending, setPending] = useState(false);
  const strike = use.strike;
  const target = actors.find((row) => row.id === strike?.targetActorId);
  if (!strike || !target || ("redacted" in target && target.redacted === true)) return null;
  const { dice, attackBonus, total, armorClass, hit, criticalHit, components } = strike;
  const result = criticalHit ? "Critical hit" : hit ? "Hit" : "Miss";
  return <article className="operator-item admin-item" aria-label="Legendary attack result">
    <div className="combatant-header">
      <strong>{use.optionName} · {strike.name} against {target.name}</strong>
      <span className="status-pill">{result}</span>
    </div>
    <p role="status">d20 ({dice.join(", ")}) + {attackBonus} = {total} vs AC {armorClass}</p>
    {components.length > 0 && <>
      <strong>{components.map((part) => part.amount + " " + part.damageType + " (" + part.formula + ")").join(" + ")}</strong>
      <small>No HP changed yet. Use the review below before moving on.</small>
      <TypedDamageCard campaignId={target.campaignId} actor={target} actors={actors}
        scope={{ viewerId, sceneId, tokens, manageAll: canApply }}
        prefill={{ kind: "legendary", criticalHit, components, amount: components.reduce((sum, part) => sum + part.amount, 0) }}
        onPendingChange={setPending} canApply={canApply} onApplied={(result) => { close(); onApplied(result); }}
        onEndConcentration={onEndConcentration} />
    </>}
    <button type="button" className="ghost-button small" disabled={pending} onClick={close}>
      {hit ? "Close without applying damage" : "Close result"}
    </button>
  </article>;
}

// Recover the GM's roll in the audit even if the tab closed before the
// response arrived. History is informational and never reapplies damage.
export function legendaryAuditLabel(use: Record<string, unknown>, actors: Actor[]): string {
  const strike = recordValue(use.strike);
  const name = (id: unknown) => actors.find((actor) => actor.id === id)?.name;
  const parts = [
    typeof use.round === "number" ? "Round " + use.round : undefined,
    name(use.actorId),
    typeof use.optionName === "string" ? use.optionName : undefined,
    typeof use.remainingUses === "number" ? use.remainingUses + " left" : undefined,
  ];
  if (typeof strike.total === "number" && typeof strike.armorClass === "number") {
    parts.push(name(strike.targetActorId), strike.total + " vs AC " + strike.armorClass,
      strike.criticalHit ? "Critical hit" : strike.hit ? "Hit" : "Miss");
    if (Array.isArray(strike.components)) {
      for (const part of strike.components.map(recordValue)) {
        if (typeof part.amount === "number" && typeof part.damageType === "string") parts.push(part.amount + " " + part.damageType);
      }
    }
  }
  return parts.filter(Boolean).join(" · ");
}
