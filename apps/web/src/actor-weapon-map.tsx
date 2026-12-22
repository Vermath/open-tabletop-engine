import { useEffect, useState, type ReactNode } from "react";
import type { DndWeaponTargetingInput } from "@open-tabletop/api-contracts";
import {
  describeWeaponPath, monsterAttackRanges, weaponCover, weaponDistance, weaponRanges,
  type Actor, type Item, type Scene, type Token,
} from "@open-tabletop/core";
import type { CampaignMemberInfo } from "./api.js";
import type { ActorSheetQuickRoll } from "./actor-sheet-data.js";
import { rulesReviewSeat } from "./rules-review-seat.js";
import { t } from "./i18n.js";

interface Attack {
  seat?: CampaignMemberInfo;
  actor?: Actor;
  target?: Actor;
  scene?: Scene;
  selected?: Token;
  tokens: Token[];
  items: Item[];
  rollId?: string;
  quickRoll?: ActorSheetQuickRoll;
  scope: string;
  turn?: string;
}

interface Choice {
  scope: string;
  from?: string;
  to?: string;
  mode: DndWeaponTargetingInput["mode"];
  ruling?: { revision: string; value: DndWeaponTargetingInput["ruling"] };
}

export function weaponPathOptions({ seat, actor, target, scene, selected, rollId, quickRoll, items, tokens, scope, turn }: Attack) {
  if (!rulesReviewSeat(seat) || !scene || scene.gridType === "gridless" ||
      actor?.systemId !== "dnd-5e-srd" || target?.systemId !== actor.systemId || actor.id === target.id ||
      seat.campaignId !== actor.campaignId || seat.campaignId !== target.campaignId || seat.campaignId !== scene.campaignId ||
      (seat.role === "player" && actor.ownerUserId !== seat.userId)) return;
  const weapon = items.find(row => row.actorId === actor.id && rollId === "item-" + row.id + "-attack");
  const monster = quickRoll && quickRoll.id === rollId && quickRoll.metadata?.attackType === "monster";
  const ranges = weapon ? weaponRanges(weapon) : monster ? monsterAttackRanges(quickRoll.metadata?.range) : [];
  if (!ranges.length) return;
  const pieces = (id: string) => tokens.filter(token => token.sceneId === scene.id && token.actorId === id && token.layer !== "map");
  const attackers = pieces(actor.id), targets = pieces(target.id);
  const marked = targets.filter(token => token.targetedByUserIds?.includes(seat.userId));
  const from = attackers.find(token => token.id === selected?.id) ?? (attackers.length === 1 ? attackers[0] : undefined);
  const to = marked.length === 1 ? marked[0] : targets.length === 1 ? targets[0] : undefined;
  const key = JSON.stringify([scope, seat.id, seat.updatedAt, seat.role, seat.permissions, scene.id, selected?.id, actor.id, target.id, rollId]);
  return {
    scene, attackers, targets, ranges, manager: seat.role !== "player",
    initial: { scope: key, from: from?.id, to: to?.id, mode: ranges[0]!.mode },
    revision: [actor.updatedAt, target.updatedAt, weapon?.updatedAt, turn],
  };
}

type Options = NonNullable<ReturnType<typeof weaponPathOptions>>;
type Path = { input: { weaponTargeting?: DndWeaponTargetingInput }; problem?: string; control?: ReactNode };

/** Resolve the exact selected pieces on each render. A disappearing piece
 * never silently falls back to another copy of the same actor. */
export function weaponPath(
  options: Options | undefined, choice: Choice | undefined, select: (next?: Choice) => void,
): Path {
  const empty = { input: {} };
  if (!options) return empty;
  const { scene, attackers, targets, ranges, initial, manager } = options;
  const active = choice?.scope === initial.scope ? choice : undefined;
  const source = attackers.find(row => row.id === active?.from), target = targets.find(row => row.id === active?.to);
  const range = ranges.find(row => row.mode === active?.mode);
  if (!active && (!attackers.length || !targets.length)) return empty;
  const toggle = <label className="inline-check">
    <input aria-label={t("Check range and cover")} type="checkbox" checked={Boolean(active)}
      onChange={event => select(event.target.checked ? initial : undefined)} />
    <span><strong>{t("Check range and cover")}</strong><small>{t("Use the pieces on this map")}</small></span>
  </label>;
  if (!active) return { ...empty, control: toggle };

  function picker(label: string, rows: Token[], selected: Token | undefined, key: "from" | "to") {
    return (rows.length > 1 || !selected) && <label className="actor-target-field">
      <span>{label}</span>
      <select value={selected?.id ?? ""} onChange={event => select({ ...active!, [key]: event.target.value, ruling: undefined })}>
        <option value="" disabled>{t("Choose a piece")}</option>
        {rows.map(token => <option key={token.id} value={token.id}>
          {token.name} · x {Math.round(token.x)}, y {Math.round(token.y)}
        </option>)}
      </select>
    </label>;
  }
  const pair = <>{picker("Attacker on map", attackers, source, "from")}{picker("Target on map", targets, target, "to")}</>;
  if (!source || !target || !range) {
    const problem = !attackers.length || !targets.length || !range
      ? "The attack changed. Uncheck map checks or choose another attack."
      : "Choose both pieces to check this attack.";
    return { ...empty, problem, control: <>{toggle}{pair}<p className="admin-status">{problem}</p></> };
  }

  const revision = JSON.stringify([...options.revision, scene.updatedAt, source.updatedAt, target.updatedAt, range.mode]);
  const ruling = manager && active.ruling?.revision === revision ? active.ruling.value : undefined;
  const input = { weaponTargeting: {
    sceneId: scene.id, sourceTokenId: source.id, targetTokenId: target.id, mode: range.mode,
    expectedSceneUpdatedAt: scene.updatedAt, expectedSourceUpdatedAt: source.updatedAt, expectedTargetUpdatedAt: target.updatedAt,
    ...(ruling && { ruling }),
  } };
  return { input, control: <>
    {toggle}{pair}
    {ranges.length > 1 && <label className="actor-target-field">
      <span>{t("Weapon attack type")}</span>
      <select value={range.mode} onChange={event => select({ ...active, mode: ranges.find(r => r.mode === event.target.value)?.mode, ruling: undefined })}>
        {ranges.map(row => <option key={row.mode} value={row.mode}>
          {row.mode === "melee" ? t("Melee") : row.mode === "ranged" ? t("Ranged") : t("Thrown")}
        </option>)}
      </select>
    </label>}
    <small className="actor-effect-mode">{describeWeaponPath(range, weaponDistance(scene, source, target), weaponCover(scene, source, target))}</small>
    {manager && <label className="actor-target-field">
      <span>{t("GM ruling for this attack")}</span>
      <select value={ruling ?? ""} onChange={event => {
        const value = event.target.value;
        select({ ...active, ruling: value === "normal" || value === "advantage" || value === "disadvantage" ? { revision, value } : undefined });
      }}>
        <option value="">{t("Use map checks")}</option>
        <option value="normal">{t("Override · Normal")}</option>
        <option value="advantage">{t("Override · Advantage")}</option>
        <option value="disadvantage">{t("Override · Disadvantage")}</option>
      </select>
    </label>}
    {ruling && <small className="actor-effect-mode">{t("Use the chosen roll regardless of range, cover or other sources of Advantage or Disadvantage. Shield still protects the target.")}</small>}
  </> };
}

export function useWeaponPath(attack: Attack) {
  const [choice, select] = useState<Choice>();
  const options = weaponPathOptions(attack);
  const scope = options?.initial.scope;
  useEffect(() => { select(current => current?.scope === scope ? current : undefined); }, [scope]);
  return weaponPath(options, choice, select);
}
