import type { Actor, Combat, MapAsset, Token } from "@open-tabletop/core";
import { ChevronRight, Swords } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { actorPortraitImage, Portrait } from "./actor-identity.js";
import { t } from "./i18n.js";
import { formatNumber } from "./sheet-format.js";
import "./initiative-strip.css";

type Combatant = Combat["combatants"][number];

export interface InitiativeStripEntry {
  combatant: Combatant;
  state: "current" | "next" | "waiting" | "defeated";
}

/** Initiative order with each combatant's place in the turn, as the caller is allowed to see it. */
export function initiativeStripEntries(combat: Combat, currentCombatantId?: string, nextCombatantId?: string): InitiativeStripEntry[] {
  return combat.combatants.map((combatant) => ({
    combatant,
    state: combatant.id === currentCombatantId ? "current" : combatant.defeated ? "defeated" : combatant.id === nextCombatantId ? "next" : "waiting"
  }));
}

export function initiativeStripEntryLabel(entry: InitiativeStripEntry): string {
  const key = entry.state === "current" ? "{0}, initiative {1}, taking their turn"
    : entry.state === "next" ? "{0}, initiative {1}, up next"
    : entry.state === "defeated" ? "{0}, initiative {1}, defeated" : "{0}, initiative {1}";
  return t(key, entry.combatant.name, formatNumber(entry.combatant.initiative));
}

/**
 * Turn order pinned to the top of the map, so the table can follow combat
 * without giving up the inspector to the Combat tab.
 */
export function InitiativeStrip(props: {
  combat: Combat;
  tokens: Token[];
  actors: Actor[];
  assets: readonly MapAsset[];
  currentCombatantId?: string;
  nextCombatantId?: string;
  canAdvance: boolean;
  onFocusCombatant(combatant: Combatant): void;
  onNextTurn(combat: Combat): Promise<void>;
  onOpenTracker(): void;
  onError(error: unknown): void;
}) {
  const [advancing, setAdvancing] = useState(false);
  const currentRef = useRef<HTMLButtonElement>(null);
  const entries = initiativeStripEntries(props.combat, props.currentCombatantId, props.nextCombatantId);

  useEffect(() => {
    const current = currentRef.current;
    const list = current?.closest("ol");
    if (!current || !list) return;
    const reveal = (target: Element) => {
      const row = list.getBoundingClientRect();
      const item = target.getBoundingClientRect();
      if (item.left < row.left || item.right > row.right) {
        target.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      }
    };
    // Keep keyboard focus in view even if another seat advances the turn.
    const follow = () => reveal(list.querySelector(":focus-visible") ?? current);
    const leave = (event: FocusEvent) => {
      if (!(event.relatedTarget instanceof Node && list.contains(event.relatedTarget))) reveal(current);
    };
    follow();
    if (typeof ResizeObserver === "undefined") return;
    const resize = new ResizeObserver(follow);
    resize.observe(list);
    resize.observe(current);
    list.addEventListener("focusout", leave);
    return () => {
      resize.disconnect();
      list.removeEventListener("focusout", leave);
    };
  }, [props.currentCombatantId, props.combat.round, props.combat.turnIndex]);

  if (entries.length === 0) return null;

  function advance() {
    if (advancing) return;
    setAdvancing(true);
    props.onNextTurn(props.combat).catch(props.onError).finally(() => setAdvancing(false));
  }

  return (
    <section className="initiative-strip" aria-label={t("Turn order on the map")}>
      <button className="initiative-strip-round" type="button" title={t("Open the combat tracker")} onClick={props.onOpenTracker}>
        <Swords size={14} aria-hidden="true" />
        <span>{t("Round {0}", formatNumber(props.combat.round))}</span>
      </button>
      <ol className="initiative-strip-order">
        {entries.map((entry) => {
          const token = props.tokens.find((candidate) => candidate.id === entry.combatant.tokenId);
          const actor = props.actors.find((candidate) => candidate.id === token?.actorId);
          return <li key={entry.combatant.id}>
            <button
              ref={entry.state === "current" ? currentRef : undefined}
              className={`initiative-strip-entry ${entry.state}`}
              type="button"
              aria-current={entry.state === "current" ? "step" : undefined}
              aria-label={initiativeStripEntryLabel(entry)}
              title={t("Select {0} on the board", entry.combatant.name)}
              onClick={() => props.onFocusCombatant(entry.combatant)}
            >
              <Portrait compact name={entry.combatant.name} src={actorPortraitImage(actor, token, props.assets)?.src} adversary={token?.disposition === "hostile"} />
              <span className="initiative-strip-name" aria-hidden="true">{entry.combatant.name}</span>
            </button>
          </li>;
        })}
      </ol>
      {props.canAdvance && (
        <button className="ghost-button initiative-strip-next" type="button" onClick={advance} disabled={advancing} aria-label={t("Next turn")}>
          <span>{t("Next turn")}</span> <ChevronRight size={16} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}
