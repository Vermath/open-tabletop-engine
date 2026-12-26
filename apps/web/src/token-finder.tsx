import { tokenCenter, type Scene, type Token } from "@open-tabletop/core";
import { LocateFixed, Undo2 } from "lucide-react";
import { lazy, useEffect, useMemo, useState, type RefObject } from "react";
import { t } from "./i18n.js";
import { DeferredPanel } from "./deferred-panels.js";
import type { planningSeat } from "./movement-controls.js";
import { tokenVisualScaleFor } from "./board-token-motion.js";
import "./token-finder.css";

const TokenPicker = lazy(() => import("./token-picker.js"));

type Seat = Parameters<typeof planningSeat>[0];
export interface FinderProps {
  seat: Seat;
  tokens: Token[];
  selectedId: string;
  pixel: number;
  onChoose(token: Token, plan: boolean): void;
}

/** Intersect the board with the current player's sight, including when
 * a visibility refresh arrives before the next campaign snapshot. */
export function findableTokens(seat: Seat, tokens: Token[]): Token[] {
  if (seat.readOnly || seat.visionPreviewLabel) return [];
  const manager = seat.canResizeToken || seat.canUpdateAnnotations;
  if (!manager && (seat.vision?.sceneId !== seat.scene.id || seat.vision.userId !== seat.boardCurrentUserId)) return [];
  const seen = !manager && seat.vision?.visibleTokens && new Set(seat.vision.visibleTokens.map(({ id }) => id));
  return tokens.filter((token) => token.sceneId === seat.scene.id && (token.layer ?? "player") === seat.activeTokenLayer &&
    (manager || (!token.hidden && token.layer !== "gm" && (!seen || seen.has(token.id)))));
}

export function compactTargets(tokens: Token[], pixel: number, gridSize: number): boolean {
  const centers = new Set<string>();
  for (const token of tokens) {
    if (Math.min(token.width, token.height) * tokenVisualScaleFor(token, gridSize) < 32 * pixel) return true;
    const point = tokenCenter(token);
    const key = point.x + "," + point.y;
    if (centers.has(key)) return true;
    centers.add(key);
  }
  return false;
}

/** Raise the chosen piece through its own stack. Keep every other board
 * position, hidden piece, layer and keyboard group in the same order. */
export function raiseStackedPiece(tokens: Token[], chosen?: Token): Token[] {
  if (!chosen || chosen.hidden) return tokens;
  let slot = tokens.indexOf(chosen);
  if (slot < 0) return tokens;
  const center = tokenCenter(chosen);
  let result = tokens;
  for (let i = slot + 1; i < tokens.length; ++i) {
    const other = tokens[i]!;
    if (other.hidden || (other.layer ?? "player") !== (chosen.layer ?? "player")) continue;
    const point = tokenCenter(other);
    if (point.x !== center.x || point.y !== center.y) continue;
    if (result === tokens) result = tokens.slice();
    result[slot] = other;
    result[i] = chosen;
    slot = i;
  }
  return result;
}

/** Aim for a comfortable touch target without shrinking a view the user already enlarged. */
export function finderZoom(scene: Pick<Scene, "gridSize">, token: Token, pixel: number, zoom: number) {
  const size = Math.min(token.width, token.height) * tokenVisualScaleFor(token, scene.gridSize);
  return Math.max(zoom, Math.ceil(zoom * 56 * pixel / Math.max(1, size) * 4) / 4);
}

/** Observe the piece instead of measuring its bounds on every pan. */
export function BackToHero({ viewport, size, hero, onReturn }: {
  viewport: RefObject<HTMLElement | null>; size: { width: number; height: number }; hero: Token; onReturn(): void;
}) {
  const [outside, setOutside] = useState(false);
  // Rotation can briefly hide the board or replace its token element.
  useEffect(() => {
    const root = viewport.current;
    const piece = root?.querySelector(`[data-token-id="${CSS.escape(hero.id)}"]`);
    if (!root || !piece) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setOutside(!entry.isIntersecting && entry.boundingClientRect.width > 0);
    }, { root });
    observer.observe(piece);
    return () => observer.disconnect();
  }, [viewport, size, hero.id]);
  if (!outside) return null;
  const label = t("Back to {0}", hero.name);
  return <button type="button" className="ghost-button back-to-hero" title={label} onClick={onReturn}>
    <Undo2 size={16} aria-hidden="true" /><span>{label}</span>
  </button>;
}

export function TokenFinder({ tokens, seat, selectedId, pixel, onChoose }: FinderProps) {
  const [open, setOpen] = useState(false);
  const compact = useMemo(() => compactTargets(tokens, pixel, seat.scene.gridSize), [tokens, pixel, seat.scene.gridSize]);
  return <>
    <button type="button" className="ghost-button token-finder-launch" aria-label={t("Find token")} aria-haspopup="dialog"
      data-compact={compact} title={t("Find a token to zoom in or plan a move")} onClick={() => setOpen(true)}>
      <LocateFixed size={17} aria-hidden="true" /><span>{t("Find token")}</span>
    </button>
    {open && <DeferredPanel label={t("Find token")} compact>
      <TokenPicker seat={seat} selectedId={selectedId} tokens={tokens} onChoose={onChoose} close={() => setOpen(false)} />
    </DeferredPanel>}
  </>;
}
