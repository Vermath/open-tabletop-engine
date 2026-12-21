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
