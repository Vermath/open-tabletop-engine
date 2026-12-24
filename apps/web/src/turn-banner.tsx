import type { Actor, Combat, Combatant, MapAsset, Token } from "@open-tabletop/core";
import { useEffect, useRef, useState } from "react";
import { actorPortraitImage, Portrait } from "./actor-identity.js";
import { turnMoment, type TurnMoment } from "./combat-moments.js";
import { t } from "./i18n.js";
import { interfaceTurnKey } from "./interface-sounds.js";
import { formatNumber } from "./sheet-format.js";
import "./turn-banner.css";

const showMs = 2200;

/** Calls out whose turn it is across the top of the map, then gets out of the way. */
export function TurnBanner({ combat, combatant, tokens, actors, assets, viewerId, scope }: {
  combat?: Combat;
  combatant?: Combatant;
  tokens: readonly Token[];
  actors: readonly Actor[];
  assets: readonly MapAsset[];
  viewerId: string;
  /** Changes whenever the table being watched does. Empty while it loads. */
  scope: string;
}) {
  const [moment, setMoment] = useState<TurnMoment>();
  const before = useRef<Parameters<typeof turnMoment>[0]>(undefined);
  const key = interfaceTurnKey(combat, combatant);
  const combatId = combat?.id, round = combat?.round;
  useEffect(() => {
    const now = scope ? { scope, key, combatId, round } : undefined;
    const next = now && turnMoment(before.current, now);
    before.current = now;
    setMoment(next);
    if (!next) return;
    const timer = window.setTimeout(() => setMoment(undefined), showMs);
    return () => window.clearTimeout(timer);
  }, [scope, key, combatId, round]);

  const token = tokens.find(({ id }) => id === combatant?.tokenId);
  const actor = actors.find(({ id }) => id === (token?.actorId ?? combatant?.actorId));
  // The AI may be playing for the person who owns the monsters.
  const played = !combat?.monsterPilot || Boolean(combat.monsterPilot.problem) || actor?.type === "character" || Boolean(token?.ownerUserIds?.length);
  const mine = played && Boolean(viewerId) && (actor?.ownerUserId === viewerId || token?.ownerUserIds?.includes(viewerId));
  const shown = moment && combatant && moment.key === key ? { moment, combatant } : undefined;
  return <div className="turn-banner-place" aria-live="polite">
    {shown && <div className="turn-banner" key={shown.moment.key} data-mine={mine || undefined} data-hostile={token?.disposition === "hostile" || undefined}>
      <Portrait name={shown.combatant.name} src={actorPortraitImage(actor, token, assets)?.src} />
      <div>
        {(mine || shown.moment.newRound) && <small>
          {shown.moment.opening ? t("Combat begins") : shown.moment.newRound ? t("Round {0}", formatNumber(shown.moment.round)) : shown.combatant.name}
        </small>}
        <strong>{mine ? t("Your turn") : t("{0}’s turn", shown.combatant.name)}</strong>
      </div>
    </div>}
  </div>;
}
