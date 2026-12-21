import type { Ref } from "react";
import type { dnd5eFightingStyleChoices } from "@open-tabletop/api-contracts/dnd-gear";
import type { AdvancementSkillGrant, AdvancementTraining, AdvancementTrainingSelection } from "@open-tabletop/api-contracts/character-progression";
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

export function NewSkillChoice(props: {
  options: string[];
  selected?: string;
  planned?: boolean;
  disabled?: boolean;
  onChange(id?: string): void;
}) {
  if (!props.options.length && !props.selected) return null;
  const label = props.planned ? "Planned new skill proficiency" : "New skill proficiency";
  return <label>
    <span>{label}</span>
    <select aria-label={label} disabled={props.disabled} value={props.selected ?? ""} onChange={(event) => props.onChange(event.target.value || undefined)}>
      <option value="">{props.planned ? "Choose during Level Up" : "Choose a skill"}</option>
      {props.selected && !props.options.includes(props.selected) && <option disabled value={props.selected}>Unavailable skill</option>}
      {props.options.map((id) => <option key={id} value={id}>{titleCaseLabel(id)}</option>)}
    </select>
  </label>;
}

type SkillSelections = Pick<AdvancementTrainingSelection, "skillExpertiseChoices" | "bonusSkillChoices">;

export function AdvancementSkills(props: {
  grant?: AdvancementSkillGrant;
  selection: SkillSelections;
  planned?: boolean;
  invalid?: boolean;
  firstRef?: Ref<HTMLInputElement>;
  disabled?: boolean;
  onChange(choices: SkillSelections): void;
}) {
  const { grant, selection, disabled } = props;
  const hasChoices = selection.skillExpertiseChoices || selection.bonusSkillChoices;
  if (!grant && !hasChoices) return null;
  const selected = (grant && selection[grant.field]) ?? [];
  const label = (props.planned ? "Planned " : "") + (grant?.title ?? "Unavailable skill choices");
  const update = (ids: string[]) => props.onChange({
    skillExpertiseChoices: ids.length && grant?.field === "skillExpertiseChoices" ? ids : undefined,
    bonusSkillChoices: ids.length && grant?.field === "bonusSkillChoices" ? ids : undefined,
  });
  return <fieldset className="advancement-ability-allocation" aria-label={label}>
    <legend>{label}{grant && " (" + selected.length + "/" + grant.count + ")"}</legend>
    {grant && <small>{grant.options.length < grant.count ? "Too few eligible skills. Check your training with the GM." :
      (grant.field === "bonusSkillChoices" ? "Choose three new skill proficiencies." :
        "Choose " + grant.count + (grant.count === 1 ? " skill" : " skills") + " to double your proficiency bonus.") +
        " Leave all clear for GM review."}</small>}
    {grant && <div className="advancement-spell-grid">{grant.options.map((id, index) => {
      const checked = selected.includes(id);
      return <label key={id}>
        <input type="checkbox" checked={checked} ref={index === 0 ? props.firstRef : undefined}
          aria-invalid={props.invalid} disabled={disabled || (!checked && (selected.length >= grant.count || grant.options.length < grant.count))}
          onChange={() => update(checked ? selected.filter((value) => value !== id) : [...selected, id])} />
        <span>{titleCaseLabel(id)}</span>
      </label>;
    })}</div>}
    {hasChoices && <button type="button" className="ghost-button small" disabled={disabled} onClick={() => update([])}>Clear skill choices</button>}
  </fieldset>;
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
    <NewSkillChoice options={training.skillChoices} selected={selection.multiclassSkillId} disabled={disabled}
      onChange={(multiclassSkillId) => onChange({ ...selection, multiclassSkillId })} />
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
