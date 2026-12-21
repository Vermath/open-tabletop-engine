import type { AreaSpellTargetRuling, AreaSpellUnit } from "@open-tabletop/api-contracts";

type Shot = NonNullable<AreaSpellTargetRuling["strikes"]>[number];
type Props = {
  label: string;
  count: number;
  unit: AreaSpellUnit;
  current: Shot[];
  change(patch: Partial<AreaSpellTargetRuling>): void;
  concentrating: boolean;
};

/** Manual values belong to one labelled attack. Empty fields deliberately
 * hand control back to the original dice kept for this cast. */
export function StrikeInputs({ label, count, unit, current, change, concentrating }: Props) {
  return <>{Array.from({ length: count }, (_, offset) => {
    const index = offset + 1;
    const shot: Shot = current.find(row => row.index === index) ?? { index };
    const update = (patch: Partial<Shot>) => {
      const rest = current.filter(row => row.index !== index);
      const next = { ...shot, ...patch };
      if (next.natural !== undefined || next.total !== undefined || next.damage !== undefined || next.concentration) rest.push(next);
      change({ strikes: rest });
    };
    const title = label + " · " + unit + " " + index;
    return <section key={index}>
      {count > 1 && <strong>{unit} {index}</strong>}
      {unit !== "dart" && <div className="spell-buttons">
        <label>Natural d20
          <input aria-label={"Natural d20 for " + title} min={1} max={20} type="number" value={shot.natural ?? ""}
            placeholder="Roll" onChange={e => update({ natural: e.target.value === "" ? undefined : e.target.valueAsNumber })} />
        </label>
        <label>Attack total
          <input aria-label={"Attack total for " + title} min={-999} max={9999} type="number" value={shot.total ?? ""}
            placeholder="Roll" onChange={e => update({ total: e.target.value === "" ? undefined : e.target.valueAsNumber })} />
        </label>
      </div>}
      <label>{unit === "dart" ? "Dart damage" : "Damage if hit"} · before defenses
        <input aria-label={"Damage for " + title} min={0} max={9999} type="number" value={shot.damage ?? ""}
          placeholder="Automatic" onChange={e => update({ damage: e.target.value === "" ? undefined : e.target.valueAsNumber })} />
      </label>
      {concentrating && <label>Concentration
        <select aria-label={"Concentration for " + title} value={shot.concentration ?? ""}
          onChange={e => update({ concentration: (e.target.value || undefined) as Shot["concentration"] })}>
          <option value="">Check if needed</option>
          <option value="success">Held</option>
          <option value="failure">Broken</option>
        </select>
      </label>}
    </section>;
  })}</>;
}
