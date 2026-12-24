import type { CombatZoneCommand, CombatZoneReceipt, CombatZoneReview } from "@open-tabletop/api-contracts";
import { Radar, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SpellOutcome } from "../area-spells/outcome.js";
import type { CastTable } from "../area-spells/types.js";
import { useRulesReviewCommand } from "../use-rules-review-command.js";
import { Watch, WatchTemplateForm } from "./watch.js";
import "../area-spells/spell.css";

interface Props { table: CastTable; annotationId?: string; close(): void }

const feedback: Record<CombatZoneReceipt["status"], string> = {
  armed: "Watching this area.", disarmed: "Done. This area no longer asks for anything.",
  updated: "Visibility updated.", moved: "Beam moved. One Magic action spent.",
  skipped: "Contact skipped. No damage applied.", reviewed: "Results ready to check.", applied: "Results applied.",
};

export default function CombatZoneDialog({ table, annotationId, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { snapshot, seat } = table;
  const zones = snapshot.combatZones?.filter(row => row.review) ?? [];
  const [selected, select] = useState(() => annotationId
    ? zones.find(row => row.review?.source.kind === "hazard" && row.review.source.annotationId === annotationId)?.id
    : (zones.find(row => row.review?.pending.length) ?? zones[0])?.id);
  const [last, setLast] = useState<{ receipt: CombatZoneReceipt; review?: CombatZoneReview }>();
  const zone = zones.find(row => row.id === selected);
  const combat = snapshot.combats.find(row => row.campaignId === seat.campaignId && row.active);
  const scene = zone ? snapshot.scenes.find(row => row.id === zone.sceneId) : table.scene;
  const area = !selected && scene?.annotations.find(row => row.id === annotationId && row.kind === "template");
  const name = (actorId: string) => snapshot.actors.find(row =>
    row.campaignId === seat.campaignId && row.id === actorId)?.name ?? "Unknown character";

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const { send, busy, error, setError } = useRulesReviewCommand<CombatZoneCommand, CombatZoneReceipt>(table, "combat-zones", receipt => {
    setLast({ receipt, review: zone?.review });
    select(receipt.id);
  });
  const applied = last?.receipt.status === "applied" ? last.receipt.result : undefined;
  const done = last?.receipt.status === "disarmed" || applied;
  const first = last?.review?.pending[0];
  const next = zones.find(row => row.review?.pending.length);
  return createPortal(<dialog ref={dialog} className="spell-dialog" aria-label="Watched areas" aria-modal="true"
    onCancel={event => { event.preventDefault(); close(); }} onKeyDown={event => event.stopPropagation()}>
    <header>
      <Radar size={20} aria-hidden="true" /><h2>Watched areas</h2>
      {!busy && !done && !area && (zones.length > 1 || !zone && zones.length > 0) &&
        <select aria-label="Watched area" value={selected ?? ""} onChange={event => {
          select(event.target.value);
          setError("");
          setLast(undefined);
        }}>
          {!zone && <option value={selected ?? ""}>Choose an area</option>}
          {zones.map(row => <option key={row.id} value={row.id}>{row.review!.label} · {row.review!.pending.length}</option>)}
        </select>}
      <button className="icon-button" type="button" aria-label="Close watched areas" onClick={close}><X size={17} /></button>
    </header>
    {error && <p role="alert">{error}</p>}
    {busy ? <p role="status">Updating area…</p> : last && !error && <p role="status">{feedback[last.receipt.status]}</p>}
    {done ? <div className="spell-page">
      {applied && last?.review && first && <>
        <h3><bdi>{last.review.label}</bdi></h3>
        <SpellOutcome result={applied} review={{ targets: first.targets, damageType: last.review.damageType, formula: last.review.formula }} applied name={name} />
        {last.receipt.undo && <small>Undo is available from the tabletop.</small>}
      </>}
      {next && !busy && <button type="button" className="ghost-button" onClick={() => {
        select(next.id);
        setLast(undefined);
      }}>Next contact</button>}
      <button type="button" className="primary-button" onClick={close}>Back to table</button>
    </div> : combat && scene && area ? <div className="spell-page">
      <WatchTemplateForm area={area} scene={scene} combat={combat} send={send} busy={busy} />
    </div> : combat && scene && zone?.review && zone.review.combatId === combat.id ?
      <Watch key={zone.id} scene={scene} combat={combat} review={zone.review} point={zone.point} spell={zone.spell} table={table} name={name}
        version={{ id: zone.id, expectedUpdatedAt: zone.review.updatedAt,
          expectedCombatUpdatedAt: combat.updatedAt, expectedSceneUpdatedAt: scene.updatedAt }} busy={busy} send={send} />
    : !busy && <p role="status">The area or its combat is no longer available.</p>}
  </dialog>, document.body);
}
