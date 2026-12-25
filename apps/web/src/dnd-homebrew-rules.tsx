import { readDndHomebrewRoll } from "@open-tabletop/api-contracts/dnd-homebrew";
import type { Actor, Item } from "@open-tabletop/core";
import { featureLines, mechanicLines, poolLines } from "./dnd-mechanics-text.js";
import { object, text } from "./dnd-homebrew-controls.js";

type Fields = Record<string, unknown>;
const rows = (value: unknown) => Array.isArray(value) ? value.map(object) : [];
const selected = (value: unknown, what: unknown) => !!what && text(value).toLowerCase() === text(what).toLowerCase();

function status(actor: Actor, entry: Fields) {
  const data = object(entry.data);
  if (entry.type === "class" || entry.type === "subclass") {
    const name = text(entry.type === "class" ? entry.name : data.parentClass);
    const primary = selected(actor.data.class, name);
    const level = rows(actor.data.classes).find((row) => selected(row.className, name))?.level ?? (primary ? actor.data.level : 0);
    if (entry.type === "class") return level ? "Class level " + level : "Multiclass option";
    const current = Object.entries(object(actor.data.subclasses)).find(([key]) => selected(key, name))?.[1] ?? (primary ? actor.data.subclass : undefined);
    return selected(current, entry.id) || selected(current, entry.name)
      ? name + " subclass" : name + " option at level " + data.selectionLevel;
  }
  if (entry.type === "feat" && rows(actor.data.dnd5eCustomFeats).some((feat) => feat.id === entry.id)) {
    if (!Array.isArray(actor.data.feats) || !actor.data.feats.includes(entry.id)) return "Feat option from level " + (data.minimumLevel ?? 4);
  }
  return text(entry.type);
}

/** Show only rule copies carried by this readable sheet, never the GM library. */
export function DndHomebrewRules({ actor, items }: { actor: Actor; items: Item[] }) {
  if (actor.type !== "character" || actor.systemId !== "dnd-5e-srd") return null;
  const definitions: Fields[] = [
    ...rows(actor.data.dnd5eCustomClasses), ...rows(actor.data.dnd5eCustomSubclasses),
    ...rows(actor.data.dnd5eHomebrew), ...rows(actor.data.dnd5eCustomFeats),
    ...items.filter((row) => row.actorId === actor.id && (row.type === "item" || row.type === "spell") && !row.data.homebrewAbility)
      .map((row) => ({ name: row.name, id: row.id, type: row.type, data: row.data, provenance: row.data.compendiumProvenance })),
  ];
  const entries = definitions.filter((row) => text(row.name) && object(row.data).customContentKind === row.type &&
    object(row.data).builderSchemaVersion === "1.0.0" && object(row.provenance).sourceKind === "user");
  if (!entries.length) return null;
  return <details className="operator-section actor-detail-disclosure">
    <summary>Campaign rules · {entries.length}</summary>
    {entries.map((entry, index) => {
      const data = object(entry.data);
      const source = object(entry.provenance);
      const abilities = [data.abilityIncrease && "+1 " + text(data.abilityIncrease), data.grantedSkill && "Proficiency in " + text(data.grantedSkill)];
      const movement = Object.entries(object(data.speed)).filter(([, value]) => typeof value === "number")
        .map(([mode, feet]) => mode + " " + feet + " ft.");
      return <article className="proposal-card" key={text(entry.id) + "-" + index}>
        <strong>{text(entry.name)}</strong>
        <small>{status(actor, entry)} · {text(source.sourceName)} · v{text(source.contentVersion)}</small>
        <p>{text(data.description)}</p>
        {!!movement.length && <p>{movement.join(" · ")}</p>}
        {abilities.some(Boolean) && <p>{abilities.filter(Boolean).join(" · ")}</p>}
        {[...rows(data.features), ...rows(data.traits), ...rows(data.benefits)].map((feature, n) => {
          const roll = readDndHomebrewRoll(feature.roll);
          return <div key={n}>
            <p><strong>{typeof feature.level === "number" ? "Level " + feature.level + " · " : ""}{text(feature.name)}</strong> {text(feature.description)}</p>
            {roll && <small>{roll.timing === "bonus" ? "bonus action" : roll.timing} · {roll.formula} {roll.damageType} {roll.effect}</small>}
            {featureLines(feature).map((line, i) => <p key={i}><small>{line}</small></p>)}
          </div>;
        })}
        {entry.type === "spell" && mechanicLines(data).map((line) => <p key={line}><small>{line}</small></p>)}
        {poolLines(data.resources).map((line) => <p key={line}><small>{line}</small></p>)}
        {!!text(data.higherLevels) && <p>At higher levels · {text(data.higherLevels)}</p>}
        {!!text(data.manualAdjudication) && <p>Table ruling · {text(data.manualAdjudication)}</p>}
      </article>;
    })}
  </details>;
}
