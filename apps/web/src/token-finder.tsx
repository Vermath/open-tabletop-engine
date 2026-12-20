import { tokenCenter, type Scene, type Token } from "@open-tabletop/core";
import { Footprints, LocateFixed, LockKeyhole, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { planningSeat } from "./movement-controls.js";
import { tokenVisualScaleFor } from "./board-token-motion.js";
import "./token-finder.css";

type Seat = Parameters<typeof planningSeat>[0];
interface FinderProps {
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

function locationLabel(scene: Scene, token: Token) {
  const { x, y } = tokenCenter(token);
  const row = y < scene.height / 3 ? 0 : y < scene.height * 2 / 3 ? 1 : 2;
  const col = x < scene.width / 3 ? 0 : x < scene.width * 2 / 3 ? 1 : 2;
  return ["Upper left", "Top", "Upper right", "Left", "Center", "Right", "Lower left", "Bottom", "Lower right"][row * 3 + col];
}

export function TokenFinder({ tokens, seat, selectedId, pixel, onChoose }: FinderProps) {
  const [open, setOpen] = useState(false);
  const pieces = useMemo(() => findableTokens(seat, tokens), [tokens, seat.activeTokenLayer, seat.boardCurrentUserId,
    seat.canResizeToken, seat.canUpdateAnnotations, seat.readOnly, seat.scene.id, seat.vision, seat.visionPreviewLabel]);
  const compact = useMemo(() => compactTargets(pieces, pixel, seat.scene.gridSize), [pieces, pixel, seat.scene.gridSize]);
  useEffect(() => { if (!pieces.length) setOpen(false); }, [pieces.length]);
  if (!pieces.length) return null;
  return <>
    <button type="button" className="ghost-button token-finder-launch" aria-label="Find token" aria-haspopup="dialog"
      data-compact={compact} title="Find a token to zoom in or plan a move" onClick={() => setOpen(true)}>
      <LocateFixed size={17} aria-hidden="true" /><span>Find token</span>
    </button>
    {open && <TokenPicker seat={seat} selectedId={selectedId} tokens={pieces} onChoose={onChoose} close={() => setOpen(false)} />}
  </>;
}

export function TokenPicker({ tokens, seat, selectedId, onChoose, close }: Omit<FinderProps, "pixel"> & { close(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [filter, setFilter] = useState("");
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const query = filter.trim().toLowerCase();
  const rows = tokens.map((token, index) => ({ token, index, role: planningSeat(seat, token) }))
    .filter(({ token }) => token.name.toLowerCase().includes(query))
    .sort((a, b) => Number(b.role === "player") - Number(a.role === "player") ||
      Number(b.token.id === selectedId) - Number(a.token.id === selectedId) || a.token.name.localeCompare(b.token.name));
  function pick(token: Token, plan: boolean) {
    dialog.current?.close();
    close();
    onChoose(token, plan);
  }
  return <dialog ref={dialog} className="token-finder" aria-label="Find token" onCancel={close} onKeyDown={(event) => event.stopPropagation()}>
    <header>
      <LocateFixed size={20} aria-hidden="true" /><h2>Find token</h2>
      <button className="icon-button" type="button" aria-label="Close token finder" onClick={close}><X size={18} /></button>
    </header>
    <p>Choose a name to zoom in.{rows.some(({ role }) => role) && " Use Plan to move by tapping."}</p>
    {(tokens.length > 5 || filter) && <label>
      <Search size={16} aria-hidden="true" />
      <input type="search" aria-label="Search tokens on this layer" value={filter} placeholder="Search this layer"
        onChange={(event) => setFilter(event.target.value)} />
    </label>}
    {!rows.length && <p role="status">No matching tokens on this layer.</p>}
    <ul>
      {rows.map(({ token, index, role }) => {
        const point = tokenCenter(token);
        const description = [role === "player" && "Yours", token.id === selectedId && "Selected", token.hidden && "Hidden",
          token.locked && "Locked", locationLabel(seat.scene, token)].filter(Boolean).join(" · ");
        return <li key={token.id} data-selected={token.id === selectedId}>
          <button type="button" className="ghost-button token-finder-focus" onClick={() => pick(token, false)}>
            <span className="token-finder-position" aria-hidden="true">
              <i style={{ left: point.x / seat.scene.width * 100 + "%", top: point.y / seat.scene.height * 100 + "%" }} />
            </span>
            <span><strong>{token.name}</strong><small>{description} · #{index + 1}</small></span>
          </button>
          {role && <button type="button" className="ghost-button token-finder-plan" aria-label={"Plan move for " + token.name}
            onClick={() => pick(token, true)}><Footprints size={16} aria-hidden="true" />Plan</button>}
          {token.locked && <LockKeyhole size={16} aria-hidden="true" />}
        </li>;
      })}
    </ul>
  </dialog>;
}
