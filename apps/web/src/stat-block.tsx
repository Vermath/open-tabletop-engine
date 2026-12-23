import { numericValue, recordValue, stringArrayValue, stringValue } from "./sheet-format.js";
import { formatAmount, words } from "./compendium-entries.js";
import { t } from "./i18n.js";
import "./stat-block.css";

const abilities = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];
const signed = (value: number) => (value < 0 ? "−" : "+") + Math.abs(value);
const modifier = (score: number) => Math.floor((score - 10) / 2);

function rows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(recordValue).filter((row) => stringValue(row.name)) : [];
}

function speedText(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  return Object.entries(recordValue(value)).filter(([, feet]) => typeof feet === "number" && feet > 0)
    .map(([kind, feet]) => kind === "walk" ? `${feet} ft.` : `${words(kind)} ${feet} ft.`).join(", ") || undefined;
}

/** A trait or action as a book prints it: a bold name, then what it does. */
export function Feature({ row }: { row: Record<string, unknown> }) {
  const save = recordValue(row.save);
  const attack = typeof row.attackBonus === "number" && t("{0} to hit", signed(row.attackBonus));
  const saving = stringValue(save.ability) && t("DC {0} {1} save", String(save.dc ?? "—"), words(String(save.ability)));
  const damage = stringValue(row.damageFormula) && [stringValue(row.damageFormula), stringValue(row.damageType)].filter(Boolean).join(" ") +
    (save.success === "half" ? " " + t("(half on a success)") : "");
  const numbers = [attack, stringValue(row.range), saving, damage, stringValue(row.condition)].filter(Boolean).join(" · ");
  const recharge = stringValue(row.recharge);
  const prose = [...stringArrayValue(row.effects) ?? [], stringValue(row.description) ?? stringValue(row.summary)].filter((text): text is string => Boolean(text) && !/^Use this effect roll/.test(text!));
  return <p className="stat-feature"><strong>{stringValue(row.name)}{recharge && <em> ({/^\d/.test(recharge) && !recharge.includes("/") ? t("Recharge {0}", recharge) : recharge})</em>}.</strong>
    {numbers && <span className="stat-feature-numbers"> {numbers}.</span>}{prose.length > 0 && " " + prose.join(" ")}</p>;
}

/** A monster's stat block, laid out the way players already know how to read. */
export function StatBlock({ block }: { block: Record<string, unknown> }) {
  const scores = recordValue(block.abilities);
  const saves = recordValue(block.saves ?? block.savingThrows);
  const skills = Object.entries(recordValue(block.skills)).filter(([, value]) => typeof value === "number") as [string, number][];
  const legendary = recordValue(block.legendaryActions);
  const actions = rows(block.actions).filter((row) => row.name !== "Legendary Actions");
  const grouped = [
    { title: t("Traits"), rows: rows(block.traits) },
    { title: t("Actions"), rows: actions.filter((row) => row.kind !== "bonus" && row.kind !== "bonusAction" && row.kind !== "reaction") },
    { title: t("Bonus actions"), rows: actions.filter((row) => row.kind === "bonus" || row.kind === "bonusAction") },
    { title: t("Reactions"), rows: [...actions.filter((row) => row.kind === "reaction"), ...rows(block.reactions)] },
    { title: t("Legendary actions"), rows: rows(block.legendaryActions) },
  ].filter((group) => group.rows.length);
  const lines = [
    skills.length > 0 && [t("Skills"), skills.map(([name, value]) => `${words(name)} ${signed(value)}`).join(", ")],
    stringArrayValue(block.senses)?.length && [t("Senses"), stringArrayValue(block.senses)!.join(", ")],
    stringArrayValue(block.languages)?.length && [t("Languages"), stringArrayValue(block.languages)!.join(", ")],
    stringArrayValue(block.gear)?.length && [t("Gear"), stringArrayValue(block.gear)!.join(", ")],
    typeof block.xp === "number" && [t("Worth"), t("{0} XP", formatAmount(block.xp))],
  ].filter((line): line is [string, string] => Array.isArray(line));
  const speed = speedText(block.speed);
  const initiative = typeof block.initiative === "number" ? signed(block.initiative) : undefined;
  return (
    <section className="stat-block" aria-label={t("Stat block")}>
      <dl className="stat-vitals">
        <div><dt>{t("Armor class")}</dt><dd>{String(block.armorClass ?? "—")}</dd></div>
        <div><dt>{t("Hit points")}</dt><dd>{String(block.hitPoints ?? "—")}{stringValue(block.hitDice) && <small>{stringValue(block.hitDice)}</small>}</dd></div>
        {initiative && <div><dt>{t("Initiative")}</dt><dd>{initiative}</dd></div>}
        {speed && <div className="stat-speed"><dt>{t("Speed")}</dt><dd>{speed}</dd></div>}
      </dl>
      {Object.keys(scores).length > 0 && <div className="stat-abilities">
        {abilities.map((ability) => {
          const score = numericValue(scores[ability], 10);
          const save = typeof saves[ability] === "number" ? saves[ability] as number : modifier(score);
          return <div key={ability}>
            <span>{words(ability).slice(0, 3)}</span>
            <strong>{signed(modifier(score))}</strong>
            <small>{score}</small>
            <em data-trained={save !== modifier(score) || undefined}>{t("save {0}", signed(save))}</em>
          </div>;
        })}
      </div>}
      {lines.length > 0 && <dl className="stat-lines">{lines.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
      {grouped.map((group) => <div className="stat-features" key={group.title}>
        <h5>{group.title}</h5>
        {group.rows.map((row, index) => <Feature key={index} row={row} />)}
      </div>)}
      {stringArrayValue(legendary.options)?.length ? <div className="stat-features">
        <h5>{t("Legendary actions")}</h5>
        <p className="stat-feature">{t("{0} uses a round, right after another creature’s turn:", String(legendary.uses ?? 3))} {stringArrayValue(legendary.options)!.join(", ")}.</p>
      </div> : null}
    </section>
  );
}
