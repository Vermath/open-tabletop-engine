import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { dnd5eAbilities, type Dnd5eAbility } from "@open-tabletop/api-contracts/domain-types";
import type { CharacterPreviewDetails } from "@open-tabletop/api-contracts/character-scores";
import { t } from "./i18n.js";
import { prettyOriginId } from "./sheet-format.js";

export interface CharacterCreatorRulesPreview {
  ok: boolean;
  issues: Array<{ field: string; code: string; message: string }>;
  derived?: {
    abilityScores: Record<string, number>;
    abilityModifiers: Record<string, number>;
    savingThrows: Record<string, number>;
    armorClass: number;
    hitPoints: { current: number; max: number };
    speed: number;
    proficiencyBonus: number;
    details?: CharacterPreviewDetails;
  };
}

type DerivedSheet = NonNullable<CharacterCreatorRulesPreview["derived"]>;

function modifier(value: number) {
  return (value >= 0 ? "+" : "") + value;
}

/** Pairs "Greatsword Attack" with "Greatsword Damage" so each weapon or spell reads as one row. */
export function previewAttacks(actions: CharacterPreviewDetails["actions"]) {
  // Two daggers are two items with the same numbers; one row covers both.
  const seen = new Set<string>();
  return actions.flatMap((row) => {
    const name = /^(.+) Attack$/.exec(row.label)?.[1];
    if (!name || seen.has(name)) return [];
    seen.add(name);
    const bonus = /^1d20\s*([+-]\s*\d+)$/.exec(row.formula)?.[1]?.replace(/\s/g, "");
    return [{ name, hit: bonus ?? row.formula, damage: actions.find((other) => other.label === name + " Damage")?.formula.replace(/[+-]0$/, "") }];
  });
}

function PreviewDetails({ sheet }: { sheet?: DerivedSheet }) {
  const extra = sheet?.details;
  const armor = extra?.armor;
  const actions = extra?.actions ?? [];
  const equipment = extra?.equipment ?? [];
  return <div className="creator-sheet-extra">
    <details>
      <summary tabIndex={0}>{t("Actions and rolls")}</summary>
      {actions.length ? <ul className="creator-preview-list">
        {actions.map((row, index) => <li key={index}>
          <span>{row.label} <small>{row.kind === "bonusAction" ? t("bonus action") : t(row.kind)}</small></span>
          {row.formula !== "0" && <strong>{row.formula}</strong>}
        </li>)}
      </ul> : <p>{t("Actions will appear here when available.")}</p>}
    </details>
    <details>
      <summary tabIndex={0}>{t("How the stats work")}</summary>
      {armor && extra && sheet ? <>
        <p><b>{t("Armor Class")}</b> {armor.name} {armor.base}, {t("Dexterity")} {modifier(armor.dexterity)}
          {armor.shield ? ", " + t("shield") + " " + modifier(armor.shield) : ""}
          {armor.bonus ? ", " + t("other bonuses") + " " + modifier(armor.bonus) : ""} = {sheet.armorClass}.</p>
        <p><b>{t("Hit Points")}</b> {t("{0} from class and species, Constitution {1} = {2}.", sheet.hitPoints.max - sheet.abilityModifiers.constitution!, modifier(sheet.abilityModifiers.constitution!), sheet.hitPoints.max)}</p>
        <p><b>{t("Speed")}</b> {t("{0} ft. from species", sheet.speed - extra.armorPenalty)}{extra.armorPenalty ? t(", {0} ft. from armor. Raise Strength or choose lighter gear", modifier(extra.armorPenalty)) : ""}.</p>
        <p><b>{t("Initiative")}</b> {extra.initiative}. {t("Your ability modifier increases by one for every two points above 10.")}</p>
        <p><b>{t("Saving throws")}</b> {t("include +{0} for each save your class grants proficiency in.", sheet.proficiencyBonus)}</p>
        <ul className="creator-preview-list">
          {dnd5eAbilities.map((ability) => <li key={ability}>
            <span>{t(prettyOriginId(ability))}{sheet.savingThrows[ability] !== sheet.abilityModifiers[ability] ? " · " + t("proficient") : ""}</span>
            <strong>{modifier(sheet.savingThrows[ability]!)}</strong>
          </li>)}
        </ul>
      </> : <p>{t("Calculation details will appear here when available.")}</p>}
    </details>
    <details>
      <summary tabIndex={0}>{t("Starting gear")}</summary>
      {equipment.length ? <ul className="creator-preview-list">
        {equipment.map((item, index) => <li key={index}>
          <span>{item.name}{item.equipped && <small> {t("equipped")}</small>}</span><strong>×{item.quantity}</strong>
        </li>)}
      </ul> : <p>{extra ? t("No items in these packages.") : t("Equipment will appear here when available.")}</p>}
    </details>
  </div>;
}

export interface SheetIdentity {
  icon?: ReactNode;
  name: string;
  /** For example "Level 1 Orc Fighter". */
  title: string;
  background?: string;
  abilities?: Partial<Record<Dnd5eAbility, { score: number; modifier: number }>>;
  skills: Array<{ id: string; label: string; ability: string; expert?: boolean }>;
  languages: string[];
  features: string[];
  spells: string[];
  gold: number;
}

/** The sheet that stays beside the creator. Choices show at once; the table's rules server
 * works out Armor Class, Hit Points, saves and attacks. */
export function CharacterSheetPreview({ identity, load, onReview, build, suggested, waiting }: {
  identity: SheetIdentity;
  /** Undefined while the choices cannot be calculated yet. */
  build?: string;
  suggested: boolean;
  waiting?: string;
  load?(signal: AbortSignal): Promise<CharacterCreatorRulesPreview>;
  onReview(build: string, issues: string[]): void;
}) {
  const [last, setLast] = useState<{ build: string; result: CharacterCreatorRulesPreview | "error" }>();
  const [shown, setShown] = useState<DerivedSheet>();
  const result = last?.build === build ? last?.result : undefined;
  const [retry, setRetry] = useState(0);
  // Key the data by rules alone. Keep open details open while adjusting
  // a score. Typing a name or changing the owner never resends choices.
  const calculate = useEffectEvent((signal: AbortSignal) => load!(signal));
  const reviewed = useEffectEvent(onReview);
  const ready = !!load && build !== undefined;
  useEffect(() => {
    if (!ready || build === undefined) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void calculate(controller.signal).then((preview) => {
        if (controller.signal.aborted) return;
        setLast({ build, result: preview });
        setShown(preview.ok ? preview.derived : undefined);
        reviewed(build, preview.ok ? [] : preview.issues.map((issue) => issue.message));
      }).catch(() => {
        if (!controller.signal.aborted) setLast({ build, result: "error" });
      });
    }, 180);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [build, ready, retry]);

  // Keep the previous numbers in place, dimmed, while the host calculates.
  // A slow preview must never shift the sheet out from under a pointer.
  const current = ready && result && result !== "error" && result.ok ? result.derived : undefined;
  const sheet = current ?? (result === "error" || !ready ? undefined : shown);
  const proficiency = sheet?.proficiencyBonus ?? 2;
  const attacks = previewAttacks(sheet?.details?.actions ?? []);
  const initiative = /^1d20\s*([+-]\s*\d+)$/.exec(sheet?.details?.initiative ?? "")?.[1];
  const row = (label: string, values: string[]) => values.length > 0 &&
    <p className="creator-sheet-line"><b>{label}</b> {values.join(", ")}</p>;
  return (
    <section className="creator-sheet-card" data-pending={!current || undefined}
      aria-label={current ? suggested ? t("Suggested character sheet preview") : t("Authoritative character sheet preview") : undefined}>
      <header>
        <span className="creator-crest" aria-hidden="true">{identity.icon}</span>
        <div>
          <strong className="creator-sheet-name">{identity.name || t("Unnamed hero")}</strong>
          <p>{identity.title}</p>
          {identity.background && <small>{identity.background}</small>}
        </div>
      </header>
      {load && <dl className="creator-vitals" aria-hidden={!sheet}>
        <div><dt>{t("Armor Class")}</dt><dd>{sheet?.armorClass ?? "—"}</dd></div>
        <div><dt>{t("Hit Points")}</dt><dd>{sheet ? `${sheet.hitPoints.current}/${sheet.hitPoints.max}` : "—"}</dd></div>
        <div><dt>{t("Speed")}</dt><dd>{sheet ? `${sheet.speed} ft.` : "—"}</dd></div>
        <div><dt>{t("Initiative")}</dt><dd>{initiative ?? (sheet?.details ? "+0" : "—")}</dd></div>
      </dl>}
      <div className="creator-abilities" role="region" aria-label={t("Final ability score preview")}>
        <dl>
          {dnd5eAbilities.map((ability) => {
            const value = identity.abilities?.[ability];
            const save = sheet?.savingThrows[ability];
            const trained = save !== undefined && save !== sheet?.abilityModifiers[ability];
            return <div key={ability}>
              <dt>{t(prettyOriginId(ability))}</dt>
              <dd><strong>{value ? modifier(value.modifier) : "—"}</strong> <span>{value?.score ?? "—"}</span></dd>
              {save !== undefined && <dd className={trained ? "creator-save trained" : "creator-save"}>{t("Save {0}", modifier(save))}</dd>}
            </div>;
          })}
        </dl>
      </div>
      {attacks.length > 0 && <table className="creator-attacks">
        <thead><tr><th scope="col">{t("Attack")}</th><th scope="col">{t("To hit")}</th><th scope="col">{t("Damage")}</th></tr></thead>
        <tbody>{attacks.map((attack) => <tr key={attack.name}><th scope="row">{attack.name}</th><td>{attack.hit}</td><td>{attack.damage ?? "—"}</td></tr>)}</tbody>
      </table>}
      {identity.skills.length > 0 && <ul className="creator-sheet-skills" aria-label={t("Trained skills")}>
        {identity.skills.map((skill) => {
          const base = identity.abilities?.[skill.ability as Dnd5eAbility]?.modifier;
          return <li key={skill.id}>{t(skill.label)}{base !== undefined && <b> {modifier(base + proficiency * (skill.expert ? 2 : 1))}</b>}</li>;
        })}
      </ul>}
      {row(t("Features"), identity.features)}
      {row(t("Spells"), identity.spells)}
      {row(t("Languages"), identity.languages)}
      {row(t("Gold"), [`${identity.gold} gp`])}
      {load && <PreviewDetails sheet={sheet} />}
      {load && <div className="creator-sheet-status">
        {!ready ? <p role="status">{waiting}</p>
          : result === "error" ? <p className="creator-error" role="alert">{t("Sheet preview unavailable.")} <button className="ghost-button small" type="button"
            onClick={() => { setLast(undefined); setRetry((count) => count + 1); }}>{t("Retry")}</button></p>
            : result && !result.ok ? <p>{t("Some choices need another look.")}</p>
              : !current ? <p role="status">{t("Calculating sheet…")}</p>
                : <p>{suggested ? t("Suggestions fill the choices you haven’t made yet.") : t("Everything on this sheet is your choice.")}</p>}
      </div>}
    </section>
  );
}
