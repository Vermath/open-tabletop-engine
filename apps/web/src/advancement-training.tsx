import type { Ref } from "react";
import type { dnd5eFightingStyleChoices } from "@open-tabletop/api-contracts/dnd-gear";
import type { AdvancementTraining, AdvancementTrainingSelection } from "@open-tabletop/api-contracts/character-progression";
import { titleCaseLabel } from "./sheet-format.js";

export function trainingSummary(training: AdvancementTraining) {
  return [
    ...training.armor.map((type) => type === "shields" ? "Shield training" : `${titleCaseLabel(type)} armor`),
    ...training.weapons.map((type) => `${titleCaseLabel(type)} weapons`),
    ...training.tools.map(titleCaseLabel),
  ];
}

export function missingTraining(training: AdvancementTraining | undefined, selection: AdvancementTrainingSelection) {
  if (training?.skillChoices.length && !training.skillChoices.includes(selection.multiclassSkillId ?? "")) return "Choose a new skill proficiency.";
  if (training?.toolChoices.length && !training.toolChoices.includes(selection.multiclassToolId ?? "")) return "Choose a new instrument proficiency.";
}

export function MulticlassTraining(props: {
  training: AdvancementTraining;
  selection: AdvancementTrainingSelection;
  disabled: boolean;
  onChange(selection: AdvancementTrainingSelection): void;
}) {
  const { training, selection, disabled, onChange } = props;
  return <fieldset className="advancement-ability-allocation">
    <legend>Multiclass training</legend>
    <small>{trainingSummary(training).join(" · ")}. Keep your starting saving throw proficiencies.</small>
    {training.skillChoices.length > 0 && <label>
      <span>New skill proficiency</span>
      <select disabled={disabled} value={selection.multiclassSkillId ?? ""}
        onChange={(event) => onChange({ ...selection, multiclassSkillId: event.target.value })}>
        <option value="">Choose a skill</option>
        {training.skillChoices.map((id) => <option key={id} value={id}>{titleCaseLabel(id)}</option>)}
      </select>
    </label>}
    {training.toolChoices.length > 0 && <label>
      <span>New instrument proficiency</span>
      <select disabled={disabled} value={selection.multiclassToolId ?? ""}
        onChange={(event) => onChange({ ...selection, multiclassToolId: event.target.value })}>
        <option value="">Choose an instrument</option>
        {training.toolChoices.map((id) => <option key={id} value={id}>{titleCaseLabel(id)}</option>)}
      </select>
    </label>}
  </fieldset>;
}

export function FightingStyleChoice(props: {
  className: string;
  styles: NonNullable<ReturnType<typeof dnd5eFightingStyleChoices>>;
  value?: string;
  planned?: boolean;
  invalid?: boolean;
  selectRef?: Ref<HTMLSelectElement>;
  disabled?: boolean;
  onChange(id?: string): void;
}) {
  const style = props.styles.find(({ id }) => id === props.value);
  const alternate = props.className === "Paladin" ? "Blessed Warrior" : props.className === "Ranger" ? "Druidic Warrior" : undefined;
  return <label>
    <span>Fighting Style</span>
    <select ref={props.selectRef} aria-invalid={props.invalid} aria-describedby={props.invalid ? "advancement-error" : undefined}
      aria-label={props.planned ? "Planned Fighting Style" : "Advancement Fighting Style"}
      value={props.value ?? ""} disabled={props.disabled} onChange={(event) => props.onChange(event.target.value || undefined)}>
      <option value="">Review with GM</option>
      {props.value && !style && <option disabled value={props.value}>Unavailable style</option>}
      {props.styles.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </select>
    <small>{style?.summary ?? (alternate
      ? `Choose a style to apply its benefits automatically, or handle ${alternate} cantrips with your GM.`
      : "Choose a style to apply its benefits automatically, or review it with your GM.")}</small>
  </label>;
}
