import type { Scene } from "@open-tabletop/core";
import { Skull } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { tokenPosition } from "./board-token-motion.js";
import { healthChanges, type HitNumber, type TokenHealth } from "./combat-moments.js";
import { t } from "./i18n.js";
import { formatNumber } from "./sheet-format.js";
import "./hit-numbers.css";

const showMs = 1700;

/** Damage and healing rise off the token they landed on, for people who can already see its hit points. */
export function HitNumbers({ scene, health, viewer }: { scene: Scene; health: ReadonlyMap<string, TokenHealth>; viewer: string }) {
  const scope = scene.id + ":" + viewer;
  const before = useRef<{ scope: string; values: Map<string, number> } | undefined>(undefined);
  const timers = useRef(new Set<number>());
  const count = useRef(0);
  const [hits, setHits] = useState<HitNumber[]>([]);

  useEffect(() => {
    const previous = before.current;
    before.current = { scope, values: new Map([...health].map(([id, { current }]) => [id, current])) };
    if (!previous || previous.scope !== scope) { setHits([]); return; }
    const fresh = healthChanges(previous.values, health).map((change) => ({ ...change, id: `${change.tokenId}:${++count.current}` }));
    if (!fresh.length) return;
    setHits((current) => [...current, ...fresh].slice(-24));
    const ids = new Set(fresh.map(({ id }) => id));
    const timer = window.setTimeout(() => {
      timers.current.delete(timer);
      setHits((current) => current.filter(({ id }) => !ids.has(id)));
    }, showMs);
    timers.current.add(timer);
  });
  useEffect(() => () => { for (const timer of timers.current) window.clearTimeout(timer); timers.current.clear(); }, []);

  return hits.map((hit) => {
    const token = health.get(hit.tokenId)?.token;
    if (!token) return null;
    const { left, top, width, height } = tokenPosition(scene, token);
    return <span key={hit.id} className="hit-moment" data-kind={hit.amount < 0 ? "damage" : "healing"} data-down={hit.down || undefined} aria-hidden="true"
      style={{ left: left + "%", top: top + "%", width: width + "%", height: height + "%" } as CSSProperties}>
      <i />
      <strong>{hit.amount < 0 ? "−" : "+"}{formatNumber(Math.abs(hit.amount))}</strong>
      {hit.down && <em><Skull size={14} /> {t("Down")}</em>}
    </span>;
  });
}
