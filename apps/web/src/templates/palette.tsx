import type { Scene, SceneTemplateShape } from "@open-tabletop/core";
import { Flame, Snowflake, Zap } from "lucide-react";
import type { ReactNode } from "react";
import { titleCaseLabel } from "../sheet-format.js";
import { blankTemplate, examples, hasUnmodeledMixedDamageType, templateSaveAbilities, type TemplateBrush } from "./aim.js";
import "./template.css";

const tools = [
  { name: "Burst", Icon: Flame, detail: "Circle" },
  { name: "Frost", Icon: Snowflake, detail: "Cone" },
  { name: "Bolt", Icon: Zap, detail: "Line" },
] as const;

export function TemplatePalette({ scene, brush, change, picker, replace = change }: {
  scene: Scene;
  brush: TemplateBrush;
  change(next: TemplateBrush): void;
  replace?(next: TemplateBrush): void;
  picker?: ReactNode;
}) {
  const grid = scene.gridType !== "gridless";
  const unit = grid ? "ft" : "px";
  const update = (fields: Partial<TemplateBrush>) => change({ ...brush, ...fields });
  return <section className="template-controls" aria-label="Aim a template">
    <div className="template-presets" role="group" aria-label="Template examples">
      {tools.map(({ name, Icon, detail }) => {
        const example = examples[name];
        const distance = grid ? example.distance : name === "Bolt" ? "180" : "90";
        return <button className="ghost-button" type="button" key={name} aria-label={name}
          title={detail + " · " + distance + " " + unit + " · " + example.formula + " " + example.damage + " · DC " + example.dc}
          onClick={() => replace({ ...example, distance })}>
          <span><Icon color={example.color} size={15} />{name}</span>
          <small>{detail} · {distance} {unit}</small>
        </button>;
      })}
    </div>
    {picker}
    <div className="template-fields">
      <label>Shape<select aria-label="Template shape" value={brush.shape} onChange={(event) => update({ shape: event.target.value as SceneTemplateShape })}>
        <option value="circle">Circle</option>
        <option value="line">Line</option>
        <option value="cone">Cone</option>
      </select></label>
      <label>{brush.shape === "circle" ? "Radius" : "Length"} ({unit})
        <input aria-label="Template distance" type="number" min={0} step="any" placeholder="Drag to size"
          value={brush.distance} onChange={(e) => update({ distance: e.target.value })} />
      </label>
      <label>Save<select aria-label="Template save ability" value={brush.ability} onChange={(event) => update({ ability: event.target.value })}>
        <option value="none">No save</option>
        {templateSaveAbilities.map((ability) => <option key={ability} value={ability}>{titleCaseLabel(ability)}</option>)}
      </select></label>
      <label>Save DC<input aria-label="Template save DC" type="number" min={1} max={40} value={brush.dc} placeholder="Optional" onChange={(e) => update({ dc: e.target.value })} /></label>
      <label>Damage<input aria-label="Template damage formula" value={brush.formula} placeholder="e.g. 3d6" maxLength={48} onChange={(e) => update({ formula: e.target.value })} /></label>
      <label>Type<input aria-label="Template damage type" value={brush.damage} placeholder="e.g. fire" maxLength={24} onChange={(e) => update({ damage: e.target.value })} /></label>
    </div>
    <div className="template-options">
      {grid ? <label className="inline-check"><input type="checkbox" checked={brush.snap} onChange={(e) => update({ snap: e.target.checked })} />
        <span>{Number(brush.distance) > 0 ? "Snap origin to grid" : "Snap templates to grid"}</span>
      </label> : <span>Map pixels · no snapping</span>}
      <button type="button" className="ghost-button small" onClick={() => replace(blankTemplate)}>Reset</button>
    </div>
    {hasUnmodeledMixedDamageType(brush.damage) && <p role="alert">Resolve mixed damage manually. You can still roll the total.</p>}
    <p>{Number(brush.distance) > 0
      ? brush.shape === "circle" ? "Tap the centre to place. Clear the radius to drag freely." : "Drag to aim. The map edge limits reach. Clear the length to drag freely."
      : "Drag to size. The rings show which figures overlap. Check cover before resolving."}</p>
  </section>;
}
