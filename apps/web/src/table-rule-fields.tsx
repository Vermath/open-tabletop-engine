import {
  ruleEventNames, type GameRuleTrigger, type RulePredicate, type RuleStep,
} from "@open-tabletop/api-contracts/table-rules";
import { useId } from "react";
import { actorActionOptions } from "./actor-sheet-data.js";
import { allowsAction, conditionChoices, damageChoices, durationChoices } from "./table-rule-program.js";
import type { RuleSources } from "./table-rules-state.js";

type Field<T> = { value: T; change(value: T): void };
type Labelled<T> = { label: string } & Field<T>;

export function PickRule<T extends string>({ label, value, choices, change }: Labelled<T> & { choices: Partial<Record<T, string>> }) {
  return <label>{label}
    <select value={value} onChange={(e) => change(e.target.value as T)}>
      {!Object.hasOwn(choices, value) && <option value={value} disabled>Choose another option</option>}
      {Object.keys(choices).map((key) => <option value={key} key={key}>{choices[key as T]}</option>)}
    </select>
  </label>;
}

export function CharacterField({ value, change, label, blank, sources }: Labelled<string> & { blank: string; sources: RuleSources }) {
  const actors = sources.actors ?? [];
  return <label>{label}
    <select value={value} onChange={(e) => change(e.target.value)}>
      <option value="">{blank}</option>
      {value && !actors.some((actor) => actor.id === value) && <option value={value} disabled>Missing character</option>}
      {actors.map((actor) => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
    </select>
  </label>;
}

export function GameTriggerFields({ value, sources, change }: Field<GameRuleTrigger> & { sources: RuleSources }) {
  const { actorId, itemId, rollId } = value;
  const source = sources.actors?.find((actor) => actor.id === actorId);
  const items = sources.items?.filter((item) => item.actorId === actorId && item.systemId === source?.systemId) ?? [];
  const actions = source && allowsAction(value) ? actorActionOptions(source, items) : [];
  const filter = itemId ? "item:" + itemId : rollId ? "roll:" + rollId : "";
  const { itemId: _item, rollId: _roll, ...base } = value;
  return <div className="rule-fields">
    <PickRule label="Gameplay event" value={value.event} choices={ruleEventNames}
      change={(event) => change({ ...base, event })} />
    <CharacterField label="Source" blank="Any character" sources={sources} value={actorId ?? ""}
      change={(id) => change({ kind: "game", event: value.event, ...(id && { actorId: id }) })} />
    {!!source && allowsAction(value) && <label className="rule-wide">Item, spell or action
      <select value={filter} onChange={({ target: { value: key } }) => {
        if (key.startsWith("item:")) change({ ...base, itemId: key.slice(5) });
        else if (key.startsWith("roll:")) change({ ...base, rollId: key.slice(5) });
        else change(base);
      }}>
        <option value="">Any matching action</option>
        {((itemId && !items.some((item) => item.id === itemId)) || (rollId && !actions.some((action) => action.rollId === rollId))) &&
          <option value={filter} disabled>Unavailable action</option>}
        {!!items.length && source.systemId === "dnd-5e-srd" && <optgroup label="All actions with this item or spell">
          {items.map((item) => <option key={item.id} value={"item:" + item.id}>{item.name}</option>)}
        </optgroup>}
        {!!actions.length && <optgroup label="Specific action">
          {actions.map((action) => <option key={action.rollId} value={"roll:" + action.rollId}>{action.label}</option>)}
        </optgroup>}
      </select>
    </label>}
    {!actorId && allowsAction(value) && <p className="rule-wide">Choose a source to link this rule to one item, spell or action.</p>}
  </div>;
}

export function CountField({ value, change, label, min = 1, max = 999 }: Labelled<number> & { min?: number; max?: number }) {
  return <label>{label}
    <input type="number" required step={1} min={min} max={max} value={value}
      onChange={(e) => change(Number(e.target.value))} />
  </label>;
}

function NameField({ value, change, label, choices }: Labelled<string> & { choices: readonly string[] }) {
  const id = useId();
  return <label>{label}
    <input type="text" required list={id} maxLength={64} value={value} onChange={(e) => change(e.target.value)} />
    <datalist id={id}>{choices.map((name) => <option key={name} value={name} />)}</datalist>
  </label>;
}

export function Pool({ sources, actorId, ...field }: Field<string> & { sources: RuleSources; actorId?: string }) {
  const pools = new Set<string>();
  for (const actor of sources.actors ?? []) {
    if (actorId && actor.id !== actorId) continue;
    const resources = actor.data.resources;
    if (!resources || Array.isArray(resources) || typeof resources !== "object") continue;
    for (const [name, resource] of Object.entries(resources)) {
      if (resource && typeof resource === "object" && "current" in resource && "max" in resource) pools.add(name);
    }
  }
  return <NameField {...field} label="Resource" choices={[...pools].sort()} />;
}

type RuleField<T> = Field<T> & { actorId?: string; sources: RuleSources };

export function TestFields({ value, change, sources, actorId }: RuleField<RulePredicate>) {
  const scenes = sources.scenes.filter((scene) => scene.foregroundTiles?.length);
  const areas = (sceneId: string) => scenes.find((scene) => scene.id === sceneId)?.foregroundTiles ?? [];
  switch (value.kind) {
    case "resource": return <>
      <Pool sources={sources} actorId={actorId} value={value.resource} change={(resource) => change({ ...value, resource })} />
      <CountField label="At least" value={value.atLeast} min={0} change={(atLeast) => change({ ...value, atLeast })} />
    </>;
    case "hp": return <CountField label="HP at or below (%)" value={value.atMostPercent} min={0} max={100}
      change={(atMostPercent) => change({ ...value, atMostPercent })} />;
    case "area": return <>
      <PickRule label="Location" value={value.negate ? "outside" : "inside"} choices={{ inside: "Inside", outside: "Outside" }}
        change={(where) => change({ ...value, negate: where === "outside" })} />
      <label>Map
        <select value={value.sceneId} onChange={({ target: { value: sceneId } }) =>
          change({ ...value, sceneId, tileId: areas(sceneId)[0]?.id ?? "" })}>
          {!scenes.some((scene) => scene.id === value.sceneId) && <option value={value.sceneId}>Choose a scene</option>}
          {scenes.map((scene) => <option key={scene.id} value={scene.id}>{scene.name}</option>)}
        </select>
      </label>
      <label>Area
        <select value={value.tileId} onChange={(e) => change({ ...value, tileId: e.target.value })}>
          {!areas(value.sceneId).some((area) => area.id === value.tileId) && <option value={value.tileId}>Choose an area</option>}
          {areas(value.sceneId).map((area) => <option key={area.id} value={area.id}>{area.label}</option>)}
        </select>
      </label>
      {!scenes.length && <p className="rule-wide">Add a foreground area to a scene first.</p>}
    </>;
    case "defense": case "condition": return <>
      <PickRule label="Recipient" value={value.negate ? "no" : "yes"} choices={{ yes: "Has", no: "Does not have" }}
        change={(match) => change({ ...value, negate: match === "no" })} />
      {value.kind === "condition" ? <NameField label="Condition" value={value.condition} choices={conditionChoices}
        change={(condition) => change({ ...value, condition })} /> : <>
        <PickRule label="Defense" value={value.defense}
          choices={{ immunity: "Immunity", resistance: "Resistance", vulnerability: "Vulnerability" }}
          change={(defense) => change({ ...value, defense })} />
        <NameField label="Damage type" value={value.damageType} choices={damageChoices}
          change={(damageType) => change({ ...value, damageType })} />
      </>}
    </>;
  }
}

export function StepFields({ value, change, sources, actorId, source }: RuleField<RuleStep> & { source: boolean }) {
  return <>
    {"amount" in value && <label>Amount or dice
      <input required type="text" maxLength={16} value={value.amount} placeholder="2d8+3"
        onChange={(e) => change({ ...value, amount: e.target.value.toLowerCase() })} />
    </label>}
    {"damageType" in value && <NameField label="Damage type" value={value.damageType} choices={damageChoices}
      change={(damageType) => change({ ...value, damageType })} />}
    {value.kind === "resource" && <Pool sources={sources} actorId={actorId} value={value.resource}
      change={(resource) => change({ ...value, resource })} />}
    {value.kind === "condition" && <NameField label="Condition" value={value.condition} choices={conditionChoices}
      change={(condition) => change({ ...value, condition })} />}
    {value.kind === "speed" && <CountField label="Change in feet" min={-120} max={120} value={value.delta}
      change={(delta) => change({ ...value, delta })} />}
    {value.kind === "resource" && <CountField label="Change in points" min={-999} value={value.delta}
      change={(delta) => change({ ...value, delta })} />}
    {"roll" in value && <PickRule label="Roll" value={value.roll} choices={{ attack: "Attack", check: "Ability check", save: "Saving throw" }}
      change={(roll) => change({ ...value, roll })} />}
    {"until" in value && <div className="rule-wide"><PickRule label="Until" value={value.until} choices={durationChoices(source)}
      change={(until) => change({ ...value, until })} /></div>}
  </>;
}
