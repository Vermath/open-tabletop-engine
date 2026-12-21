import type { Actor, Combat } from "@open-tabletop/core";
import { useState } from "react";
import { verifyDiceRoll, type DiceRollVerification } from "./api.js";
import { combatTurnCombatant } from "./combat-order.js";
import { recordValue, stringValue } from "./sheet-format.js";

export function matchesRechargeDie(result: DiceRollVerification, rollId: string, total: number): boolean {
  return result.verified && result.rollId === rollId && result.formula === "1d6" &&
    result.expected.total === total && result.recomputed?.total === total;
}

function VerifyDie({ campaignId, label, rollId, total }: { campaignId: string; label: string; rollId: string; total: number }) {
  const [state, setState] = useState<"idle" | "pending" | "failed" | "verified">("idle");
  async function verify() {
    setState("pending");
    try {
      const result = await verifyDiceRoll(campaignId, rollId);
      setState(matchesRechargeDie(result, rollId, total) ? "verified" : "failed");
    } catch {
      setState("failed");
    }
  }
  return <div role="status">
    {state === "failed" && <p>Could not verify this die.</p>}
    {state === "verified" ? "Die verified" :
      <button type="button" className="ghost-button small" aria-label={"Verify " + label + " recharge"}
        disabled={state === "pending"} onClick={() => void verify()}>
        {state === "pending" ? "Verifying…" : state === "failed" ? "Retry" : "Verify die"}
      </button>}
  </div>;
}

export function MonsterRecharge({ combat, actor }: { combat: Combat; actor?: Actor }) {
  const active = combatTurnCombatant(combat, "current");
  if (!actor || actor.systemId !== "dnd-5e-srd" || actor.campaignId !== combat.campaignId ||
      !combat.active || active?.actorId !== actor.id || active.defeated) return null;
  const ledger = recordValue(recordValue(actor.data.rulesEngine).recharge);
  const rows = Object.values(ledger).flatMap(value => {
    const entry = recordValue(value);
    const check = recordValue(entry.turnCheck);
    const { total, succeeded } = check;
    const label = stringValue(check.label);
    const rollId = stringValue(check.rollId);
    const range = stringValue(entry.recharge);
    if (check.combatId !== combat.id || check.round !== combat.round || !rollId || !label || !range ||
        typeof succeeded !== "boolean" || typeof total !== "number" || !Number.isInteger(total) || total < 1 || total > 6) return [];
    return <article className="operator-item admin-item" key={JSON.stringify([actor.campaignId, rollId, total])}>
      <div>
        <strong>{label} · Recharge {range}</strong>
        <p>Rolled {total} on 1d6 · {succeeded ? "Recharged" : "Did not recharge"}
          {succeeded && entry.available === false ? " · Used again" : null}</p>
        {typeof check.tableRoll === "number" && <p>GM table roll · {check.tableRoll} · Recharged and spent</p>}
      </div>
      <VerifyDie campaignId={actor.campaignId} label={label} rollId={rollId} total={total} />
    </article>;
  });
  return rows.length ? <section className="admin-list" aria-label="Monster recharge">{rows}</section> : null;
}
