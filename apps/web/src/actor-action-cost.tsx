import { Sparkles } from "lucide-react";
import { useId } from "react";
import type { ActorResourcePlan } from "./actor-action-resources.js";
import "./actor-action-cost.css";

export function ActorActionCost({ plan, consume, disabled, onChange }: {
  plan: ActorResourcePlan;
  consume: boolean;
  disabled: boolean;
  onChange(value: string): void;
}) {
  const hint = useId();
  const { control, problem } = plan;
  if (!control) return null;
  const pool = control.kind === "points" ? control.pool : control.kind === "cast" ? control.selected.pool : undefined;
  const points = control.kind === "points";
  const after = pool && !problem && consume ? Math.max(0, pool.current - (plan.input.resourceAmount ?? 1)) : undefined;
  const shortfall = consume && pool !== undefined && pool.current < (plan.input.resourceAmount ?? 1);
  return <div className="actor-action-cost">
    <div className="actor-cost-heading">
      <Sparkles size={15} aria-hidden="true" />
      <strong>{control.kind === "fixed" ? control.label : points ? "Lay on Hands" : "Casting resource"}</strong>
      {plan.concentration && <small>Concentration</small>}
    </div>
    {control.kind === "cast" && (
      <select value={control.selected.value} onChange={(event) => onChange(event.currentTarget.value)}
        aria-label="Spell slot or feature" aria-describedby={hint} aria-invalid={Boolean(problem)} disabled={disabled}>
        {!control.selected.value && <option value="" disabled>Choose a resource</option>}
        {control.choices.map((choice) => (
          <option key={choice.value} value={choice.value} disabled={consume && choice.pool?.current === 0}>
            {choice.label}{choice.pool ? " · " + choice.pool.current + "/" + choice.pool.max + " left" : ""}
          </option>
        ))}
      </select>
    )}
    {control.kind === "points" && (
      <label className="actor-cost-points">
        <span>Healing points</span>
        <input type="number" inputMode="numeric" aria-label="Lay on Hands points" aria-invalid={Boolean(problem)}
          aria-describedby={hint} min={1} step={1} max={control.max} value={control.value} disabled={disabled}
          onChange={(event) => onChange(event.currentTarget.value)} />
      </label>
    )}
    {plan.input.ritualCast ? (
      <div id={hint} className="actor-cost-hint" role="status">Allow 10 extra minutes. Check material costs with the GM.</div>
    ) : control.kind !== "fixed" && (
      <div id={hint} className="actor-cost-hint" role="status">
        {problem ? <span className="actor-cost-warning">{problem}</span>
          : !consume ? <span>Resource use is off. No points or slots will be spent.</span>
          : shortfall ? <span className="actor-cost-warning">Nothing left in this pool.</span>
          : pool && after !== undefined ? <>
            {pool.max <= 10 && <span className="actor-cost-pips" aria-hidden="true">
              {Array.from({ length: pool.max }, (_, i) => (
                <i key={i} data-state={i < after ? "kept" : i < pool.current ? "spent" : "empty"} />
              ))}
            </span>}
            <span>{pool.current}/{pool.max} now · {after} after use</span>
          </> : <span>The preview checks availability.</span>}
      </div>
    )}
  </div>;
}
