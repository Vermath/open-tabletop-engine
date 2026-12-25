import type { Item } from "@open-tabletop/core";
import { actorArmorClass, itemPreparedLabel } from "./actor-sheet-data.js";
import { actorConditionLabels } from "./actor-conditions.js";
import { actorResourceLabels, type ActorCoreStatisticRoll } from "./actor-sheet-model.js";
import { dnd5eSrdActorClassLevels } from "./dnd-class-levels.js";
import { actorAggregateHitDice, actorHitDicePools } from "./hit-dice-rest-card.js";
import { numericValue, recordValue, stringArrayValue, stringValue, titleCaseLabel } from "./sheet-format.js";
import type { PrivateCharacterSheet } from "./character-tools.js";

function pool(value: unknown) {
  const { current, max } = recordValue(value);
  return typeof current === "number" && typeof max === "number" ? current + " / " + max : undefined;
}

function slots(value: unknown, label: string) {
  return Object.entries(recordValue(value)).flatMap(([tier, entry]) => {
    const amount = pool(entry);
    return amount ? [label + " " + tier.replace(/^level/i, "") + " · " + amount] : [];
  });
}

function roll(stat?: ActorCoreStatisticRoll) {
  return stat?.automaticFailure ? "Auto fail" : stat?.formula;
}

function Line({ name, values }: { name: string; values?: string[] }) {
  return values?.length ? <p><strong>{name}</strong> · {values.join(" · ")}</p> : null;
}

function List({ name, rows }: { name: string; rows: Array<[string, string]> }) {
  if (!rows.length) return null;
  return <section>
    <h3>{name}</h3>
    <dl className="paper-list">
      {rows.map(([key, value], i) => <div key={i}><dt>{key}</dt><dd>{value}</dd></div>)}
    </dl>
  </section>;
}

function equipment(items: Item[], attuned?: string[]): [string, string][] {
  const names = new Map(items.map(({ id, name }) => [id, name]));
  return items.filter((item) => item.type !== "spell").map((item) => {
    const inventory = recordValue(item.data.dnd5eInventory);
    const quantity = numericValue(inventory.quantity, numericValue(item.data.quantity, 1));
    const inside = names.get(stringValue(inventory.parentItemId) ?? "");
    const ammo = names.get(stringValue(inventory.ammunitionSourceItemId) ?? "");
    const details = [
      inside && "In " + inside, ammo && "Uses " + ammo, item.data.equipped === true && "Equipped",
      (item.data.attuned === true || attuned?.includes(item.id)) && "Attuned",
    ].filter(Boolean);
    return [item.name + (quantity === 1 ? "" : " × " + quantity), details.join(" · ") || titleCaseLabel(item.type)];
  });
}

/** Only print named play fields and roll formulas. Keep IDs, prompts, notes
 * and raw metadata out of the PDF, including for arbitrary system data. */
export function CharacterPrintSheet({ actor, items, systemLabel, stats, sheet }: PrivateCharacterSheet) {
  const { data } = actor;
  const carried = items.filter((item) => item.actorId === actor.id && item.campaignId === actor.campaignId && item.systemId === actor.systemId);
  const custom = sheet?.kind === "declarative-v1";
  const classes = custom ? [] : dnd5eSrdActorClassLevels(actor).map(({ className, level }) => className + " " + level);
  const identity = custom ? [] : [
    classes.join(" / ") || (typeof data.level === "number" ? "Level " + data.level : ""),
    typeof data.rank === "number" && "Rank " + data.rank, stringValue(data.species), stringValue(data.background), stringValue(data.archetype),
    typeof data.xp === "number" && data.xp + " XP",
  ].filter(Boolean);
  const hitDice = actorHitDicePools(actor);
  const hitDie = actorAggregateHitDice(actor);
  const pools = hitDice.length ? hitDice.map((entry) => entry.className + " " + entry.size + " · " + pool(entry))
    : hitDie ? [hitDie.size + " · " + pool(hitDie)] : [];
  const armor = stats?.armorClass ?? actorArmorClass(actor, carried);
  const vital = [
    ["HP", pool(data.hp)], [armor?.name ?? "Armor Class", armor?.value], ["Initiative", roll(stats?.initiative)],
    ["Speed", stats?.speed !== undefined && stats.speed + " ft"],
    ["Proficiency", typeof data.proficiencyBonus === "number" && "+" + data.proficiencyBonus],
    ["Strain", pool(data.strain)], ["Composure", pool(data.composure)],
  ].filter(([, value]) => value !== undefined && value !== false);
  const printed = new Set([
    stats?.initiative?.rollId, stats?.deathSave?.rollId, ...stats?.skills.map((r) => r.rollId) ?? [],
    ...stats?.abilities.flatMap((a) => [a.check?.rollId, a.save?.rollId]) ?? [],
  ]);
  const spells = carried.filter((item) => item.type === "spell")
    .sort((a, b) => numericValue(a.data.level, 0) - numericValue(b.data.level, 0) || a.name.localeCompare(b.name));
  const coins = Object.entries(recordValue(data.currency)).flatMap(([key, value]) =>
    ["cp", "ep", "sp", "gp", "pp"].includes(key) && typeof value === "number" ? [value + " " + key] : []);
  return (
    <article className="character-paper" aria-label="Printable character">
      <header>
        <span>{systemLabel ?? actor.systemId} · Character sheet</span>
        <h2>{actor.name}</h2>
        {identity.length > 0 && <p>{identity.join(" · ")}</p>}
      </header>
      {custom ? <>
        <List name="Sheet" rows={sheet.fields.filter((field) => field.present).map((field) => [field.label, String(field.value ?? "—")])} />
        <List name="Rolls" rows={sheet.quickRolls.map((r) => [r.label, [r.formula, r.cost && "Cost " + r.cost.amount, !r.available && "Unavailable"].filter(Boolean).join(" · ")])} />
      </> : <>
        {vital.length > 0 && <dl className="paper-vitals">
          {vital.map(([name, value]) => <div key={String(name)}><dt>{name}</dt><dd>{value}</dd></div>)}
        </dl>}
        {stats?.deathSave && <p><strong>Death saves</strong> · Successes {stats.deathSave.successes} / 3 · Failures {stats.deathSave.failures} / 3
          {stats.deathSave.state ? " · " + stats.deathSave.state : " · " + stats.deathSave.formula}</p>}
        <Line name="Hit dice" values={pools} />
        <Line name="Conditions" values={actorConditionLabels(actor)} />
        <Line name="Resources" values={actorResourceLabels(actor)} />
        <Line name="Spell slots" values={[...slots(data.spellSlots, "Level"), ...slots(data.pactSlots, "Pact level")]} />
        {!!stats?.abilities.length && <table>
          <thead><tr><th>Ability</th><th>Score</th><th>Check</th><th>Save</th></tr></thead>
          <tbody>{stats.abilities.map((a) => <tr key={a.key}>
            <th scope="row">{a.label}</th><td>{a.score ?? "—"}</td><td>{roll(a.check) ?? "—"}</td><td>{roll(a.save) ?? "—"}</td>
          </tr>)}</tbody>
        </table>}
        <Line name="Passives" values={stats?.passives.map((row) => row.label + " " + row.value)} />
        <List name="Skills" rows={stats?.skills.map((r) => [r.label, roll(r)!]) ?? []} />
        <List name="Actions and rolls" rows={sheet?.quickRolls?.filter((r) => !printed.has(r.id) && r.formula !== "0")
          .map((r) => [r.label, r.metadata?.automaticFailure ? "Auto fail" : r.formula]) ?? []} />
        <Line name="Features" values={stringArrayValue(data.features)} />
        <Line name="Feats" values={stringArrayValue(data.feats)?.map(titleCaseLabel)} />
        <Line name="Tools" values={stringArrayValue(data.toolProficiencies)?.map(titleCaseLabel)} />
        <Line name="Languages" values={stringArrayValue(data.languages)?.map(titleCaseLabel)} />
        <Line name="Coins" values={typeof data.currency === "number" ? [String(data.currency)] : coins} />
      </>}
      <List name="Spells" rows={spells.map((s) => {
        const tier = s.data.homebrewAbility ? "Ability" : s.data.level === 0 ? "Cantrip" : typeof s.data.level === "number" ? "Level " + s.data.level : "";
        return [s.name, [tier, itemPreparedLabel(s)].filter(Boolean).join(" · ")];
      })} />
      <List name="Inventory" rows={equipment(carried, stringArrayValue(data.attunedItemIds) ?? stringArrayValue(recordValue(data.rulesEngine).attunedItemIds))} />
      <section className="paper-writing"><h3>Session notes</h3><hr /><hr /><hr /></section>
    </article>
  );
}
