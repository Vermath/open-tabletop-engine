import type { AreaSpellAim, AreaSpellUnit } from "@open-tabletop/api-contracts";
import { tokenCenter, weaponCover, weaponDistance, type Scene, type Token, type VisionPoint } from "@open-tabletop/core";
import { Minus, Plus } from "lucide-react";
import { coverLabel } from "./choices.js";

export type Assignments = NonNullable<AreaSpellAim["assignments"]>;
export type Target = { token: Token; count: number };

export function allocationTargets(tokens: Token[], assignments: Assignments): Target[] {
  const byId = new Map(tokens.map(token => [token.id, token]));
  return assignments.flatMap(row => {
    const token = byId.get(row.tokenId);
    return token && token.updatedAt === row.expectedUpdatedAt ? [{ token, count: row.count }] : [];
  });
}

/** Never silently move a chosen allocation to a replacement piece, spend an
 * extra shot, or switch between two copies of the same actor. */
export function allocate(previous: Target[], token: Token, delta: number, limit: number): Target[] {
  const existing = previous.find(row => row.token.actorId === token.actorId);
  if (limit === 1 && delta > 0) return [{ token, count: 1 }];
  if (existing && token.id !== existing.token.id) return previous;
  if (delta > 0 && previous.reduce((sum, row) => sum + row.count, 0) + delta > limit) return previous;
  if (!existing) return delta > 0 ? [...previous, { token, count: delta }] : previous;
  const count = existing.count + delta;
  return previous.flatMap(row => row !== existing ? [row] : count > 0 ? [{ token, count }] : []);
}

export function aimToken(tokens: Token[], point: VisionPoint) {
  return tokens.filter(token => point.x >= token.x && point.y >= token.y && point.x <= token.x + token.width && point.y <= token.y + token.height)
    .sort((a, b) => {
      const centerA = tokenCenter(a), centerB = tokenCenter(b);
      return Math.hypot(point.x - centerA.x, point.y - centerA.y) - Math.hypot(point.x - centerB.x, point.y - centerB.y);
    })[0];
}

export function AllocationOverlay({ caster, targets, cursor }: { caster: Token; targets: Target[]; cursor?: VisionPoint }) {
  const origin = tokenCenter(caster);
  return <>
    {targets.map(({ token, count }) => {
      const { x, y } = tokenCenter(token);
      const r = Math.max(token.width, token.height) * .56;
      return <g key={token.id} stroke="var(--brass)" fill="none">
        <line x1={origin.x} y1={origin.y} x2={x} y2={y} strokeDasharray="6 4" />
        <circle cx={x} cy={y} r={r} strokeWidth={3} />
        <circle cx={x + r * .74} cy={y - r * .74} r={r * .49} fill="var(--color-black)" />
        <text x={x + r * .74} y={y - r * .73} textAnchor="middle" dominantBaseline="central"
          fill="var(--color-white)" stroke="none" fontWeight="bold" fontSize={r * .65}>{count}</text>
      </g>;
    })}
    {cursor && <circle cx={cursor.x} cy={cursor.y} r={caster.width / 8}
      stroke="var(--color-black)" strokeWidth={3} fill="var(--color-white)" />}
  </>;
}

export function AssignTargets({ scene, source, targets, limit, unit, range, change, stale, reset }: {
  scene: Scene; source: Token; targets: Target[]; limit: number; unit: AreaSpellUnit | "target"; range: number;
  change(token: Token, delta: number): void; stale: boolean; reset(): void;
}) {
  const assigned = targets.reduce((sum, row) => sum + row.count, 0);
  const remaining = limit - assigned;
  return <section className="spell-report">
    <strong role="status">{assigned} of {limit} {unit}{limit > 1 ? "s" : ""} assigned</strong>
    {stale && <span role="alert">A target moved or left view. Check the map and reassign.</span>}
    <small>{limit > 1 ? "Tap once per " + unit + " or adjust the count below." : "Tap a token or pick a target."}
      {" "}{unit === "target" ? "The GM reviews the saving throw." :
        unit === "dart" ? "Requires sight. Shield can stop all darts." : "Roll each attack separately against AC."}</small>
    {targets.map(({ token, count }) => {
      const cover = weaponCover(scene, source, token);
      const distance = weaponDistance(scene, source, token);
      return <div key={token.id} className="spell-assignment">
        <div>
          <strong><bdi>{token.name}</bdi>{limit > 1 && <> · {count} {unit}{count > 1 ? "s" : ""}</>}</strong>
          <small>{+distance.toFixed(1)} / {range} ft{distance > range && " · Out of range"}
            {" · "}{coverLabel[cover.level === "three_quarters" ? "three-quarters" : cover.level]}
            {!cover.lineOfSight && " · Check sight"}</small>
        </div>
        {limit > 1 && <div className="spell-buttons">
          <button className="icon-button" type="button" aria-label={"Remove one from " + token.name} onClick={() => change(token, -1)}>
            <Minus size={16} />
          </button>
          <button className="icon-button" type="button" aria-label={"Add one to " + token.name}
            disabled={remaining <= 0} onClick={() => change(token, 1)}><Plus size={16} /></button>
          {remaining > 1 && <button className="ghost-button small" type="button"
            onClick={() => change(token, remaining)}>Add remaining {remaining}</button>}
        </div>}
      </div>;
    })}
    {(stale || !!targets.length) && <button className="ghost-button small" type="button" onClick={reset}>Clear targets</button>}
  </section>;
}
