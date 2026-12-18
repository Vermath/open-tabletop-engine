import {
  firstReactionExit, MAX_MOVEMENT_GROUP, type FollowerRoute, type MovementGroupMode, type Scene, type Token, type TokenMovementPlan, type VisionPoint,
} from "@open-tabletop/core";
import { AlignVerticalSpaceAround, Grid2X2, X } from "lucide-react";
import type { TokenMovePersistenceChange } from "./scene-canvas.js";
import "./movement-party.css";

export interface PartyControl {
  eligible: Token[];
  order: string[];
  setOrder(ids: string[]): void;
}

export function AddFollower({ eligible, order, setOrder, busy }: PartyControl & { busy: boolean }) {
  if (order.length >= MAX_MOVEMENT_GROUP || order.length >= eligible.length) return null;
  return <select className="movement-add-member" aria-label="Add a follower" disabled={busy} value=""
    onChange={(event) => { if (event.currentTarget.value) setOrder([...order, event.currentTarget.value]); }}>
    <option value="" disabled>+ Follower</option>
    {eligible.filter((token) => !order.includes(token.id)).map((token) => <option key={token.id} value={token.id}>
      {token.name} · {Math.round(token.x)}, {Math.round(token.y)}
    </option>)}
  </select>;
}

export function PartyChoices({ order, eligible, setOrder, mode, setMode, followers, members, busy, unit }: PartyControl & {
  mode: MovementGroupMode; setMode(mode: MovementGroupMode): void;
  members: Token[]; followers: FollowerRoute[]; unit: string; busy: boolean;
}) {
  return <div className="movement-party" role="group" aria-label="Marching order">
    <div className="movement-party-mode">
      <button className="ghost-button small" type="button" aria-pressed={mode === "formation"} disabled={busy}
        onClick={() => setMode("formation")}><Grid2X2 size={14} /> Keep shape</button>
      <button className="ghost-button small" type="button" aria-pressed={mode === "single-file"} disabled={busy}
        onClick={() => setMode("single-file")}><AlignVerticalSpaceAround size={14} /> Single file</button>
      <AddFollower eligible={eligible} order={order} setOrder={setOrder} busy={busy} />
    </div>
    <div className="movement-party-pieces">
      {members.map((member, index) => {
        const path = followers[index - 1];
        return <div key={member.id} className="movement-party-member" data-blocked={Boolean(path?.issue)}>
          <button type="button" aria-label={index ? "Lead with " + member.name : "Leader " + member.name}
            title={index ? "Make " + member.name + " the leader" : "Leader"} disabled={busy || index === 0}
            onClick={() => setOrder([member.id, ...order.filter((id) => id !== member.id)])}>
            <b>{index + 1}</b><span>{member.name}</span>
            <strong>{index === 0 ? "Lead" : path?.issue ? "Blocked" : path?.route ? path.route.cost ? path.route.cost + " " + unit : "Hold" : ""}</strong>
          </button>
          {index > 0 && <button type="button" className="icon-button small" aria-label={"Remove " + member.name + " from group"} disabled={busy}
            onClick={() => setOrder(order.filter((id) => id !== member.id))}><X size={14} /></button>}
        </div>;
      })}
    </div>
  </div>;
}

export function followerProblem(followers: FollowerRoute[]) {
  const blocked = followers.find((member) => member.issue);
  if (!blocked) return "";
  const name = blocked.token.name;
  if (blocked.issue === "overlap") return name + " would overlap another mover. Try Single file.";
  if (blocked.issue === "space") return "No landing for " + name + ". Pick a longer trail or change the leader.";
  return name + " has no visible route within budget. Change the destination, formation or allowance.";
}

export interface ReviewedPath {
  token: Token;
  points: VisionPoint[];
  cost: number;
  reactions: Token[];
}

/** Tie each warning to the actual step, including exits before a waypoint. */
export function reactionSteps(scene: Scene, paths: ReviewedPath[]) {
  return paths.flatMap(({ token, points, reactions }) => reactions.flatMap((foe) => {
    const index = firstReactionExit(scene, points, foe);
    return index ? [{ token, foe, index, from: points[index - 1]!, to: points[index]! }] : [];
  }));
}

/** Keep the leader and follower IDs explicit. Persistence can safely sort
 * the changes without changing the reviewed order. */
export function reviewedChanges(
  sceneUpdatedAt: string, paths: ReviewedPath[], mode: MovementGroupMode,
  settings: Pick<TokenMovementPlan, "budget" | "dash" | "via" | "avoidReactions">,
): TokenMovePersistenceChange[] {
  const detail = (path: ReviewedPath) => ({
    route: path.points, cost: path.cost,
    ...(path.reactions.length ? { reviewedReactions: path.reactions.map((piece) => piece.id) } : {}),
  });
  const leader = paths[0]!;
  const movementPlan: TokenMovementPlan = { ...settings, ...detail(leader) };
  if (paths.length > 1) movementPlan.group = {
    mode, leaderTokenId: leader.token.id, followers: paths.slice(1).map((item) => ({ tokenId: item.token.id, ...detail(item) })),
  };
  return paths.map(({ token, points }, index) => {
    const end = points.at(-1)!;
    return {
      token, position: { x: end.x - token.width / 2, y: end.y - token.height / 2 },
      ...(index === 0 && { review: { expectedSceneUpdatedAt: sceneUpdatedAt, movementPlan } }),
    };
  });
}
