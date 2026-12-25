import { Check } from "lucide-react";
import { useMemo } from "react";
import { quickActorConditionIds } from "./actor-sheet-model.js";
import { type RulesCompendiumEntry } from "./actor-sheet-data.js";
import { titleCaseLabel } from "./sheet-format.js";
import { conditionIcons } from "./status-icons.js";
import "./actor-condition-picker.css";

interface Props {
  entries: RulesCompendiumEntry[];
  active: string[];
  canUpdate: boolean;
  toggle(conditionId: string): void;
}

/** Stay on the actor condition command path for both quick picks and the full catalog. */
export function ActorConditionPicker({ entries, active, canUpdate, toggle }: Props) {
  // The dedicated condition route resolves rules-system entries. A campaign
  // homebrew item with the same label does not implement that operation.
  const choices = useMemo(() => new Map(entries.filter((entry) => entry.type === "condition" && entry.provenance?.sourceKind !== "user")
    .map((entry) => [entry.id, entry])), [entries]);
  const common = quickActorConditionIds.filter((id) => choices.has(id));
  if (!common.length) common.push(...[...choices.keys()].slice(0, 5));
  const quick = [...new Set([...common, ...active])];
  const more = [...choices.keys()].filter((id) => !common.includes(id));

  function chip(id: string, extra = false) {
    const pressed = active.includes(id);
    const entry = choices.get(id);
    const label = entry?.name ?? titleCaseLabel(id);
    const Icon = pressed ? Check : conditionIcons.get(id);
    return <button type="button" key={id} className={pressed ? "condition-chip active" : "condition-chip"}
      disabled={!canUpdate} aria-pressed={pressed} data-duplicate={extra || undefined} title={entry?.summary || label} onClick={() => toggle(id)}>
      {Icon && <Icon size={13} aria-hidden="true" />}{label}
    </button>;
  }

  if (!quick.length) return null;
  return <div className="actor-condition-picker">
    <div className="condition-quick-chips" role="group" aria-label="Toggle common conditions">{quick.map((id) => chip(id, more.includes(id)))}</div>
    {more.length > 0 && <details>
      <summary>More conditions &amp; effects · {more.length}</summary>
      <div className="condition-quick-chips" role="group" aria-label="Additional system conditions">{more.map((id) => chip(id))}</div>
    </details>}
  </div>;
}
