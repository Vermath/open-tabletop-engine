import { dnd5eAmmunitionBundle } from "@open-tabletop/api-contracts/dnd-gear";
import type { Actor, CompendiumCatalogEntry } from "@open-tabletop/core";
import {
  Axe, Backpack, BookOpen, Bot, Brain, Bug, CircleAlert, Cross, Droplets, Drama, Eye, FlaskConical, Flame, Gem, Ghost, Hammer, HeartPulse, Leaf, Moon, Mountain,
  PawPrint, ScrollText, Shield, Skull, Snowflake, Sparkles, Sun, Swords, User, Volume2, Wand2, Waves, Wind, Zap, type LucideIcon,
} from "lucide-react";
import { useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import {
  campaignEntryText, compendiumEntryLine, compendiumFacts, compendiumShelf, compendiumSummary, entryStatBlock, formatAmount, words, type StatBlocks,
} from "./compendium-entries.js";
import { t } from "./i18n.js";
import { isPlaceableMonster, MonsterPlacementButton } from "./monster-placement-button.js";
import { recordValue, stringArrayValue, stringValue } from "./sheet-format.js";
import { Feature, StatBlock } from "./stat-block.js";

const creatureIcons: [RegExp, LucideIcon, string][] = [
  [/dragon/i, Flame, "red"], [/undead/i, Skull, "muted"], [/beast/i, PawPrint, "green"], [/plant/i, Leaf, "green"], [/ooze/i, Droplets, "teal"],
  [/elemental/i, Waves, "teal"], [/construct/i, Bot, "muted"], [/fiend/i, Drama, "red"], [/celestial/i, Sun, "accent"], [/fey/i, Sparkles, "teal"],
  [/giant/i, Mountain, "accent"], [/aberration/i, Eye, "red"], [/monstrosity/i, Bug, "red"], [/humanoid/i, User, "accent"],
];
const damageIcons: Record<string, [LucideIcon, string]> = {
  fire: [Flame, "red"], cold: [Snowflake, "teal"], lightning: [Zap, "accent"], thunder: [Volume2, "teal"], acid: [FlaskConical, "green"], poison: [FlaskConical, "green"],
  necrotic: [Skull, "muted"], radiant: [Sun, "accent"], psychic: [Brain, "red"], force: [Sparkles, "teal"],
};
const schoolIcons: Record<string, [LucideIcon, string]> = {
  abjuration: [Shield, "teal"], conjuration: [Sparkles, "accent"], divination: [Eye, "teal"], enchantment: [Brain, "red"], evocation: [Zap, "accent"],
  illusion: [Drama, "teal"], necromancy: [Skull, "muted"], transmutation: [Wind, "green"],
};
const itemIcons: Record<string, LucideIcon> = {
  weapon: Swords, armor: Shield, tool: Hammer, gear: Backpack, potion: FlaskConical, ring: Gem, wand: Wand2, staff: Wand2, rod: Axe, scroll: ScrollText, "wondrous item": Sparkles,
};
const rarityTints: Record<string, string> = { common: "muted", uncommon: "green", rare: "teal", "very rare": "accent", legendary: "accent", artifact: "red" };

function entryLook(entry: CompendiumCatalogEntry, blocks: StatBlocks): [LucideIcon, string] {
  const { data } = entry;
  if (entry.type === "monster") {
    const kind = stringValue(entryStatBlock(entry, blocks)?.creatureType) ?? "";
    const look = creatureIcons.find(([pattern]) => pattern.test(kind));
    return look ? [look[1], look[2]] : [Ghost, "red"];
  }
  if (entry.type === "spell") return (stringValue(data.healingFormula) ? [HeartPulse, "green"] as [LucideIcon, string] : undefined)
    ?? damageIcons[stringValue(data.damageType) ?? ""] ?? schoolIcons[stringValue(data.school) ?? ""] ?? [Wand2, "teal"];
  if (entry.type === "item") {
    const magic = compendiumShelf(entry) === "magic";
    return [itemIcons[stringValue(magic ? data.magicItemCategory : data.equipmentCategory ?? data.category) ?? ""] ?? Backpack, magic ? rarityTints[stringValue(data.rarity) ?? ""] ?? "teal" : "muted"];
  }
  return entry.type === "condition" ? [entry.id === "unconscious" ? Moon : CircleAlert, "red"] : [entry.type === "background" ? Cross : BookOpen, "accent"];
}

export function CompendiumEntryIcon({ entry, blocks, large }: { entry: CompendiumCatalogEntry; blocks: StatBlocks; large?: boolean }) {
  const [Icon, tint] = entryLook(entry, blocks);
  return <span className="compendium-icon" data-large={large || undefined} style={{ "--tint": `var(--${tint})` } as CSSProperties} aria-hidden="true"><Icon size={large ? 30 : 18} /></span>;
}

function saveText(value: unknown): string | undefined {
  const save = recordValue(value);
  const ability = stringValue(save.ability);
  return ability && words(ability) + (stringValue(save.success)?.startsWith("half") ? " " + t("(half on a success)") : "");
}

function areaText(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  const area = recordValue(value);
  return stringValue(area.shape) && [area.radiusFt && `${area.radiusFt}-foot-radius`, area.sizeFt && `${area.sizeFt}-foot`, area.lengthFt && `${area.lengthFt}-foot`, area.shape].filter(Boolean).join(" ");
}

const castingTimes = (value: string) => value === "action" ? t("Action") : value === "bonus" ? t("Bonus action") : value === "reaction" ? t("Reaction") : words(value);
const formula = (value: unknown) => stringValue(value)?.replace(/@attributes\.(\w+)/g, (_, ability: string) => words(ability).slice(0, 3));

/** Campaign spells list their components. Bundled ones only price them. */
function componentText(value: unknown): string | undefined {
  const { verbal, somatic, material } = recordValue(value);
  const parts = [verbal === true && "V", somatic === true && "S", stringValue(material) && `M (${stringValue(material)})`].filter(Boolean);
  return parts.length ? parts.join(", ") : undefined;
}

/** The short rows at the top of a spell or an item. */
function entryRows(entry: CompendiumCatalogEntry): [string, string][] {
  const { data } = entry;
  const type = stringValue(data.damageType) ?? "";
  const rows: [string, string | false | undefined][] = entry.type === "spell" ? [
    [t("Casting time"), stringValue(data.action) ? castingTimes(stringValue(data.action)!) : stringValue(data.castingTime)],
    [t("Range"), stringValue(data.range) && words(stringValue(data.range)!)],
    [t("Duration"), words(stringValue(data.duration) ?? "") + (data.concentration === true ? ` (${t("concentration")})` : "")],
    [t("Area"), areaText(data.area)],
    [t("Damage"), stringValue(data.damageFormula ?? data.damage) && `${formula(data.damageFormula ?? data.damage)} ${type}`.trim()],
    [t("Healing"), formula(data.healingFormula)],
    [t("Saving throw"), saveText(data.save) ?? (stringValue(data.saveAbility) && words(stringValue(data.saveAbility)!))],
    [t("Components"), componentText(data.components)],
    [t("Condition"), typeof data.condition === "string" && words(data.condition)],
    [t("At higher levels"), stringValue(data.upcastFormula) && t("+{0} for each level above", formula(data.upcastFormula)!)],
    [t("Triggers"), stringValue(data.trigger)],
    [t("Material"), typeof data.materialCostGp === "number" && (data.consumesMaterial === true ? t("Worth {0} gp, used up", formatAmount(data.materialCostGp)) : t("Worth {0} gp", formatAmount(data.materialCostGp)))],
    [t("Classes"), stringArrayValue(data.classes)?.map(words).join(", ")],
  ] : entry.type === "item" ? [
    [t("Damage"), stringValue(data.damage ?? data.damageFormula) && `${data.damage ?? data.damageFormula} ${type}${stringValue(data.versatileDamage) ? ` (${t("{0} in two hands", String(data.versatileDamage))})` : ""}`.trim()],
    [t("Armor class"), typeof data.armorBase === "number" && String(data.armorBase) + (data.dexBonus !== false ? " + Dex" + (typeof data.dexCap === "number" ? ` (${t("up to {0}", String(data.dexCap))})` : "") : "")],
    [t("Properties"), stringArrayValue(data.properties)?.map(words).join(", ")],
    [t("Mastery"), stringValue(data.mastery) && words(stringValue(data.mastery)!)],
    [t("Strength needed"), typeof data.strengthRequirement === "number" && String(data.strengthRequirement)],
    [t("Stealth"), data.stealthDisadvantage === true && t("Disadvantage")],
    [t("Attunement"), data.requiresAttunement === true && (stringValue(data.attunementRequirement) ?? t("Required"))],
    [t("Cost"), typeof data.costGp === "number" && t("{0} gp", formatAmount(data.costGp))],
    [t("Weight"), typeof data.weightLb === "number" && t("{0} lb", formatAmount(data.weightLb))],
    [t("Crafting"), typeof data.craftingDays === "number" && t("{0} days, {1} gp", String(data.craftingDays), formatAmount(Number(data.craftingCostGp ?? 0)))],
  ] : [];
  return rows.filter((row): row is [string, string] => Boolean(row[1]));
}

export function CompendiumEntryCard({ entry, blocks, anchorId, cardRef, actors, actor, state, pending, sceneId, onActor, onAdd, onBuy, onPlaceMonster, children }: {
  entry: CompendiumCatalogEntry; blocks: StatBlocks; anchorId: string; cardRef: RefObject<HTMLElement | null>;
  actors: Actor[]; actor?: Actor; state: "none" | "current" | "outdated"; pending: boolean; sceneId?: string;
  onActor(actorId: string): void; onAdd(): void; onBuy(quantity: number): void;
  onPlaceMonster?(entryId: string, attemptId: string): Promise<void>; children?: ReactNode;
}) {
  const [quantity, setQuantity] = useState(1);
  const block = entryStatBlock(entry, blocks);
  const summary = compendiumSummary(entry);
  const written = campaignEntryText(entry);
  const rows = entryRows(entry);
  const facts = entry.type === "item" || entry.type === "condition" ? compendiumFacts(entry) : [];
  const cost = typeof entry.data.costGp === "number" && entry.data.costGp >= 0 ? entry.data.costGp : undefined;
  const purchasable = entry.provenance.systemId === "dnd-5e-srd" && entry.type !== "condition" && cost !== undefined;
  const bundle = purchasable ? dnd5eAmmunitionBundle(entry.data) : 1;
  const giveable = !entry.id.startsWith("srd-monster:") && actors.length > 0;
  const reference = entry.data.builderSchemaVersion === "1.0.0" && ["class", "subclass", "species", "background", "feat"].includes(entry.type);
  const { license } = entry.provenance;
  return (
    <article id={anchorId} tabIndex={-1} ref={cardRef} className="compendium-card" aria-label={entry.name} aria-busy={pending}>
      <header>
        <CompendiumEntryIcon large entry={entry} blocks={blocks} />
        <div>
          <h4>{entry.name}</h4>
          <p>{entry.type === "condition" ? t("Condition") : compendiumEntryLine(entry, blocks) || words(entry.type)}{block && stringValue(block.alignment) ? ` · ${stringValue(block.alignment)!.toLowerCase()}` : ""}</p>
        </div>
      </header>
      {isPlaceableMonster(entry) && onPlaceMonster && <div className="compendium-card-actions"><MonsterPlacementButton entry={entry} sceneId={sceneId} onPlace={onPlaceMonster} /></div>}
      {summary && !block && <p className="compendium-card-summary">{summary}</p>}
      {block && <StatBlock block={block} />}
      {rows.length > 0 && <dl className="compendium-card-rows">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
      {written.paragraphs.map((text, index) => <p className="compendium-card-text" key={index}>{text}</p>)}
      {written.features.length > 0 && <div className="stat-features">{written.features.map((row, index) => <Feature key={index} row={row} />)}</div>}
      {facts.length > 0 && <section className="compendium-card-facts" aria-label={t("What it does")}>
        <h5>{t("What it does")}</h5>
        <ul>{facts.map(({ label, value }) => <li key={label}><strong>{label}</strong>{value && <span>{value}</span>}</li>)}</ul>
      </section>}
      {giveable && <div className="compendium-give">
        <label><span>{entry.type === "condition" ? t("Apply to") : t("Give to")}</span>
          <select aria-label={t("Character")} value={actor?.id ?? ""} disabled={pending} onChange={(event) => onActor(event.target.value)}>
            <option value="">{t("Choose a character")}</option>
            {actors.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
          </select>
        </label>
        {purchasable && <label className="compendium-quantity"><span>{bundle > 1 ? t("Packs of {0}", String(bundle)) : t("Quantity")}</span>
          <input aria-label={t("{0} purchase quantity", entry.name)} type="number" inputMode="numeric" min={1} max={99} value={quantity}
            onChange={(event) => setQuantity(Math.max(1, Math.min(99, Math.floor(Number(event.target.value)) || 1)))} />
        </label>}
        <button className="primary-button" type="button" disabled={!actor || pending} onClick={onAdd}>
          {pending ? t("Working…") : entry.type === "condition" ? t("Apply") : actor ? t("Add to {0}", actor.name) : t("Add")}
        </button>
        {purchasable && <button className="ghost-button" type="button" disabled={!actor || pending} onClick={() => onBuy(quantity)}>{t("Buy for {0} gp", formatAmount(cost * quantity))}</button>}
        {actor && state !== "none" && <p className="compendium-owned" data-state={state}>{state === "current" ? t("{0} already has this.", actor.name) : t("{0} has an older version of this.", actor.name)}</p>}
        {reference && <p className="compendium-owned">{t("This adds a reference card. To play with these rules, build or update a character below.")}</p>}
      </div>}
      {children}
      <footer className="compendium-credit">
        {entry.provenance.sourceName} v{entry.provenance.contentVersion} · {license.url ? <a href={license.url} target="_blank" rel="noreferrer">{license.name}</a> : license.name}
      </footer>
    </article>
  );
}
