import type { Actor, Item, MapAsset, Token } from "@open-tabletop/core";
import { BowArrow, Dices, FlaskConical, HeartPulse, Shield, Sparkles, Swords, Wand2, type LucideIcon } from "lucide-react";
import { ActorPortrait } from "./actor-identity.js";
import { actorActionOptions, actorArmorClass, actorHitPoints } from "./actor-sheet-data.js";
import type { HotbarSheet } from "./hotbar-actor-sheets.js";
import { hotbarRolls } from "./hotbar-actor-sheets.js";
import { t } from "./i18n.js";
import "./action-bar.css";

export type ActionLook = "melee" | "ranged" | "spell" | "heal" | "item" | "other";
export interface ReadyAction {
  rollId: string;
  label: string;
  look: ActionLook;
  /** What the main button rolls: "+5" for an attack, otherwise its dice. */
  roll?: string;
  damage?: { rollId: string; formula: string };
  bonus: boolean;
  /** Uses up the turn's action. */
  main?: boolean;
}

export const lookIcons: Record<ActionLook, LucideIcon> = {
  melee: Swords, ranged: BowArrow, spell: Wand2, heal: HeartPulse, item: FlaskConical, other: Sparkles,
};

function toHit(formula: string) {
  const bonus = /^1d20\s*([+-]\s*\d+)?$/.exec(formula.trim());
  return bonus ? (bonus[1] ?? "+0").replace(/\s/g, "") : formula;
}

/** What a character can do right now, attacks first. Damage that belongs to an
 * attack stays beside it, because nobody looks for the two separately. */
export function readyActions(actor: Actor, items: Item[], sheet: HotbarSheet | undefined, canWriteChat: boolean): ReadyAction[] {
  const rolls = new Map(hotbarRolls(actor, sheet, canWriteChat).map((roll) => [roll.id, roll]));
  if (!sheet || !rolls.size) return [];
  if (sheet.kind === "declarative-v1") {
    return [...rolls.values()].map((roll) => ({ rollId: roll.id, label: roll.label, look: "other", roll: roll.formula, bonus: false }));
  }
  const options = actorActionOptions(actor, items, sheet.quickRolls).filter((option) => rolls.has(option.rollId));
  const attacks = options.flatMap(({ rollId }) => rollId.endsWith("-attack") ? [rollId.slice(0, -"attack".length)] : []);
  const cast = new Set<string>();
  const ready = options.flatMap((option): (ReadyAction & { rank: number })[] => {
    const { rollId } = option;
    const attack = rollId.endsWith("-attack");
    if (!attack && attacks.some((stem) => rollId.startsWith(stem))) return [];
    const roll = rolls.get(rollId)!;
    // Traits like Resourceful are always on, so there is nothing to press.
    if (option.actionKind === "free" && roll.formula === "0" && rollId.startsWith("species-")) return [];
    const facts = "metadata" in roll ? roll.metadata as Record<string, unknown> | undefined : undefined;
    const damageId = attack ? rollId.slice(0, -"attack".length) + "damage" : "";
    const damage = rolls.get(damageId);
    const caster = items.find((item) => item.type === "spell" && rollId.startsWith(`spell-${item.id}-`));
    const spell = Boolean(caster);
    // A spell is one button. Its extra dice and effects are on the sheet.
    if (caster) {
      if (cast.has(caster.id)) return [];
      if (rollId.endsWith("-secondary-damage") && options.some((other) => other.rollId === `spell-${caster.id}-effect`)) return [];
      cast.add(caster.id);
    }
    const range = `${facts?.weaponKind ?? ""} ${facts?.range ?? ""}`;
    const healing = /healing$/.test(rollId);
    const look: ActionLook = healing ? "heal" : spell ? "spell"
      : attack ? /ranged|\d+\s*\/\s*\d+/i.test(range) ? "ranged" : "melee"
      : rollId.startsWith("item-") ? "item" : "other";
    const unarmed = rollId.startsWith("unarmed-strike");
    return [{
      rollId, look, bonus: option.actionKind === "bonusAction", main: option.actionKind === "action",
      label: (option.label || roll.label).replace(/ (attack|damage|healing|effect)$/i, ""),
      roll: attack ? toHit(roll.formula ?? "") : roll.formula && roll.formula !== "0" ? roll.formula : undefined,
      damage: damage?.formula ? { rollId: damageId, formula: damage.formula } : undefined,
      rank: unarmed ? 4 : attack ? 0 : spell ? 1 : healing ? 2 : 3,
    }];
  });
  return ready.sort((left, right) => left.rank - right.rank).map(({ rank: _rank, ...action }) => action);
}

/** Who is acting: portrait, name, hit points and armor at a glance. */
export function ActorVitals({ actor, token, items, assets, onOpen }: {
  actor: Actor; token?: Token; items: Item[]; assets: readonly MapAsset[]; onOpen(): void;
}) {
  const hp = actorHitPoints(actor);
  const armor = actorArmorClass(actor, items);
  const share = hp && hp.max > 0 ? Math.min(1, Math.max(0, hp.current / hp.max)) : undefined;
  const facts = [hp && t("{0} of {1} hit points", String(hp.current), String(hp.max)), armor && t("Armor class {0}", String(armor.value))].filter(Boolean).join(", ");
  return <button type="button" className="action-bar-actor" data-low={share !== undefined && share <= .25 || undefined}
    aria-label={`${t("Open sheet for {0}", actor.name)}${facts ? `, ${facts}` : ""}`} title={t("Open sheet for {0}", actor.name)} onClick={onOpen}>
    <ActorPortrait actor={actor} token={token} assets={assets} />
    <span className="action-bar-vitals">
      <strong>{actor.name}</strong>
      <span className="action-bar-facts">
        {hp && <span className="action-bar-hp">{hp.current}<small>/{hp.max}</small></span>}
        {armor && <span className="action-bar-armor"><Shield size={12} aria-hidden="true" />{armor.value}</span>}
      </span>
      {share !== undefined && <span className="action-bar-health" aria-hidden="true"><i style={{ inlineSize: `${share * 100}%` }} /></span>}
    </span>
  </button>;
}

export function ReadyActions({ actions, disabled, actionGone, limit = 6, onRun, onMore }: {
  actions: ReadyAction[]; disabled: boolean; /** Running took it. */ actionGone?: boolean; limit?: number; onRun(rollId: string): void; onMore(): void;
}) {
  const shown = actions.length > limit ? actions.slice(0, limit - 1) : actions;
  return <div className="ready-actions" role="group" aria-label={t("Ready actions")}>
    {shown.map((action) => {
      const Icon = lookIcons[action.look];
      return <span className="ready-action" key={action.rollId} data-look={action.look}>
        <button type="button" disabled={disabled || (actionGone && action.main)} title={actionGone && action.main ? t("Dashing took your action") : undefined} onClick={() => onRun(action.rollId)}
          aria-label={[action.label, action.roll, action.bonus ? t("Bonus action") : ""].filter(Boolean).join(", ")}>
          <Icon size={18} aria-hidden="true" />
          <span className="ready-action-name">{action.label}</span>
          {(action.roll || action.bonus) && <span className="ready-action-roll">{action.roll}{action.bonus && <em>{t("Bonus")}</em>}</span>}
        </button>
        {action.damage && <button type="button" className="ready-action-damage" disabled={disabled} onClick={() => onRun(action.damage!.rollId)}
          aria-label={t("{0} damage, {1}", action.label, action.damage.formula)} title={t("Roll damage")}>
          <Dices size={13} aria-hidden="true" />{action.damage.formula}
        </button>}
      </span>;
    })}
    {shown.length < actions.length && <button type="button" className="ready-action-more" onClick={onMore}>{t("+{0} more", String(actions.length - shown.length))}</button>}
  </div>;
}
