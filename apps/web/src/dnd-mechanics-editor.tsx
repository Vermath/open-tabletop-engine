import "./table-rules.css";
import { homebrewDamageTypes } from "@open-tabletop/api-contracts/dnd-homebrew";
import { dndAreaShapes, dndMechanicConditions, dndResourceKey, dndZoneTriggers } from "@open-tabletop/api-contracts/dnd-mechanics";
import { gameRuleEvents, ruleEventNames, type GameRuleEvent, type RuleProgram } from "@open-tabletop/api-contracts/table-rules";
import { dnd5eAbilities } from "@open-tabletop/api-contracts/domain-types";
import { useState, type ReactNode } from "react";
import {
  CheckboxField, Choices, NumberField, OptionalNumber, SelectField, TextField, choices, numberValue, object, text, title, type Option,
} from "./dnd-homebrew-controls.js";
import { featureLines, mechanicLines } from "./dnd-mechanics-text.js";
import { RuleProgramEditor } from "./table-rule-blocks.js";
import { newProgram } from "./table-rule-program.js";

type Fields = Record<string, unknown>;
type Change = (next: Fields | undefined) => void;
/** A campaign monster that a spell or feature may call. */
export interface CreatureChoice { name: string; statBlock: Fields }

const damageTypes = choices(...homebrewDamageTypes);
const conditions = choices(...dndMechanicConditions);
const abilities = choices(...dnd5eAbilities);
const strings = (value: unknown) => Array.isArray(value) ? value.filter((row): row is string => typeof row === "string") : [];
const rows = (value: unknown) => Array.isArray(value) ? value.map(object) : [];
const poolName = (key: string) => title(key.replace(/([a-z])([A-Z])/g, "$1-$2"));
const recovery: Option[] = [{ value: "long", label: "Long rest" }, { value: "short", label: "Short or long rest" }, { value: "none", label: "Never by itself" }];
const modes: Option[] = [{ value: "", label: "No change" }, { value: "advantage", label: "Advantage" }, { value: "disadvantage", label: "Disadvantage" }];
const dieOptions: Option[] = [{ value: "", label: "None" }, ...["1d4", "1d6", "1d8", "1d10", "1d12", "-1d4", "-1d6"].map((die) => ({ value: die, label: die.startsWith("-") ? die : "+" + die }))];

/** Leave out what the form cleared, so an untouched part never reaches the rules check. */
function put(data: Fields, key: string, value: unknown): Fields {
  const { [key]: _old, ...rest } = data;
  const nothing = value === undefined || value === "" || value === false || (Array.isArray(value) && !value.length);
  return nothing ? rest : { ...rest, [key]: value };
}

function Section({ title, open, summary, children }: { title: string; open: boolean; summary?: string; children: ReactNode }) {
  // Open once for filled-in parts. Clearing the last field must not fold it up under someone.
  const [start] = useState(open);
  return <details className="homebrew-part" open={start || undefined}>
    <summary>{title}{summary && <small>{summary}</small>}</summary>
    <div className="homebrew-part-body">{children}</div>
  </details>;
}

function BoostFields({ value, change, passive = false }: { value: unknown; change(next: unknown): void; passive?: boolean }) {
  const boost = object(value);
  const set = (key: string, next: unknown) => {
    const result = put(boost, key, next);
    change(Object.keys(result).length ? result : undefined);
  };
  const number = (key: string, label: string, min: number, max: number) =>
    <OptionalNumber label={label} value={boost[key]} min={min} max={max} change={(next) => set(key, next || undefined)} />;
  const pick = (key: string, label: string, options: Option[]) =>
    <SelectField label={label} value={text(boost[key])} options={options} onChange={(next) => set(key, next)} />;
  return <fieldset>
    <legend>{passive ? "Always-on bonuses" : "Bonuses while it lasts"}</legend>
    <div className="form-grid">
      {number("armorClass", "Armor Class", -10, 10)}
      {number("speed", "Speed (feet)", -60, 120)}
      {number("saves", "All saving throws", -10, 10)}
      {pick("attackDie", "Die on attacks", dieOptions)}
      {pick("saveDie", "Die on saves", dieOptions)}
      {pick("checkDie", "Die on ability checks", dieOptions)}
      {pick("attackMode", "Own attacks", modes)}
      {pick("attacksAgainst", "Attacks against them", modes)}
    </div>
  </fieldset>;
}

function CreatureFields({ value, change, monsters }: { value: unknown; change: Change; monsters: CreatureChoice[] }) {
  const creature = object(value);
  const forms = rows(creature.forms);
  const set = (key: string, next: unknown) => change(put(creature, key, next));
  const grow = object(creature.perLevel);
  const growth = (key: string, next: unknown) => {
    const result = put({ above: 0, ...grow }, key, next);
    set("perLevel", Object.keys(result).length > 1 ? { above: 0, ...result } : undefined);
  };
  if (!value) return <button type="button" className="ghost-button small" onClick={() => change({ kind: "summon", forms: [] })}>Call or become a creature</button>;
  const changes = creature.kind === "transformation";
  const spare = monsters.filter((row) => !forms.some((form) => form.name === row.name));
  return <fieldset>
    <legend>Creature</legend>
    <SelectField label="What happens" value={text(creature.kind)} onChange={(kind) => change({ ...(kind === "transformation"
      ? put(put(creature, "ownInitiative", undefined), "command", undefined) : put(put(creature, "keepsHitPoints", undefined), "keepsEquipment", undefined)),
      kind, forms: kind === "transformation" ? forms.slice(0, 1) : forms })}
      options={[{ value: "summon", label: "Calls it for a while" }, { value: "companion", label: "Calls it until dismissed" }, { value: "transformation", label: "User becomes it" }]} />
    {forms.map((form, index) => <div className="row-actions" key={text(form.name)}>
      <span>{text(form.name)} · AC {String(object(form.statBlock).armorClass)} · {String(object(form.statBlock).hitPoints)} HP</span>
      <button type="button" className="ghost-button small" onClick={() => change({ ...creature, forms: forms.filter((_, i) => i !== index) })}>Remove {text(form.name)}</button>
    </div>)}
    {(changes ? !forms.length : forms.length < 12) && (spare.length
      ? <SelectField label="Add a campaign monster" value="" options={[{ value: "", label: "Choose a monster" }, ...spare.map((row) => ({ value: row.name, label: row.name }))]}
          onChange={(name) => { const row = spare.find((entry) => entry.name === name); if (row) change({ ...creature, forms: [...forms, structuredClone(row)] }); }} />
      : !forms.length && <small>Save the creature as a campaign monster first. Then choose it here.</small>)}
    <div className="form-grid">
      {changes ? <>
        <CheckboxField label="Keeps own Hit Points" checked={creature.keepsHitPoints === true} onChange={(next) => set("keepsHitPoints", next)} />
        <CheckboxField label="Keeps using equipment" checked={creature.keepsEquipment === true} onChange={(next) => set("keepsEquipment", next)} />
      </> : <>
        <CheckboxField label="Rolls its own initiative" checked={creature.ownInitiative === true} onChange={(next) => set("ownInitiative", next)} />
        <SelectField label="Commanding it costs" value={text(creature.command)} onChange={(next) => set("command", next)}
          options={[{ value: "", label: "Nothing" }, { value: "bonus_action", label: "A bonus action" }, { value: "action", label: "An action" }]} />
      </>}
      <CheckboxField label="Uses its caller’s attack bonus and save DC" checked={creature.usesCallerBonus === true} onChange={(next) => set("usesCallerBonus", next)} />
      <NumberField label="Grows above level" value={numberValue(grow.above, 0)} min={0} max={20} onChange={(above) => { if (creature.perLevel) set("perLevel", { ...grow, above }); }} />
      <OptionalNumber label="Hit Points per level" value={grow.hitPoints} min={1} max={100} change={(next) => growth("hitPoints", next)} />
      <OptionalNumber label="Armor Class per level" value={grow.armorClass} min={1} max={3} change={(next) => growth("armorClass", next)} />
      <OptionalNumber label="Damage per level" value={grow.damage} min={1} max={10} change={(next) => growth("damage", next)} />
    </div>
    <button type="button" className="ghost-button small" onClick={() => change(undefined)}>Remove creature</button>
  </fieldset>;
}

function ResourceAmount({ label, value, change, pools }: { label: string; value: unknown; change(next: unknown): void; pools: string[] }) {
  const row = object(value), current = text(row.resource);
  const known = [...new Set([...pools, ...(current ? [current] : [])])];
  return <>
    <SelectField label={label} value={current} options={[{ value: "", label: "Nothing" }, ...known.map((key) => ({ value: key, label: poolName(key) }))]}
      onChange={(resource) => change(resource ? { resource, amount: numberValue(row.amount, 1) } : undefined)} />
    {current && <NumberField label={label + " (points)"} value={numberValue(row.amount, 1)} min={1} max={999} onChange={(amount) => change({ ...row, amount })} />}
  </>;
}

/** The parts that spells and class abilities share. */
export function MechanicFields({ data, change, pools, monsters, slots = false }: {
  data: Fields; change(next: Fields): void; pools: string[]; monsters: CreatureChoice[]; slots?: boolean;
}) {
  const set = (key: string) => (value: unknown) => change(put(data, key, value));
  const area = object(data.areaEffect), zone = object(data.zone);
  const setZone = (key: string, value: unknown) => {
    const next = put(zone, key, value);
    set("zone")(Object.keys(next).length ? { triggers: [], ...next } : undefined);
  };
  const steps = rows(data.levelScaling);
  const lines = mechanicLines(data);
  const types = (key: string, label: string) => <Choices label={label} options={damageTypes} selected={strings(data[key])} change={set(key)} />;
  return <Section title="What it does by itself" open={!!lines.length} summary={lines.slice(0, 3).join(" · ")}>
    <fieldset>
      <legend>Area and targets</legend>
      <div className="form-grid">
        <SelectField label="Area" value={text(area.shape)} options={[{ value: "", label: "No area" }, ...choices(...dndAreaShapes)]}
          onChange={(shape) => change(shape ? { ...data, areaEffect: { sizeFt: 20, ...area, shape } } : put(put(put(data, "areaEffect", undefined), "affects", undefined), "zone", undefined))} />
        {!!data.areaEffect && <>
          <NumberField label={["sphere", "cylinder", "emanation"].includes(text(area.shape)) ? "Radius (feet)" : "Length (feet)"} value={numberValue(area.sizeFt, 20)} min={5} max={500} step="5"
            onChange={(sizeFt) => change({ ...data, areaEffect: { ...area, sizeFt } })} />
          <SelectField label="Who it reaches" value={text(data.affects)} onChange={set("affects")}
            options={[{ value: "", label: "Everyone" }, { value: "enemies", label: "Enemies only" }, { value: "allies", label: "Allies only" }]} />
        </>}
        <OptionalNumber label="Targets" value={data.targetCount} min={1} max={20} change={set("targetCount")} />
        {slots && <OptionalNumber label="More targets per slot level" value={data.targetsPerSlot} min={1} max={10} change={set("targetsPerSlot")} />}
      </div>
      {!!data.areaEffect && !["cone", "line"].includes(text(area.shape)) && <>
        <Choices label="Stays on the map and acts" options={dndZoneTriggers.map((value) => ({ value, label: { entry: "When entered", start: "Turn start", end: "Turn end" }[value] }))}
          selected={strings(zone.triggers)} change={(next) => setZone("triggers", next)} />
        <div className="form-grid">
          <CheckboxField label="Difficult terrain" checked={zone.difficultTerrain === true} onChange={(next) => setZone("difficultTerrain", next)} />
          {area.shape === "emanation" && <CheckboxField label="Moves with its caster" checked={zone.followsCaster === true} onChange={(next) => setZone("followsCaster", next)} />}
          {!!strings(zone.triggers).length && <CheckboxField label="Does nothing when cast" checked={zone.waits === true} onChange={(next) => setZone("waits", next)} />}
        </div>
      </>}
    </fieldset>
    <fieldset>
      <legend>More damage or healing</legend>
      <div className="form-grid">
        <TextField label="Second damage dice" value={text(data.secondaryDamageFormula)} onChange={set("secondaryDamageFormula")} />
        <SelectField label="Second damage type" value={text(data.secondaryDamageType)} options={[{ value: "", label: "None" }, ...damageTypes]} onChange={set("secondaryDamageType")} />
        {slots && <TextField label="Extra dice per slot level" value={text(data.upcastFormula)} onChange={set("upcastFormula")} />}
        <CheckboxField label="Healing gives temporary Hit Points" checked={data.temporaryHitPoints === true} onChange={set("temporaryHitPoints")} />
      </div>
      {steps.map((step, index) => {
        const edit = (part: Fields) => change({ ...data, levelScaling: steps.map((row, i) => i === index ? { ...row, ...part } : row) });
        return <div className="form-grid" key={index}>
          <NumberField label="From level" value={numberValue(step.level, 5)} min={2} max={20} onChange={(level) => edit({ level })} />
          <TextField label="Dice become" value={text(step.formula)} onChange={(formula) => edit({ formula })} required />
          <button type="button" className="ghost-button small" onClick={() => set("levelScaling")(steps.filter((_, i) => i !== index))}>Remove step</button>
        </div>;
      })}
      {steps.length < 19 && <button type="button" className="ghost-button small"
        onClick={() => change({ ...data, levelScaling: [...steps, { level: Math.min(20, numberValue(steps.at(-1)?.level, 0) + 5), formula: text(data.damageFormula) || text(data.healingFormula) || "2d6" }] })}>Grow with level</button>}
    </fieldset>
    <Choices label="Conditions it gives" options={conditions} selected={strings(data.conditions)} change={set("conditions")} />
    {!!strings(data.conditions).length && <div className="form-grid">
      <TextField label="Conditions last" value={text(data.conditionDuration)} onChange={set("conditionDuration")} />
      <CheckboxField label="New save at the end of each turn" checked={data.repeatSave === true} onChange={set("repeatSave")} />
    </div>}
    <Section title="Bonuses, resistances and cures" open={["conditionsEnded", "boost", "resistance", "immunity", "vulnerability"].some((key) => key in data)}>
      <Choices label="Conditions it ends" options={conditions} selected={strings(data.conditionsEnded)} change={set("conditionsEnded")} />
      <BoostFields value={data.boost} change={set("boost")} />
      {types("resistance", "Gives resistance to")}
      {types("immunity", "Gives immunity to")}
      {types("vulnerability", "Gives vulnerability to")}
    </Section>
    <fieldset>
      <legend>Resources</legend>
      {pools.length ? <div className="form-grid">
        <ResourceAmount label="Costs" value={data.resourceCost} change={set("resourceCost")} pools={pools} />
        <ResourceAmount label="Builds" value={data.resourceGain} change={set("resourceGain")} pools={pools} />
      </div> : <small>Add a resource such as Rage or Mana to a class, species or feat first.</small>}
    </fieldset>
    <CreatureFields value={data.creature} change={set("creature")} monsters={monsters} />
  </Section>;
}

function AbilityFields({ name, value, change, pools, monsters }: { name: string; value: unknown; change: Change; pools: string[]; monsters: CreatureChoice[] }) {
  if (!value) return <button type="button" className="ghost-button small" onClick={() => change({ timing: "action", range: "Self" })}>Add an ability to use</button>;
  const ability = object(value);
  const set = (key: string) => (next: unknown) => change(put(ability, key, next));
  const words = (key: string, label: string, required = false) => <TextField label={label} value={text(ability[key])} required={required} onChange={set(key)} />;
  const pick = (key: string, label: string, options: Option[], none = "None") =>
    <SelectField label={label} value={text(ability[key])} options={[{ value: "", label: none }, ...options]} onChange={set(key)} />;
  return <fieldset>
    <legend>{name} ability</legend>
    <div className="form-grid">
      <SelectField label="Action cost" value={text(ability.timing)} onChange={(timing) => change({ ...ability, timing })}
        options={[{ value: "action", label: "Action" }, { value: "bonus", label: "Bonus action" }, { value: "reaction", label: "Reaction" }]} />
      <TextField label="Range" value={text(ability.range)} required onChange={(range) => change({ ...ability, range })} />
      {words("duration", "Lasts")}
      <CheckboxField label="Concentration" checked={ability.concentration === true} onChange={set("concentration")} />
      {pick("attackType", "Attack roll", choices("melee", "ranged"))}
      {pick("saveAbility", "Saving throw", abilities)}
      {!!ability.saveAbility && pick("saveSuccess", "On a successful save", [{ value: "half", label: "Half damage" }], "No damage")}
      {pick("spellcastingAbility", "DC and attack use", abilities, "The class’s ability")}
      {words("damageFormula", "Damage dice")}
      {pick("damageType", "Damage type", damageTypes)}
      {words("healingFormula", "Healing dice")}
    </div>
    <MechanicFields data={ability} change={change} pools={pools} monsters={monsters} />
    <button type="button" className="ghost-button small" onClick={() => change(undefined)}>Remove this ability</button>
  </fieldset>;
}

const noSources = { scenes: [], clocks: [], actors: [], items: [] };
const ownEvents: GameRuleEvent[] = ["turnStart", "turnEnd", "shortRest", "longRest", "actionUsed"];

function TriggerFields({ name, value, change }: { name: string; value: unknown; change(next: unknown): void }) {
  const triggers = rows(value);
  const edit = (index: number, next: Fields) => change(triggers.map((row, i) => i === index ? next : row));
  return <>
    {triggers.map((row, index) => {
      const event = gameRuleEvents.find((entry) => entry === row.event) ?? "hit";
      const trigger = { kind: "game" as const, event };
      return <fieldset key={index}>
        <legend>{name} trigger {index + 1}</legend>
        <div className="form-grid">
          <SelectField label="When" value={event} options={gameRuleEvents.map((key) => ({ value: key, label: ruleEventNames[key] }))}
            onChange={(next) => edit(index, { ...(ownEvents.includes(next as GameRuleEvent) ? put(row, "received", undefined) : row), event: next })} />
          {!ownEvents.includes(event) && <SelectField label="It is" value={row.received ? "received" : ""} onChange={(next) => edit(index, put(row, "received", !!next))}
            options={[{ value: "", label: "Something the owner does" }, { value: "received", label: "Something done to the owner" }]} />}
        </div>
        {row.received === true && <small>“Target” below means whoever caused it.</small>}
        <RuleProgramEditor own trigger={trigger} sources={noSources} game={row.program as RuleProgram | undefined}
          change={(program) => program ? edit(index, { ...row, event, program }) : change(triggers.filter((_, i) => i !== index))} />
      </fieldset>;
    })}
    {triggers.length < 4 && <button type="button" className="ghost-button small"
      onClick={() => change([...triggers, { event: "hit", program: newProgram({ kind: "game", event: "hit" }) }])}>Add something that happens by itself</button>}
  </>;
}

/** Everything a feature, trait or benefit can do without anybody reading it out. */
export function FeatureMechanics({ name, row, change, pools, monsters }: {
  name: string; row: Fields; change(next: Fields): void; pools: string[]; monsters: CreatureChoice[];
}) {
  const lines = featureLines(row);
  const passive = object(row.passive);
  const setPassive = (key: string, value: unknown) => {
    const next = put(passive, key, value);
    change(put(row, "passive", Object.keys(next).length ? next : undefined));
  };
  const [bonuses, setBonuses] = useState(!!row.passive);
  return <Section title="Works by itself" open={false} summary={lines.join(" · ") || "Text only"}>
    <AbilityFields name={name} value={row.ability} change={(next) => change(put(row, "ability", next))} pools={pools} monsters={monsters} />
    {bonuses || row.passive ? <fieldset>
      <legend>{name} always gives</legend>
      <BoostFields passive value={passive.boost} change={(next) => setPassive("boost", next)} />
      <Choices label="Resistance" options={damageTypes} selected={strings(passive.resistance)} change={(next) => setPassive("resistance", next)} />
      <Choices label="Immunity" options={damageTypes} selected={strings(passive.immunity)} change={(next) => setPassive("immunity", next)} />
      <Choices label="Can’t be" options={conditions} selected={strings(passive.conditionImmunity)} change={(next) => setPassive("conditionImmunity", next)} />
      <button type="button" className="ghost-button small" onClick={() => { setBonuses(false); change(put(row, "passive", undefined)); }}>Remove these bonuses</button>
    </fieldset> : <button type="button" className="ghost-button small" onClick={() => setBonuses(true)}>Add an always-on bonus</button>}
    <TriggerFields name={name} value={row.triggers} change={(next) => change(put(row, "triggers", next))} />
  </Section>;
}

const poolKey = (pool: Fields) => text(pool.key) || dndResourceKey(text(pool.name));
export const poolKeys = (value: unknown) => rows(value).map(poolKey).filter(Boolean);

export function ResourcePools({ value, change, levels }: { value: unknown; change(next: unknown): void; levels: string }) {
  const pools = rows(value);
  const edit = (index: number, next: Fields) => change(pools.map((row, i) => i === index ? next : row));
  return <fieldset>
    <legend>Resources</legend>
    <small>Rage, Mana, combo points and other pools that abilities build and spend.</small>
    {pools.map((pool, index) => {
      const steps = rows(pool.maximum), label = "Resource " + (index + 1);
      const step = (at: number, part: Fields) => edit(index, { ...pool, maximum: steps.map((row, i) => i === at ? { ...row, ...part } : row) });
      return <div key={index} className="homebrew-feature">
        <TextField label={label + " name"} value={text(pool.name)} required onChange={(name) => edit(index, { ...pool, name })} />
        <div className="form-grid">
          <SelectField label="Comes back on" value={pool.startsEmpty ? "none" : text(pool.recovery)} disabled={pool.startsEmpty === true} options={recovery} onChange={(next) => edit(index, { ...pool, recovery: next })} />
          <SelectField label="Add an ability modifier" value={text(pool.ability)} options={[{ value: "", label: "None" }, ...abilities]} onChange={(next) => edit(index, put(pool, "ability", next))} />
          <CheckboxField label="Starts empty and builds up" checked={pool.startsEmpty === true} onChange={(next) => edit(index, { ...put(pool, "startsEmpty", next), recovery: next ? "none" : "long" })} />
        </div>
        {steps.map((row, at) => <div className="form-grid" key={at}>
          <NumberField label={"From " + levels} value={numberValue(row.level, 1)} min={1} max={20} onChange={(level) => step(at, { level })} />
          <NumberField label="Maximum" value={numberValue(row.max, 1)} min={1} max={999} onChange={(max) => step(at, { max })} />
          {steps.length > 1 && <button type="button" className="ghost-button small" onClick={() => edit(index, { ...pool, maximum: steps.filter((_, i) => i !== at) })}>Remove step</button>}
        </div>)}
        <div className="row-actions">
          {steps.length < 20 && <button type="button" className="ghost-button small" onClick={() =>
            edit(index, { ...pool, maximum: [...steps, { level: Math.min(20, numberValue(steps.at(-1)?.level, 0) + 1), max: numberValue(steps.at(-1)?.max, 0) + 1 }] })}>Raise it at a level</button>}
          <button type="button" className="ghost-button small" onClick={() => change(pools.filter((_, i) => i !== index))}>Remove {label.toLowerCase()}</button>
        </div>
      </div>;
    })}
    {pools.length < 12 && <button type="button" className="ghost-button" onClick={() =>
      change([...pools, { name: "", maximum: [{ level: 1, max: 3 }], recovery: "long" }])}>Add resource</button>}
  </fieldset>;
}
