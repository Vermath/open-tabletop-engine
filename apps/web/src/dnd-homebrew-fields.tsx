import { useId } from "react";
import { formatList, monsterSizes } from "./dnd-builder-inputs.js";
import {
  abilityNames, featCategories, itemCategories, progressions, schools, type DndCustomContentKind
} from "./dnd-custom-content-draft.js";
import type { DndCustomContentRecord } from "./dnd-custom-content-panel.js";
import {
  CheckboxField, Choices, NumberField, OptionalNumber, SelectField, TextAreaField, TextField,
  choices, numberValue, object, text, title, type Option
} from "./dnd-homebrew-controls.js";
import { FeatureRows, MulticlassRequirements, type SetData } from "./dnd-homebrew-features.js";
import { optionList, skillId, skillOptions, type HomebrewOrigins } from "./dnd-homebrew-options.js";
import { MechanicFields, ResourcePools, poolKeys, type CreatureChoice } from "./dnd-mechanics-editor.js";

type Props = {
  kind: Exclude<DndCustomContentKind, "condition" | "monster" | "rule">;
  data: Record<string, unknown>;
  setData: SetData;
  /** Several fields at once. */
  replaceData(next: Record<string, unknown>): void;
  records: DndCustomContentRecord[];
  origin?: HomebrewOrigins;
};
const abilities = choices(...abilityNames);
const casting = choices("intelligence", "wisdom", "charisma");
const attacks = choices("melee", "ranged");
const levels = choices(...Array.from({ length: 20 }, (_, i) => String(i + 1)));

export function DndHomebrewFields({ kind, data, setData, replaceData, records, origin }: Props) {
  const parentList = useId();
  const set = (key: string) => (value: unknown) => setData(key, value);
  const select = (key: string, label: string, options: Option[], optional?: string) => (
    <SelectField label={label} value={text(data[key])}
      onChange={(value) => setData(key, value || undefined)}
      options={optional ? [{ value: "", label: optional }, ...options] : options} />
  );
  const words = (key: string, label: string, required = false) => (
    <TextField label={label} value={text(data[key])} onChange={set(key)} required={required} />
  );
  const list = (key: string, label: string) => (
    <TextField label={label + " (comma separated)"} value={formatList(data[key])} onChange={set(key)} />
  );
  const number = (key: string, label: string, fallback: number, min: number, max: number, step?: string) => (
    <NumberField label={label} value={numberValue(data[key], fallback)} onChange={set(key)} min={min} max={max} step={step} />
  );
  const skills = skillOptions(origin);
  const choicesFor = (key: string, label: string, options: Option[], max?: number) => (
    <Choices label={label} selected={optionList(data[key]).map(key === "skillProficiencies" ? skillId : (name) => name.toLowerCase())}
      options={options} change={set(key)} max={max} />
  );
  // Other campaign classes may own the resource a new spell or feat uses.
  const pools = [...new Set([data, ...records.map((row) => object(row.entry.data))].flatMap((row) => poolKeys(row.resources)))];
  const monsters = records.flatMap((row): CreatureChoice[] => {
    if (row.entry.type !== "monster") return [];
    const { customContentKind: _kind, builderSchemaVersion: _version, summary: _summary, monsterVariant: _variant, ...statBlock } = object(row.entry.data);
    return [{ name: row.entry.name, statBlock }];
  });
  const resources = (levels: string) => <ResourcePools value={data.resources} change={set("resources")} levels={levels} />;
  const rules = (key: string, label: string, startAt?: number) => (
    <FeatureRows key={key} label={label} startAt={startAt} value={data[key]} change={set(key)} pools={pools} monsters={monsters} />
  );
  const progression = select("spellcastingProgression", "Spellcasting progression", choices(...progressions));
  const castingAbility = select("spellcastingAbility", "Casting ability", casting, "Automatic");
  const damage = <>
    {words("damageFormula", "Damage formula")}
    {words("damageType", "Damage type")}
    {words("healingFormula", "Healing formula")}
  </>;
  const classNames = [...new Set([
    ...records.filter((row) => row.entry.type === "class").map((row) => row.entry.name),
    ...(origin?.classSkillChoices.map((choice) => choice.className) ?? []),
  ])];
  const speed = object(data.speed);
  const components = object(data.components);
  return <fieldset>
    <legend>{kind === "species" ? "Species (race)" : title(kind)} rules</legend>
    <TextAreaField label="Description" value={text(data.description)} onChange={set("description")} rows={4} required />
    {kind === "class" && <>
      <div className="form-grid">
        {select("hitDie", "Hit die", ["d6", "d8", "d10", "d12"].map((die) => ({ label: die, value: die })))}
        {number("subclassSelectionLevel", "Subclass selection level", 3, 1, 20)}
        {progression}
        {castingAbility}
      </div>
      <small>Use a unique class name. Add a matching subclass before advancing to its selection level.</small>
      {data.spellcastingProgression === "pact" && <small>Track Pact Magic slots for this class manually.</small>}
      {choicesFor("primaryAbilities", "Primary abilities · choose 1 to 3", abilities, 3)}
      {choicesFor("savingThrows", "Saving throw proficiencies · choose 2", abilities, 2)}
      {number("skillChoiceCount", "Skills each character picks", 2, 0, 18)}
      {choicesFor("skillProficiencies", "Available class skills", skills)}
      {resources("class level")}
      {rules("features", "Feature", 1)}
      <Choices label="Levels that grant a feat" options={levels}
        selected={Array.isArray(data.featLevels) ? data.featLevels.map(String) : []}
        change={(values) => setData("featLevels", values.map(Number))} />
      <div className="form-grid">
        {list("startingEquipment", "Starting equipment")}
        {number("startingGp", "Starting gp", 0, 0, 1000000, "0.01")}
      </div>
      <MulticlassRequirements data={data} setData={setData} />
    </>}
    {kind === "subclass" && <>
      <label className="compact-field">
        <span>Parent class</span>
        <input type="text" value={text(data.parentClass)} required list={parentList}
          onChange={(event) => setData("parentClass", event.target.value)} />
        <datalist id={parentList}>{classNames.map((name) => <option key={name} value={name} />)}</datalist>
      </label>
      <div className="form-grid">
        {number("selectionLevel", "Subclass selection level", 3, 1, 20)}
        {progression}
      </div>
      <small>Match the parent’s selection level. Track extra subclass spell slots manually.</small>
      {resources("class level")}
      {rules("features", "Feature", numberValue(data.selectionLevel, 3))}
    </>}
    {kind === "species" && <>
      {words("creatureType", "Creature type", true)}
      {choicesFor("sizeOptions", "Sizes · choose 1 to 4", choices(...monsterSizes), 4)}
      <div className="form-grid">
        <NumberField label="Walking speed (feet)" min={0} max={1000} value={numberValue(speed.walk, 30)}
          onChange={(walk) => setData("speed", { ...speed, walk })} />
        {["swim", "climb", "fly", "burrow"].map((mode) =>
          <OptionalNumber key={mode} label={title(mode) + " speed (feet)"} value={speed[mode]} max={1000}
            change={(feet) => setData("speed", { ...speed, [mode]: feet })} />)}
      </div>
      {list("languages", "Languages")}
      {resources("character level")}
      {rules("traits", "Trait")}
    </>}
    {kind === "background" && <>
      {choicesFor("abilityScoreOptions", "Three scores to increase by 1", abilities, 3)}
      {choicesFor("skillProficiencies", "Skill proficiencies · choose 2", skills, 2)}
      <div className="form-grid">
        {words("originFeat", "Origin feat", true)}
        {words("toolProficiency", "Tool proficiency")}
        {list("startingEquipment", "Starting equipment")}
        {number("startingGp", "Starting gp", 0, 0, 1000000, "0.01")}
      </div>
      <small>Include the named feat and equipment separately when building the character.</small>
    </>}
    {kind === "feat" && <>
      <div className="form-grid">
        {select("category", "Feat category", choices(...featCategories))}
        <OptionalNumber label="Minimum level" value={data.minimumLevel} min={1} max={20} change={set("minimumLevel")}
          placeholder={data.category === "general" ? "4" : data.category === "epic-boon" ? "19" : "1"} />
        {select("abilityIncrease", "Increase one score by 1", abilities, "None")}
        {select("grantedSkill", "Grant a skill", data.grantedSkill && !skills.some((row) => row.value === data.grantedSkill)
          ? [...skills, ...choices(String(data.grantedSkill))] : skills, "None")}
        <CheckboxField label="Repeatable" checked={data.repeatable === true} onChange={set("repeatable")} />
      </div>
      {list("prerequisites", "Prerequisites")}
      {data.category === "general" && <small>To offer this feat at level-up, require level 4 or higher and leave skills and text prerequisites blank. A GM can also grant it directly.</small>}
      {resources("character level")}
      {rules("benefits", "Benefit")}
    </>}
    {kind === "spell" && <>
      <div className="form-grid">
        {number("level", "Spell level (0 for cantrip)", 0, 0, 9)}
        {select("school", "School", choices(...schools))}
        {words("castingTime", "Casting time", true)}
        {words("range", "Range", true)}
        {words("duration", "Duration", true)}
        {castingAbility}
        {(["verbal", "somatic"] as const).map((key) =>
          <CheckboxField key={key} label={title(key) + " component"} checked={components[key] === true}
            onChange={(value) => setData("components", { ...components, [key]: value })} />)}
        <CheckboxField label="Concentration" checked={data.concentration === true} onChange={set("concentration")} />
        <CheckboxField label="Ritual" checked={data.ritual === true} onChange={set("ritual")} />
      </div>
      <TextField label="Material component" value={text(components.material)}
        onChange={(material) => setData("components", { ...components, material })} />
      {list("classes", "Classes")}
      {classNames.length > 0 && <Choices label="Select from known classes" options={choices(...classNames)}
        selected={optionList(data.classes)} change={(values) => setData("classes", values.join(", "))} />}
      <div className="form-grid">
        {select("attackType", "Spell attack", attacks, "None")}
        {select("saveAbility", "Saving throw", abilities, "None")}
        {Boolean(data.saveAbility || data.saveSuccess) && select("saveSuccess", "On a successful save",
          [{ label: "Half damage", value: "half" }, { label: "No damage", value: "none" }], "No damage")}
        {damage}
      </div>
      <MechanicFields slots data={data} pools={pools} monsters={monsters} change={replaceData} />
      <TextAreaField label="At higher levels" value={text(data.higherLevels)} onChange={set("higherLevels")} rows={3} />
    </>}
    {kind === "item" && <>
      <div className="form-grid">
        {select("category", "Category", choices(...itemCategories))}
        {words("rarity", "Rarity")}
        {number("costGp", "Cost (gp)", 0, 0, 1000000000, "0.01")}
        {number("weightLb", "Weight per item (lb)", 0, 0, 1000000, "0.001")}
        {number("quantity", "Starting quantity", 1, 1, 1000)}
        <OptionalNumber label="Container capacity (lb)" value={data.capacityLb} max={1000000} step={0.01} change={set("capacityLb")} />
        <CheckboxField label="Requires attunement" checked={data.requiresAttunement === true} onChange={set("requiresAttunement")} />
        {data.category === "consumable" ? <small>Consumables spend one per use.</small>
          : <CheckboxField label="Consumable" checked={data.consumable === true} onChange={set("consumable")} />}
      </div>
      {list("properties", "Properties")}
      <div className="form-grid">
        {Boolean(data.category === "weapon" || data.weaponCategory || data.weaponKind || data.ability || data.range) && <>
          {select("weaponKind", "Weapon reach", attacks, "Default")}
          {select("weaponCategory", "Weapon training", choices("simple", "martial"), "Default")}
          {select("ability", "Weapon ability", choices("strength", "dexterity"), "Automatic")}
          {words("range", "Range")}
        </>}
        {Boolean(data.category === "weapon" || data.category === "ammunition" || data.ammunitionType) && <>
          {select("ammunitionType", "Ammunition type", [...new Set(["arrow", "bolt", "bullet", "needle", text(data.ammunitionType)])]
            .filter(Boolean).map((name) => ({ value: name, label: title(name) })), "None")}
        </>}
        {Boolean(data.category === "armor" || data.armorType || data.armorClass) && <>
          {select("armorType", "Armor type", choices("light", "medium", "heavy", "shield"), "Unspecified")}
          <OptionalNumber label={data.armorType === "shield" ? "Armor Class bonus" : "Base Armor Class"} value={data.armorClass} min={1} max={30} change={set("armorClass")} />
        </>}
        {damage}
      </div>
    </>}
  </fieldset>;
}
