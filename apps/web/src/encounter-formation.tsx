import { wallBlocksMovement, type Scene, type Token } from "@open-tabletop/core";
import { useId } from "react";
import type { EncounterStagingPlan, Formation } from "./encounter-staging.js";
import "./encounter-formation.css";

const regions = ["Northwest", "North", "Northeast", "West", "Center", "East", "Southwest", "South", "Southeast"];
const marks = regions.map((name, index) => ({ name, anchor: { x: (index % 3 + 0.5) / 3, y: (Math.floor(index / 3) + 0.5) / 3 } }));

export function EncounterFormation({ scene, tokens, plan, formation, change, disabled }: {
  scene: Scene; tokens: Token[]; plan: EncounterStagingPlan; formation: Formation; change(value: Formation): void; disabled: boolean;
}) {
  const inputId = useId();
  const reused = new Set(plan.placed.map((token) => token.id));
  const additions = plan.input.placements;
  const adjustable = !plan.recovering && (Boolean(plan.problem) || additions.length > 0);
  const anchor = marks.find((mark) => mark.anchor.x === formation.anchor.x && mark.anchor.y === formation.anchor.y);
  const visible = tokens.filter((token) => token.sceneId === scene.id && token.layer !== "map");
  const summary = plan.recovering ? "Recover the previous request before staging again."
    : plan.problem ?? (additions.length ? additions.length + " new · " + reused.size + " already on scene"
      : "All " + reused.size + " already on scene. Ready to review.");
  return <section className="encounter-formation" aria-label="Formation preview">
    <strong>{scene.name}</strong>
    <span aria-live="polite" className={plan.problem ? "creator-error" : undefined}>{summary}</span>
    <div className="formation-map">
      <svg viewBox={"0 0 " + scene.width + " " + scene.height} preserveAspectRatio="none"
        role="img" aria-label={"Scene diagram · " + summary}>
        {scene.walls.map((wall) => <line key={wall.id} x1={wall.x1} y1={wall.y1} x2={wall.x2} y2={wall.y2}
          className={wallBlocksMovement(wall) ? "solid" : "open"} vectorEffect="non-scaling-stroke" />)}
        {visible.map((token) => <rect key={token.id} x={token.x} y={token.y} width={token.width} height={token.height}
          rx={token.width / 4} className={reused.has(token.id) ? "ready" : "occupied"} />)}
        {additions.map(({ x, y, width, height, name }, index) =>
          <ellipse key={index} cx={x + width / 2} cy={y + height / 2} rx={width * 0.46} ry={height * 0.46}
            className="proposed" vectorEffect="non-scaling-stroke"><title>{name}</title></ellipse>)}
      </svg>
      {adjustable && <div className="formation-regions" role="radiogroup" aria-label="Formation center">
        {marks.map((mark) => <input type="radio" key={mark.name} name={inputId} checked={mark === anchor} disabled={disabled}
          aria-label={mark.name} title={mark.name} onChange={() => change({ ...formation, anchor: mark.anchor })} />)}
      </div>}
    </div>
    <div className="formation-key" aria-label="Diagram legend">
      <span className="proposed">New</span><span className="ready">Linked</span><span className="occupied">Occupied</span>
    </div>
    {adjustable && <>
      <small>Pick a map region · {anchor?.name}</small>
      <div className="formation-shapes" role="group" aria-label="Formation">
        {(["block", "rank", "column"] as const).map((shape) => <button key={shape} type="button" disabled={disabled}
          aria-pressed={shape === formation.shape} onClick={() => change({ ...formation, shape })}>
          {shape === "block" ? "Group" : shape === "rank" ? "Row" : "Column"}
        </button>)}
      </div>
      <label><input type="checkbox" checked={formation.layer === "gm"} disabled={disabled}
        onChange={(event) => change({ ...formation, layer: event.target.checked ? "gm" : "player" })} />
        Place new monsters on GM layer</label>
    </>}
    {!!additions.length && <small>{additions[0]?.layer === "gm"
      ? "New tokens stay hidden from players." : "Players may see new tokens on the player layer."}</small>}
    {plan.excluded > 0 && <small>{plan.excluded} other linked {plan.excluded === 1 ? "token stays" : "tokens stay"} on scene outside this roster.</small>}
  </section>;
}
