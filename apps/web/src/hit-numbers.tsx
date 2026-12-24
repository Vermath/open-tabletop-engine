import { momentImpactMs, type MapMoment, type Scene } from "@open-tabletop/core";
import { Skull } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { tokenPosition } from "./board-token-motion.js";
import { healthChanges, type HitNumber, type TokenHealth } from "./combat-moments.js";
import { t } from "./i18n.js";
import { strikeDelay } from "./moment-painter.js";
import { formatNumber } from "./sheet-format.js";
import type { TableSignals } from "./table-signals.js";
import "./hit-numbers.css";

const showMs = 1700;

/** Damage and healing rise off the token they landed on, for people who can already see its hit points. */
export function HitNumbers({ scene, health, viewer, landsIn }: {
  scene: Scene; health: ReadonlyMap<string, TokenHealth>; viewer: string;
  /** Milliseconds until the blow that caused a change lands on the map. */
  landsIn?: (sceneId: string) => number;
}) {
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
    const ids = new Set(fresh.map(({ id }) => id));
    const wait = landsIn?.(scene.id) ?? 0;
    const later = (run: () => void, ms: number) => {
      const timer = window.setTimeout(() => { timers.current.delete(timer); run(); }, ms);
      timers.current.add(timer);
    };
    const show = () => setHits((current) => [...current, ...fresh].slice(-24));
    if (wait) later(show, wait);
    else show();
    later(() => setHits((current) => current.filter(({ id }) => !ids.has(id))), wait + showMs);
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

type Word = { id: string; word: "miss" | "critical"; left: number; top: number; size: number };

/** Misses and critical hits, for the marks that have something to say. */
export function momentWords(moment: MapMoment, id: string): Array<Word & { delay: number }> {
  if (!["swing", "shot", "bolt"].includes(moment.kind)) return [];
  const lands = momentImpactMs(moment);
  return moment.marks.flatMap(({ at, size, result }, index) => result === "miss" || result === "critical"
    ? [{ id: id + ":" + index, word: result, left: at.x, top: at.y, size, delay: lands + (moment.kind === "bolt" ? strikeDelay(index) : 0) }] : []);
}

/** The table reads a miss as quickly as a hit. Screen readers already get the roll in chat. */
export function MomentWords({ scene, table, still }: { scene: Scene; table: TableSignals; still: boolean }) {
  const [words, setWords] = useState<Word[]>([]);
  useEffect(() => {
    const timers = new Set<number>();
    const later = (run: () => void, ms: number) => {
      const timer = window.setTimeout(() => { timers.delete(timer); run(); }, ms);
      timers.add(timer);
    };
    const stop = table.subscribeMoments(({ id, moment }) => {
      if (moment.sceneId !== scene.id) return;
      for (const { delay, ...word } of momentWords(moment, id)) {
        const wait = still ? 0 : delay;
        later(() => setWords((current) => [...current, word].slice(-16)), wait);
        later(() => setWords((current) => current.filter((row) => row.id !== word.id)), wait + showMs);
      }
    });
    return () => { stop(); for (const timer of timers) window.clearTimeout(timer); setWords([]); };
  }, [scene.id, table, still]);
  return words.map(({ id, word, left, top, size }) => <span key={id} className="hit-moment" data-word={word} aria-hidden="true" style={{
    left: (left - size / 2) / scene.width * 100 + "%", top: (top - size / 2) / scene.height * 100 + "%",
    width: size / scene.width * 100 + "%", height: size / scene.height * 100 + "%",
  }}><b>{word === "miss" ? t("Miss") : t("Critical!")}</b></span>);
}
