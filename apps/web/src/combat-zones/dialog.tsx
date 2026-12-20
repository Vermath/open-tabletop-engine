import { Radar, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CastTable } from "../area-spells/types.js";
import "../area-spells/spell.css";

interface Props { table: CastTable; annotationId?: string; close(): void }

export default function CombatZoneDialog({ table, annotationId, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const zones = table.snapshot.combatZones?.filter(row => row.review) ?? [];
  const [selected, select] = useState(() => annotationId
    ? zones.find(row => row.review?.source.kind === "hazard" && row.review.source.annotationId === annotationId)?.id
    : (zones.find(row => row.review?.pending.length) ?? zones[0])?.id);
  const zone = zones.find(row => row.id === selected);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return createPortal(<dialog ref={dialog} className="spell-dialog" aria-label="Watched areas" aria-modal="true"
    onCancel={event => { event.preventDefault(); close(); }} onKeyDown={event => event.stopPropagation()}>
    <header>
      <Radar size={20} aria-hidden="true" /><h2>Watched areas</h2>
      {zones.length > 0 && <select aria-label="Watched area" value={selected ?? ""} onChange={event => select(event.target.value)}>
        {!zone && <option value={selected ?? ""}>Choose an area</option>}
        {zones.map(row => <option key={row.id} value={row.id}>{row.review!.label} · {row.review!.pending.length}</option>)}
      </select>}
      <button className="icon-button" type="button" aria-label="Close watched areas" onClick={close}><X size={17} /></button>
    </header>
    <div className="spell-page">
      <p role="status">{zone?.review ? zone.review.label : "This area is no longer watched."}</p>
      <p>Live watches and pending saves stay on this table. Re-arm template hazards after moving a game to another server.</p>
    </div>
  </dialog>, document.body);
}
