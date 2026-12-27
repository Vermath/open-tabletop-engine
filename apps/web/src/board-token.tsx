import type { Token, TokenLayer } from "@open-tabletop/core";
import { LockKeyhole, PawPrint, Sword } from "lucide-react";
import { conditionIcons, conditionTone, worstCondition } from "./status-icons.js";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { memo, useId } from "react";
import { boardRenderCounts } from "./board-render-counts.js";
import { previewFrame, tokenPosition, useTokenMotion, type TokenMotion } from "./board-token-motion.js";
import { watchGroupName, watchPhoneName } from "./phone-token-name.js";
import { formatNumber } from "./sheet-format.js";
import "./board-token.css";

const tokenTints = ["var(--brass)", "var(--green)", "var(--teal)", "var(--red)", "var(--arcane)"] as const;

function tokenTint(id: string): string {
  let hash = 0;
  for (const char of id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  return tokenTints[hash % tokenTints.length]!;
}

/**
 * One token on the board, memoised.
 *
 * Every prop is a primitive or a reference that stays the same between
 * renders, so the default shallow comparison is exact: a token re-renders
 * only when something it shows has changed. The board keeps deciding what a
 * viewer may see (vitals, conditions, layer) and passes the outcome here;
 * this component adds no rules of its own.
 *
 * The handlers receive the token's id and look the token up at call time, so
 * they always act on current state.
 */
export interface BoardTokenHandlers {
  contextMenu(tokenId: string, event: ReactMouseEvent<HTMLButtonElement>): void;
  click(tokenId: string, event: ReactMouseEvent<HTMLButtonElement>): void;
  keyDown(tokenId: string, event: ReactKeyboardEvent<HTMLButtonElement>): void;
  pointerDown(tokenId: string, event: ReactPointerEvent<HTMLButtonElement>): void;
  pointerMove(tokenId: string, event: ReactPointerEvent<HTMLButtonElement>): void;
  pointerUp(tokenId: string, event: ReactPointerEvent<HTMLButtonElement>): void;
  pointerCancel(tokenId: string, event: ReactPointerEvent<HTMLButtonElement>): void;
  lostPointerCapture(tokenId: string, event: ReactPointerEvent<HTMLButtonElement>): void;
  resizePointerDown(tokenId: string, handleId: string, event: ReactPointerEvent<HTMLElement>): void;
  [name: string]: (...args: never[]) => unknown;
}

export interface BoardTokenProps {
  id: string;
  name: string;
  layer: TokenLayer;
  layerLabel: string;
  activeLayer: boolean;
  actionTarget?: boolean;
  disposition: Token["disposition"];
  imageUrl: string | undefined;
  /** Sign for a piece that a spell put on the map. */
  glyph?: "sword" | "paw";
  selected: boolean;
  primarySelected: boolean;
  groupPrimary?: boolean;
  targeted: boolean;
  auraCount: number;
  auraDescription?: string;
  dragging: boolean;
  motion?: TokenMotion;
  turnState: "current" | "next" | undefined;
  /** Position and size as percentages of the scene. */
  left: number;
  top: number;
  width: number;
  height: number;
  rotation: number;
  elevation: number;
  /** Hit point ratio from 0 to 1, or undefined when the token has no hit points. Drives the "bloodied" and "down" looks. */
  hpRatio: number | undefined;
  /** Whether this viewer may see the hit point bar. */
  showVitals: boolean;
  /** Condition names as a JSON array, so the prop is a primitive and compares by content. */
  conditions: string;
  readOnly: boolean;
  canMove: boolean;
  movementLocked?: boolean;
  calibrationActive: boolean;
  describedBy: string;
  /** Corner handles, present only while this token can be resized. */
  resizeHandles: ReadonlyArray<{ id: string; label: string }> | undefined;
  handlers: BoardTokenHandlers;
}

export const BoardToken = memo(function BoardToken(props: BoardTokenProps) {
  boardRenderCounts.token += 1;
  const { id, handlers, hpRatio } = props;
  const frame = previewFrame(useTokenMotion(props.motion), id);
  const position = props.motion && frame ? tokenPosition(props.motion.scene, frame) : props;
  const isCurrentTurn = props.turnState === "current";
  const isNextTurn = props.turnState === "next";
  const turnStateLabel = isCurrentTurn ? "current turn" : isNextTurn ? "up next" : undefined;
  const tokenHpTone = hpRatio === undefined ? "" : hpRatio <= 0.25 ? "danger" : hpRatio <= 0.5 ? "warning" : "healthy";
  const rawConditions = props.conditions === "[]" ? [] : (JSON.parse(props.conditions) as unknown[])
    .filter((entry): entry is string => typeof entry === "string" && entry.length > 0);
  const conditionEntries = rawConditions.length > 1
    ? [...new Map(rawConditions.map((label) => [label.toLowerCase(), label])).values()] : rawConditions;
  const affliction = worstCondition(conditionEntries);
  // The worst comes first, because a small piece only has room for one.
  const chips = affliction ? [...conditionEntries].sort((a, b) => Number(b.toLowerCase() === affliction) - Number(a.toLowerCase() === affliction)) : conditionEntries;
  const descriptionId = useId();
  const health = props.showVitals && hpRatio !== undefined ? Math.round(hpRatio * 100) + "%" : undefined;
  const summary = [
    conditionEntries.join(", "),
    props.auraDescription && (props.auraCount === 1 ? "Aura " : "Auras ") + props.auraDescription,
    health && "Health " + health,
  ].filter(Boolean).join(". ");
  const conditionDescription = summary ? descriptionId : undefined;
  const picking = props.actionTarget !== undefined;
  const watchName = props.groupPrimary ? watchGroupName : watchPhoneName;
  const phoneName = props.primarySelected && !props.readOnly && !conditionEntries.length && position.top + position.height <= 50
    ? position.left + position.width <= 50 ? "right" : "below"
    : undefined;
  const hint = picking ? (props.actionTarget ? "Choose as action target" : "Unavailable for this action") : props.readOnly ? props.name : props.movementLocked ? "Movement locked by the GM" : !props.canMove
    ? "Token movement requires token.move" : "Arrow keys move; Shift moves 1 px; right-click for token actions";
  return (
    <button
      className={`token layer-${props.layer} ${props.activeLayer ? "active-layer" : "inactive-layer"} ${props.disposition} ${props.imageUrl ? "has-image" : ""} ${props.selected ? "selected" : ""} ${props.primarySelected ? "primary-selected" : ""} ${props.targeted ? "targeted" : ""} ${props.auraCount ? "has-aura" : ""} ${props.dragging ? "dragging" : ""} ${isCurrentTurn ? "turn-current" : ""} ${isNextTurn ? "turn-next" : ""} ${hpRatio !== undefined && hpRatio <= 0 ? "down" : hpRatio !== undefined && hpRatio <= 0.5 ? "bloodied" : ""}`}
      data-turn-state={props.turnState}
      data-token-id={id}
      data-action-target={props.actionTarget}
      data-affliction={affliction}
      data-invisible={conditionEntries.some((entry) => entry.toLowerCase() === "invisible") || undefined}
      data-phone-name={phoneName}
      aria-haspopup={picking || props.readOnly ? undefined : "menu"}
      style={{
        left: `${position.left}%`,
        top: `${position.top}%`,
        width: `${position.width}%`,
        height: `${position.height}%`,
        pointerEvents: props.calibrationActive ? "none" : undefined,
        "--token-tint": tokenTint(id),
        ...(affliction && { "--affliction": conditionTone(affliction) }),
      } as CSSProperties}
      aria-label={props.actionTarget ? `Target ${props.name}` : `${props.layerLabel} token ${props.name}${props.elevation !== 0 ? ` at ${formatNumber(Math.abs(props.elevation))} feet ${props.elevation > 0 ? "above" : "below"} ground` : ""}${turnStateLabel ? `, ${turnStateLabel}` : ""}`}
      aria-pressed={props.selected}
      aria-describedby={[props.describedBy, conditionDescription].filter(Boolean).join(" ")}
      aria-keyshortcuts={picking ? undefined : props.canMove && !props.movementLocked ? "ArrowUp ArrowDown ArrowLeft ArrowRight" : undefined}
      tabIndex={props.actionTarget === false || props.calibrationActive || props.readOnly ? -1 : undefined}
      aria-disabled={props.actionTarget === false || props.readOnly || undefined}
      title={summary ? summary + "\n" + hint : hint}
      onContextMenu={(event) => handlers.contextMenu(id, event)}
      onClick={(event) => handlers.click(id, event)}
      onKeyDown={picking || props.readOnly ? undefined : (event) => handlers.keyDown(id, event)}
      onPointerDown={(event) => handlers.pointerDown(id, event)}
      onPointerMove={(event) => handlers.pointerMove(id, event)}
      onPointerUp={(event) => handlers.pointerUp(id, event)}
      onPointerCancel={(event) => handlers.pointerCancel(id, event)}
      onLostPointerCapture={(event) => handlers.lostPointerCapture(id, event)}
    >
      <span className="token-visual" style={{ transform: `rotate(${props.rotation}deg)` }} aria-hidden="true">
        {props.imageUrl && <img className="token-image" key={props.imageUrl} src={props.imageUrl} onError={(event) => { event.currentTarget.hidden = true; }} alt="" draggable={false} />}
        <span className="token-label">{props.glyph === "sword" ? <Sword /> : props.glyph === "paw" ? <PawPrint /> : props.name.slice(0, 2).toUpperCase()}</span>
      </span>
      <span className="token-nameplate" aria-hidden="true" ref={props.primarySelected && !props.readOnly ? watchName : undefined}>
        {props.name}
        {props.auraCount ? <small className="token-aura-count" title={props.auraDescription} aria-hidden={props.auraDescription ? true : undefined}>{props.auraCount}</small> : null}
      </span>
      {props.movementLocked && <span className="token-lock" aria-hidden="true"><LockKeyhole size={12} /></span>}
      {props.elevation !== 0 && (
        <small className="token-elevation" aria-hidden="true" title={`${formatNumber(Math.abs(props.elevation))} feet ${props.elevation > 0 ? "above" : "below"} ground`}>
          {props.elevation > 0 ? "+" : "-"}{formatNumber(Math.abs(props.elevation))} ft
        </small>
      )}
      {props.showVitals && (
        <span className={`token-hp ${tokenHpTone}`} aria-hidden="true">
          <span style={{ "--token-hp-fill": health } as CSSProperties} />
        </span>
      )}
      {(isCurrentTurn || isNextTurn) && <span className={`token-turn-ring ${isCurrentTurn ? "current" : "next"}`} aria-hidden="true" />}
      {conditionEntries.length > 0 ? (
        <span className="token-conditions" aria-hidden="true" title={conditionEntries.join(", ")} data-count={conditionEntries.length}>
          {chips.slice(0, 3).map((condition, index) => {
            const Icon = conditionIcons.get(condition.toLowerCase());
            const tone = conditionTone(condition);
            return <small className="token-condition-chip" key={index} data-icon={Icon ? "" : undefined}
              style={tone ? { "--tone": tone } as CSSProperties : undefined} title={condition}>{Icon ? <Icon size={14} strokeWidth={2.4} /> : condition}</small>;
          })}
          {conditionEntries.length > 3 && <small className="token-condition-chip overflow">+{conditionEntries.length - 3}</small>}
        </span>
      ) : null}
      {conditionDescription && <span className="token-condition-description" id={conditionDescription}>{summary}</span>}
      {props.resizeHandles && (
        <>
          <span className="token-selection-frame" aria-hidden="true" />
          {props.resizeHandles.map((handle) => (
            <span
              className={`token-resize-corner handle-${handle.id}`}
              key={`${id}-${handle.id}`}
              title={handle.label}
              onPointerDown={(event) => handlers.resizePointerDown(id, handle.id, event)}
            />
          ))}
        </>
      )}
    </button>
  );
});
